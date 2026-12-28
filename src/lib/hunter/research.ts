import type { HunterProfile, Prisma, Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getProviderKey, isProviderConfigured, isProviderEnabled } from "@/lib/integrations";
import { getOpenRouterConfig } from "@/lib/ai";
import { auditProjectWebsite, type WebsiteAuditResult } from "@/lib/hunter/audit";
import { analyzeGitHubForProject, parseGitHubUrl } from "@/lib/sources/github";
import { enrichProjectWithCoinPaprika } from "@/lib/sources/coinpaprika";
import { fetchContractVerification, type ContractVerification } from "@/lib/sources/etherscan";
import { fetchAlchemyTokenMetadata } from "@/lib/sources/alchemy";
import { collectAllowedEvidenceUrls, detectDeterministicNeeds, type DetectedNeed } from "@/lib/hunter/gaps";
import { analyzeHunterProjectWithAi, type HunterAiContext } from "@/lib/hunter/ai";
import { recalculateHunterScore } from "@/lib/hunter/score-project";
import { getHunterSettings, type HunterSettings } from "@/lib/hunter/settings";
import { ingestProjectSignals, detectWebsiteChangeSignal } from "@/lib/hunter/signals";
import { syncHunterContacts } from "@/lib/hunter/contacts";
import { serviceLabel } from "@/lib/hunter/constants";

export interface ResearchOptions {
  force?: boolean;
  trigger?: "MANUAL" | "DISCOVERY" | "MONITOR" | "CRM";
  runPageSpeed?: boolean;
  aiOnly?: boolean;
}

export interface ResearchOutcome {
  projectId: string;
  projectName: string;
  status: "COMPLETED" | "PARTIAL" | "SKIPPED" | "FAILED";
  reason?: string;
  score?: number;
  classification?: string;
  qualified?: boolean;
  needsCount?: number;
  aiUsed?: boolean;
  aiError?: string;
  signalsCreated?: number;
  durationMs: number;
  errors: string[];
}

export async function ensureHunterProfile(projectId: string): Promise<HunterProfile> {
  const existing = await prisma.hunterProfile.findUnique({ where: { projectId } });
  if (existing) return existing;
  return prisma.hunterProfile.create({
    data: {
      projectId,
      discoveredAt: new Date(),
      researchStatus: "NOT_RESEARCHED",
    },
  });
}

async function upsertNeed(
  projectId: string,
  need: {
    ruleKey: string | null;
    serviceCategory: string;
    serviceLabelText: string;
    problem: string;
    evidence: unknown;
    sourceUrls: string[];
    whyItMatters: string;
    recommendedSolution: string;
    recommendedDeliverables: string[];
    commercialRelevance?: string | null;
    confidence: string;
    verification: string;
    commercialPriority: string;
    aiExplanation?: string | null;
    sourceOrigin: string;
    model?: string | null;
    evidenceAt: Date;
  },
): Promise<"created" | "updated" | "unchanged"> {
  if (need.ruleKey) {
    const existing = await prisma.hunterServiceNeed.findUnique({
      where: { projectId_ruleKey: { projectId, ruleKey: need.ruleKey } },
    });
    if (existing) {
      await prisma.hunterServiceNeed.update({
        where: { id: existing.id },
        data: {
          serviceCategory: need.serviceCategory,
          serviceLabel: need.serviceLabelText,
          problem: need.problem,
          evidence: need.evidence as Prisma.InputJsonValue,
          sourceUrls: need.sourceUrls,
          whyItMatters: need.whyItMatters,
          recommendedSolution: need.recommendedSolution,
          recommendedDeliverables: need.recommendedDeliverables,
          commercialRelevance: need.commercialRelevance ?? null,
          confidence: need.confidence,
          verification: need.verification,
          commercialPriority: need.commercialPriority,
          evidenceAt: need.evidenceAt,
        },
      });
      return "updated";
    }
    await prisma.hunterServiceNeed.create({
      data: {
        projectId,
        ruleKey: need.ruleKey,
        serviceCategory: need.serviceCategory,
        serviceLabel: need.serviceLabelText,
        problem: need.problem,
        evidence: need.evidence as Prisma.InputJsonValue,
        sourceUrls: need.sourceUrls,
        whyItMatters: need.whyItMatters,
        recommendedSolution: need.recommendedSolution,
        recommendedDeliverables: need.recommendedDeliverables,
        commercialRelevance: need.commercialRelevance ?? null,
        confidence: need.confidence,
        verification: need.verification,
        commercialPriority: need.commercialPriority,
        aiExplanation: need.aiExplanation ?? null,
        sourceOrigin: need.sourceOrigin,
        model: need.model ?? null,
        evidenceAt: need.evidenceAt,
      },
    });
    return "created";
  }
  await prisma.hunterServiceNeed.create({
    data: {
      projectId,
      ruleKey: null,
      serviceCategory: need.serviceCategory,
      serviceLabel: need.serviceLabelText,
      problem: need.problem,
      evidence: need.evidence as Prisma.InputJsonValue,
      sourceUrls: need.sourceUrls,
      whyItMatters: need.whyItMatters,
      recommendedSolution: need.recommendedSolution,
      recommendedDeliverables: need.recommendedDeliverables,
      commercialRelevance: need.commercialRelevance ?? null,
      confidence: need.confidence,
      verification: need.verification,
      commercialPriority: need.commercialPriority,
      aiExplanation: need.aiExplanation ?? null,
      sourceOrigin: need.sourceOrigin,
      model: need.model ?? null,
      evidenceAt: need.evidenceAt,
    },
  });
  return "created";
}

async function fillProjectFieldsFromSources(
  project: Project,
  patch: Partial<Pick<Project, "website" | "xAccount" | "telegram" | "discord" | "githubUrl" | "docsUrl" | "description" | "launchDate" | "category" | "ticker">>,
): Promise<Project> {
  const data: Prisma.ProjectUpdateInput = {};
  for (const key of Object.keys(patch) as (keyof typeof patch)[]) {
    if (!project[key] && patch[key]) {
      (data as Record<string, unknown>)[key] = patch[key];
    }
  }
  if (Object.keys(data).length === 0) return project;
  return prisma.project.update({ where: { id: project.id }, data });
}

export async function researchHunterProject(projectId: string, opts: ResearchOptions = {}): Promise<ResearchOutcome> {
  const started = Date.now();
  const errors: string[] = [];
  let project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) {
    return {
      projectId,
      projectName: "(missing)",
      status: "FAILED",
      reason: "Project not found",
      durationMs: Date.now() - started,
      errors: ["Project not found"],
    };
  }
  const projectName = project.name;
  const settings: HunterSettings = await getHunterSettings();
  const profile = await ensureHunterProfile(projectId);

  const freshnessMs = Math.max(1, settings.discovery.researchFreshnessDays) * 86_400_000;
  if (
    !opts.force &&
    settings.discovery.reuseCachedResearch &&
    profile.researchedAt &&
    profile.researchStatus === "COMPLETED" &&
    Date.now() - profile.researchedAt.getTime() < freshnessMs
  ) {
    return {
      projectId,
      projectName,
      status: "SKIPPED",
      reason: `Cached research from ${profile.researchedAt.toISOString().slice(0, 10)} is still fresh`,
      score: profile.opportunityScore,
      classification: profile.classification,
      qualified: profile.qualified,
      durationMs: Date.now() - started,
      errors: [],
    };
  }

  await prisma.hunterProfile.update({
    where: { projectId },
    data: { researchStatus: "IN_PROGRESS", researchError: null },
  });

  let audit: WebsiteAuditResult | null = null;
  let github: Awaited<ReturnType<typeof analyzeGitHubForProject>> | null = null;
  let contract: ContractVerification | null = null;
  let coinpaprika: Awaited<ReturnType<typeof enrichProjectWithCoinPaprika>>["data"] | null = null;
  let signalsCreated = 0;
  let aiUsed = false;
  let aiError: string | undefined;
  let partial = false;

  try {
    // --- Optional directory enrichment (CoinPaprika) fills missing identity fields ---
    if (await isProviderEnabled("coinpaprika")) {
      try {
        const cp = await enrichProjectWithCoinPaprika({ name: project.name, ticker: project.ticker });
        if (cp.data) {
          coinpaprika = cp.data;
          project = await fillProjectFieldsFromSources(project, {
            website: cp.data.website,
            xAccount: cp.data.xAccount,
            githubUrl: cp.data.githubUrl,
            description: cp.data.description,
            launchDate: cp.data.launchDate,
            category: cp.data.category,
          });
          const dataPatch: Prisma.ProjectUpdateInput = {};
          if (cp.data.price !== undefined && !project.price) dataPatch.price = cp.data.price;
          if (cp.data.website) {
            await prisma.dataSourceRecord.deleteMany({
              where: { projectId, sourceName: "CoinPaprika" },
            });
            await prisma.dataSourceRecord.create({
              data: {
                projectId,
                field: "profile",
                value: `${cp.data.name ?? project.name}${cp.data.ticker ? ` (${cp.data.ticker})` : ""}${cp.data.team.length ? ` · team listed: ${cp.data.team.map((t) => `${t.name}${t.position ? ` (${t.position})` : ""}`).join(", ")}` : ""}`.slice(0, 4000),
                sourceName: "CoinPaprika",
                sourceUrl: cp.data.sourceUrl,
                verifiedAt: new Date(),
              },
            });
          }
          if (Object.keys(dataPatch).length > 0) {
            project = await prisma.project.update({ where: { id: projectId }, data: dataPatch });
          }
        } else if (cp.error && !/not found/i.test(cp.error)) {
          errors.push(`CoinPaprika enrichment: ${cp.error}`);
        }
      } catch (err) {
        errors.push(`CoinPaprika enrichment failed: ${(err as Error).message}`);
      }
    }

    // --- Website audit ---
    try {
      const pagespeedConfigured = isProviderConfigured("pagespeed", await getProviderKey("pagespeed"));
      const pagespeedEnabled = await isProviderEnabled("pagespeed");
      const runPageSpeed =
        opts.runPageSpeed !== false &&
        settings.discovery.pagespeedEnabled &&
        pagespeedEnabled &&
        pagespeedConfigured &&
        Boolean(project.website);
      audit = await auditProjectWebsite(projectId, project.website, {
        runPageSpeed,
        runDesktopPageSpeed: runPageSpeed && settings.discovery.pagespeedDesktop,
        checkLinks: true,
      });
      if (audit.error && audit.websiteStatus === "UNREACHABLE") {
        errors.push(`Website unreachable: ${audit.error}`);
      }
      // Enrich missing project links discovered from the website
      if (audit.reachable) {
        const gh = audit.socialLinks.find((s) => s.type === "GitHub");
        const x = audit.socialLinks.find((s) => s.type === "X");
        const tg = audit.socialLinks.find((s) => s.type === "Telegram");
        const dc = audit.socialLinks.find((s) => s.type === "Discord");
        const githubUrl = gh && parseGitHubUrl(gh.url) ? gh.url : undefined;
        const tgHandle = tg ? tg.url.split("t.me/")[1]?.split(/[/?#]/)[0] : undefined;
        project = await fillProjectFieldsFromSources(project, {
          githubUrl,
          xAccount: x ? x.url.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").split(/[/?#]/)[0] : undefined,
          telegram: tgHandle,
          discord: dc?.url,
        });
      }
    } catch (err) {
      errors.push(`Website audit failed: ${(err as Error).message}`);
      partial = true;
    }

    // --- GitHub analysis ---
    if (project.githubUrl && (await isProviderEnabled("github"))) {
      try {
        github = await analyzeGitHubForProject(projectId, project.githubUrl);
        if (github.error) errors.push(`GitHub: ${github.error}`);
      } catch (err) {
        errors.push(`GitHub analysis failed: ${(err as Error).message}`);
      }
    }

    // --- Blockchain contract verification ---
    if (project.contractAddress && project.chain && (await isProviderEnabled("etherscan"))) {
      try {
        contract = await fetchContractVerification(project.chain, project.contractAddress);
        if (contract) {
          await prisma.dataSourceRecord.deleteMany({
            where: { projectId, sourceName: "Etherscan", field: "contractVerification" },
          });
          await prisma.dataSourceRecord.create({
            data: {
              projectId,
              field: "contractVerification",
              value: JSON.stringify({
                verified: contract.verified,
                contractName: contract.contractName ?? null,
                chain: contract.chain,
                address: contract.address,
                isProxy: contract.isProxy ?? false,
                sourceUrl: contract.sourceUrl,
              }).slice(0, 4000),
              sourceName: "Etherscan",
              sourceUrl: contract.sourceUrl,
              verifiedAt: new Date(),
            },
          });
        }
      } catch (err) {
        errors.push(`Etherscan check failed: ${(err as Error).message}`);
      }
    }
    if (project.contractAddress && project.chain && (await isProviderEnabled("alchemy"))) {
      try {
        const meta = await fetchAlchemyTokenMetadata(project.chain, project.contractAddress);
        if (meta?.data?.name && !project.ticker && meta.data.symbol) {
          project = await fillProjectFieldsFromSources(project, { ticker: meta.data.symbol.toUpperCase() });
        }
      } catch {
        // alchemy is optional enrichment only
      }
    }

    // --- Contacts ---
    try {
      const sync = await syncHunterContacts(project, {
        github,
        coinpaprika,
        discoverGitHubProfiles: true,
      });
      for (const e of sync.errors) errors.push(e);
    } catch (err) {
      errors.push(`Contact sync failed: ${(err as Error).message}`);
    }

    // --- Signals ---
    try {
      const previousAudit = audit
        ? await prisma.hunterWebsiteAudit.findFirst({
            where: { projectId, id: { not: audit.auditId ?? undefined } },
            orderBy: { auditedAt: "desc" },
            select: { issues: true },
          })
        : null;
      if (audit && audit.reachable && previousAudit) {
        const prevIssues = Array.isArray(previousAudit.issues)
          ? (previousAudit.issues as { code?: string }[]).map((i) => i.code ?? "").filter(Boolean)
          : [];
        const change = await detectWebsiteChangeSignal(projectId, project.name, audit, prevIssues);
        if (change) signalsCreated += 1;
      }
      const ingested = await ingestProjectSignals(project, {
        audit,
        github,
        feedUrl: audit?.feedUrl ?? null,
      });
      signalsCreated += ingested.created.length;
      for (const e of ingested.errors) errors.push(e);
    } catch (err) {
      errors.push(`Signal ingestion failed: ${(err as Error).message}`);
    }

    // --- Deterministic audit findings ---
    let deterministicNeeds: DetectedNeed[] = [];
    try {
      deterministicNeeds = detectDeterministicNeeds({
        project,
        audit,
        github,
        contract,
        observedAt: new Date().toISOString(),
      });
      const keptRuleKeys = new Set(deterministicNeeds.map((n) => n.ruleKey));
      for (const need of deterministicNeeds) {
        await upsertNeed(projectId, {
          ruleKey: need.ruleKey,
          serviceCategory: need.serviceCategory,
          serviceLabelText: serviceLabel(need.serviceCategory),
          problem: need.problem,
          evidence: need.evidence,
          sourceUrls: need.sourceUrls,
          whyItMatters: need.whyItMatters,
          recommendedSolution: need.recommendedSolution,
          recommendedDeliverables: need.recommendedDeliverables,
          commercialRelevance: need.commercialRelevance,
          confidence: need.confidence,
          verification: need.verification,
          commercialPriority: need.commercialPriority,
          sourceOrigin: "DETERMINISTIC_AUDIT",
          evidenceAt: new Date(),
        });
      }
      // Remove stale automatically-suggested deterministic findings that no longer apply.
      const existingDet = await prisma.hunterServiceNeed.findMany({
        where: { projectId, sourceOrigin: "DETERMINISTIC_AUDIT", status: "SUGGESTED" },
        select: { id: true, ruleKey: true },
      });
      const stale = existingDet.filter((n) => n.ruleKey && !keptRuleKeys.has(n.ruleKey));
      if (stale.length > 0) {
        await prisma.hunterServiceNeed.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
      }
    } catch (err) {
      errors.push(`Deterministic gap detection failed: ${(err as Error).message}`);
    }

    // --- AI reasoning layer (evidence-gated) ---
    const cfg = await getOpenRouterConfig();
    const aiWanted = opts.aiOnly !== false && settings.discovery.aiReasoningEnabled && (await isProviderEnabled("openrouter"));
    if (aiWanted && cfg.key) {
      try {
        const dataSources = await prisma.dataSourceRecord.findMany({
          where: { projectId },
          orderBy: { verifiedAt: "desc" },
          take: 30,
          select: { sourceUrl: true },
        });
        const existingSignals = await prisma.hunterSignal.findMany({
          where: { projectId },
          orderBy: { detectedAt: "desc" },
          take: 12,
        });
        const contacts = await prisma.contact.findMany({
          where: { projectId },
          orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }],
          take: 12,
        });
        const allowedUrls = collectAllowedEvidenceUrls({
          project,
          audit,
          github,
          contract,
          extraUrls: [
            coinpaprika?.sourceUrl,
            ...dataSources.map((d) => d.sourceUrl),
            ...existingSignals.map((s) => s.sourceUrl),
          ],
        });
        const context: HunterAiContext = {
          project: {
            name: project.name,
            ticker: project.ticker,
            chain: project.chain,
            chains: project.chains,
            category: project.category,
            tokenStatus: project.tokenStatus,
            website: project.website,
            xAccount: project.xAccount,
            telegram: project.telegram,
            discord: project.discord,
            githubUrl: project.githubUrl,
            docsUrl: project.docsUrl,
            description: project.description,
            launchDate: project.launchDate ? project.launchDate.toISOString() : null,
            marketCap: project.marketCap,
            fdv: project.fdv,
            volume24h: project.volume24h,
            liquidity: project.liquidity,
            tvl: project.tvl,
            fundingTotal: project.fundingTotal,
            lastFundingAt: project.lastFundingAt ? project.lastFundingAt.toISOString() : null,
            cexCount: project.cexCount,
            dexCount: project.dexCount,
          },
          audit: audit
            ? {
                websiteStatus: audit.websiteStatus,
                reachable: audit.reachable,
                statusCode: audit.statusCode,
                httpsEnabled: audit.httpsEnabled,
                responseTimeMs: audit.responseTimeMs,
                title: audit.title,
                metaDescription: audit.metaDescription,
                h1Count: audit.h1Count,
                viewportMeta: audit.viewportMeta,
                detectedStack: audit.detectedStack,
                issues: audit.issues.map((i) => ({ code: i.code, severity: i.severity, message: i.message, evidenceUrl: i.evidenceUrl })),
                pagespeedMobile: audit.pagespeedMobile
                  ? {
                      performance: audit.pagespeedMobile.performance,
                      accessibility: audit.pagespeedMobile.accessibility,
                      seo: audit.pagespeedMobile.seo,
                      bestPractices: audit.pagespeedMobile.bestPractices,
                      lcp: audit.pagespeedMobile.metrics.lcp,
                      cls: audit.pagespeedMobile.metrics.cls,
                      tbt: audit.pagespeedMobile.metrics.tbt,
                      sourceUrl: audit.pagespeedMobile.sourceUrl,
                    }
                  : null,
                evidence: audit.evidence,
              }
            : null,
          github: github
            ? {
                identifier: github.identifier,
                repoUrl: github.repoUrl,
                description: github.description,
                stars: github.stars,
                primaryLanguage: github.primaryLanguage,
                commitsLast30d: github.commitsLast30d,
                commitsLast90d: github.commitsLast90d,
                contributorsCount: github.contributorsCount,
                activityLevel: github.activityLevel,
                recentReleases: github.recentReleases,
                frontendRepos: github.frontendRepos,
                topContributors: github.topContributors,
                error: github.error,
              }
            : null,
          contract: contract
            ? { verified: contract.verified, contractName: contract.contractName, sourceUrl: contract.sourceUrl }
            : null,
          signals: existingSignals.map((s) => ({
            type: s.type,
            title: s.title,
            publishedAt: s.publishedAt ? s.publishedAt.toISOString() : null,
            sourceUrl: s.sourceUrl,
            importance: s.importance,
          })),
          deterministicNeeds: deterministicNeeds.map((n) => ({
            serviceCategory: n.serviceCategory,
            problem: n.problem,
            verification: n.verification,
            confidence: n.confidence,
          })),
          contacts: contacts.map((c) => ({
            name: c.name,
            position: c.position,
            roleCategory: c.roleCategory,
            isDecisionMaker: c.isDecisionMaker,
            xUsername: c.xUsername,
            sourceUrl: c.sourceUrl,
            verificationStatus: c.verificationStatus,
          })),
          allowedEvidenceUrls: allowedUrls,
          serviceProfile: settings.profile,
        };

        const ai = await analyzeHunterProjectWithAi(context);
        if (ai.ok && ai.report) {
          aiUsed = true;
          if (ai.warnings?.length) {
            for (const warning of ai.warnings) errors.push(warning);
            partial = true;
          }
          await prisma.hunterResearchReport.create({
            data: {
              projectId,
              report: ai.report as unknown as Prisma.InputJsonValue,
              model: ai.model ?? null,
              promptVersion: "hunter-analysis-v2",
            },
          });
          // Replace previously AI-suggested needs; preserve any manually reviewed AI needs.
          await prisma.hunterServiceNeed.deleteMany({
            where: { projectId, sourceOrigin: "AI_REASONING", status: "SUGGESTED" },
          });
          const deterministicCategories = new Set(deterministicNeeds.map((n) => n.serviceCategory));
          const enabledKeys = new Set(settings.profile.services.filter((s) => s.enabled).map((s) => s.key));
          for (const need of ai.needs ?? []) {
            if (!enabledKeys.has(need.serviceCategory)) continue;
            if (deterministicCategories.has(need.serviceCategory)) continue;
            await upsertNeed(projectId, {
              ruleKey: null,
              serviceCategory: need.serviceCategory,
              serviceLabelText: serviceLabel(need.serviceCategory),
              problem: need.problem,
              evidence: need.evidence,
              sourceUrls: Array.from(new Set(need.evidence.map((e) => e.sourceUrl))),
              whyItMatters: need.whyItMatters,
              recommendedSolution: need.recommendedSolution,
              recommendedDeliverables: need.recommendedDeliverables,
              commercialRelevance: need.commercialRelevance,
              confidence: need.confidence,
              verification: need.verification,
              commercialPriority: need.commercialPriority,
              aiExplanation: `AI reasoning (${need.verification.replace(/_/g, " ").toLowerCase()}, ${need.confidence.toLowerCase()} confidence): ${need.problem}`,
              sourceOrigin: "AI_REASONING",
              model: ai.model ?? null,
              evidenceAt: new Date(),
            });
          }
          await prisma.hunterProfile.update({
            where: { projectId },
            data: {
              aiAnalysis: {
                ...ai.report,
                recommendedContact: ai.recommendedContact ?? null,
                model: ai.model ?? null,
                promptVersion: "hunter-analysis-v2",
              } as unknown as Prisma.InputJsonValue,
              aiAnalysisAt: new Date(),
              aiModel: ai.model ?? null,
              maturity: ai.report.productMaturity.slice(0, 160),
            },
          });
        } else {
          aiError = ai.error ?? "AI reasoning failed";
          errors.push(`AI reasoning: ${aiError}`);
          if (!ai.notConfigured) partial = true;
        }
      } catch (err) {
        aiError = (err as Error).message;
        errors.push(`AI reasoning failed: ${aiError}`);
        partial = true;
      }
    }

    // --- Score using persisted, evidence-backed data (shared with manual review & CRM) ---
    const recalc = await recalculateHunterScore(projectId, {
      contractVerified: contract ? contract.verified : undefined,
      githubActivity: github?.activityLevel ?? null,
      webAudit: audit
        ? {
            websiteStatus: audit.websiteStatus,
            reachable: audit.reachable,
            issueCodes: audit.issues.map((i) => i.code),
            pagespeedMobile: audit.pagespeedMobile?.performance ?? null,
          }
        : undefined,
    });
    if (!recalc) throw new Error("Project could not be scored");
    const score = recalc.score;
    await prisma.hunterProfile.update({
      where: { projectId },
      data: {
        researchStatus: partial ? "PARTIAL" : "COMPLETED",
        researchError: errors.length ? errors.slice(0, 8).join("\n") : null,
        researchedAt: new Date(),
        lastVerifiedAt: new Date(),
      },
    });

    return {
      projectId,
      projectName,
      status: partial ? "PARTIAL" : "COMPLETED",
      score: score.total,
      classification: score.classification,
      qualified: score.qualified,
      needsCount: score.activeNeedCount,
      aiUsed,
      aiError,
      signalsCreated,
      durationMs: Date.now() - started,
      errors,
    };
  } catch (err) {
    const message = (err as Error).message;
    errors.push(message);
    await prisma.hunterProfile
      .update({
        where: { projectId },
        data: { researchStatus: "FAILED", researchError: errors.slice(0, 8).join("\n") || message },
      })
      .catch(() => undefined);
    return {
      projectId,
      projectName,
      status: "FAILED",
      reason: message,
      durationMs: Date.now() - started,
      errors,
    };
  }
}

export async function researchProjectsBatch(
  projectIds: string[],
  opts: ResearchOptions & { concurrency?: number } = {},
): Promise<ResearchOutcome[]> {
  const concurrency = Math.max(1, Math.min(4, opts.concurrency ?? 2));
  const outcomes: ResearchOutcome[] = [];
  for (let i = 0; i < projectIds.length; i += concurrency) {
    const batch = projectIds.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map(async (id) => {
        try {
          return await researchHunterProject(id, opts);
        } catch (err) {
          return {
            projectId: id,
            projectName: id,
            status: "FAILED" as const,
            reason: (err as Error).message,
            durationMs: 0,
            errors: [(err as Error).message],
          };
        }
      }),
    );
    outcomes.push(...results);
  }
  return outcomes;
}
