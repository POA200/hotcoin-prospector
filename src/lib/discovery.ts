import type { BlacklistEntry, Prisma, Project } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchWithStatus } from "@/lib/http";
import { recordProviderResult } from "@/lib/integrations";
import { getSettings, type AppSettings } from "@/lib/settings";
import { recalculateProjectScore } from "@/lib/score-service";
import { analyzeProjectWithAi, getOpenRouterConfig } from "@/lib/ai";
import { isHotcoinExchange, normalizeExchangeKey, slugify } from "@/lib/utils";
import {
  buildCoinGeckoCandidates,
  buildDefiLlamaCandidates,
  buildDexScreenerCandidates,
  buildGeckoTerminalCandidates,
  fetchCoinGeckoDetail,
  mergeCandidateObjects,
  mergeCandidates,
  normalizeChain,
  type Candidate,
  type CandidateListing,
  type SourceFact,
} from "@/lib/providers";

export type ScanKind = "discover" | "refresh";

export interface ScanOptions {
  kind: ScanKind;
  trigger?: "MANUAL" | "CRON" | "SCHEDULED" | "CLI" | string;
  triggeredBy?: string;
}

export interface ScanStats {
  discovered: number;
  updated: number;
  evaluated: number;
  skipped: number;
  alertsCreated: number;
  notificationsCreated: number;
  errors: string[];
  integrations: Record<string, string>;
  durationMs: number;
}

export interface ScanResult {
  runId: string;
  kind: ScanKind;
  status: "COMPLETED" | "FAILED";
  summary: string;
  stats: ScanStats;
}

interface HotcoinSymbols {
  ok: boolean;
  bases: Map<string, string[]>;
  total: number;
  error?: string;
}

const HOTCOIN_SYMBOLS_URL = "https://api.hotcoinfin.com/v1/common/symbols";

export async function fetchHotcoinSymbols(): Promise<HotcoinSymbols> {
  const res = await fetchWithStatus<{
    code?: number;
    data?: { baseCurrency?: string; quoteCurrency?: string; symbol?: string; state?: string }[];
  }>(HOTCOIN_SYMBOLS_URL, {
    headers: { Accept: "application/json" },
    timeoutMs: 12_000,
    ttlMs: 10 * 60_000,
  });
  await recordProviderResult("hotcoin", {
    ok: res.ok,
    status: res.status,
    error: res.error,
    latencyMs: res.latencyMs,
  });
  if (!res.ok || !res.data || !Array.isArray(res.data.data)) {
    return { ok: false, bases: new Map(), total: 0, error: res.error ?? "Unexpected Hotcoin API response" };
  }
  const bases = new Map<string, string[]>();
  let total = 0;
  for (const row of res.data.data) {
    if (!row.baseCurrency || !row.symbol) continue;
    if (row.state && row.state !== "enable") continue;
    total += 1;
    const base = row.baseCurrency.toLowerCase();
    const list = bases.get(base) ?? [];
    list.push(row.symbol);
    bases.set(base, list);
  }
  return { ok: true, bases, total };
}

function hotcoinMatch(
  ticker: string | null | undefined,
  symbols: HotcoinSymbols,
): { status: "LISTED" | "NOT_LISTED" | "UNKNOWN"; symbolUsed?: string; evidence?: string } {
  if (!symbols.ok) return { status: "UNKNOWN" };
  const t = (ticker ?? "").trim().toLowerCase();
  if (!t) return { status: "UNKNOWN", evidence: "No ticker available to match against Hotcoin symbols." };
  const matches = symbols.bases.get(t);
  if (matches && matches.length > 0) {
    return {
      status: "LISTED",
      symbolUsed: matches[0],
      evidence: `Ticker "${t.toUpperCase()}" matches active Hotcoin base currency "${t}" (${matches.join(", ")}). Source: ${HOTCOIN_SYMBOLS_URL}`,
    };
  }
  return {
    status: "NOT_LISTED",
    evidence: `Ticker "${t.toUpperCase()}" was not found among ${symbols.bases.size} active Hotcoin base currencies (${symbols.total} symbols checked). Source: ${HOTCOIN_SYMBOLS_URL}`,
  };
}

function normalizeBaseName(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isCandidateBlacklisted(c: Candidate, entries: BlacklistEntry[]): boolean {
  const name = normalizeBaseName(c.name);
  const ticker = (c.ticker ?? "").toLowerCase();
  const contract = (c.contractAddress ?? "").toLowerCase();
  return entries.some((e) => {
    if (e.contractAddress && contract && e.contractAddress.toLowerCase() === contract) {
      if (!e.chain || !c.chain || e.chain === c.chain) return true;
    }
    if (e.name) {
      const bn = normalizeBaseName(e.name);
      if (bn && (name === bn || name.includes(bn))) return true;
    }
    if (e.ticker && ticker && e.ticker.toLowerCase() === ticker) {
      if (!e.name) return true;
      const bn = normalizeBaseName(e.name);
      if (bn && (name.includes(bn) || bn.includes(name))) return true;
    }
    return false;
  });
}

function computeRiskFlags(c: Candidate): string[] {
  const flags: string[] = [];
  if (!c.website && !c.xAccount) flags.push("No official website or X account discovered");
  const text = `${c.name} ${c.description ?? ""} ${c.website ?? ""}`;
  if (
    /claim\s+(your\s+)?(token|airdrop|reward)|free\s+airdrop|guaranteed\s+(profit|returns)|send\s+.{0,20}\s+to\s+receive/i.test(
      text,
    )
  ) {
    flags.push("Promotional or airdrop-claim style profile text");
  }
  if (c.liquidity !== undefined && c.liquidity > 0 && c.liquidity < 10_000) {
    flags.push("Very low DEX liquidity");
  }
  if (c.volume24h !== undefined && c.volume24h > 0 && c.volume24h < 5_000) {
    flags.push("Very low 24h trading volume");
  }
  return flags;
}

function passesScanFilters(c: Candidate, settings: AppSettings): boolean {
  const { scan } = settings;
  if (c.liquidity !== undefined && c.liquidity < scan.minLiquidityUsd) return false;
  if (c.volume24h !== undefined && c.volume24h < scan.minVolumeUsd) return false;
  if (c.marketCap !== undefined) {
    if (c.marketCap < scan.minMarketCapUsd || c.marketCap > scan.maxMarketCapUsd) return false;
  }
  if (c.launchDate) {
    const ageDays = (Date.now() - c.launchDate.getTime()) / 86_400_000;
    if (ageDays < scan.minTokenAgeDays || ageDays > scan.maxTokenAgeDays) return false;
  }
  if (scan.chains.length > 0) {
    const chains = c.chains.length ? c.chains : c.chain ? [c.chain] : [];
    if (chains.length > 0 && !chains.some((ch) => scan.chains.includes(ch))) return false;
  }
  return true;
}

function candidateRank(c: Candidate): number {
  return (
    Math.log10(1 + (c.liquidity ?? c.tvl ?? 0)) * 2 +
    Math.log10(1 + (c.volume24h ?? 0)) * 2 +
    Math.log10(1 + (c.marketCap ?? 0)) * 0.8 +
    (c.website ? 1.2 : 0) +
    (c.xAccount ? 1.0 : 0) +
    (c.cexVerified ? 0.8 : 0)
  );
}

async function enrichCandidateFromWebsite(c: Candidate, limitTracker: { count: number }): Promise<void> {
  if (!c.website || c.xAccount || limitTracker.count >= 3) return;
  if (!/^https?:\/\//i.test(c.website)) return;
  limitTracker.count += 1;
  const res = await fetchWithStatus<string>(c.website, {
    timeoutMs: 8_000,
    ttlMs: 60 * 60_000,
    accept: "text/html,application/xhtml+xml",
    retries: 0,
  });
  if (!res.ok || typeof res.data !== "string") return;
  const html = res.data.slice(0, 400_000);
  const dataSources: SourceFact[] = [];
  if (!c.xAccount) {
    const match = html.match(/https?:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{2,30})/);
    const handle = match?.[1];
    if (handle && !["intent", "share", "home", "search", "explore", "i", "hashtag"].includes(handle.toLowerCase())) {
      c.xAccount = handle;
      dataSources.push({ field: "xAccount", value: handle, sourceName: "Website", sourceUrl: c.website });
    }
  }
  if (!c.telegram) {
    const match = html.match(/https?:\/\/t\.me\/([A-Za-z0-9_+]{4,64})/);
    if (match?.[1] && !match[1].toLowerCase().startsWith("share")) {
      c.telegram = match[1].startsWith("+") ? `https://t.me/${match[1]}` : match[1];
      dataSources.push({ field: "telegram", value: c.telegram, sourceName: "Website", sourceUrl: c.website });
    }
  }
  if (dataSources.length > 0) {
    c.dataSources = [...c.dataSources, ...dataSources];
    c.sources = Array.from(new Set([...c.sources, "Website"]));
  }
}

async function ensureAlert(input: {
  projectId: string;
  type: string;
  title: string;
  description?: string;
  whyOpportunity: string;
  sourceUrl?: string;
  publishedAt?: Date;
  importance: "HIGH" | "MEDIUM" | "LOW";
  dedupeKey: string;
  stats: ScanStats;
}): Promise<boolean> {
  const existing = await prisma.opportunityAlert.findUnique({ where: { dedupeKey: input.dedupeKey } });
  if (existing) return false;
  try {
    await prisma.opportunityAlert.create({
      data: {
        projectId: input.projectId,
        type: input.type,
        title: input.title,
        description: input.description,
        whyOpportunity: input.whyOpportunity,
        sourceUrl: input.sourceUrl,
        publishedAt: input.publishedAt ?? new Date(),
        importance: input.importance,
        dedupeKey: input.dedupeKey,
      },
    });
    input.stats.alertsCreated += 1;
    if (input.importance === "HIGH") {
      await notifyOnce({
        projectId: input.projectId,
        type: "OPPORTUNITY_ALERT",
        importance: "HIGH",
        title: input.title,
        body: input.whyOpportunity,
        link: `/projects/${input.projectId}?tab=activity`,
        dedupeTitle: input.title,
        stats: input.stats,
      });
    }
    return true;
  } catch {
    return false;
  }
}

async function notifyOnce(input: {
  projectId?: string;
  type: string;
  importance: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  body?: string;
  link?: string;
  dedupeTitle?: string;
  stats: ScanStats;
}): Promise<boolean> {
  const existing = await prisma.notification.findFirst({
    where: {
      ...(input.projectId ? { projectId: input.projectId } : {}),
      type: input.type,
      title: input.dedupeTitle ?? input.title,
    },
  });
  if (existing) return false;
  await prisma.notification.create({
    data: {
      projectId: input.projectId,
      type: input.type,
      importance: input.importance,
      title: input.title,
      body: input.body,
      link: input.link,
    },
  });
  input.stats.notificationsCreated += 1;
  return true;
}

function dayKey(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function monthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

async function maybeRecordSnapshot(
  projectId: string,
  data: {
    price?: number;
    marketCap?: number;
    fdv?: number;
    volume24h?: number;
    liquidity?: number;
    priceChange24h?: number;
    source?: string;
  },
) {
  if (
    data.price === undefined &&
    data.marketCap === undefined &&
    data.volume24h === undefined &&
    data.liquidity === undefined
  ) {
    return;
  }
  const latest = await prisma.tokenMetricSnapshot.findFirst({
    where: { projectId },
    orderBy: { capturedAt: "desc" },
  });
  if (latest && Date.now() - latest.capturedAt.getTime() < 6 * 60 * 60_000) return;
  await prisma.tokenMetricSnapshot.create({
    data: {
      projectId,
      price: data.price,
      marketCap: data.marketCap,
      fdv: data.fdv,
      volume24h: data.volume24h,
      liquidity: data.liquidity,
      priceChange24h: data.priceChange24h,
      source: data.source,
    },
  });
}

function listingKey(l: { type: string; exchangeKey: string }): string {
  return `${l.type}:${l.exchangeKey}`;
}

async function syncListings(
  projectId: string,
  candidateListings: CandidateListing[],
  beforeKeys: Set<string>,
  isNewProject: boolean,
  stats: ScanStats,
  projectName: string,
): Promise<{ cexCount: number; dexCount: number; newCexAlerts: { exchange: string; url?: string; pair?: string }[] }> {
  const sourcesToReplace = Array.from(new Set(candidateListings.map((l) => l.source)));
  if (sourcesToReplace.length > 0) {
    await prisma.exchangeListing.deleteMany({
      where: { projectId, source: { in: sourcesToReplace } },
    });
  }
  const newCexAlerts: { exchange: string; url?: string; pair?: string }[] = [];
  for (const l of candidateListings) {
    const isHotcoin = isHotcoinExchange(l.exchange) || l.exchangeKey === "hotcoin";
    try {
      await prisma.exchangeListing.upsert({
        where: {
          projectId_exchangeKey_type: {
            projectId,
            exchangeKey: l.exchangeKey,
            type: l.type,
          },
        },
        create: {
          projectId,
          exchange: l.exchange,
          exchangeKey: l.exchangeKey,
          type: l.type,
          pair: l.pair,
          url: l.url,
          volume24hUsd: l.volume24h,
          source: l.source,
          isHotcoin,
        },
        update: {
          exchange: l.exchange,
          pair: l.pair,
          url: l.url,
          volume24hUsd: l.volume24h,
          source: l.source,
          isHotcoin,
          verifiedAt: new Date(),
        },
      });
    } catch {
      // duplicate key races are non-fatal
    }
    if (
      !isNewProject &&
      l.type === "CEX" &&
      !isHotcoin &&
      beforeKeys.size > 0 &&
      !beforeKeys.has(listingKey(l))
    ) {
      newCexAlerts.push({ exchange: l.exchange, url: l.url, pair: l.pair });
    }
  }
  const all = await prisma.exchangeListing.findMany({ where: { projectId } });
  const cexKeys = new Set(all.filter((l) => l.type === "CEX").map((l) => l.exchangeKey));
  const dexKeys = new Set(all.filter((l) => l.type === "DEX").map((l) => l.exchangeKey));
  for (const alert of newCexAlerts) {
    const key = normalizeExchangeKey(alert.exchange);
    await ensureAlert({
      projectId,
      type: "NEW_CEX_LISTING",
      title: `${projectName} listed on ${alert.exchange}`,
      description: alert.pair
        ? `Observed market: ${alert.pair}. Verified from CoinGecko ticker data during a listing refresh.`
        : "Verified from CoinGecko ticker data during a listing refresh.",
      whyOpportunity:
        "The project already has CEX presence and has newly appeared on another exchange in our monitoring. Do not assume they are actively seeking another listing — treat it as a prompt to check expansion plans.",
      sourceUrl: alert.url,
      importance: "MEDIUM",
      dedupeKey: `${projectId}:NEW_CEX:${key}`,
      stats,
    });
  }
  return { cexCount: cexKeys.size, dexCount: dexKeys.size, newCexAlerts };
}

async function applyHotcoinVerification(
  project: { id: string; ticker: string | null; name: string },
  hotcoin: HotcoinSymbols,
): Promise<{ status: string; evidence: string | null } | null> {
  if (!hotcoin.ok) return null;
  const hasHotcoinListing = await prisma.exchangeListing.findFirst({
    where: { projectId: project.id, isHotcoin: true },
  });
  const match = hotcoinMatch(project.ticker, hotcoin);
  if (match.status === "UNKNOWN") return null;
  if (match.status === "LISTED") {
    await prisma.project.update({
      where: { id: project.id },
      data: {
        hotcoinStatus: "LISTED",
        hotcoinVerifiedAt: new Date(),
        hotcoinEvidence: match.evidence,
        hotcoinSymbolUsed: match.symbolUsed,
      },
    });
    await prisma.exchangeListing.upsert({
      where: { projectId_exchangeKey_type: { projectId: project.id, exchangeKey: "hotcoin", type: "CEX" } },
      create: {
        projectId: project.id,
        exchange: "Hotcoin",
        exchangeKey: "hotcoin",
        type: "CEX",
        pair: `${project.ticker}/USDT`,
        url: `https://www.hotcoin.com/en_US/trade/${(project.ticker ?? "").toLowerCase()}_usdt`,
        source: "hotcoin",
        isHotcoin: true,
      },
      update: { isHotcoin: true, verifiedAt: new Date() },
    });
    return { status: "LISTED", evidence: match.evidence ?? null };
  }
  if (hasHotcoinListing) {
    return { status: "LISTED", evidence: "Hotcoin market listing found via CoinGecko ticker data." };
  }
  await prisma.project.update({
    where: { id: project.id },
    data: {
      hotcoinStatus: "NOT_LISTED",
      hotcoinVerifiedAt: new Date(),
      hotcoinEvidence: match.evidence,
      hotcoinSymbolUsed: null,
    },
  });
  return { status: "NOT_LISTED", evidence: match.evidence ?? null };
}

async function uniqueSlug(base: string, ticker: string | undefined, chain: string | undefined, contract: string | undefined): Promise<string> {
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

async function findExistingProject(c: Candidate): Promise<Project | null> {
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
      const chainConflict = bySlug.chain && c.chain && bySlug.chain !== c.chain && Boolean(bySlug.contractAddress) && Boolean(c.contractAddress);
      if (!conflict && !chainConflict) return bySlug;
    }
  }
  if (c.ticker) {
    const byTicker = await prisma.project.findFirst({
      where: { ticker: { equals: c.ticker, mode: "insensitive" }, name: { equals: c.name, mode: "insensitive" } },
    });
    if (byTicker) return byTicker;
  }
  return null;
}

interface UpsertOutcome {
  projectId: string;
  created: boolean;
  qualifiedBefore: boolean;
}

async function upsertCandidate(
  c: Candidate,
  settings: AppSettings,
  hotcoin: HotcoinSymbols,
  stats: ScanStats,
): Promise<UpsertOutcome | null> {
  const existing = await findExistingProject(c);
  const now = new Date();
  const isNew = !existing;
  const riskFlags = computeRiskFlags(c);
  const existingSignals = (existing?.legitimacySignals ?? {}) as Record<string, unknown>;
  const prevOpportunity = (existing?.opportunitySignals ?? {}) as Record<string, unknown>;
  const prevSignals = Array.isArray(prevOpportunity.signals) ? (prevOpportunity.signals as string[]) : [];
  const mergedSignals = Array.from(new Set([...prevSignals, ...c.signals]));
  const legitimacySignals: Record<string, unknown> = {
    ...existingSignals,
    cexVerified: Boolean(existingSignals.cexVerified || c.cexVerified),
    ...(c.audits !== undefined ? { audits: c.audits } : {}),
    sources: Array.from(new Set([...(Array.isArray(existingSignals.sources) ? (existingSignals.sources as string[]) : []), ...c.sources])),
  };
  const opportunitySignals = { ...prevOpportunity, signals: mergedSignals };

  let project: Project;
  if (existing) {
    const updateData: Prisma.ProjectUpdateInput = {
      chains: Array.from(new Set([...(existing.chains ?? []), ...c.chains])),
      lastVerifiedAt: now,
      riskFlags,
      legitimacySignals: legitimacySignals as unknown as Prisma.InputJsonValue,
      opportunitySignals: opportunitySignals as unknown as Prisma.InputJsonValue,
      source: existing.source ?? c.sources.join(", "),
    };
    if (!existing.chain && c.chain) updateData.chain = c.chain;
    if (!existing.contractAddress && c.contractAddress) updateData.contractAddress = c.contractAddress;
    if (!existing.ticker && c.ticker) updateData.ticker = c.ticker;
    if (!existing.website && c.website) updateData.website = c.website;
    if (!existing.xAccount && c.xAccount) updateData.xAccount = c.xAccount;
    if (!existing.telegram && c.telegram) updateData.telegram = c.telegram;
    if (!existing.discord && c.discord) updateData.discord = c.discord;
    if (!existing.githubUrl && c.githubUrl) updateData.githubUrl = c.githubUrl;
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
    if (c.tradingPairs && c.tradingPairs.length > 0) {
      updateData.tradingPairs = c.tradingPairs as unknown as Prisma.InputJsonValue;
    }
    if (c.fundingTotal !== undefined) updateData.fundingTotal = c.fundingTotal;
    if (c.fundingRounds !== undefined) updateData.fundingRounds = c.fundingRounds as Prisma.InputJsonValue;
    if (c.lastFundingAt) updateData.lastFundingAt = c.lastFundingAt;
    const activityScore = computeActivityScore({ ...existing, ...updateData } as Project);
    updateData.activityScore = activityScore;
    updateData.activityStatus = activityScore >= 40 ? "ACTIVE" : activityScore > 0 ? "LOW_ACTIVITY" : "UNKNOWN";
    project = await prisma.project.update({ where: { id: existing.id }, data: updateData });
  } else {
    const slug = await uniqueSlug(c.name, c.ticker, c.chain, c.contractAddress);
    const createData: Prisma.ProjectCreateInput = {
      slug,
      name: c.name,
      ticker: c.ticker,
      contractAddress: c.contractAddress,
      chain: c.chain,
      chains: c.chains.length ? c.chains : c.chain ? [c.chain] : [],
      category: c.category,
      website: c.website,
      xAccount: c.xAccount,
      telegram: c.telegram,
      discord: c.discord,
      githubUrl: c.githubUrl,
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
      fundingTotal: c.fundingTotal,
      fundingRounds: c.fundingRounds as Prisma.InputJsonValue | undefined,
      lastFundingAt: c.lastFundingAt,
      tradingPairs: c.tradingPairs ? (c.tradingPairs as unknown as Prisma.InputJsonValue) : undefined,
      riskFlags,
      source: c.sources.join(", "),
      legitimacySignals: legitimacySignals as unknown as Prisma.InputJsonValue,
      opportunitySignals: opportunitySignals as unknown as Prisma.InputJsonValue,
      lastVerifiedAt: now,
      discoveredAt: now,
      hotcoinStatus: "UNKNOWN",
      activityStatus: "UNKNOWN",
    };
    project = await prisma.project.create({ data: createData });
    project = await prisma.project.update({
      where: { id: project.id },
      data: {
        activityScore: computeActivityScore(project),
        activityStatus: computeActivityScore(project) >= 40 ? "ACTIVE" : computeActivityScore(project) > 0 ? "LOW_ACTIVITY" : "UNKNOWN",
      },
    });
  }

  // Sync data source records
  if (c.dataSources.length > 0) {
    await prisma.dataSourceRecord.deleteMany({
      where: { projectId: project.id, sourceName: { in: c.sources } },
    });
    await prisma.dataSourceRecord.createMany({
      data: c.dataSources.map((d) => ({
        projectId: project.id,
        field: d.field,
        value: (d.value ?? "").slice(0, 4000),
        sourceName: d.sourceName,
        sourceUrl: d.sourceUrl,
        verifiedAt: now,
      })),
    });
  }

  const beforeListings = await prisma.exchangeListing.findMany({ where: { projectId: project.id } });
  const beforeKeys = new Set(beforeListings.map((l) => listingKey(l)));
  const counts = await syncListings(project.id, c.listings ?? [], beforeKeys, isNew, stats, c.name);

  if (c.cexVerified) {
    await prisma.project.update({
      where: { id: project.id },
      data: {
        cexCount: counts.cexCount,
        dexCount: counts.dexCount,
      },
    });
  } else {
    await prisma.project.update({
      where: { id: project.id },
      data: {
        cexCount: Math.max(project.cexCount, counts.cexCount),
        dexCount: Math.max(project.dexCount, counts.dexCount),
      },
    });
  }

  const hc = await applyHotcoinVerification(
    { id: project.id, ticker: c.ticker ?? project.ticker, name: project.name },
    hotcoin,
  );
  void hc;

  await maybeRecordSnapshot(project.id, {
    price: c.price,
    marketCap: c.marketCap,
    fdv: c.fdv,
    volume24h: c.volume24h,
    liquidity: c.liquidity,
    priceChange24h: c.priceChange24h,
    source: c.sources[0],
  });

  // Signals and opportunity alerts
  if (isNew) {
    await ensureAlert({
      projectId: project.id,
      type: "NEW_PROJECT",
      title: `New project discovered: ${project.name}`,
      description: `Sources: ${c.sources.join(", ")}. Ticker: ${c.ticker ?? "—"}, chain: ${c.chain ?? "—"}.`,
      whyOpportunity:
        "Newly discovered project with token data — research the team, verify exchange listings and check whether a decision-maker is reachable.",
      sourceUrl: c.website ?? c.dexscreenerUrl ?? c.coingeckoUrl,
      importance: "MEDIUM",
      dedupeKey: `${project.id}:NEW_PROJECT`,
      stats,
    });
  }
  if (c.signals.includes("coingecko_trending")) {
    await ensureAlert({
      projectId: project.id,
      type: "TRENDING",
      title: `${project.name} is trending on CoinGecko`,
      description: "Appeared in CoinGecko's trending search results.",
      whyOpportunity:
        "Heightened retail attention can create a reason to expand exchange availability, though it is not proof the project is seeking a listing.",
      sourceUrl: `https://www.coingecko.com/en/coins/${c.coingeckoId ?? ""}`,
      importance: "MEDIUM",
      dedupeKey: `${project.id}:TRENDING:${monthKey()}`,
      stats,
    });
  }
  if (c.signals.includes("geckoterminal_trending_pool")) {
    await ensureAlert({
      projectId: project.id,
      type: "DEX_ACTIVITY",
      title: `${project.name} appeared in GeckoTerminal trending pools`,
      description: "Its DEX pool is among the trending pools on GeckoTerminal.",
      whyOpportunity:
        "Growing DEX trading activity may signal rising market interest and a case for centralised exchange listings.",
      sourceUrl: project.geckoterminalUrl ?? undefined,
      importance: "MEDIUM",
      dedupeKey: `${project.id}:GECKO_TRENDING:${dayKey()}`,
      stats,
    });
  }
  if (c.signals.includes("dexscreener_profile")) {
    await ensureAlert({
      projectId: project.id,
      type: "TOKEN_PROFILE",
      title: `${project.name} has an active DexScreener token profile`,
      description: "The project (or its community) published an official DexScreener token profile.",
      whyOpportunity:
        "An actively maintained token profile with social links makes it easier to verify the project and identify outreach channels.",
      sourceUrl: project.dexscreenerUrl ?? undefined,
      importance: "LOW",
      dedupeKey: `${project.id}:DEXSCREENER_PROFILE`,
      stats,
    });
  }
  const recentPool = (c.tradingPairs ?? []).find((p) => {
    if (!p.createdAt) return false;
    const created = new Date(p.createdAt).getTime();
    return Date.now() - created < 30 * 86_400_000 && (p.volume24hUsd ?? 0) >= 50_000;
  });
  if (recentPool) {
    await ensureAlert({
      projectId: project.id,
      type: "NEW_DEX_POOL",
      title: `Recent active DEX pool for ${project.name}`,
      description: `Pool ${recentPool.pair} on ${recentPool.dexId} created ${recentPool.createdAt?.slice(0, 10)}.`,
      whyOpportunity:
        "A recently created DEX pool with meaningful volume indicates fresh liquidity and trading interest — a potential timing signal for CEX outreach.",
      sourceUrl: recentPool.url,
      importance: "MEDIUM",
      dedupeKey: `${project.id}:NEW_POOL:${monthKey()}`,
      stats,
    });
  }
  if ((c.launchDate && Date.now() - c.launchDate.getTime() < 45 * 86_400_000) || project.tgeStatus === "UPCOMING") {
    await ensureAlert({
      projectId: project.id,
      type: "RECENT_LAUNCH",
      title: `Recent token launch: ${project.name}`,
      description: c.launchDate ? `CoinGecko lists the token genesis date as ${c.launchDate.toISOString().slice(0, 10)}.` : "Upcoming token generation event.",
      whyOpportunity:
        "A newly launched token may need additional exchange listings for price discovery, liquidity and credibility.",
      sourceUrl: project.coingeckoUrl ?? undefined,
      importance: "MEDIUM",
      dedupeKey: `${project.id}:RECENT_LAUNCH:${monthKey()}`,
      stats,
    });
  }
  if (c.marketCap && c.marketCap > 0 && c.volume24h && c.volume24h >= 50_000 && c.volume24h / c.marketCap >= 0.25) {
    const ratio = c.volume24h / c.marketCap;
    await ensureAlert({
      projectId: project.id,
      type: "TRADING_ACTIVITY",
      title: `${project.name} trading volume spike`,
      description: `24h volume is ${(ratio * 100).toFixed(0)}% of market cap ($${Math.round(c.volume24h).toLocaleString("en-US")}).`,
      whyOpportunity:
        "Elevated trading activity can indicate growing community interest and a stronger commercial case for a new exchange listing.",
      sourceUrl: project.dexscreenerUrl ?? undefined,
      importance: ratio >= 0.5 ? "HIGH" : "MEDIUM",
      dedupeKey: `${project.id}:VOLUME:${dayKey()}`,
      stats,
    });
  }

  const { project: scored } = (await recalculateProjectScore(project.id)) ?? { project: null };
  const qualifiedBefore = existing?.qualified ?? false;
  if (scored && !qualifiedBefore && scored.qualified) {
    await notifyOnce({
      projectId: project.id,
      type: "QUALIFIED",
      importance: scored.classification === "HIGH_PRIORITY" ? "HIGH" : "MEDIUM",
      title: `${scored.name} became a qualified prospect`,
      body: `Lead score ${scored.leadScore}/100 (${scored.prospectGrade}). ${scored.classificationReason ?? ""}`,
      link: `/projects/${scored.id}`,
      dedupeTitle: `${scored.name} became a qualified prospect`,
      stats,
    });
  }
  if (scored?.classification === "HIGH_PRIORITY") {
    await notifyOnce({
      projectId: project.id,
      type: "HIGH_PRIORITY",
      importance: "HIGH",
      title: `High-priority prospect: ${scored.name}`,
      body: `Lead score ${scored.leadScore}/100. ${scored.classificationReason ?? ""}`,
      link: `/projects/${scored.id}`,
      dedupeTitle: `High-priority prospect: ${scored.name}`,
      stats,
    });
  }

  return { projectId: project.id, created: isNew, qualifiedBefore };
}

function computeActivityScore(project: Partial<Project>): number {
  let score = 0;
  if ((project.volume24h ?? 0) >= 250_000) score += 35;
  else if ((project.volume24h ?? 0) >= 50_000) score += 25;
  else if ((project.volume24h ?? 0) >= 10_000) score += 15;
  else if ((project.volume24h ?? 0) > 0) score += 5;
  if ((project.liquidity ?? 0) >= 100_000) score += 20;
  else if ((project.liquidity ?? 0) >= 25_000) score += 12;
  else if ((project.liquidity ?? 0) > 0) score += 4;
  if ((project.tvl ?? 0) >= 1_000_000) score += 20;
  else if ((project.tvl ?? 0) >= 100_000) score += 10;
  if (project.xAccount) score += 10;
  if (project.telegram || project.discord) score += 5;
  if (project.githubUrl) score += 5;
  if (project.website) score += 5;
  return Math.min(100, score);
}

async function runDiscovery(settings: AppSettings, stats: ScanStats) {
  const discoveryLimit = Math.max(1, settings.scan.discoveryLimit);
  const emptyResult = { candidates: [] as Candidate[], errors: [] as string[], integrationOk: true };

  const [dexRes, geckoRes, cgRes, llamaRes, hotcoin] = await Promise.all([
    settings.scan.enableDexScreener
      ? buildDexScreenerCandidates(discoveryLimit)
      : Promise.resolve({ ...emptyResult, integrationOk: false }),
    settings.scan.enableGeckoTerminal
      ? buildGeckoTerminalCandidates(discoveryLimit)
      : Promise.resolve({ ...emptyResult, integrationOk: false }),
    settings.scan.enableCoinGecko
      ? buildCoinGeckoCandidates(15, 8)
      : Promise.resolve({ ...emptyResult, integrationOk: false, detailFetches: 0 }),
    settings.scan.enableDefiLlama
      ? buildDefiLlamaCandidates(8)
      : Promise.resolve({ ...emptyResult, integrationOk: false }),
    fetchHotcoinSymbols(),
  ]);

  stats.integrations.dexscreener = settings.scan.enableDexScreener ? (dexRes.integrationOk ? "CONNECTED" : "ERROR") : "DISABLED";
  stats.integrations.geckoterminal = settings.scan.enableGeckoTerminal ? (geckoRes.integrationOk ? "CONNECTED" : "ERROR") : "DISABLED";
  stats.integrations.coingecko = settings.scan.enableCoinGecko ? (cgRes.integrationOk ? "CONNECTED" : "ERROR") : "DISABLED";
  stats.integrations.defillama = settings.scan.enableDefiLlama ? (llamaRes.integrationOk ? "CONNECTED" : "ERROR") : "DISABLED";
  stats.integrations.hotcoin = hotcoin.ok ? "CONNECTED" : "ERROR";
  if (!hotcoin.ok) {
    stats.errors.push(`Hotcoin symbols API unavailable: ${hotcoin.error ?? "unknown error"} — Hotcoin status left unverified.`);
  }

  for (const res of [dexRes, geckoRes, cgRes, llamaRes]) {
    for (const e of res.errors ?? []) stats.errors.push(e);
  }

  let merged = mergeCandidates([
    ...(dexRes.candidates ?? []),
    ...(geckoRes.candidates ?? []),
    ...(cgRes.candidates ?? []),
    ...(llamaRes.candidates ?? []),
  ]);

  // Enrich remaining candidates that carry a CoinGecko id (e.g. from DefiLlama) with ticker/listing detail.
  let extraDetail = 0;
  merged = await Promise.all(
    merged.map(async (cand) => {
      if (!cand.coingeckoId || cand.cexVerified || extraDetail >= 2) return cand;
      extraDetail += 1;
      const detail = await fetchCoinGeckoDetail(cand.coingeckoId);
      if (detail.error) {
        stats.errors.push(`CoinGecko detail (${cand.coingeckoId}): ${detail.error}`);
        return cand;
      }
      if (!detail.partial) return cand;
      return mergeCandidateObjects(cand, {
        ...detail.partial,
        name: cand.name,
        ticker: cand.ticker ?? detail.partial.ticker,
        category: cand.category ?? detail.partial.category,
        dataSources: [...cand.dataSources, ...detail.partial.dataSources],
        sources: Array.from(new Set([...cand.sources, "CoinGecko"])),
      });
    }),
  );

  const blacklist = await prisma.blacklistEntry.findMany();
  merged = merged.slice(0, Math.max(1, settings.scan.candidatePool));
  const filtered: Candidate[] = [];
  for (const c of merged) {
    stats.evaluated += 1;
    if (!c.name || (!c.ticker && !c.contractAddress)) {
      stats.skipped += 1;
      continue;
    }
    if (isCandidateBlacklisted(c, blacklist)) {
      stats.skipped += 1;
      continue;
    }
    if (!passesScanFilters(c, settings)) {
      stats.skipped += 1;
      continue;
    }
    filtered.push(c);
  }

  if (settings.scan.enrichFromWebsites) {
    const tracker = { count: 0 };
    for (const c of filtered.slice(0, 6)) {
      await enrichCandidateFromWebsite(c, tracker);
    }
  }

  filtered.sort((a, b) => candidateRank(b) - candidateRank(a));

  for (const c of filtered) {
    try {
      const existing = await findExistingProject(c);
      if (!existing && stats.discovered >= discoveryLimit) {
        stats.skipped += 1;
        continue;
      }
      const outcome = await upsertCandidate(c, settings, hotcoin, stats);
      if (!outcome) continue;
      if (outcome.created) stats.discovered += 1;
      else stats.updated += 1;
    } catch (err) {
      const e = err as Error;
      stats.errors.push(`Failed to process ${c.name}: ${e.message}`);
    }
  }
}

async function refreshMarketDataFromDexScreener(stats: ScanStats) {
  const projects = await prisma.project.findMany({
    where: { isActive: true, contractAddress: { not: null }, chain: { not: null } },
    select: { id: true, name: true, chain: true, contractAddress: true, ticker: true, marketCap: true, tradingPairs: true },
  });
  if (projects.length === 0) return;
  const batchSize = 30;
  for (let i = 0; i < projects.length; i += batchSize) {
    const batch = projects.slice(i, i + batchSize);
    const byAddress = new Map<string, typeof batch>();
    for (const p of batch) {
      if (!p.contractAddress) continue;
      const key = p.contractAddress.toLowerCase();
      const list = byAddress.get(key) ?? [];
      list.push(p);
      byAddress.set(key, list);
    }
    const addresses = Array.from(new Set(batch.map((p) => p.contractAddress).filter((a): a is string => Boolean(a))));
    if (addresses.length === 0) continue;
    const res = await fetchWithStatus<{
      pairs?: {
        chainId?: string;
        dexId?: string;
        url?: string;
        pairAddress?: string;
        baseToken?: { address?: string; symbol?: string };
        quoteToken?: { symbol?: string };
        priceUsd?: string;
        volume?: { h24?: number };
        priceChange?: { h24?: number };
        liquidity?: { usd?: number };
        fdv?: number;
        marketCap?: number;
        pairCreatedAt?: number;
      }[];
    }>(`https://api.dexscreener.com/latest/dex/tokens/${addresses.join(",")}`, {
      timeoutMs: 15_000,
      ttlMs: 0,
      noCache: true,
    });
    await recordProviderResult("dexscreener", {
      ok: res.ok,
      status: res.status,
      error: res.error,
      latencyMs: res.latencyMs,
    });
    if (!res.ok || !res.data) {
      stats.errors.push(`DexScreener refresh: ${res.error ?? "request failed"}`);
      continue;
    }
    const grouped = new Map<string, NonNullable<typeof res.data.pairs>>();
    for (const pair of res.data.pairs ?? []) {
      const addr = pair.baseToken?.address?.toLowerCase();
      if (!addr) continue;
      const key = `${normalizeChain(pair.chainId) ?? pair.chainId}:${addr}`;
      const list = grouped.get(key) ?? [];
      list.push(pair);
      grouped.set(key, list);
    }
    for (const p of batch) {
      if (!p.contractAddress || !p.chain) continue;
      const key = `${p.chain}:${p.contractAddress.toLowerCase()}`;
      const pairs = grouped.get(key);
      if (!pairs || pairs.length === 0) continue;
      const sorted = [...pairs].sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
      const best = sorted[0];
      const volume24h = pairs.reduce((sum, x) => sum + (x.volume?.h24 ?? 0), 0);
      const liquidity = pairs.reduce((sum, x) => sum + (x.liquidity?.usd ?? 0), 0);
      const mcaps = pairs.map((x) => x.marketCap).filter((v): v is number => typeof v === "number");
      const fdvs = pairs.map((x) => x.fdv).filter((v): v is number => typeof v === "number");
      const dexKeys = new Set(pairs.map((x) => x.dexId ?? "unknown"));
      const tradingPairs = sorted.slice(0, 12).map((x) => ({
        dexId: x.dexId ?? "unknown",
        pairAddress: x.pairAddress ?? "",
        pair: `${x.baseToken?.symbol ?? "?"}/${x.quoteToken?.symbol ?? "?"}`,
        priceUsd: x.priceUsd ? Number(x.priceUsd) : undefined,
        liquidityUsd: x.liquidity?.usd,
        volume24hUsd: x.volume?.h24,
        url: x.url,
        createdAt: x.pairCreatedAt ? new Date(x.pairCreatedAt).toISOString() : undefined,
      }));
      await prisma.project.update({
        where: { id: p.id },
        data: {
          price: best?.priceUsd ? Number(best.priceUsd) : undefined,
          volume24h: volume24h || undefined,
          liquidity: liquidity || undefined,
          marketCap: mcaps.length ? Math.max(...mcaps) : undefined,
          fdv: fdvs.length ? Math.max(...fdvs) : undefined,
          priceChange24h: best?.priceChange?.h24,
          dexCount: dexKeys.size,
          tradingPairs: tradingPairs as unknown as Prisma.InputJsonValue,
          lastVerifiedAt: new Date(),
        },
      });
      await maybeRecordSnapshot(p.id, {
        price: best?.priceUsd ? Number(best.priceUsd) : undefined,
        volume24h,
        liquidity,
        marketCap: mcaps.length ? Math.max(...mcaps) : undefined,
        fdv: fdvs.length ? Math.max(...fdvs) : undefined,
        priceChange24h: best?.priceChange?.h24,
        source: "dexscreener",
      });
      const listings: CandidateListing[] = Array.from(dexKeys).map((dexId) => {
        const pair = pairs.find((x) => (x.dexId ?? "unknown") === dexId) ?? sorted[0];
        return {
          exchange: dexId,
          exchangeKey: normalizeExchangeKey(dexId),
          type: "DEX",
          pair: `${pair?.baseToken?.symbol ?? "?"}/${pair?.quoteToken?.symbol ?? "?"}`,
          url: pair?.url,
          volume24h: pair?.volume?.h24,
          source: "dexscreener",
        };
      });
      const before = await prisma.exchangeListing.findMany({ where: { projectId: p.id } });
      await syncListings(
        p.id,
        listings,
        new Set(before.map((l) => listingKey(l))),
        true,
        stats,
        p.name,
      );
    }
  }
}

async function refreshCoinGeckoData(stats: ScanStats, limit = 6) {
  const projects = await prisma.project.findMany({
    where: { isActive: true, coingeckoId: { not: null } },
    orderBy: [{ leadScore: "desc" }, { updatedAt: "desc" }],
    take: limit,
    select: { id: true, name: true, coingeckoId: true },
  });
  for (const p of projects) {
    if (!p.coingeckoId) continue;
    const detail = await fetchCoinGeckoDetail(p.coingeckoId);
    if (detail.error || !detail.partial) {
      if (detail.error) stats.errors.push(`CoinGecko refresh (${p.name}): ${detail.error}`);
      continue;
    }
    const partial = detail.partial;
    const before = await prisma.exchangeListing.findMany({ where: { projectId: p.id } });
    await prisma.project.update({
      where: { id: p.id },
      data: {
        marketCap: partial.marketCap ?? undefined,
        fdv: partial.fdv ?? undefined,
        volume24h: partial.volume24h ?? undefined,
        price: partial.price ?? undefined,
        priceChange24h: partial.priceChange24h ?? undefined,
        tvl: partial.tvl ?? undefined,
        lastVerifiedAt: new Date(),
      },
    });
    await maybeRecordSnapshot(p.id, {
      price: partial.price,
      marketCap: partial.marketCap,
      fdv: partial.fdv,
      volume24h: partial.volume24h,
      priceChange24h: partial.priceChange24h,
      source: "coingecko",
    });
    if (partial.listings) {
      await syncListings(
        p.id,
        partial.listings,
        new Set(before.map((l) => listingKey(l))),
        before.length === 0,
        stats,
        p.name,
      );
      await prisma.project.update({
        where: { id: p.id },
        data: {
          cexCount: new Set(partial.listings.filter((l) => l.type === "CEX").map((l) => l.exchangeKey)).size,
          legitimacySignals: {
            ...(((await prisma.project.findUnique({ where: { id: p.id }, select: { legitimacySignals: true } }))?.legitimacySignals as Record<string, unknown> | null) ?? {}),
            cexVerified: true,
          } as unknown as Prisma.InputJsonValue,
        },
      });
    }
  }
}

async function applyHotcoinToAll(hotcoin: HotcoinSymbols, stats: ScanStats) {
  if (!hotcoin.ok) return;
  const projects = await prisma.project.findMany({ select: { id: true, name: true, ticker: true } });
  for (const p of projects) {
    if (!p.ticker) continue;
    try {
      await applyHotcoinVerification(p, hotcoin);
    } catch (err) {
      stats.errors.push(`Hotcoin verification failed for ${p.name}: ${(err as Error).message}`);
    }
  }
}

async function recalculateAllWithChangeTracking(stats: ScanStats): Promise<number> {
  const projects = await prisma.project.findMany({ select: { id: true, name: true, qualified: true, pipelineStatus: true } });
  let updated = 0;
  for (let i = 0; i < projects.length; i += 8) {
    await Promise.all(
      projects.slice(i, i + 8).map(async (p) => {
        try {
          const { project } = (await recalculateProjectScore(p.id)) ?? {};
          if (!project) return;
          updated += 1;
          if (!p.qualified && project.qualified) {
            await notifyOnce({
              projectId: p.id,
              type: "QUALIFIED",
              importance: project.classification === "HIGH_PRIORITY" ? "HIGH" : "MEDIUM",
              title: `${project.name} became a qualified prospect`,
              body: `Lead score ${project.leadScore}/100 (${project.prospectGrade}). ${project.classificationReason ?? ""}`,
              link: `/projects/${project.id}`,
              dedupeTitle: `${project.name} became a qualified prospect`,
              stats,
            });
          }
        } catch (err) {
          stats.errors.push(`Scoring failed for ${p.name}: ${(err as Error).message}`);
        }
      }),
    );
  }
  return updated;
}

async function runRefresh(settings: AppSettings, stats: ScanStats) {
  await refreshMarketDataFromDexScreener(stats);
  await refreshCoinGeckoData(stats, 6);
  const hotcoin = await fetchHotcoinSymbols();
  stats.integrations.hotcoin = hotcoin.ok ? "CONNECTED" : "ERROR";
  if (!hotcoin.ok) {
    stats.errors.push(`Hotcoin symbols API unavailable: ${hotcoin.error ?? "unknown error"} — Hotcoin status left unverified.`);
  } else {
    await applyHotcoinToAll(hotcoin, stats);
  }
  stats.integrations.dexscreener = "CONNECTED";
  stats.integrations.coingecko = "CONNECTED";
  stats.updated += await recalculateAllWithChangeTracking(stats);
  void settings;
}

export async function runScan(options: ScanOptions): Promise<ScanResult> {
  const started = Date.now();
  const stats: ScanStats = {
    discovered: 0,
    updated: 0,
    evaluated: 0,
    skipped: 0,
    alertsCreated: 0,
    notificationsCreated: 0,
    errors: [],
    integrations: {},
    durationMs: 0,
  };
  const run = await prisma.scanRun.create({
    data: {
      kind: options.kind.toUpperCase(),
      trigger: options.trigger ?? "MANUAL",
      status: "RUNNING",
      triggeredBy: options.triggeredBy ?? null,
    },
  });
  let status: "COMPLETED" | "FAILED" = "COMPLETED";
  try {
    const settings = await getSettings();
    if (options.kind === "discover") {
      await runDiscovery(settings, stats);
    } else {
      await runRefresh(settings, stats);
    }
    if (settings.scan.autoAiAnalysis) {
      const cfg = await getOpenRouterConfig();
      if (!cfg.key) {
        stats.errors.push("Automatic AI analysis skipped: OpenRouter API key is not configured.");
      } else {
        const targets = await prisma.project.findMany({
          where: { qualified: true, aiAnalysisAt: null },
          orderBy: { leadScore: "desc" },
          take: Math.max(1, settings.scan.autoAiLimit),
          select: { id: true, name: true },
        });
        for (const target of targets) {
          try {
            await analyzeProjectWithAi(target.id);
          } catch (err) {
            stats.errors.push(`Auto AI analysis failed for ${target.name}: ${(err as Error).message}`);
          }
        }
      }
    }
  } catch (err) {
    status = "FAILED";
    stats.errors.push((err as Error).message);
  }
  stats.durationMs = Date.now() - started;
  const summary =
    status === "FAILED"
      ? `Scan failed: ${stats.errors[0] ?? "unknown error"}`
      : options.kind === "discover"
        ? `Evaluated ${stats.evaluated} candidates, discovered ${stats.discovered} new projects, updated ${stats.updated}, created ${stats.alertsCreated} alerts.`
        : `Refreshed ${stats.updated} projects, created ${stats.alertsCreated} alerts.`;
  await prisma.scanRun.update({
    where: { id: run.id },
    data: {
      status,
      summary,
      stats: stats as unknown as Prisma.InputJsonValue,
      errors: stats.errors as unknown as Prisma.InputJsonValue,
      finishedAt: new Date(),
    },
  });
  return { runId: run.id, kind: options.kind, status, summary, stats };
}
