import type { Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  fetchHotcoinVerificationContext,
  verifyHotcoinProject,
  type HotcoinProjectIdentity,
  type HotcoinStatus,
  type HotcoinVerificationContext,
  type HotcoinVerificationResult,
} from "@/lib/hotcoin";
import { recalculateAllScores } from "@/lib/score-service";

type ProjectIdentityRow = Pick<Project, "id" | "name" | "ticker" | "contractAddress" | "chain" | "chains">;

export function hotcoinProjectIdentity(
  project: Pick<Project, "name" | "ticker" | "contractAddress" | "chain" | "chains">,
): HotcoinProjectIdentity {
  return {
    name: project.name,
    ticker: project.ticker,
    contractAddress: project.contractAddress,
    chain: project.chain,
    chains: project.chains,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withDbRetry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await operation();
    } catch (err) {
      lastError = err;
      const message = (err as Error).message ?? "";
      const transient = /timed out|can't reach|connection|ECONN|ETIMEDOUT|P1001|P2024/i.test(message);
      if (!transient || attempt === 2) throw err;
      await sleep(500 * (attempt + 1));
    }
  }
  throw lastError;
}

export async function applyHotcoinVerificationResult(
  project: Pick<Project, "id" | "name" | "ticker" | "contractAddress" | "chain">,
  result: HotcoinVerificationResult,
): Promise<void> {
  await withDbRetry(() =>
    prisma.project.update({
      where: { id: project.id },
      data: {
        hotcoinStatus: result.status,
        hotcoinTradingStatus: result.tradingStatus,
        hotcoinVerifiedAt: result.verifiedAt,
        hotcoinEvidence: result.evidence,
        hotcoinSymbolUsed: result.symbolUsed,
        hotcoinAnnouncementUrl: result.announcementUrl,
        hotcoinAnnouncementDate: result.announcementDate,
        hotcoinDelistingUrl: result.delistingUrl,
        hotcoinDelistingDate: result.delistingDate,
        hotcoinContractMatched: result.contractMatched,
        hotcoinNetworkMatched: result.networkMatched,
      },
    }),
  );

  if (result.status === "CURRENTLY_LISTED") {
    const pair =
      result.pair ??
      (project.ticker && project.ticker.trim() ? `${project.ticker.trim().toUpperCase()}/USDT` : null);
    const url = pair
      ? `https://www.hotcoin.com/en_US/trade/${pair.replace("/", "_").toLowerCase()}`
      : result.announcementUrl;
    await withDbRetry(() =>
      prisma.exchangeListing.upsert({
        where: {
          projectId_exchangeKey_type: {
            projectId: project.id,
            exchangeKey: "hotcoin",
            type: "CEX",
          },
        },
        create: {
          projectId: project.id,
          exchange: "Hotcoin",
          exchangeKey: "hotcoin",
          type: "CEX",
          pair,
          url,
          source: "hotcoin",
          sourceUrl: result.announcementUrl,
          announcementUrl: result.announcementUrl,
          isHotcoin: true,
          verifiedAt: result.verifiedAt,
        },
        update: {
          exchange: "Hotcoin",
          pair,
          url,
          source: "hotcoin",
          sourceUrl: result.announcementUrl,
          announcementUrl: result.announcementUrl,
          isHotcoin: true,
          verifiedAt: result.verifiedAt,
        },
      }),
    );
  } else {
    // Historical/delisted tokens must not remain in active exchange listings.
    await withDbRetry(() =>
      prisma.exchangeListing.deleteMany({
        where: { projectId: project.id, isHotcoin: true },
      }),
    );
  }
}

export async function verifyAndSyncHotcoinProject(
  project: ProjectIdentityRow,
  context: HotcoinVerificationContext,
): Promise<HotcoinVerificationResult> {
  const result = await verifyHotcoinProject(hotcoinProjectIdentity(project), context);
  await applyHotcoinVerificationResult(project, result);
  return result;
}

export interface HotcoinRecheckOptions {
  context?: HotcoinVerificationContext;
  projectIds?: string[];
  concurrency?: number;
  recalculate?: boolean;
}

export interface HotcoinRecheckSummary {
  checked: number;
  updated: number;
  recalculated: number;
  errors: string[];
  statusCounts: Record<HotcoinStatus, number>;
  results: { projectId: string; name: string; status: HotcoinStatus }[];
}

export async function recheckHotcoinVerifications(
  options: HotcoinRecheckOptions = {},
): Promise<HotcoinRecheckSummary> {
  const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 2));
  const context = options.context ?? (await fetchHotcoinVerificationContext());
  const projects = await withDbRetry(() =>
    prisma.project.findMany({
      where: options.projectIds?.length ? { id: { in: options.projectIds } } : undefined,
      select: {
        id: true,
        name: true,
        ticker: true,
        contractAddress: true,
        chain: true,
        chains: true,
      },
      orderBy: { slug: "asc" },
    }),
  );

  const errors: string[] = [];
  const results: { projectId: string; name: string; status: HotcoinStatus }[] = [];
  const statusCounts: Record<HotcoinStatus, number> = {
    NEVER_LISTED: 0,
    CURRENTLY_LISTED: 0,
    PREVIOUSLY_LISTED_DELISTED: 0,
    UNVERIFIED: 0,
  };

  let updated = 0;
  for (let i = 0; i < projects.length; i += concurrency) {
    const batch = projects.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (project) => {
        try {
          const result = await verifyAndSyncHotcoinProject(project, context);
          statusCounts[result.status] += 1;
          results.push({ projectId: project.id, name: project.name, status: result.status });
          updated += 1;
          for (const note of result.errors) {
            errors.push(`Hotcoin verification note for ${project.name}: ${note}`);
          }
        } catch (err) {
          errors.push(`Hotcoin verification failed for ${project.name}: ${(err as Error).message}`);
        }
      }),
    );
  }

  let recalculated = 0;
  if (options.recalculate !== false) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        recalculated = await recalculateAllScores();
        break;
      } catch (err) {
        if (attempt === 2) {
          errors.push(`Score recalculation failed: ${(err as Error).message}`);
          break;
        }
        await sleep(1000 * (attempt + 1));
      }
    }
  }

  return {
    checked: projects.length,
    updated,
    recalculated,
    errors,
    statusCounts,
    results,
  };
}
