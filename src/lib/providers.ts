import { fetchWithStatus, type FetchJsonOptions } from "@/lib/http";
import { getProviderKey, recordProviderResult, type ProviderId } from "@/lib/integrations";
import { chainLabel, normalizeExchangeKey } from "@/lib/utils";

export interface SourceFact {
  field: string;
  value: string;
  sourceName: string;
  sourceUrl?: string;
}

export interface TradingPairInfo {
  dexId: string;
  pairAddress: string;
  pair: string;
  quoteToken?: string;
  priceUsd?: number;
  liquidityUsd?: number;
  volume24hUsd?: number;
  url?: string;
  createdAt?: string;
}

export interface CandidateListing {
  exchange: string;
  exchangeKey: string;
  type: "CEX" | "DEX";
  pair?: string;
  url?: string;
  volume24h?: number;
  source: string;
}

export interface Candidate {
  name: string;
  ticker?: string;
  contractAddress?: string;
  chain?: string;
  chains: string[];
  category?: string;
  website?: string;
  xAccount?: string;
  telegram?: string;
  discord?: string;
  githubUrl?: string;
  docsUrl?: string;
  description?: string;
  logoUrl?: string;
  launchDate?: Date;
  tgeStatus?: string;
  tokenStatus?: string;
  marketCap?: number;
  fdv?: number;
  volume24h?: number;
  liquidity?: number;
  price?: number;
  priceChange24h?: number;
  tvl?: number;
  dexscreenerUrl?: string;
  geckoterminalUrl?: string;
  coingeckoId?: string;
  coingeckoUrl?: string;
  coinmarketcapId?: string;
  coinmarketcapUrl?: string;
  dexCount?: number;
  cexCount?: number;
  cexVerified?: boolean;
  tradingPairs?: TradingPairInfo[];
  listings?: CandidateListing[];
  audits?: number;
  fundingTotal?: number;
  fundingRounds?: unknown[];
  lastFundingAt?: Date;
  riskFlags?: string[];
  signals: string[];
  dataSources: SourceFact[];
  sources: string[];
}

interface ProviderResult<T> {
  ok: boolean;
  data?: T;
  status: number;
  error?: string;
  latencyMs: number;
}

async function providerFetch<T>(
  provider: ProviderId,
  url: string,
  opts: FetchJsonOptions = {},
): Promise<ProviderResult<T>> {
  const res = await fetchWithStatus<T>(url, {
    timeoutMs: 15_000,
    ttlMs: 5 * 60_000,
    ...opts,
  });
  await recordProviderResult(provider, {
    ok: res.ok,
    status: res.status,
    error: res.error,
    latencyMs: res.latencyMs,
  });
  return { ok: res.ok, data: res.data, status: res.status, error: res.error, latencyMs: res.latencyMs };
}

function toNum(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(String(value).replace(/[$,%\s]/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

function toDate(value: unknown): Date | undefined {
  if (!value) return undefined;
  const d = new Date(typeof value === "number" && value < 1e12 ? value * 1000 : String(value));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function cleanText(value: unknown, max = 2000): string | undefined {
  if (typeof value !== "string") return undefined;
  const stripped = value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
  return stripped ? stripped.slice(0, max) : undefined;
}

function cleanHandle(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/^@/, "").replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").split(/[/?#]/)[0] || undefined;
}

const CHAIN_ALIASES: Record<string, string> = {
  eth: "ethereum",
  ethereum: "ethereum",
  erc20: "ethereum",
  solana: "solana",
  sol: "solana",
  bsc: "bsc",
  binance: "bsc",
  "binance-smart-chain": "bsc",
  "binance-smart-chain-2": "bsc",
  bnb: "bsc",
  base: "base",
  arbitrum: "arbitrum",
  "arbitrum-one": "arbitrum",
  arbitrum_nova: "arbitrum",
  optimism: "optimism",
  "optimistic-ethereum": "optimism",
  op: "optimism",
  polygon: "polygon",
  "polygon-pos": "polygon",
  "polygon_pos": "polygon",
  matic: "polygon",
  avalanche: "avalanche",
  avax: "avalanche",
  "avalanche-c-chain": "avalanche",
  sui: "sui",
  "sui-network": "sui",
  aptos: "aptos",
  ton: "ton",
  "the-open-network": "ton",
  stacks: "stacks",
  sonic: "sonic",
  berachain: "berachain",
  hyperevm: "hyperevm",
  line: "linea",
  linea: "linea",
  scroll: "scroll",
  blast: "blast",
  mantle: "mantle",
  celo: "celo",
  cronos: "cronos",
  fantom: "fantom",
  near: "near",
  cosmos: "cosmos",
};

export function normalizeChain(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  const key = value.trim().toLowerCase();
  if (!key) return undefined;
  return CHAIN_ALIASES[key] ?? key;
}

export function normalizeContract(chain: string | undefined, address: string | undefined): string | undefined {
  if (!address) return undefined;
  const trimmed = address.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("0x") && trimmed.length === 42) return trimmed.toLowerCase();
  if (chain === "solana" || chain === "sui" || chain === "aptos" || chain === "ton" || chain === "stacks") {
    return trimmed;
  }
  return trimmed;
}

export function cleanTicker(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const t = value.replace(/^\$/, "").trim().toUpperCase();
  return t ? t.slice(0, 24) : undefined;
}

export function parseXFromUrl(url: string): string | undefined {
  try {
    const u = new URL(url);
    if (!/(^|\.)(x|twitter)\.com$/i.test(u.hostname)) return undefined;
    const seg = u.pathname.split("/").filter(Boolean);
    if (!seg[0]) return undefined;
    const reserved = ["i", "home", "intent", "share", "search", "status", "hashtag", "explore"];
    if (reserved.includes(seg[0].toLowerCase())) {
      if ((seg[0].toLowerCase() === "i" || seg[0].toLowerCase() === "intent") && seg[1] === "status") return undefined;
      return undefined;
    }
    return seg[0];
  } catch {
    return undefined;
  }
}

export function extractSocialLinks(
  links: { label?: string; type?: string; url?: string }[],
  base: { sourceName: string },
): Pick<Candidate, "website" | "xAccount" | "telegram" | "discord" | "githubUrl" | "docsUrl"> & { dataSources: SourceFact[] } {
  const out: Pick<Candidate, "website" | "xAccount" | "telegram" | "discord" | "githubUrl" | "docsUrl"> = {};
  const dataSources: SourceFact[] = [];
  for (const link of links) {
    if (!link?.url) continue;
    const url = link.url.trim();
    if (!/^https?:\/\//i.test(url)) continue;
    const type = (link.type ?? "").toLowerCase();
    const label = (link.label ?? "").toLowerCase();
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    } catch {
      continue;
    }
    if (type === "twitter" || type === "x" || host === "x.com" || host.endsWith(".x.com") || host === "twitter.com") {
      if (!out.xAccount) {
        const handle = parseXFromUrl(url);
        if (handle) {
          out.xAccount = handle;
          dataSources.push({ field: "xAccount", value: handle, sourceName: base.sourceName, sourceUrl: url });
        }
      }
      continue;
    }
    if (host === "t.me" || host === "telegram.me") {
      if (!out.telegram) {
        const handle = url.split("t.me/")[1]?.split(/[/?#]/)[0];
        if (handle) {
          out.telegram = handle.startsWith("+") ? url : handle;
          dataSources.push({ field: "telegram", value: out.telegram, sourceName: base.sourceName, sourceUrl: url });
        }
      }
      continue;
    }
    if (host === "discord.gg" || host === "discord.com" || host === "discordapp.com") {
      if (!out.discord) {
        out.discord = url;
        dataSources.push({ field: "discord", value: url, sourceName: base.sourceName, sourceUrl: url });
      }
      continue;
    }
    if (host === "github.com" || host === "raw.githubusercontent.com") {
      if (!out.githubUrl) {
        out.githubUrl = url;
        dataSources.push({ field: "githubUrl", value: url, sourceName: base.sourceName, sourceUrl: url });
      }
      continue;
    }
    if (label.includes("doc") || host.includes("docs.") || host.includes("gitbook.") || host.includes("readme")) {
      if (!out.docsUrl) {
        out.docsUrl = url;
        dataSources.push({ field: "docsUrl", value: url, sourceName: base.sourceName, sourceUrl: url });
      }
      continue;
    }
    const socialHosts = ["t.me", "discord", "x.com", "twitter.com", "github.com"];
    if (!socialHosts.some((h) => host.includes(h)) && !out.website) {
      out.website = url;
      dataSources.push({ field: "website", value: url, sourceName: base.sourceName, sourceUrl: url });
    }
  }
  return { ...out, dataSources };
}

const CATEGORY_KEYWORDS: { category: string; re: RegExp }[] = [
  { category: "AI", re: /\b(ai|artificial intelligence|machine learning|agent|llm|gpu|inference|neural)\b/i },
  { category: "DePIN", re: /\b(depin|physical infrastructure|wireless|compute network|storage network|bandwidth)\b/i },
  { category: "RWA", re: /\b(rwa|real world assets?|tokeni[sz]ed (treasur|credit|real|fund|asset)|treasury bills?|t-bills?)\b/i },
  { category: "GameFi", re: /\b(gamefi|gaming|game|play-to-earn|p2e|esports|metaverse|virtual world)\b/i },
  { category: "NFT", re: /\b(nft|non-fungible|collectibles?|marketplace for nfts?)\b/i },
  { category: "SocialFi", re: /\b(socialfi|social network|social platform|creator economy|social graph)\b/i },
  { category: "Privacy", re: /\b(privacy|zero[- ]knowledge|zk-?snarks?|private transactions?|anonymous|mixer|confidential)\b/i },
  { category: "Payments", re: /\b(payments?|remittance|stablecoin|neobank|payroll|cross-border|payment rail)\b/i },
  { category: "Layer 2", re: /\b(layer ?2|rollup|zk-?rollup|optimistic rollup|sidechain)\b/i },
  { category: "Layer 1", re: /\b(layer ?1|l1|blockchain platform|smart contract platform|consensus layer)\b/i },
  { category: "Infrastructure", re: /\b(infrastructure|oracle|indexing|rpc|node|data availability|middleware|interoperability|bridge|wallet|sdk|developer tool)\b/i },
  { category: "DeFi", re: /\b(defi|decentrali[sz]ed finance|lending|borrowing|dex|amm|liquidity|yield|staking|derivatives|perp|perpetual|credit protocol|vault|bond)\b/i },
];

export function inferCategory(texts: (string | null | undefined)[]): string | undefined {
  const joined = texts.filter(Boolean).join(" ");
  if (!joined) return undefined;
  for (const { category, re } of CATEGORY_KEYWORDS) {
    if (re.test(joined)) return category;
  }
  return undefined;
}

function mapDefiLlamaCategory(category: string | null | undefined, name: string, description?: string): string | undefined {
  const text = `${category ?? ""} ${name} ${description ?? ""}`;
  if (/CEX|Exchange/i.test(category ?? "")) return undefined;
  return inferCategory([text]) ?? "DeFi";
}

function pickBestPair<T extends { liquidity?: { usd?: number }; volume?: { h24?: number } }>(pairs: T[]): T | undefined {
  return [...pairs].sort((a, b) => {
    const liq = (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0);
    if (liq !== 0) return liq;
    return (b.volume?.h24 ?? 0) - (a.volume?.h24 ?? 0);
  })[0];
}

interface DexProfile {
  url?: string;
  chainId?: string;
  tokenAddress?: string;
  icon?: string;
  description?: string;
  links?: { label?: string; type?: string; url?: string }[];
}

interface DexPair {
  chainId?: string;
  dexId?: string;
  url?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  quoteToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  volume?: { h24?: number };
  priceChange?: { h24?: number };
  liquidity?: { usd?: number };
  fdv?: number;
  marketCap?: number;
  pairCreatedAt?: number;
  info?: {
    imageUrl?: string;
    websites?: { url?: string; label?: string }[];
    socials?: { url?: string; type?: string }[];
  };
}

export async function buildDexScreenerCandidates(limit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
}> {
  const errors: string[] = [];
  const profilesRes = await providerFetch<DexProfile[]>(
    "dexscreener",
    "https://api.dexscreener.com/token-profiles/latest/v1",
    { timeoutMs: 15_000, ttlMs: 2 * 60_000 },
  );
  if (!profilesRes.ok || !Array.isArray(profilesRes.data)) {
    return { candidates: [], errors: [`DexScreener profiles: ${profilesRes.error ?? "request failed"}`], integrationOk: false };
  }
  const profiles = profilesRes.data
    .filter((p) => p.tokenAddress && p.chainId)
    .slice(0, Math.max(1, limit));
  const addresses = Array.from(new Set(profiles.map((p) => p.tokenAddress as string)));
  const pairsByAddress = new Map<string, DexPair[]>();
  for (let i = 0; i < addresses.length; i += 30) {
    const chunk = addresses.slice(i, i + 30);
    const res = await providerFetch<{ pairs?: DexPair[] }>(
      "dexscreener",
      `https://api.dexscreener.com/latest/dex/tokens/${chunk.join(",")}`,
      { timeoutMs: 15_000, ttlMs: 2 * 60_000 },
    );
    if (!res.ok || !res.data) {
      errors.push(`DexScreener pairs: ${res.error ?? "request failed"}`);
      continue;
    }
    for (const pair of res.data.pairs ?? []) {
      const addr = pair.baseToken?.address;
      if (!addr) continue;
      const list = pairsByAddress.get(addr) ?? [];
      list.push(pair);
      pairsByAddress.set(addr, list);
    }
  }

  const candidates: Candidate[] = [];
  for (const profile of profiles) {
    const address = profile.tokenAddress as string;
    const chainRaw = profile.chainId as string;
    const chain = normalizeChain(chainRaw) ?? chainRaw.toLowerCase();
    const pairs = (pairsByAddress.get(address) ?? []).filter(
      (p) => p.baseToken?.address?.toLowerCase() === address.toLowerCase() && normalizeChain(p.chainId) === chain,
    );
    if (pairs.length === 0) continue;
    const best = pickBestPair(pairs);
    if (!best) continue;
    const contractAddress = normalizeContract(chain, address);
    const sourceName = "DexScreener";
    const sourceUrl = profile.url ?? best.url ?? `https://dexscreener.com/${chain}/${address}`;

    const links: { label?: string; type?: string; url?: string }[] = [...(profile.links ?? [])];
    for (const pair of pairs) {
      for (const site of pair.info?.websites ?? []) {
        if (site.url) links.push({ label: site.label, url: site.url });
      }
      for (const social of pair.info?.socials ?? []) {
        if (social.url) links.push({ type: social.type, url: social.url });
      }
    }
    const social = extractSocialLinks(links, { sourceName });

    const tradingPairs: TradingPairInfo[] = pairs
      .slice()
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))
      .slice(0, 12)
      .map((p) => ({
        dexId: p.dexId ?? "unknown",
        pairAddress: p.pairAddress ?? "",
        pair: `${p.baseToken?.symbol ?? "?"}/${p.quoteToken?.symbol ?? "?"}`,
        quoteToken: p.quoteToken?.symbol,
        priceUsd: toNum(p.priceUsd),
        liquidityUsd: toNum(p.liquidity?.usd),
        volume24hUsd: toNum(p.volume?.h24),
        url: p.url,
        createdAt: p.pairCreatedAt ? new Date(p.pairCreatedAt).toISOString() : undefined,
      }));

    const dexMap = new Map<string, CandidateListing>();
    for (const p of pairs) {
      const dexId = p.dexId ?? "unknown";
      if (dexMap.has(dexId)) continue;
      dexMap.set(dexId, {
        exchange: dexId,
        exchangeKey: normalizeExchangeKey(dexId),
        type: "DEX",
        pair: `${p.baseToken?.symbol ?? "?"}/${p.quoteToken?.symbol ?? "?"}`,
        url: p.url,
        volume24h: toNum(p.volume?.h24),
        source: "dexscreener",
      });
    }

    const volume24h = pairs.reduce((sum, p) => sum + (toNum(p.volume?.h24) ?? 0), 0);
    const liquidity = pairs.reduce((sum, p) => sum + (toNum(p.liquidity?.usd) ?? 0), 0);
    const marketCaps = pairs.map((p) => toNum(p.marketCap)).filter((v): v is number => v !== undefined);
    const fdvs = pairs.map((p) => toNum(p.fdv)).filter((v): v is number => v !== undefined);
    const description = cleanText(profile.description);
    const name = cleanText(best.baseToken?.name, 120) ?? cleanText(best.baseToken?.symbol, 60) ?? address.slice(0, 10);
    const ticker = cleanTicker(best.baseToken?.symbol);
    const chainLabelText = chainLabel(chain);
    const dataSources: SourceFact[] = [
      { field: "market", value: `Price ${best.priceUsd ?? "—"}, 24h volume ${Math.round(volume24h)}, liquidity ${Math.round(liquidity)}`, sourceName, sourceUrl },
      { field: "profile", value: profile.url ?? sourceUrl, sourceName, sourceUrl: profile.url ?? sourceUrl },
      ...social.dataSources,
    ];
    candidates.push({
      name,
      ticker,
      contractAddress,
      chain,
      chains: [chain],
      category: inferCategory([description, name]),
      website: social.website,
      xAccount: social.xAccount,
      telegram: social.telegram,
      discord: social.discord,
      githubUrl: social.githubUrl,
      docsUrl: social.docsUrl,
      description: description ?? undefined,
      logoUrl: profile.icon ?? best.info?.imageUrl,
      tokenStatus: "TOKEN",
      marketCap: marketCaps.length ? Math.max(...marketCaps) : undefined,
      fdv: fdvs.length ? Math.max(...fdvs) : undefined,
      volume24h: volume24h || undefined,
      liquidity: liquidity || undefined,
      price: toNum(best.priceUsd),
      priceChange24h: toNum(best.priceChange?.h24),
      dexscreenerUrl: profile.url ?? best.url,
      geckoterminalUrl: undefined,
      dexCount: dexMap.size,
      tradingPairs,
      listings: Array.from(dexMap.values()),
      signals: ["dexscreener_profile"],
      dataSources,
      sources: [sourceName],
    });
    void chainLabelText;
  }
  return { candidates, errors, integrationOk: true };
}

interface GeckoPool {
  id?: string;
  attributes?: {
    address?: string;
    name?: string;
    base_token_price_usd?: string;
    pool_created_at?: string;
    fdv_usd?: string;
    market_cap_usd?: string | null;
    price_change_percentage?: Record<string, string | undefined>;
    volume_usd?: Record<string, string | undefined>;
    reserve_in_usd?: string;
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    network?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

interface GeckoIncluded {
  id?: string;
  type?: string;
  attributes?: {
    address?: string;
    name?: string;
    symbol?: string;
    image_url?: string;
    coingecko_coin_id?: string | null;
  };
}

export async function buildGeckoTerminalCandidates(limit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
}> {
  const errors: string[] = [];
  const res = await providerFetch<{ data?: GeckoPool[]; included?: GeckoIncluded[] }>(
    "geckoterminal",
    "https://api.geckoterminal.com/api/v2/networks/trending_pools?page=1&include=base_token,quote_token",
    {
      accept: "application/json;version=20230302",
      timeoutMs: 15_000,
      ttlMs: 3 * 60_000,
      headers: { "Accept-Version": "20230302" },
    },
  );
  if (!res.ok || !res.data) {
    return { candidates: [], errors: [`GeckoTerminal: ${res.error ?? "request failed"}`], integrationOk: false };
  }
  const includedById = new Map((res.data.included ?? []).map((i) => [i.id ?? "", i]));
  const pools = res.data.data ?? [];
  const groups = new Map<string, { chain: string; address: string; token?: GeckoIncluded; pools: GeckoPool[] }>();
  for (const pool of pools) {
    const baseId = pool.relationships?.base_token?.data?.id;
    const token = baseId ? includedById.get(baseId) : undefined;
    const address = token?.attributes?.address;
    const networkRaw = pool.relationships?.network?.data?.id ?? baseId?.split("_")[0];
    const chain = normalizeChain(networkRaw);
    if (!address || !chain) continue;
    const key = `${chain}:${address.toLowerCase()}`;
    const group = groups.get(key) ?? { chain, address, token, pools: [] };
    group.pools.push(pool);
    groups.set(key, group);
  }

  const candidates: Candidate[] = [];
  for (const group of Array.from(groups.values()).slice(0, Math.max(1, limit))) {
    const token = group.token;
    if (!token?.attributes?.name && !token?.attributes?.symbol) continue;
    const chain = group.chain;
    const sourceName = "GeckoTerminal";
    const sortedPools = [...group.pools].sort(
      (a, b) => (toNum(b.attributes?.reserve_in_usd) ?? 0) - (toNum(a.attributes?.reserve_in_usd) ?? 0),
    );
    const best = sortedPools[0];
    const networkRaw = best?.relationships?.network?.data?.id ?? chain;
    const poolAddress = best?.attributes?.address ?? best?.id?.split("_").slice(1).join("_");
    const sourceUrl = poolAddress
      ? `https://www.geckoterminal.com/${networkRaw}/pools/${poolAddress}`
      : "https://www.geckoterminal.com/";
    const liquidity = group.pools.reduce((sum, p) => sum + (toNum(p.attributes?.reserve_in_usd) ?? 0), 0);
    const volume24h = group.pools.reduce(
      (sum, p) => sum + (toNum(p.attributes?.volume_usd?.h24) ?? 0),
      0,
    );
    const mcaps = group.pools
      .map((p) => toNum(p.attributes?.market_cap_usd))
      .filter((v): v is number => v !== undefined);
    const fdvs = group.pools
      .map((p) => toNum(p.attributes?.fdv_usd))
      .filter((v): v is number => v !== undefined);
    const dexIds = group.pools.map((p) => p.relationships?.dex?.data?.id ?? "unknown");
    const dexMap = new Map<string, CandidateListing>();
    group.pools.forEach((p) => {
      const dexId = p.relationships?.dex?.data?.id ?? "unknown";
      if (dexMap.has(dexId)) return;
      const poolAddr = p.attributes?.address;
      dexMap.set(dexId, {
        exchange: dexId,
        exchangeKey: normalizeExchangeKey(dexId),
        type: "DEX",
        pair: p.attributes?.name,
        url: poolAddr ? `https://www.geckoterminal.com/${networkRaw}/pools/${poolAddr}` : undefined,
        volume24h: toNum(p.attributes?.volume_usd?.h24),
        source: "geckoterminal",
      });
    });
    const tradingPairs: TradingPairInfo[] = sortedPools.slice(0, 12).map((p) => ({
      dexId: p.relationships?.dex?.data?.id ?? "unknown",
      pairAddress: p.attributes?.address ?? p.id ?? "",
      pair: p.attributes?.name ?? "",
      priceUsd: toNum(p.attributes?.base_token_price_usd),
      liquidityUsd: toNum(p.attributes?.reserve_in_usd),
      volume24hUsd: toNum(p.attributes?.volume_usd?.h24),
      url: p.attributes?.address ? `https://www.geckoterminal.com/${networkRaw}/pools/${p.attributes.address}` : undefined,
      createdAt: p.attributes?.pool_created_at,
    }));
    const coingeckoId = token.attributes?.coingecko_coin_id ?? undefined;
    const name = cleanText(token.attributes?.name, 120) ?? cleanText(token.attributes?.symbol, 60) ?? group.address.slice(0, 10);
    const ticker = cleanTicker(token.attributes?.symbol);
    candidates.push({
      name,
      ticker,
      contractAddress: normalizeContract(chain, token.attributes?.address ?? group.address),
      chain,
      chains: [chain],
      logoUrl: token.attributes?.image_url,
      tokenStatus: "TOKEN",
      marketCap: mcaps.length ? Math.max(...mcaps) : undefined,
      fdv: fdvs.length ? Math.max(...fdvs) : undefined,
      volume24h: volume24h || undefined,
      liquidity: liquidity || undefined,
      price: toNum(best?.attributes?.base_token_price_usd),
      priceChange24h: toNum(best?.attributes?.price_change_percentage?.h24),
      geckoterminalUrl: sourceUrl,
      coingeckoId: coingeckoId ?? undefined,
      coingeckoUrl: coingeckoId ? `https://www.coingecko.com/en/coins/${coingeckoId}` : undefined,
      dexCount: dexMap.size,
      tradingPairs,
      listings: Array.from(dexMap.values()),
      signals: ["geckoterminal_trending_pool"],
      dataSources: [
        {
          field: "market",
          value: `Pool ${best?.attributes?.name ?? "—"}, 24h volume ${Math.round(volume24h)}, liquidity ${Math.round(liquidity)}`,
          sourceName,
          sourceUrl,
        },
        {
          field: "trending",
          value: "Pool appeared in GeckoTerminal trending pools (page 1)",
          sourceName,
          sourceUrl,
        },
      ],
      sources: [sourceName],
    });
    void dexIds;
  }
  return { candidates, errors, integrationOk: true };
}

const KNOWN_CEX = [
  "binance",
  "okx",
  "okex",
  "bybit",
  "kucoin",
  "gate",
  "gateio",
  "mexc",
  "bitget",
  "bingx",
  "weex",
  "hotcoin",
  "upbit",
  "bithumb",
  "kraken",
  "coinbase",
  "bitfinex",
  "bitstamp",
  "gemini",
  "cryptocom",
  "htx",
  "huobi",
  "bitmart",
  "bitrue",
  "coinex",
  "lbank",
  "ascendex",
  "poloniex",
  "phemex",
  "bitvavo",
  "whitebit",
  "tokocrypto",
  "indodax",
  "bitso",
  "foxbit",
  "btcbox",
  "coinone",
  "korbit",
  "bitbank",
  "bitflyer",
  "probit",
  "latoken",
  "exmo",
  "cexio",
  "nominex",
  "xtcom",
  "digifinex",
  "bibox",
  "bitmax",
  "bitcoincom",
  "okcoin",
  "blockchaincom",
  "tapbit",
  "p2pb2b",
  "azbit",
  "coinstore",
  "btse",
  "wazirx",
  "zebpay",
  "coincheck",
  "btse",
  "bitrue",
  "bitci",
  "coindcx",
  "giottus",
  "buyucoin",
  "coinswitch",
  "kraken",
  "bitstamp",
  "bitpanda",
  "bit2me",
  "bitkub",
  "zipmex",
  "rdata",
];

const DEX_PATTERN =
  /(uniswap|sushi|pancake|curve|balancer|raydium|orca|meteora|pumpfun|pump\.fun|aerodrome|velodrome|camelot|traderjoe|traderjoe|biswap|apeswap|quickswap|thena|dodo|kyber|1inch|oneinch|zerox|^0x|bancor|openbook|serum|spookyswap|spiritswap|vvs|mdex|ubeswap|fraxswap|convex|stargate|saddle|platypus|pangolin|lydia|yieldyak|wombat|syncswap|izumi|velocimeter|equalizer|solidly|dfyn|wanswap|jetswap|polycat|jupiter|phoenix|saber|crema|fluxbeam|raydium|dex|swap|pool|amm)/i;

function looksLikeDex(identifier: string, name: string): boolean {
  return DEX_PATTERN.test(identifier) || DEX_PATTERN.test(name);
}

function looksLikeKnownCex(identifier: string, name: string): boolean {
  const id = identifier.toLowerCase().replace(/[^a-z0-9]/g, "");
  const nm = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return KNOWN_CEX.some((cex) => id === cex || nm === cex || id.startsWith(cex) || nm.startsWith(cex));
}

interface CoinGeckoDetail {
  id?: string;
  symbol?: string;
  name?: string;
  description?: { en?: string };
  categories?: (string | null)[];
  platforms?: Record<string, string>;
  links?: {
    homepage?: string[];
    twitter_screen_name?: string;
    telegram_channel_identifier?: string;
    repos_url?: { github?: string[] };
    chat_url?: string[];
  };
  image?: { large?: string; small?: string; thumb?: string };
  genesis_date?: string | null;
  market_data?: {
    current_price?: { usd?: number };
    market_cap?: { usd?: number };
    fully_diluted_valuation?: { usd?: number };
    total_volume?: { usd?: number };
    price_change_percentage_24h?: number;
    total_value_locked?: { usd?: number } | null;
  };
  tickers?: {
    base?: string;
    target?: string;
    market?: { name?: string; identifier?: string };
    last?: number;
    volume?: number;
    converted_volume?: { usd?: number };
    trust_score?: string | null;
    trade_url?: string | null;
  }[];
  status_updates?: unknown[];
}

const PLATFORM_TO_CHAIN: Record<string, string> = {
  ethereum: "ethereum",
  solana: "solana",
  "binance-smart-chain": "bsc",
  base: "base",
  "arbitrum-one": "arbitrum",
  "optimistic-ethereum": "optimism",
  "polygon-pos": "polygon",
  "avalanche": "avalanche",
  sui: "sui",
  aptos: "aptos",
  "the-open-network": "ton",
  stacks: "stacks",
  sonic: "sonic",
  "berachain-bera": "berachain",
  hyperevm: "hyperevm",
  "linea": "linea",
  scroll: "scroll",
  blast: "blast",
  mantle: "mantle",
  "celo": "celo",
  "cronos": "cronos",
  fantom: "fantom",
  "near-protocol": "near",
  "cosmos": "cosmos",
};

function mergeListing(map: Map<string, CandidateListing>, item: CandidateListing) {
  const key = `${item.type}:${item.exchangeKey}`;
  const existing = map.get(key);
  if (!existing || (item.volume24h ?? 0) > (existing.volume24h ?? 0)) {
    map.set(key, item);
  }
}

function parseCoinGeckoTickers(tickers: CoinGeckoDetail["tickers"]): {
  listings: CandidateListing[];
  cexVerified: boolean;
  cexCount: number;
  dexCount: number;
} {
  const map = new Map<string, CandidateListing>();
  for (const t of tickers ?? []) {
    const identifier = t.market?.identifier ?? "";
    const name = t.market?.name ?? "";
    if (!name) continue;
    const isDex = looksLikeDex(identifier, name);
    const isCex = looksLikeKnownCex(identifier, name) || (!isDex && t.trust_score === "green");
    if (!isDex && !isCex) continue;
    if (isDex && t.trust_score === "red") continue;
    const type: "CEX" | "DEX" = isDex ? "DEX" : "CEX";
    const exchangeKey = normalizeExchangeKey(name);
    mergeListing(map, {
      exchange: name,
      exchangeKey,
      type,
      pair: `${t.base ?? ""}/${t.target ?? ""}`,
      url: t.trade_url ?? undefined,
      volume24h: toNum(t.converted_volume?.usd) ?? toNum(t.volume),
      source: "coingecko",
    });
  }
  const listings = Array.from(map.values());
  return {
    listings,
    cexVerified: Array.isArray(tickers),
    cexCount: listings.filter((l) => l.type === "CEX").length,
    dexCount: listings.filter((l) => l.type === "DEX").length,
  };
}

function coingeckoDetailToPartial(detail: CoinGeckoDetail): Partial<Candidate> & { dataSources: SourceFact[] } {
  const sourceName = "CoinGecko";
  const sourceUrl = `https://www.coingecko.com/en/coins/${detail.id ?? ""}`;
  const dataSources: SourceFact[] = [];
  const homepage = detail.links?.homepage?.find((u) => u && u.startsWith("http"));
  const github = detail.links?.repos_url?.github?.find((u) => u && u.startsWith("http"));
  const twitter = cleanHandle(detail.links?.twitter_screen_name);
  let telegram: string | undefined;
  const tgRaw = detail.links?.telegram_channel_identifier;
  if (tgRaw) telegram = tgRaw.startsWith("+") ? `https://t.me/${tgRaw}` : tgRaw;

  const platforms = detail.platforms ?? {};
  const mappedPlatforms = Object.entries(platforms)
    .map(([k, addr]) => ({ chain: normalizeChain(k) ?? PLATFORM_TO_CHAIN[k] ?? k, address: addr }))
    .filter((p) => Boolean(p.address));
  let preferred = mappedPlatforms.find((p) =>
    ["ethereum", "solana", "bsc", "base", "arbitrum", "optimism", "polygon", "avalanche", "sui", "aptos", "ton", "stacks"].includes(p.chain),
  );
  preferred = preferred ?? mappedPlatforms[0];
  const chains = Array.from(new Set(mappedPlatforms.map((p) => p.chain)));
  const chain = preferred?.chain;
  const contractAddress = preferred?.address ? normalizeContract(chain, preferred.address) : undefined;

  const description = cleanText(detail.description?.en, 2500);
  const category = inferCategory([...(detail.categories ?? []), description]);
  const md = detail.market_data;
  const marketCap = toNum(md?.market_cap?.usd);
  const fdv = toNum(md?.fully_diluted_valuation?.usd);
  const volume24h = toNum(md?.total_volume?.usd);
  const price = toNum(md?.current_price?.usd);
  const priceChange24h = toNum(md?.price_change_percentage_24h);
  const tvl = toNum(md?.total_value_locked?.usd);
  const parsedTickers = parseCoinGeckoTickers(detail.tickers);
  const launchDate = detail.genesis_date ? toDate(detail.genesis_date) : undefined;

  if (homepage) dataSources.push({ field: "website", value: homepage, sourceName, sourceUrl });
  if (twitter) dataSources.push({ field: "xAccount", value: twitter, sourceName, sourceUrl });
  if (contractAddress) dataSources.push({ field: "contractAddress", value: contractAddress, sourceName, sourceUrl });
  if (marketCap !== undefined) {
    dataSources.push({ field: "marketCap", value: String(Math.round(marketCap)), sourceName, sourceUrl });
  }
  if (volume24h !== undefined) {
    dataSources.push({ field: "volume24h", value: String(Math.round(volume24h)), sourceName, sourceUrl });
  }
  if (parsedTickers.cexVerified) {
    dataSources.push({
      field: "cexListings",
      value: `${parsedTickers.cexCount ?? 0} CEX markets`,
      sourceName,
      sourceUrl: `${sourceUrl}#markets`,
    });
  }

  return {
    name: cleanText(detail.name, 120),
    ticker: cleanTicker(detail.symbol),
    contractAddress,
    chain,
    chains,
    category,
    website: homepage,
    xAccount: twitter,
    telegram,
    githubUrl: github,
    docsUrl: detail.links?.chat_url?.find((u) => u && /docs|gitbook|readme/i.test(u)),
    description,
    logoUrl: detail.image?.large ?? detail.image?.small ?? detail.image?.thumb,
    launchDate,
    tokenStatus: contractAddress || detail.symbol ? "TOKEN" : undefined,
    marketCap,
    fdv,
    volume24h,
    price,
    priceChange24h,
    tvl,
    coingeckoId: detail.id,
    coingeckoUrl: sourceUrl,
    cexVerified: parsedTickers.cexVerified,
    cexCount: parsedTickers.cexCount,
    dexCount: parsedTickers.dexCount,
    listings: parsedTickers.listings,
    signals: ["coingecko_trending"],
    dataSources,
  };
}

export async function fetchCoinGeckoDetail(coinId: string): Promise<{
  partial?: Partial<Candidate> & { dataSources: SourceFact[] };
  error?: string;
}> {
  const key = await getProviderKey("coingecko");
  const headers: Record<string, string> = {};
  if (key) headers["x-cg-demo-api-key"] = key;
  const res = await providerFetch<CoinGeckoDetail>(
    "coingecko",
    `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coinId)}?localization=false&tickers=true&market_data=true&community_data=false&developer_data=true&sparkline=false`,
    { timeoutMs: 20_000, ttlMs: 10 * 60_000, headers },
  );
  if (!res.ok || !res.data) return { error: res.error ?? "CoinGecko detail request failed" };
  return { partial: coingeckoDetailToPartial(res.data) };
}

function parseDollarString(v: unknown): number | undefined {
  if (typeof v !== "string") return toNum(v);
  return toNum(v.replace(/^\$/, "").replace(/,/g, ""));
}

export async function buildCoinGeckoCandidates(limit: number, detailLimit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
  detailFetches: number;
}> {
  const errors: string[] = [];
  const key = await getProviderKey("coingecko");
  const headers: Record<string, string> = {};
  if (key) headers["x-cg-demo-api-key"] = key;
  const res = await providerFetch<{
    coins?: {
      item?: {
        id?: string;
        name?: string;
        symbol?: string;
        thumb?: string;
        slug?: string;
        market_cap_rank?: number;
        data?: {
          price?: number | string;
          price_change_percentage_24h?: Record<string, number> | number;
          market_cap?: string;
          total_volume?: string;
        };
      };
    }[];
  }>("coingecko", "https://api.coingecko.com/api/v3/search/trending", {
    timeoutMs: 15_000,
    ttlMs: 5 * 60_000,
    headers,
  });
  if (!res.ok || !res.data) {
    return { candidates: [], errors: [`CoinGecko trending: ${res.error ?? "request failed"}`], integrationOk: false, detailFetches: 0 };
  }
  const items = (res.data.coins ?? []).map((c) => c.item).filter((i): i is NonNullable<typeof i> => Boolean(i?.id));
  const candidates: Candidate[] = [];
  let detailFetches = 0;
  for (const item of items.slice(0, Math.max(1, limit))) {
    const id = item.id as string;
    const data = item.data ?? {};
    const priceChange =
      typeof data.price_change_percentage_24h === "number"
        ? data.price_change_percentage_24h
        : data.price_change_percentage_24h?.usd;
    const base: Candidate = {
      name: cleanText(item.name, 120) ?? id,
      ticker: cleanTicker(item.symbol),
      chains: [],
      category: undefined,
      logoUrl: item.thumb,
      tokenStatus: "TOKEN",
      marketCap: parseDollarString(data.market_cap),
      volume24h: parseDollarString(data.total_volume),
      price: toNum(data.price),
      priceChange24h: toNum(priceChange),
      coingeckoId: id,
      coingeckoUrl: `https://www.coingecko.com/en/coins/${id}`,
      signals: ["coingecko_trending"],
      dataSources: [
        {
          field: "trending",
          value: `Trending on CoinGecko (rank #${item.market_cap_rank ?? "?"})`,
          sourceName: "CoinGecko",
          sourceUrl: `https://www.coingecko.com/en/coins/${id}`,
        },
      ],
      sources: ["CoinGecko"],
    };
    if (detailFetches < detailLimit) {
      const detail = await fetchCoinGeckoDetail(id);
      detailFetches += 1;
      if (detail.partial) {
        const merged = mergeCandidateObjects(base, {
          ...detail.partial,
          name: detail.partial.name ?? base.name,
          ticker: detail.partial.ticker ?? base.ticker,
          dataSources: [...base.dataSources, ...detail.partial.dataSources],
          sources: ["CoinGecko"],
        });
        candidates.push(merged);
        continue;
      }
      if (detail.error) errors.push(`CoinGecko detail (${id}): ${detail.error}`);
    }
    candidates.push(base);
  }
  return { candidates, errors, integrationOk: true, detailFetches };
}

interface LlamaProtocol {
  name?: string;
  symbol?: string | null;
  url?: string;
  description?: string;
  chain?: string;
  chains?: string[];
  category?: string;
  twitter?: string;
  logo?: string;
  audits?: string | number;
  listedAt?: number;
  tvl?: number;
  slug?: string;
  address?: string | null;
  gecko_id?: string | null;
  parentProtocol?: string | null;
}

export async function buildDefiLlamaCandidates(limit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
}> {
  const errors: string[] = [];
  const res = await providerFetch<LlamaProtocol[]>("defillama", "https://api.llama.fi/protocols", {
    timeoutMs: 30_000,
    ttlMs: 6 * 60 * 60_000,
  });
  if (!res.ok || !Array.isArray(res.data)) {
    return { candidates: [], errors: [`DefiLlama protocols: ${res.error ?? "request failed"}`], integrationOk: false };
  }
  const protocols = res.data
    .filter((p) => p.name && p.symbol && p.tvl && p.tvl >= 250_000 && p.tvl <= 1_500_000_000)
    .filter((p) => !/cex|exchange/i.test(p.category ?? ""))
    .sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));
  const picked = protocols.slice(0, Math.max(1, limit));
  const candidates: Candidate[] = [];
  for (const p of picked) {
    const name = cleanText(p.name, 120);
    const ticker = cleanTicker(p.symbol);
    if (!name || !ticker) continue;
    const chains = Array.from(
      new Set(
        [...(p.chains ?? []), p.chain]
          .filter((c): c is string => Boolean(c))
          .map((c) => normalizeChain(c) ?? c.toLowerCase()),
      ),
    ).filter((c) => c !== "multi-chain");
    const chain = chains[0];
    const twitter = p.twitter ? cleanHandle(p.twitter) : undefined;
    const sourceUrl = p.slug ? `https://defillama.com/protocol/${p.slug}` : "https://defillama.com/protocols";
    const audits = Number(p.audits ?? 0) || 0;
    candidates.push({
      name,
      ticker,
      chain,
      chains,
      category: mapDefiLlamaCategory(p.category, name, p.description),
      website: p.url && p.url.startsWith("http") ? p.url : undefined,
      xAccount: twitter,
      description: cleanText(p.description, 1200),
      logoUrl: p.logo,
      tokenStatus: ticker ? "TOKEN" : "UNKNOWN",
      tvl: toNum(p.tvl),
      coingeckoId: p.gecko_id ?? undefined,
      coingeckoUrl: p.gecko_id ? `https://www.coingecko.com/en/coins/${p.gecko_id}` : undefined,
      audits,
      signals: ["defillama_tracked"],
      dataSources: [
        {
          field: "tvl",
          value: `TVL ${Math.round(p.tvl ?? 0).toLocaleString("en-US")} USD`,
          sourceName: "DefiLlama",
          sourceUrl,
        },
        {
          field: "category",
          value: p.category ?? "Unknown",
          sourceName: "DefiLlama",
          sourceUrl,
        },
      ],
      sources: ["DefiLlama"],
    });
  }
  return { candidates, errors, integrationOk: true };
}

export function mergeCandidateObjects(a: Candidate, b: Partial<Candidate>): Candidate {
  const pick = <T>(x: T | undefined, y: T | undefined): T | undefined => (y !== undefined && y !== null && y !== "" ? y : x);
  const pairMap = new Map<string, TradingPairInfo>();
  for (const p of [...(a.tradingPairs ?? []), ...(b.tradingPairs ?? [])]) {
    const key = p.pairAddress || `${p.dexId}:${p.pair}`;
    const existing = pairMap.get(key);
    if (!existing || (p.liquidityUsd ?? 0) > (existing.liquidityUsd ?? 0)) pairMap.set(key, { ...existing, ...p });
  }
  const listingMap = new Map<string, CandidateListing>();
  for (const l of [...(a.listings ?? []), ...(b.listings ?? [])]) {
    const key = `${l.type}:${l.exchangeKey}`;
    const existing = listingMap.get(key);
    if (!existing) {
      listingMap.set(key, l);
    } else if (l.source === "coingecko" || (l.volume24h ?? 0) > (existing.volume24h ?? 0)) {
      listingMap.set(key, { ...existing, ...l });
    }
  }
  const sourceMap = new Map<string, SourceFact>();
  for (const d of [...a.dataSources, ...(b.dataSources ?? [])]) {
    sourceMap.set(`${d.field}:${d.sourceName}:${d.value}`, d);
  }
  const chains = Array.from(new Set([...(a.chains ?? []), ...(b.chains ?? [])].filter(Boolean)));
  return {
    name: pick(a.name, b.name) ?? a.name,
    ticker: pick(a.ticker, b.ticker),
    contractAddress: pick(a.contractAddress, b.contractAddress),
    chain: pick(a.chain, b.chain),
    chains,
    category: pick(a.category, b.category),
    website: pick(a.website, b.website),
    xAccount: pick(a.xAccount, b.xAccount),
    telegram: pick(a.telegram, b.telegram),
    discord: pick(a.discord, b.discord),
    githubUrl: pick(a.githubUrl, b.githubUrl),
    docsUrl: pick(a.docsUrl, b.docsUrl),
    description: a.description && a.description.length > (b.description?.length ?? 0) ? a.description : pick(b.description, a.description),
    logoUrl: pick(a.logoUrl, b.logoUrl),
    launchDate: b.launchDate ?? a.launchDate,
    tgeStatus: pick(a.tgeStatus, b.tgeStatus),
    tokenStatus: pick(a.tokenStatus, b.tokenStatus),
    marketCap: b.marketCap ?? a.marketCap,
    fdv: b.fdv ?? a.fdv,
    volume24h: b.volume24h ?? a.volume24h,
    liquidity: b.liquidity ?? a.liquidity,
    price: b.price ?? a.price,
    priceChange24h: b.priceChange24h ?? a.priceChange24h,
    tvl: b.tvl ?? a.tvl,
    dexscreenerUrl: pick(a.dexscreenerUrl, b.dexscreenerUrl),
    geckoterminalUrl: pick(a.geckoterminalUrl, b.geckoterminalUrl),
    coingeckoId: pick(a.coingeckoId, b.coingeckoId),
    coingeckoUrl: pick(a.coingeckoUrl, b.coingeckoUrl),
    coinmarketcapId: pick(a.coinmarketcapId, b.coinmarketcapId),
    coinmarketcapUrl: pick(a.coinmarketcapUrl, b.coinmarketcapUrl),
    dexCount: Math.max(a.dexCount ?? 0, b.dexCount ?? 0) || undefined,
    cexCount: pick(a.cexCount, b.cexCount),
    cexVerified: Boolean(a.cexVerified || b.cexVerified),
    tradingPairs: pairMap.size ? Array.from(pairMap.values()) : undefined,
    listings: listingMap.size ? Array.from(listingMap.values()) : undefined,
    audits: b.audits ?? a.audits,
    fundingTotal: b.fundingTotal ?? a.fundingTotal,
    fundingRounds: b.fundingRounds ?? a.fundingRounds,
    lastFundingAt: b.lastFundingAt ?? a.lastFundingAt,
    riskFlags: Array.from(new Set([...(a.riskFlags ?? []), ...(b.riskFlags ?? [])])),
    signals: Array.from(new Set([...(a.signals ?? []), ...(b.signals ?? [])])),
    dataSources: Array.from(sourceMap.values()),
    sources: Array.from(new Set([...(a.sources ?? []), ...(b.sources ?? [])])),
  };
}

export function candidateMergeKey(c: Candidate): string {
  if (c.chain && c.contractAddress) {
    return `${c.chain}:${c.contractAddress.toLowerCase()}`;
  }
  if (c.coingeckoId) return `cg:${c.coingeckoId}`;
  return `name:${c.name.toLowerCase().replace(/[^a-z0-9]/g, "")}:${(c.ticker ?? "").toLowerCase()}`;
}

export function mergeCandidates(list: Candidate[]): Candidate[] {
  const byContract = new Map<string, Candidate>();
  const mergedBySlug = new Map<string, Candidate>();
  for (const c of list) {
    const chainKey = c.chain && c.contractAddress ? `${c.chain}:${c.contractAddress.toLowerCase()}` : null;
    if (chainKey && byContract.has(chainKey)) {
      byContract.set(chainKey, mergeCandidateObjects(byContract.get(chainKey) as Candidate, c));
      continue;
    }
    const slugKey = c.coingeckoId ? `cg:${c.coingeckoId}` : `${c.name.toLowerCase().replace(/[^a-z0-9]/g, "")}:${(c.ticker ?? "").toLowerCase()}`;
    const existing = mergedBySlug.get(slugKey);
    if (existing) {
      const merged = mergeCandidateObjects(existing, c);
      mergedBySlug.set(slugKey, merged);
      if (merged.chain && merged.contractAddress) {
        byContract.set(`${merged.chain}:${merged.contractAddress.toLowerCase()}`, merged);
      }
      continue;
    }
    mergedBySlug.set(slugKey, c);
    if (chainKey) byContract.set(chainKey, c);
  }
  // Replace stale slug entries that later merged by contract
  const result = new Map<string, Candidate>();
  for (const c of Array.from(mergedBySlug.values()).concat(Array.from(byContract.values()))) {
    const key = c.chain && c.contractAddress ? `${c.chain}:${c.contractAddress.toLowerCase()}` : `cg:${c.coingeckoId ?? c.name.toLowerCase()}`;
    result.set(key, c);
  }
  return Array.from(result.values());
}
