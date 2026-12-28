import type { BackgroundJob, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { runHunterDiscovery, type HunterDiscoveryFilters } from "@/lib/hunter/discovery";
import { runHunterMonitoring } from "@/lib/hunter/monitoring";
import { getHunterSettings } from "@/lib/hunter/settings";
import { getSettings } from "@/lib/settings";

export type JobKind = "HUNTER_DISCOVERY" | "HUNTER_MONITOR" | "HOTCOIN_DISCOVER" | "HOTCOIN_REFRESH";

const RETRYABLE_KINDS = new Set<JobKind>(["HUNTER_DISCOVERY", "HUNTER_MONITOR", "HOTCOIN_DISCOVER", "HOTCOIN_REFRESH"]);

export async function enqueueJob(
  kind: JobKind,
  opts: { app?: string; payload?: Record<string, unknown>; scheduledFor?: Date } = {},
): Promise<BackgroundJob> {
  return prisma.backgroundJob.create({
    data: {
      kind,
      app: opts.app ?? (kind.startsWith("HUNTER") ? "HUNTER" : "HOTCOIN"),
      status: "QUEUED",
      payload: (opts.payload ?? undefined) as Prisma.InputJsonValue | undefined,
      scheduledFor: opts.scheduledFor ?? new Date(),
    },
  });
}

async function executeJob(job: BackgroundJob): Promise<Record<string, unknown>> {
  const payload = (job.payload ?? {}) as Record<string, unknown>;
  switch (job.kind) {
    case "HUNTER_DISCOVERY": {
      const result = await runHunterDiscovery({
        trigger: "SCHEDULED",
        triggeredBy: `job:${job.id}`,
        filters: payload.filters as HunterDiscoveryFilters | undefined,
        maxResearch: typeof payload.maxResearch === "number" ? payload.maxResearch : undefined,
        forceResearch: payload.forceResearch === true,
      });
      return result as unknown as Record<string, unknown>;
    }
    case "HUNTER_MONITOR": {
      const result = await runHunterMonitoring({
        trigger: "SCHEDULED",
        triggeredBy: `job:${job.id}`,
        limit: typeof payload.limit === "number" ? payload.limit : undefined,
      });
      return result as unknown as Record<string, unknown>;
    }
    case "HOTCOIN_DISCOVER":
    case "HOTCOIN_REFRESH": {
      const { runScan } = await import("@/lib/discovery");
      const result = await runScan({
        kind: job.kind === "HOTCOIN_DISCOVER" ? "discover" : "refresh",
        trigger: "SCHEDULED",
        triggeredBy: `job:${job.id}`,
      });
      return result as unknown as Record<string, unknown>;
    }
    default:
      throw new Error(`Unknown job kind: ${job.kind}`);
  }
}

export interface JobRunSummary {
  processed: number;
  completed: number;
  failed: number;
  jobs: { id: string; kind: string; status: string; error?: string }[];
}

export async function runDueJobs(limit = 5): Promise<JobRunSummary> {
  const now = new Date();
  const jobs = await prisma.backgroundJob.findMany({
    where: { status: "QUEUED", scheduledFor: { lte: now } },
    orderBy: { scheduledFor: "asc" },
    take: Math.max(1, limit),
  });
  const summary: JobRunSummary = { processed: 0, completed: 0, failed: 0, jobs: [] };
  for (const job of jobs) {
    summary.processed += 1;
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: { status: "RUNNING", startedAt: new Date(), attempts: { increment: 1 } },
    });
    try {
      const result = await executeJob(job);
      const failedResult = (result as { status?: string }).status === "FAILED";
      if (failedResult) throw new Error(String((result as { summary?: string }).summary ?? "Job reported failure"));
      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          result: result as Prisma.InputJsonValue,
          finishedAt: new Date(),
          error: null,
        },
      });
      summary.completed += 1;
      summary.jobs.push({ id: job.id, kind: job.kind, status: "COMPLETED" });
    } catch (err) {
      const message = (err as Error).message;
      const attempts = job.attempts + 1;
      if (RETRYABLE_KINDS.has(job.kind as JobKind) && attempts < 3) {
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: {
            status: "QUEUED",
            error: message,
            scheduledFor: new Date(Date.now() + attempts * 5 * 60_000),
            finishedAt: null,
          },
        });
      } else {
        await prisma.backgroundJob.update({
          where: { id: job.id },
          data: { status: "FAILED", error: message, finishedAt: new Date() },
        });
      }
      summary.failed += 1;
      summary.jobs.push({ id: job.id, kind: job.kind, status: "FAILED", error: message });
    }
  }
  return summary;
}

export async function maybeEnqueueScheduledJobs(): Promise<{ enqueued: JobKind[] }> {
  const enqueued: JobKind[] = [];
  const hunter = await getHunterSettings();
  const hotcoin = await getSettings();
  const now = Date.now();

  const lastCompleted = async (kind: JobKind): Promise<number | null> => {
    const row = await prisma.backgroundJob.findFirst({
      where: { kind, status: "COMPLETED" },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    });
    return row?.finishedAt ? row.finishedAt.getTime() : null;
  };
  const lastHunterRun = async (runKind: "DISCOVERY" | "MONITOR"): Promise<number | null> => {
    const run = await prisma.hunterDiscoveryRun.findFirst({
      where: { kind: runKind, status: { in: ["COMPLETED", "FAILED"] } },
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    });
    return run?.startedAt.getTime() ?? null;
  };
  const pending = async (kind: JobKind): Promise<boolean> => {
    const row = await prisma.backgroundJob.findFirst({
      where: { kind, status: { in: ["QUEUED", "RUNNING"] } },
      select: { id: true },
    });
    return Boolean(row);
  };

  if (hunter.discovery.autoDiscoveryEnabled) {
    const interval = Math.max(1, hunter.discovery.autoDiscoveryFrequencyHours) * 3_600_000;
    const last = Math.max((await lastCompleted("HUNTER_DISCOVERY")) ?? 0, (await lastHunterRun("DISCOVERY")) ?? 0) || null;
    if (!last || now - last >= interval) {
      if (!(await pending("HUNTER_DISCOVERY"))) {
        await enqueueJob("HUNTER_DISCOVERY");
        enqueued.push("HUNTER_DISCOVERY");
      }
    }
  }
  if (hunter.discovery.monitorEnabled) {
    const interval = Math.max(1, hunter.discovery.monitorFrequencyHours) * 3_600_000;
    const last = Math.max((await lastCompleted("HUNTER_MONITOR")) ?? 0, (await lastHunterRun("MONITOR")) ?? 0) || null;
    if (!last || now - last >= interval) {
      if (!(await pending("HUNTER_MONITOR"))) {
        await enqueueJob("HUNTER_MONITOR");
        enqueued.push("HUNTER_MONITOR");
      }
    }
  }
  // Hotcoin scheduling stays compatible with the existing frequency setting and scan runs.
  const hotcoinInterval = Math.max(1, hotcoin.scan.frequencyHours) * 3_600_000;
  const lastHotcoin = await lastCompleted("HOTCOIN_DISCOVER");
  const lastScan = await prisma.scanRun.findFirst({
    where: { status: "COMPLETED", kind: "DISCOVER" },
    orderBy: { finishedAt: "desc" },
    select: { finishedAt: true },
  });
  const lastHotcoinAt = Math.max(lastHotcoin ?? 0, lastScan?.finishedAt?.getTime() ?? 0);
  if (!lastHotcoinAt || now - lastHotcoinAt >= hotcoinInterval) {
    if (!(await pending("HOTCOIN_DISCOVER"))) {
      await enqueueJob("HOTCOIN_DISCOVER");
      enqueued.push("HOTCOIN_DISCOVER");
    }
  }
  const lastRefreshScan = await prisma.scanRun.findFirst({
    where: { status: "COMPLETED", kind: "REFRESH" },
    orderBy: { finishedAt: "desc" },
    select: { finishedAt: true },
  });
  const lastHotcoinRefresh = Math.max((await lastCompleted("HOTCOIN_REFRESH")) ?? 0, lastRefreshScan?.finishedAt?.getTime() ?? 0);
  if (!lastHotcoinRefresh || now - lastHotcoinRefresh >= hotcoinInterval) {
    if (!(await pending("HOTCOIN_REFRESH"))) {
      await enqueueJob("HOTCOIN_REFRESH");
      enqueued.push("HOTCOIN_REFRESH");
    }
  }
  return { enqueued };
}
