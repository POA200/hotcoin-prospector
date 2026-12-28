import type { HunterSignal, Prisma, Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isProviderEnabled } from "@/lib/integrations";
import { fetchCryptoListingEventsForTicker, describeCryptoListingEvent } from "@/lib/sources/cryptolisting";
import { fetchFeed, classifyFeedEntry } from "@/lib/sources/feeds";
import type { WebsiteAuditResult } from "@/lib/hunter/audit";
import type { GitHubAnalysisResult } from "@/lib/sources/github";

export interface SignalInput {
  projectId: string;
  type: string;
  title: string;
  description?: string;
  sourceName?: string;
  sourceUrl?: string;
  publishedAt?: Date | null;
  importance?: "HIGH" | "MEDIUM" | "LOW";
  dedupeKey: string;
  evidence?: unknown;
  isVerified?: boolean;
}

export async function createSignalIfNew(input: SignalInput): Promise<HunterSignal | null> {
  const existing = await prisma.hunterSignal.findUnique({ where: { dedupeKey: input.dedupeKey } });
  if (existing) return null;
  try {
    return await prisma.hunterSignal.create({
      data: {
        projectId: input.projectId,
        type: input.type,
        title: input.title,
        description: input.description?.slice(0, 2000),
        sourceName: input.sourceName,
        sourceUrl: input.sourceUrl,
        publishedAt: input.publishedAt ?? null,
        importance: input.importance ?? "MEDIUM",
        dedupeKey: input.dedupeKey,
        evidence: (input.evidence ?? undefined) as Prisma.InputJsonValue | undefined,
        isVerified: input.isVerified ?? true,
      },
    });
  } catch {
    return null;
  }
}

export async function ingestProjectSignals(
  project: Project,
  sources: {
    audit?: WebsiteAuditResult | null;
    github?: GitHubAnalysisResult | null;
    feedUrl?: string | null;
    fetchFeeds?: boolean;
  } = {},
): Promise<{ created: HunterSignal[]; errors: string[] }> {
  const created: HunterSignal[] = [];
  const errors: string[] = [];
  const now = new Date();
  const record = (signal: HunterSignal | null) => {
    if (signal) created.push(signal);
  };

  // 1. Project blog / RSS / Atom feed
  if (sources.fetchFeeds !== false && (await isProviderEnabled("feeds"))) {
    try {
      let feedUrl = sources.feedUrl ?? sources.audit?.feedUrl ?? null;
      if (!feedUrl && project.website) {
        // Fallback: inspect the latest stored audit for a discovered feed.
        const latestAudit = await prisma.hunterWebsiteAudit.findFirst({
          where: { projectId: project.id },
          orderBy: { auditedAt: "desc" },
          select: { feedUrl: true },
        });
        feedUrl = latestAudit?.feedUrl ?? null;
      }
      if (feedUrl) {
        const feed = await fetchFeed(feedUrl, { ttlMs: 30 * 60_000 });
        if (!feed.ok) {
          errors.push(`Project feed fetch failed: ${feed.error ?? "unknown error"}`);
        } else {
          for (const entry of feed.entries.slice(0, 10)) {
            const cls = classifyFeedEntry(entry);
            const key = `${project.id}:FEED:${entry.link ?? entry.id ?? entry.title.slice(0, 120)}`;
            const signal = await createSignalIfNew({
              projectId: project.id,
              type: cls.type,
              title: entry.title.slice(0, 240),
              description: entry.summary?.slice(0, 800),
              sourceName: "Project feed",
              sourceUrl: entry.link ?? feedUrl,
              publishedAt: entry.publishedAt ?? null,
              importance: cls.importance,
              dedupeKey: key,
              evidence: { feedUrl, entryId: entry.id, link: entry.link },
            });
            record(signal);
          }
        }
      }
    } catch (err) {
      errors.push(`Feed signal ingest failed: ${(err as Error).message}`);
    }
  }

  // 2. CryptoListing.ws exchange announcements matched by ticker
  if (project.ticker && (await isProviderEnabled("cryptolisting"))) {
    try {
      const events = await fetchCryptoListingEventsForTicker(project.ticker, Date.now() - 120 * 86_400_000);
      for (const event of events) {
        const info = describeCryptoListingEvent(event);
        const key = `${project.id}:CL:${event.cex}:${event.type}:${event.detected_at_us}`;
        const signal = await createSignalIfNew({
          projectId: project.id,
          type: info.type,
          title: info.title,
          description: info.description,
          sourceName: "CryptoListing.ws",
          sourceUrl: "https://cryptolisting.ws/",
          publishedAt: new Date(Math.floor(event.detected_at_us / 1000)),
          importance: info.importance,
          dedupeKey: key,
          evidence: event as unknown,
        });
        record(signal);
      }
    } catch (err) {
      errors.push(`CryptoListing signal ingest failed: ${(err as Error).message}`);
    }
  }

  // 3. GitHub activity + releases
  if (sources.github && !sources.github.error) {
    const gh = sources.github;
    if (gh.pushedAt && now.getTime() - gh.pushedAt.getTime() < 45 * 86_400_000 && gh.repoUrl) {
      const day = gh.pushedAt.toISOString().slice(0, 10);
      const signal = await createSignalIfNew({
        projectId: project.id,
        type: "GITHUB_ACTIVITY",
        title: `Active development in ${gh.identifier ?? "GitHub repository"}`,
        description: `${gh.commitsLast30d ?? "?"} commit${gh.commitsLast30d === 1 ? "" : "s"} in the last 30 days; repository last pushed ${day}.`,
        sourceName: "GitHub",
        sourceUrl: gh.repoUrl,
        publishedAt: gh.pushedAt,
        importance: gh.activityLevel === "HIGH" ? "MEDIUM" : "LOW",
        dedupeKey: `${project.id}:GH:${gh.repoUrl}:${day}`,
        evidence: { commitsLast30d: gh.commitsLast30d, commitsLast90d: gh.commitsLast90d, activityLevel: gh.activityLevel },
      });
      record(signal);
    }
    for (const release of gh.recentReleases.slice(0, 4)) {
      if (!release.url) continue;
      const published = release.publishedAt ? new Date(release.publishedAt) : undefined;
      const signal = await createSignalIfNew({
        projectId: project.id,
        type: "RELEASE",
        title: `New release ${release.tag ?? release.name ?? ""} on ${gh.identifier ?? "GitHub"}`.trim(),
        description: release.name ? `${release.name}${published ? ` — published ${published.toISOString().slice(0, 10)}` : ""}` : undefined,
        sourceName: "GitHub",
        sourceUrl: release.url,
        publishedAt: published ?? null,
        importance: "MEDIUM",
        dedupeKey: `${project.id}:GH_RELEASE:${release.url}`,
        evidence: release as unknown,
      });
      record(signal);
    }
  }

  // 4. Stored project facts that qualify as recent buying-intent signals
  if (project.lastFundingAt && now.getTime() - project.lastFundingAt.getTime() < 180 * 86_400_000) {
    const signal = await createSignalIfNew({
      projectId: project.id,
      type: "FUNDING",
      title: `${project.name} funding recorded`,
      description: `Funding date recorded on ${project.lastFundingAt.toISOString().slice(0, 10)}${project.fundingTotal ? ` (total ${Math.round(project.fundingTotal).toLocaleString("en-US")} USD where reported)` : ""}.`,
      sourceName: "Project data",
      sourceUrl: project.coingeckoUrl ?? project.dexscreenerUrl ?? project.website ?? "https://defillama.com/",
      publishedAt: project.lastFundingAt,
      importance: "HIGH",
      dedupeKey: `${project.id}:FUNDING:${project.lastFundingAt.toISOString().slice(0, 10)}`,
    });
    record(signal);
  }
  if (project.launchDate && now.getTime() - project.launchDate.getTime() < 60 * 86_400_000) {
    const signal = await createSignalIfNew({
      projectId: project.id,
      type: "TOKEN_LAUNCH",
      title: `${project.name} launched recently`,
      description: `Launch date recorded as ${project.launchDate.toISOString().slice(0, 10)}.`,
      sourceName: "Project data",
      sourceUrl: project.coingeckoUrl ?? project.dexscreenerUrl ?? project.website ?? undefined,
      publishedAt: project.launchDate,
      importance: "MEDIUM",
      dedupeKey: `${project.id}:LAUNCH:${project.launchDate.toISOString().slice(0, 10)}`,
    });
    record(signal);
  }

  if (created.length > 0) {
    await prisma.hunterProfile
      .update({ where: { projectId: project.id }, data: { lastSignalAt: now } })
      .catch(() => undefined);
  }
  return { created, errors };
}

export async function detectWebsiteChangeSignal(
  projectId: string,
  projectName: string,
  newAudit: WebsiteAuditResult,
  previousIssueCodes: string[],
): Promise<HunterSignal | null> {
  const newCodes = newAudit.issues.map((i) => i.code);
  const added = newCodes.filter((c) => !previousIssueCodes.includes(c));
  const resolved = previousIssueCodes.filter((c) => !newCodes.includes(c));
  if (added.length === 0 && resolved.length === 0) return null;
  const dateKey = new Date().toISOString().slice(0, 10);
  const parts: string[] = [];
  if (added.length) parts.push(`new issues detected: ${added.join(", ")}`);
  if (resolved.length) parts.push(`resolved: ${resolved.join(", ")}`);
  return createSignalIfNew({
    projectId,
    type: "WEBSITE_CHANGE",
    title: `Website audit changed for ${projectName}`,
    description: `Re-audit of ${newAudit.url} found ${parts.join("; ")}.`,
    sourceName: "Website audit",
    sourceUrl: newAudit.url,
    publishedAt: new Date(),
    importance: added.some((c) => /PERFORMANCE|UNREACHABLE|NO_VIEWPORT|LINK|REMOTE/i.test(c)) ? "MEDIUM" : "LOW",
    dedupeKey: `${projectId}:WEBSITE_CHANGE:${dateKey}:${added.sort().join(",")}:${resolved.sort().join(",")}`,
    evidence: { added, resolved, issueCodes: newCodes },
  });
}
