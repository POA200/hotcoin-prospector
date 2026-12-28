import type { Prisma, Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { slugify } from "@/lib/utils";
import type { Candidate } from "@/lib/providers";

function trimTrailingSlash(value: string | undefined): string | undefined {
  return value ? value.replace(/\/+$/, "") : undefined;
}

export async function uniqueProjectSlug(
  base: string,
  ticker?: string,
  chain?: string,
  contract?: string,
): Promise<string> {
  const cleanBase = slugify(base) || "project";
  const candidates = [cleanBase];
  if (ticker) candidates.push(slugify(`${base}-${ticker}`));
  if (ticker && chain) candidates.push(slugify(`${base}-${ticker}-${chain}`));
  if (contract) candidates.push(slugify(`${base}-${contract.slice(0, 8)}`));
  for (const slug of candidates) {
    if (!slug) continue;
    const existing = await prisma.project.findUnique({ where: { slug } });
    if (!existing) return slug;
  }
  return `${cleanBase}-${Date.now().toString(36)}`;
}

export async function findExistingProjectByCandidate(c: Candidate): Promise<Project | null> {
  if (c.chain && c.contractAddress) {
    const exact = await prisma.project.findUnique({
      where: { chain_contractAddress: { chain: c.chain, contractAddress: c.contractAddress } },
    });
    if (exact) return exact;
  }
  if (c.coingeckoId) {
    const byCg = await prisma.project.findFirst({ where: { coingeckoId: c.coingeckoId } });
    if (byCg) return byCg;
  }
  const base = slugify(c.name);
  if (base) {
    const bySlug = await prisma.project.findUnique({ where: { slug: base } });
    if (bySlug) {
      const conflict =
        bySlug.contractAddress &&
        c.contractAddress &&
        bySlug.contractAddress.toLowerCase() !== c.contractAddress.toLowerCase();
      const chainConflict =
        bySlug.chain && c.chain && bySlug.chain !== c.chain && Boolean(bySlug.contractAddress) && Boolean(c.contractAddress);
      if (!conflict && !chainConflict) return bySlug;
    }
  }
  if (c.ticker) {
    const byTicker = await prisma.project.findFirst({
      where: { ticker: { equals: c.ticker, mode: "insensitive" }, name: { equals: c.name, mode: "insensitive" } },
    });
    if (byTicker) return byTicker;
  }
  const githubUrl = trimTrailingSlash(c.githubUrl);
  if (githubUrl) {
    const byGithub = await prisma.project.findFirst({ where: { githubUrl: { equals: githubUrl, mode: "insensitive" } } });
    if (byGithub) return byGithub;
  }
  const website = trimTrailingSlash(c.website);
  if (website) {
    const byWebsite = await prisma.project.findFirst({ where: { website: { equals: website, mode: "insensitive" } } });
    if (byWebsite) return byWebsite;
  }
  return null;
}

export interface UpsertProjectResult {
  project: Project;
  created: boolean;
}

/**
 * Shared project identity resolution + persistence used by both applications.
 * It never touches application-specific classification or scoring fields.
 */
export async function resolveOrCreateProject(c: Candidate): Promise<UpsertProjectResult> {
  const existing = await findExistingProjectByCandidate(c);
  const now = new Date();
  const sourceNames = Array.from(
    new Set(
      [...(c.sources ?? []), ...((c.dataSources ?? []).map((d) => d.sourceName) ?? [])].filter(Boolean),
    ),
  );
  const previousSignals = (existing?.legitimacySignals ?? {}) as Record<string, unknown>;
  const prevOpportunity = (existing?.opportunitySignals ?? {}) as Record<string, unknown>;
  const prevSignalList = Array.isArray(prevOpportunity.signals) ? (prevOpportunity.signals as string[]) : [];
  const legitimacySignals: Record<string, unknown> = {
    ...previousSignals,
    sources: Array.from(
      new Set([
        ...(Array.isArray(previousSignals.sources) ? (previousSignals.sources as string[]) : []),
        ...(c.sources ?? []),
      ]),
    ),
    ...(c.audits !== undefined ? { audits: c.audits } : {}),
  };
  const opportunitySignals = {
    ...prevOpportunity,
    signals: Array.from(new Set([...prevSignalList, ...(c.signals ?? [])])),
  };

  if (existing) {
    const updateData: Prisma.ProjectUpdateInput = {
      lastVerifiedAt: now,
      legitimacySignals: legitimacySignals as unknown as Prisma.InputJsonValue,
      opportunitySignals: opportunitySignals as unknown as Prisma.InputJsonValue,
    };
    if (c.chains?.length) updateData.chains = Array.from(new Set([...(existing.chains ?? []), ...c.chains]));
    if (!existing.chain && c.chain) updateData.chain = c.chain;
    if (!existing.contractAddress && c.contractAddress) updateData.contractAddress = c.contractAddress;
    if (!existing.ticker && c.ticker) updateData.ticker = c.ticker;
    if (!existing.website && c.website) updateData.website = trimTrailingSlash(c.website);
    if (!existing.xAccount && c.xAccount) updateData.xAccount = c.xAccount;
    if (!existing.telegram && c.telegram) updateData.telegram = c.telegram;
    if (!existing.discord && c.discord) updateData.discord = c.discord;
    if (!existing.githubUrl && c.githubUrl) updateData.githubUrl = trimTrailingSlash(c.githubUrl);
    if (!existing.docsUrl && c.docsUrl) updateData.docsUrl = c.docsUrl;
    if (!existing.description && c.description) updateData.description = c.description;
    if (!existing.logoUrl && c.logoUrl) updateData.logoUrl = c.logoUrl;
    if (!existing.category && c.category) updateData.category = c.category;
    if (!existing.launchDate && c.launchDate) updateData.launchDate = c.launchDate;
    if (!existing.coingeckoId && c.coingeckoId) updateData.coingeckoId = c.coingeckoId;
    if (!existing.coingeckoUrl && c.coingeckoUrl) updateData.coingeckoUrl = c.coingeckoUrl;
    if (!existing.dexscreenerUrl && c.dexscreenerUrl) updateData.dexscreenerUrl = c.dexscreenerUrl;
    if (!existing.geckoterminalUrl && c.geckoterminalUrl) updateData.geckoterminalUrl = c.geckoterminalUrl;
    if (!existing.coinmarketcapId && c.coinmarketcapId) updateData.coinmarketcapId = c.coinmarketcapId;
    if (!existing.coinmarketcapUrl && c.coinmarketcapUrl) updateData.coinmarketcapUrl = c.coinmarketcapUrl;
    if (c.marketCap !== undefined) updateData.marketCap = c.marketCap;
    if (c.fdv !== undefined) updateData.fdv = c.fdv;
    if (c.volume24h !== undefined) updateData.volume24h = c.volume24h;
    if (c.liquidity !== undefined) updateData.liquidity = c.liquidity;
    if (c.price !== undefined) updateData.price = c.price;
    if (c.priceChange24h !== undefined) updateData.priceChange24h = c.priceChange24h;
    if (c.tvl !== undefined) updateData.tvl = c.tvl;
    if (c.tgeStatus) updateData.tgeStatus = c.tgeStatus;
    if (c.tokenStatus && existing.tokenStatus === "UNKNOWN") updateData.tokenStatus = c.tokenStatus;
    if (c.tradingPairs?.length) {
      updateData.tradingPairs = c.tradingPairs as unknown as Prisma.InputJsonValue;
    }
    if (c.fundingTotal !== undefined) updateData.fundingTotal = c.fundingTotal;
    if (c.fundingRounds !== undefined) updateData.fundingRounds = c.fundingRounds as Prisma.InputJsonValue;
    if (c.lastFundingAt) updateData.lastFundingAt = c.lastFundingAt;
    if (sourceNames.length && !existing.source) updateData.source = sourceNames.join(", ");
    if (c.dexCount !== undefined) updateData.dexCount = Math.max(existing.dexCount, c.dexCount);
    if (c.cexVerified && c.cexCount !== undefined) updateData.cexCount = c.cexCount;
    const project = await prisma.project.update({ where: { id: existing.id }, data: updateData });
    await persistDataSources(project.id, c, sourceNames, now);
    return { project, created: false };
  }

  const slug = await uniqueProjectSlug(c.name, c.ticker, c.chain, c.contractAddress);
  const createData: Prisma.ProjectCreateInput = {
    slug,
    name: c.name,
    ticker: c.ticker,
    contractAddress: c.contractAddress,
    chain: c.chain,
    chains: c.chains?.length ? c.chains : c.chain ? [c.chain] : [],
    category: c.category,
    website: trimTrailingSlash(c.website),
    xAccount: c.xAccount,
    telegram: c.telegram,
    discord: c.discord,
    githubUrl: trimTrailingSlash(c.githubUrl),
    docsUrl: c.docsUrl,
    description: c.description,
    logoUrl: c.logoUrl,
    launchDate: c.launchDate,
    tgeStatus: c.tgeStatus ?? "UNKNOWN",
    tokenStatus: c.tokenStatus ?? (c.ticker || c.contractAddress ? "TOKEN" : "UNKNOWN"),
    marketCap: c.marketCap,
    fdv: c.fdv,
    volume24h: c.volume24h,
    liquidity: c.liquidity,
    price: c.price,
    priceChange24h: c.priceChange24h,
    tvl: c.tvl,
    dexscreenerUrl: c.dexscreenerUrl,
    geckoterminalUrl: c.geckoterminalUrl,
    coingeckoId: c.coingeckoId,
    coingeckoUrl: c.coingeckoUrl,
    coinmarketcapId: c.coinmarketcapId,
    coinmarketcapUrl: c.coinmarketcapUrl,
    dexCount: c.dexCount ?? 0,
    cexCount: c.cexVerified ? c.cexCount ?? 0 : 0,
    fundingTotal: c.fundingTotal,
    fundingRounds: c.fundingRounds as Prisma.InputJsonValue | undefined,
    lastFundingAt: c.lastFundingAt,
    tradingPairs: c.tradingPairs ? (c.tradingPairs as unknown as Prisma.InputJsonValue) : undefined,
    riskFlags: c.riskFlags ?? [],
    source: sourceNames.join(", "),
    legitimacySignals: legitimacySignals as unknown as Prisma.InputJsonValue,
    opportunitySignals: opportunitySignals as unknown as Prisma.InputJsonValue,
    lastVerifiedAt: now,
    discoveredAt: now,
    hotcoinStatus: "UNVERIFIED",
    hotcoinTradingStatus: "UNKNOWN",
    activityStatus: "UNKNOWN",
  };
  try {
    const project = await prisma.project.create({ data: createData });
    await persistDataSources(project.id, c, sourceNames, now);
    return { project, created: true };
  } catch (err) {
    const message = (err as Error).message;
    if (/Unique constraint|P2002/.test(message)) {
      const fallback = await findExistingProjectByCandidate(c);
      if (fallback) return { project: fallback, created: false };
    }
    throw err;
  }
}

async function persistDataSources(projectId: string, c: Candidate, sourceNames: string[], now: Date): Promise<void> {
  if (!c.dataSources?.length) return;
  if (sourceNames.length > 0) {
    await prisma.dataSourceRecord
      .deleteMany({ where: { projectId, sourceName: { in: sourceNames } } })
      .catch(() => undefined);
  }
  await prisma.dataSourceRecord
    .createMany({
      data: c.dataSources.slice(0, 40).map((d) => ({
        projectId,
        field: d.field,
        value: (d.value ?? "").slice(0, 4000),
        sourceName: d.sourceName,
        sourceUrl: d.sourceUrl,
        verifiedAt: now,
      })),
    })
    .catch(() => undefined);
}
