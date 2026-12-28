import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isProviderEnabled } from "@/lib/integrations";
import { analyzeGitHubForProject } from "@/lib/sources/github";
import { auditProjectWebsite } from "@/lib/hunter/audit";
import { detectWebsiteChangeSignal, ingestProjectSignals } from "@/lib/hunter/signals";
import { researchHunterProject } from "@/lib/hunter/research";

const MEANINGFUL_SIGNAL_TYPES = new Set([
  "FUNDING",
  "HIRING",
  "PRODUCT_LAUNCH",
  "TOKEN_LAUNCH",
  "NEW_WEBSITE",
  "ECOSYSTEM_EXPANSION",
  "PARTNERSHIP",
  "RELEASE",
  "WEBSITE_CHANGE",
  "EXCHANGE_LISTING",
  "CONTRIBUTOR_CALL",
  "COMMUNITY_GROWTH",
]);

export interface HunterMonitoringOptions {
  trigger?: "MANUAL" | "CRON" | "SCHEDULED" | "API";
  triggeredBy?: string;
  limit?: number;
}

export interface HunterMonitoringSummary {
  runId: string;
  status: "COMPLETED" | "FAILED";
  checked: number;
  signalsCreated: number;
  meaningfulSignals: number;
  projectsReEvaluated: number;
  errors: string[];
  durationMs: number;
  summary: string;
}

export async function runHunterMonitoring(opts: HunterMonitoringOptions = {}): Promise<HunterMonitoringSummary> {
  const started = Date.now();
  const run = await prisma.hunterDiscoveryRun.create({
    data: {
      kind: "MONITOR",
      trigger: opts.trigger ?? "MANUAL",
      status: "RUNNING",
      triggeredBy: opts.triggeredBy ?? null,
    },
  });
  const errors: string[] = [];
  let checked = 0;
  let signalsCreated = 0;
  let meaningfulSignals = 0;
  let projectsReEvaluated = 0;
  const notifiedProjects: { projectId: string; signals: number; title: string }[] = [];

  try {
    const profiles = await prisma.hunterProfile.findMany({
      where: { isActive: true, researchStatus: { in: ["COMPLETED", "PARTIAL"] } },
      orderBy: [{ lastSignalAt: "asc" }, { researchedAt: "asc" }],
      take: Math.max(1, Math.min(200, opts.limit ?? 60)),
      include: { project: true },
    });

    const githubEnabled = await isProviderEnabled("github");
    const feedsEnabled = await isProviderEnabled("feeds");

    for (const profile of profiles) {
      checked += 1;
      const project = profile.project;
      if (!project.isActive) continue;
      const createdSignalIds: string[] = [];
      let reEvaluate = false;

      try {
        // 1. Lightweight website re-audit (no PageSpeed quota consumption during monitoring)
        if (project.website) {
          const previousAudit = await prisma.hunterWebsiteAudit.findFirst({
            where: { projectId: project.id },
            orderBy: { auditedAt: "desc" },
            select: { id: true, issues: true, reachable: true, url: true },
          });
          const fresh = await auditProjectWebsite(project.id, project.website, {
            runPageSpeed: false,
            checkLinks: false,
          });
          if (previousAudit) {
            const prevIssues = Array.isArray(previousAudit.issues)
              ? (previousAudit.issues as { code?: string }[]).map((i) => i.code ?? "").filter(Boolean)
              : [];
            const changeSignal = await detectWebsiteChangeSignal(project.id, project.name, fresh, prevIssues);
            if (changeSignal) {
              createdSignalIds.push(changeSignal.id);
              reEvaluate = true;
            }
            if (previousAudit.reachable && !fresh.reachable && fresh.statusCode && fresh.statusCode >= 400) {
              const down = await triggerWebsiteDownSignal(project.id, project.name, fresh.url, fresh.error);
              if (down) {
                createdSignalIds.push(down.id);
                reEvaluate = true;
              }
            }
          }
        }
      } catch (err) {
        errors.push(`Website monitor failed for ${project.name}: ${(err as Error).message}`);
      }

      try {
        // 2. GitHub activity + releases
        if (githubEnabled && project.githubUrl) {
          const github = await analyzeGitHubForProject(project.id, project.githubUrl);
          if (!github.error) {
            const ingested = await ingestProjectSignals(project, { github, fetchFeeds: false });
            for (const s of ingested.created) createdSignalIds.push(s.id);
            if (ingested.created.some((s) => MEANINGFUL_SIGNAL_TYPES.has(s.type))) reEvaluate = true;
            for (const e of ingested.errors) errors.push(`Signals (${project.name}): ${e}`);
          }
        }
      } catch (err) {
        errors.push(`GitHub monitor failed for ${project.name}: ${(err as Error).message}`);
      }

      try {
        // 3. Feeds, exchange announcements and stored funding/launch facts
        if (feedsEnabled || (await isProviderEnabled("cryptolisting"))) {
          const ingested = await ingestProjectSignals(project, { fetchFeeds: feedsEnabled });
          for (const s of ingested.created) createdSignalIds.push(s.id);
          if (ingested.created.some((s) => MEANINGFUL_SIGNAL_TYPES.has(s.type))) reEvaluate = true;
          for (const e of ingested.errors) errors.push(`Signals (${project.name}): ${e}`);
        }
      } catch (err) {
        errors.push(`Signal monitor failed for ${project.name}: ${(err as Error).message}`);
      }

      if (createdSignalIds.length === 0) continue;
      signalsCreated += createdSignalIds.length;

      const created = await prisma.hunterSignal.findMany({ where: { id: { in: createdSignalIds } } });
      const meaningful = created.filter((s) => MEANINGFUL_SIGNAL_TYPES.has(s.type));
      meaningfulSignals += meaningful.length;

      // Notify for high/medium importance new signals (deduplicated by project + signal title).
      for (const signal of created.filter((s) => s.importance !== "LOW").slice(0, 4)) {
        const title = `${project.name}: ${signal.title}`.slice(0, 180);
        const existing = await prisma.notification.findFirst({
          where: { app: "HUNTER", type: "HUNTER_SIGNAL", projectId: project.id, title },
        });
        if (existing) continue;
        await prisma.notification.create({
          data: {
            app: "HUNTER",
            type: "HUNTER_SIGNAL",
            importance: signal.importance,
            projectId: project.id,
            title,
            body: signal.description?.slice(0, 800),
            link: `/hunter/opportunities/${project.id}?tab=signals`,
          },
        });
      }

      if (reEvaluate) {
        try {
          const outcome = await researchHunterProject(project.id, { trigger: "MONITOR", force: true });
          if (outcome.status !== "FAILED") {
            projectsReEvaluated += 1;
            notifiedProjects.push({
              projectId: project.id,
              signals: created.length,
              title: `${project.name} re-evaluated after ${created.length} new signal${created.length === 1 ? "" : "s"}`,
            });
          } else {
            errors.push(`Re-evaluation failed for ${project.name}: ${outcome.reason ?? "unknown error"}`);
          }
        } catch (err) {
          errors.push(`Re-evaluation failed for ${project.name}: ${(err as Error).message}`);
        }
      }
    }

    // Persist top re-evaluated projects as run results (ranked by score)
    const resultsToPersist = await prisma.hunterProfile.findMany({
      where: { projectId: { in: notifiedProjects.map((p) => p.projectId) } },
      orderBy: { opportunityScore: "desc" },
      include: { project: { select: { id: true, name: true, discoveredAt: true, hunterSignals: { orderBy: { detectedAt: "desc" }, take: 5, select: { detectedAt: true } } } } },
      take: 30,
    });
    for (let i = 0; i < resultsToPersist.length; i += 1) {
      const p = resultsToPersist[i];
      const latestSignal = p.project.hunterSignals[0]?.detectedAt;
      await prisma.hunterDiscoveryResult
        .create({
          data: {
            runId: run.id,
            projectId: p.project.id,
            rank: i + 1,
            opportunityScore: p.opportunityScore,
            classification: p.classification,
            primaryService: p.primaryService,
            serviceNeedCount: p.serviceNeedCount,
            contactAvailability: p.contactAccessibility,
            activityStatus: p.activityStatus,
            isNewProject: p.project.discoveredAt.getTime() >= started - 86_400_000,
            newSignalsCount: latestSignal && latestSignal.getTime() >= started ? 1 : 0,
            researchDate: p.researchedAt,
          },
        })
        .catch(() => undefined);
    }

    const durationMs = Date.now() - started;
    const summary = `Checked ${checked} tracked project${checked === 1 ? "" : "s"} · ${signalsCreated} new signal${signalsCreated === 1 ? "" : "s"} · ${projectsReEvaluated} re-evaluated`;
    await prisma.hunterDiscoveryRun.update({
      where: { id: run.id },
      data: {
        status: "COMPLETED",
        candidateCount: checked,
        evaluatedCount: checked,
        researchedCount: projectsReEvaluated,
        qualifiedCount: notifiedProjects.length,
        shownCount: resultsToPersist.length,
        scoringSummary: { signalsCreated, meaningfulSignals, projectsReEvaluated } as unknown as Prisma.InputJsonValue,
        errors: errors.slice(0, 40) as unknown as Prisma.InputJsonValue,
        summary,
        finishedAt: new Date(),
        durationMs,
      },
    });
    return {
      runId: run.id,
      status: "COMPLETED",
      checked,
      signalsCreated,
      meaningfulSignals,
      projectsReEvaluated,
      errors,
      durationMs,
      summary,
    };
  } catch (err) {
    const message = (err as Error).message;
    errors.push(message);
    const durationMs = Date.now() - started;
    const summary = `Monitoring failed: ${message}`;
    await prisma.hunterDiscoveryRun
      .update({
        where: { id: run.id },
        data: {
          status: "FAILED",
          candidateCount: checked,
          errors: errors as unknown as Prisma.InputJsonValue,
          summary,
          finishedAt: new Date(),
          durationMs,
        },
      })
      .catch(() => undefined);
    return {
      runId: run.id,
      status: "FAILED",
      checked,
      signalsCreated,
      meaningfulSignals,
      projectsReEvaluated,
      errors,
      durationMs,
      summary,
    };
  }
}

async function triggerWebsiteDownSignal(projectId: string, projectName: string, url: string, error?: string) {
  const dateKey = new Date().toISOString().slice(0, 10);
  try {
    return await prisma.hunterSignal.create({
      data: {
        projectId,
        type: "WEBSITE_CHANGE",
        title: `${projectName} website became unreachable`,
        description: `Monitoring could not reach ${url} (${error ?? "request failed"}).`,
        sourceName: "Website audit",
        sourceUrl: url,
        importance: "HIGH",
        dedupeKey: `${projectId}:WEBSITE_DOWN:${dateKey}`,
        evidence: { url, error } as unknown as Prisma.InputJsonValue,
      },
    });
  } catch {
    return null;
  }
}
