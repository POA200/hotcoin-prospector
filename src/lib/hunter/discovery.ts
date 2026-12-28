import type { HunterDiscoveryRun, HunterProfile, Prisma, Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isProviderEnabled } from "@/lib/integrations";
import {
  buildCoinGeckoCandidates,
  buildDefiLlamaCandidates,
  buildDexScreenerCandidates,
  buildGeckoTerminalCandidates,
  mergeCandidates,
  type Candidate,
} from "@/lib/providers";
import { buildCoinPaprikaCandidates } from "@/lib/sources/coinpaprika";
import { discoverGitHubProjects } from "@/lib/sources/github";
import { buildGitcoinCandidates } from "@/lib/sources/gitcoin";
import { resolveOrCreateProject, findExistingProjectByCandidate } from "@/lib/project-service";
import { getHunterSettings, type HunterSettings } from "@/lib/hunter/settings";
import { researchProjectsBatch, type ResearchOutcome } from "@/lib/hunter/research";
import { DISCOVERY_PERIODS } from "@/lib/hunter/constants";

export interface HunterDiscoveryFilters {
  ecosystems?: string[];
  categories?: string[];
  period?: "24h" | "7d" | "30d" | "90d" | "all";
  includeTokens?: boolean;
  includeNonToken?: boolean;
  requireWebsite?: boolean;
  withoutWebsite?: boolean;
  requireGithub?: boolean;
  requireFounder?: boolean;
  requireContactChannel?: boolean;
}

export interface HunterDiscoveryOptions {
  trigger?: "MANUAL" | "CRON" | "SCHEDULED" | "API";
  triggeredBy?: string;
  filters?: HunterDiscoveryFilters;
  maxResearch?: number;
  forceResearch?: boolean;
}

export interface HunterDiscoverySummary {
  runId: string;
  kind: string;
  status: "COMPLETED" | "FAILED";
  summary: string;
  candidateCount: number;
  normalizedCount: number;
  dedupedCount: number;
  evaluatedCount: number;
  researchedCount: number;
  qualifiedCount: number;
  shownCount: number;
  newDiscovered: number;
  errors: string[];
  durationMs: number;
  researchOutcomes: ResearchOutcome[];
}

function periodDays(period: string | undefined): number | null {
  const found = DISCOVERY_PERIODS.find((p) => p.key === period);
  if (!found || found.days === null) return null;
  return found.days;
}

function projectChains(project: { chain: string | null; chains: string[] }): string[] {
  return project.chains.length ? project.chains : project.chain ? [project.chain] : [];
}

function isTokenProject(project: Pick<Project, "tokenStatus" | "ticker" | "contractAddress">): boolean {
  return project.tokenStatus === "TOKEN" || Boolean(project.ticker) || Boolean(project.contractAddress);
}

function passesFilters(
  project: Project,
  profile: HunterProfile | null,
  hasDecisionMakerContact: boolean,
  filters: Required<
    Pick<
      HunterDiscoveryFilters,
      | "ecosystems"
      | "categories"
      | "period"
      | "includeTokens"
      | "includeNonToken"
      | "requireWebsite"
      | "withoutWebsite"
      | "requireGithub"
      | "requireFounder"
      | "requireContactChannel"
    >
  >,
  cutoff: Date | null,
  newestSignalAt: Date | null,
): boolean {
  const chains = projectChains(project);
  if (filters.ecosystems.length > 0 && !chains.some((c) => filters.ecosystems.includes(c))) return false;
  if (filters.categories.length > 0) {
    if (!project.category || !filters.categories.includes(project.category)) return false;
  }
  const token = isTokenProject(project);
  if (token && !filters.includeTokens) return false;
  if (!token && !filters.includeNonToken) return false;
  if (filters.requireWebsite && !project.website) return false;
  if (filters.withoutWebsite && project.website) return false;
  if (filters.requireGithub && !project.githubUrl) return false;
  if (filters.requireFounder && !(profile?.hasDecisionMaker || hasDecisionMakerContact)) return false;
  if (filters.requireContactChannel) {
    const hasChannel = Boolean(project.xAccount || project.telegram || project.discord || project.website || profile?.contactAccessibility && profile.contactAccessibility !== "UNKNOWN");
    if (!hasChannel) return false;
  }
  if (cutoff) {
    const recentDiscovery = project.discoveredAt >= cutoff;
    const recentSignal = newestSignalAt ? newestSignalAt >= cutoff : false;
    const recentResearch = profile?.researchedAt ? profile.researchedAt >= cutoff : false;
    if (!recentDiscovery && !recentSignal && !recentResearch) return false;
  }
  return true;
}

export function withinDiscoveryPeriod(
  project: Project,
  profile: Pick<HunterProfile, "discoveredAt" | "researchedAt" | "lastSignalAt">,
  cutoff: Date | null,
  signalDates: Date[] = [],
): boolean {
  if (!cutoff) return true;
  if (project.discoveredAt >= cutoff || profile.discoveredAt >= cutoff) return true;
  if (profile.researchedAt && profile.researchedAt >= cutoff) return true;
  if (profile.lastSignalAt && profile.lastSignalAt >= cutoff) return true;
  return signalDates.some((d) => d >= cutoff);
}

function researchPriority(
  project: Project,
  profile: HunterProfile | null,
  isNewInRun: boolean,
  newestSignalAt: Date | null,
  freshnessMs: number,
): number {
  let score = 0;
  if (isNewInRun) score += 18;
  if (profile) {
    score += profile.opportunityScore / 5;
    if (profile.researchStatus === "NOT_RESEARCHED") score += 14;
    if (!profile.researchedAt || Date.now() - profile.researchedAt.getTime() > freshnessMs) score += 12;
    if (profile.lastSignalAt && (!profile.researchedAt || profile.lastSignalAt > profile.researchedAt)) score += 15;
    if (profile.qualified) score += 5;
  } else {
    score += 15;
  }
  if (newestSignalAt) {
    const ageDays = (Date.now() - newestSignalAt.getTime()) / 86_400_000;
    if (ageDays < 7) score += 10;
    else if (ageDays < 30) score += 6;
    else if (ageDays < 90) score += 3;
  }
  if (project.website) score += 5;
  if (project.githubUrl) score += 4;
  if (project.xAccount) score += 3;
  if (project.telegram || project.discord) score += 2;
  if (project.description && project.description.length > 60) score += 2;
  if ((project.volume24h ?? 0) > 25_000) score += 3;
  if (project.fundingTotal || project.lastFundingAt) score += 4;
  score += Math.min(6, Math.log10(1 + (project.marketCap ?? 0)) * 0.8);
  return score;
}

async function safeSource<T>(
  label: string,
  fn: () => Promise<T>,
  fallback: T,
  errors: string[],
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    errors.push(`${label} failed: ${(err as Error).message}`);
    return fallback;
  }
}

interface CollectedResult {
  candidates: Candidate[];
  errors: string[];
  integrationOk?: boolean;
  detailFetches?: number;
  available?: boolean;
}

export async function runHunterDiscovery(opts: HunterDiscoveryOptions = {}): Promise<HunterDiscoverySummary> {
  const started = Date.now();
  const settings: HunterSettings = await getHunterSettings();
  const defaults = settings.discovery;
  const filters = {
    ecosystems: opts.filters?.ecosystems ?? defaults.ecosystems ?? [],
    categories: opts.filters?.categories ?? defaults.categories ?? [],
    period: opts.filters?.period ?? defaults.period ?? "90d",
    includeTokens: opts.filters?.includeTokens ?? defaults.includeTokens,
    includeNonToken: opts.filters?.includeNonToken ?? defaults.includeNonToken,
    requireWebsite: opts.filters?.requireWebsite ?? defaults.requireWebsite,
    withoutWebsite: opts.filters?.withoutWebsite ?? defaults.withoutWebsite,
    requireGithub: opts.filters?.requireGithub ?? defaults.requireGithub,
    requireFounder: opts.filters?.requireFounder ?? defaults.requireFounder,
    requireContactChannel: opts.filters?.requireContactChannel ?? defaults.requireContactChannel,
  };
  const days = periodDays(filters.period);
  const cutoff = days ? new Date(started - days * 86_400_000) : null;

  const run = await prisma.hunterDiscoveryRun.create({
    data: {
      kind: "DISCOVERY",
      trigger: opts.trigger ?? "MANUAL",
      status: "RUNNING",
      filters: filters as unknown as Prisma.InputJsonValue,
      triggeredBy: opts.triggeredBy ?? null,
    },
  });

  const errors: string[] = [];
  let candidateCount = 0;
  let normalizedCount = 0;
  let dedupedCount = 0;
  let newDiscovered = 0;
  let evaluatedCount = 0;
  let researchedCount = 0;
  let qualifiedCount = 0;
  let shownCount = 0;
  let scoringSummary: Record<string, number> = {};
  let serviceSummary: Record<string, number> = {};
  const researchOutcomes: ResearchOutcome[] = [];

  try {
    const [enableDex, enableGecko, enableCg, enableLlama, enablePaprika, enableGitHub, enableGitcoin] = await Promise.all([
      isProviderEnabled("dexscreener"),
      isProviderEnabled("geckoterminal"),
      isProviderEnabled("coingecko"),
      isProviderEnabled("defillama"),
      isProviderEnabled("coinpaprika"),
      isProviderEnabled("github"),
      isProviderEnabled("gitcoin"),
    ]);

    const empty: CollectedResult = { candidates: [], errors: [] };
    const [dexRes, geckoRes, cgRes, llamaRes, paprikaRes, githubRes, gitcoinRes] = await Promise.all([
      enableDex
        ? safeSource(
            "DexScreener discovery",
            () => buildDexScreenerCandidates(24) as Promise<CollectedResult>,
            empty,
            errors,
          )
        : Promise.resolve(empty),
      enableGecko
        ? safeSource(
            "GeckoTerminal discovery",
            () => buildGeckoTerminalCandidates(18) as Promise<CollectedResult>,
            empty,
            errors,
          )
        : Promise.resolve(empty),
      enableCg
        ? safeSource(
            "CoinGecko discovery",
            () => buildCoinGeckoCandidates(12, 6) as Promise<CollectedResult>,
            empty,
            errors,
          )
        : Promise.resolve(empty),
      enableLlama
        ? safeSource("DefiLlama discovery", () => buildDefiLlamaCandidates(8) as Promise<CollectedResult>, empty, errors)
        : Promise.resolve(empty),
      enablePaprika && defaults.discoverFromCoinPaprika
        ? safeSource(
            "CoinPaprika discovery",
            () => buildCoinPaprikaCandidates(12) as Promise<CollectedResult>,
            empty,
            errors,
          )
        : Promise.resolve(empty),
      enableGitHub && defaults.discoverFromGitHub
        ? safeSource(
            "GitHub discovery",
            () => discoverGitHubProjects(8) as Promise<CollectedResult>,
            empty,
            errors,
          )
        : Promise.resolve(empty),
      enableGitcoin && defaults.discoverFromGitcoin
        ? safeSource(
            "Gitcoin discovery",
            () => buildGitcoinCandidates(8) as Promise<CollectedResult>,
            empty,
            errors,
          )
        : Promise.resolve(empty),
    ]);

    for (const res of [dexRes, geckoRes, cgRes, llamaRes, paprikaRes, githubRes, gitcoinRes]) {
      for (const e of res.errors ?? []) {
        // Gitcoin unavailability when no feed is configured is expected, not an error worth surfacing repeatedly.
        if (/Gitcoin public indexer is not configured/i.test(e)) continue;
        errors.push(e);
      }
    }

    const rawCandidates: Candidate[] = [
      ...(dexRes.candidates ?? []),
      ...(geckoRes.candidates ?? []),
      ...(cgRes.candidates ?? []),
      ...(llamaRes.candidates ?? []),
      ...(paprikaRes.candidates ?? []),
      ...(githubRes.candidates ?? []),
      ...(gitcoinRes.candidates ?? []),
    ].filter((c) => c.name && (c.ticker || c.contractAddress || c.website || c.githubUrl));

    candidateCount = rawCandidates.length;
    const merged = mergeCandidates(rawCandidates).slice(0, Math.max(10, defaults.candidatePool));
    normalizedCount = merged.length;
    dedupedCount = Math.max(0, candidateCount - merged.length);

    const touchedProjectIds = new Set<string>();
    for (const candidate of merged) {
      try {
        const existing = await findExistingProjectByCandidate(candidate);
        const outcome = await resolveOrCreateProject(candidate);
        if (outcome.created) newDiscovered += 1;
        else if (existing) {
          // Existing unified project matched: kept identity, updated shared data only.
          dedupedCount += 1;
        }
        touchedProjectIds.add(outcome.project.id);
      } catch (err) {
        errors.push(`Failed to process candidate ${candidate.name}: ${(err as Error).message}`);
      }
    }

    // Build eligible pool from unified project DB (new + existing).
    const pool = await prisma.project.findMany({
      where: { isActive: true },
      orderBy: [{ updatedAt: "desc" }],
      take: Math.max(50, defaults.candidatePool),
      include: {
        hunterProfile: true,
        contacts: { where: { isDecisionMaker: true }, take: 1, select: { id: true, name: true } },
        hunterSignals: { orderBy: { detectedAt: "desc" }, take: 1, select: { detectedAt: true } },
      },
    });

    const eligible: {
      project: Project;
      profile: HunterProfile | null;
      newestSignalAt: Date | null;
      isNewInRun: boolean;
    }[] = [];
    for (const row of pool) {
      const { hunterProfile, contacts, hunterSignals, ...project } = row;
      // Prisma result has contacts/hunterSignals arrays; project retains all scalar fields.
      const typedProject = project as Project;
      const newestSignalAt = hunterSignals[0]?.detectedAt ?? null;
      if (
        !passesFilters(
          typedProject,
          hunterProfile,
          contacts.length > 0,
          filters,
          cutoff,
          newestSignalAt,
        )
      ) {
        continue;
      }
      eligible.push({
        project: typedProject,
        profile: hunterProfile,
        newestSignalAt,
        isNewInRun: touchedProjectIds.has(typedProject.id) && typedProject.createdAt.getTime() >= started - 5 * 60_000,
      });
    }
    evaluatedCount = eligible.length;

    const freshnessMs = Math.max(1, defaults.researchFreshnessDays) * 86_400_000;
    const maxResearch = Math.max(1, Math.min(40, opts.maxResearch ?? defaults.maxResearchPerRun));
    const toResearch = eligible
      .filter((item) => {
        if (opts.forceResearch) return true;
        const p = item.profile;
        if (!p) return true;
        if (p.researchStatus === "NOT_RESEARCHED" || p.researchStatus === "FAILED") return true;
        if (!p.researchedAt || Date.now() - p.researchedAt.getTime() > freshnessMs) return true;
        if (p.lastSignalAt && (!p.researchedAt || p.lastSignalAt > p.researchedAt)) return true;
        if (item.isNewInRun) return true;
        return false;
      })
      .sort(
        (a, b) =>
          researchPriority(b.project, b.profile, b.isNewInRun, b.newestSignalAt, freshnessMs) -
          researchPriority(a.project, a.profile, a.isNewInRun, a.newestSignalAt, freshnessMs),
      )
      .slice(0, maxResearch);

    // Research selected candidates with bounded concurrency; one failure never aborts the run.
    const outcomes = await researchProjectsBatch(
      toResearch.map((r) => r.project.id),
      { trigger: "DISCOVERY", force: opts.forceResearch, concurrency: 2 },
    );
    researchOutcomes.push(...outcomes);
    researchedCount = outcomes.filter((o) => o.status !== "SKIPPED" && o.status !== "FAILED").length;
    for (const o of outcomes) {
      if (o.status === "FAILED") errors.push(`Research failed for ${o.projectName}: ${o.reason ?? "unknown error"}`);
    }

    // Rank all qualified opportunities (no padding to hit 30).
    const qualifiedProfiles = await prisma.hunterProfile.findMany({
      where: { qualified: true, isActive: true, project: { isActive: true } },
      orderBy: [{ opportunityScore: "desc" }, { updatedAt: "desc" }],
      include: {
        project: {
          include: {
            hunterSignals: { orderBy: { detectedAt: "desc" }, take: 10, select: { detectedAt: true, type: true } },
          },
        },
      },
    });

    const previousRun = await prisma.hunterDiscoveryRun.findFirst({
      where: { status: "COMPLETED", id: { not: run.id } },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    });
    const signalCutoff =
      previousRun?.startedAt ??
      (cutoff ?? new Date(started - 30 * 86_400_000));

    const filteredQualified = qualifiedProfiles.filter((profile) => {
      const project = profile.project;
      const hasDm = profile.hasDecisionMaker;
      if (filters.ecosystems.length > 0 && !projectChains(project).some((c) => filters.ecosystems.includes(c))) return false;
      if (filters.categories.length > 0 && (!project.category || !filters.categories.includes(project.category))) return false;
      const token = isTokenProject(project);
      if (token && !filters.includeTokens) return false;
      if (!token && !filters.includeNonToken) return false;
      if (filters.requireWebsite && !project.website) return false;
      if (filters.withoutWebsite && project.website) return false;
      if (filters.requireGithub && !project.githubUrl) return false;
      if (filters.requireFounder && !hasDm) return false;
      if (filters.requireContactChannel && profile.contactAccessibility === "UNKNOWN") return false;
      if (
        !withinDiscoveryPeriod(
          project,
          profile,
          cutoff,
          project.hunterSignals.map((s) => s.detectedAt),
        )
      ) {
        return false;
      }
      return true;
    });

    qualifiedCount = filteredQualified.length;
    const top = filteredQualified.slice(0, Math.max(1, defaults.maxResults || 30));
    shownCount = top.length;

    const classificationCounts: Record<string, number> = {};
    const serviceCounts: Record<string, number> = {};
    for (let i = 0; i < top.length; i += 1) {
      const profile = top[i];
      const project = profile.project;
      const newSignalsCount = project.hunterSignals.filter((s) => s.detectedAt >= signalCutoff).length;
      const isNewProject = project.discoveredAt.getTime() >= started - 86_400_000;
      await prisma.hunterDiscoveryResult.create({
        data: {
          runId: run.id,
          projectId: project.id,
          rank: i + 1,
          opportunityScore: profile.opportunityScore,
          classification: profile.classification,
          primaryService: profile.primaryService,
          serviceNeedCount: profile.serviceNeedCount,
          contactAvailability: profile.contactAccessibility,
          activityStatus: profile.activityStatus ?? "UNKNOWN",
          isNewProject,
          newSignalsCount,
          researchDate: profile.researchedAt,
        },
      });
      classificationCounts[profile.classification] = (classificationCounts[profile.classification] ?? 0) + 1;
      if (profile.primaryService) {
        serviceCounts[profile.primaryService] = (serviceCounts[profile.primaryService] ?? 0) + 1;
      }
    }
    // Show total classified qualified count (not only top 30) in summary.
    for (const profile of filteredQualified) {
      const key = profile.classification;
      if (!classificationCounts[key]) classificationCounts[key] = 1;
    }
    scoringSummary = classificationCounts;
    serviceSummary = serviceCounts;

    const durationMs = Date.now() - started;
    const summary =
      `${researchedCount} project${researchedCount === 1 ? "" : "s"} researched from ${evaluatedCount} eligible candidate${evaluatedCount === 1 ? "" : "s"} · ` +
      `${qualifiedCount} qualified · top ${shownCount} shown` +
      (newDiscovered ? ` · ${newDiscovered} new project${newDiscovered === 1 ? "" : "s"} discovered` : "");
    await prisma.hunterDiscoveryRun.update({
      where: { id: run.id },
      data: {
        status: "COMPLETED",
        candidateCount,
        normalizedCount,
        dedupedCount,
        evaluatedCount,
        researchedCount,
        qualifiedCount,
        shownCount,
        newDiscovered,
        scoringSummary: scoringSummary as unknown as Prisma.InputJsonValue,
        serviceSummary: serviceSummary as unknown as Prisma.InputJsonValue,
        errors: errors.slice(0, 60) as unknown as Prisma.InputJsonValue,
        summary,
        finishedAt: new Date(),
        durationMs,
      },
    });
    return {
      runId: run.id,
      kind: "DISCOVERY",
      status: "COMPLETED",
      summary,
      candidateCount,
      normalizedCount,
      dedupedCount,
      evaluatedCount,
      researchedCount,
      qualifiedCount,
      shownCount,
      newDiscovered,
      errors,
      durationMs,
      researchOutcomes,
    };
  } catch (err) {
    const message = (err as Error).message;
    errors.push(message);
    const durationMs = Date.now() - started;
    const summary = `Discovery failed: ${message}`;
    await prisma.hunterDiscoveryRun
      .update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          candidateCount,
          normalizedCount,
          dedupedCount,
          evaluatedCount,
          researchedCount,
          qualifiedCount,
          shownCount,
          newDiscovered,
          errors: errors as unknown as Prisma.InputJsonValue,
          summary,
          finishedAt: new Date(),
          durationMs,
        },
      })
      .catch(() => undefined);
    return {
      runId: run.id,
      kind: "DISCOVERY",
      status: "FAILED",
      summary,
      candidateCount,
      normalizedCount,
      dedupedCount,
      evaluatedCount,
      researchedCount,
      qualifiedCount,
      shownCount,
      newDiscovered,
      errors,
      durationMs,
      researchOutcomes,
    };
  }
}

export type { HunterDiscoveryRun };
