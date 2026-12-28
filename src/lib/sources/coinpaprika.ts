import { fetchWithStatus } from "@/lib/http";
import { getProviderKey, recordProviderResult } from "@/lib/integrations";
import { inferCategory, type Candidate, type SourceFact } from "@/lib/providers";

const BASE = "https://api.coinpaprika.com/v1";

interface CoinPaprikaCoin {
  id?: string;
  name?: string;
  symbol?: string;
  rank?: number;
  is_new?: boolean;
  is_active?: boolean;
  type?: string;
  started_at?: string | null;
  logo?: string;
  tags?: { id?: string; name?: string }[];
}

interface CoinPaprikaQuote {
  price?: number;
  volume_24h?: number;
  market_cap?: number;
  percent_change_24h?: number;
  percent_change_7d?: number;
}

interface CoinPaprikaTicker {
  id?: string;
  name?: string;
  symbol?: string;
  rank?: number;
  first_data_at?: string;
  quotes?: { USD?: CoinPaprikaQuote };
}

export interface CoinPaprikaDetail {
  id?: string;
  name?: string;
  symbol?: string;
  rank?: number;
  description?: string;
  started_at?: string | null;
  is_active?: boolean;
  is_new?: boolean;
  type?: string;
  tags?: { name?: string }[];
  team?: { id?: string; name?: string; position?: string }[];
  links?: {
    website?: string[];
    twitter?: string[];
    source_code?: string[];
    reddit?: string[];
    telegram?: string[];
    linkedin?: string[];
  };
  open_source?: boolean;
  development_status?: string;
  org_structure?: string;
  proof_type?: string;
  hash_algorithm?: string;
}

async function cpHeaders(): Promise<Record<string, string>> {
  const key = await getProviderKey("coinpaprika");
  return key ? { Authorization: `Bearer ${key}` } : {};
}

async function cpGet<T>(
  url: string,
  opts: { ttlMs?: number; timeoutMs?: number } = {},
): Promise<{ ok: boolean; data?: T; status: number; error?: string }> {
  const headers = await cpHeaders();
  const res = await fetchWithStatus<T>(url, {
    headers,
    timeoutMs: opts.timeoutMs ?? 20_000,
    ttlMs: opts.ttlMs ?? 10 * 60_000,
    retries: 1,
  });
  await recordProviderResult("coinpaprika", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error,
    latencyMs: res.latencyMs,
  });
  return { ok: res.ok, data: res.data, status: res.status, error: res.error };
}

export async function searchCoinPaprikaCurrencies(
  query: string,
): Promise<{ results: CoinPaprikaCoin[]; error?: string }> {
  if (!query.trim()) return { results: [] };
  const res = await cpGet<{ currencies?: CoinPaprikaCoin[] }>(
    `${BASE}/search/?q=${encodeURIComponent(query.trim())}&c=currencies&limit=8`,
    { ttlMs: 30 * 60_000 },
  );
  if (!res.ok || !res.data) return { results: [], error: res.error ?? "CoinPaprika search failed" };
  return { results: res.data.currencies ?? [] };
}

export async function fetchCoinPaprikaTicker(id: string): Promise<CoinPaprikaTicker | null> {
  const res = await cpGet<CoinPaprikaTicker>(`${BASE}/tickers/${encodeURIComponent(id)}?quotes=USD`, {
    ttlMs: 10 * 60_000,
  });
  return res.ok && res.data ? res.data : null;
}

export async function fetchCoinPaprikaDetail(id: string): Promise<CoinPaprikaDetail | null> {
  const res = await cpGet<CoinPaprikaDetail>(`${BASE}/coins/${encodeURIComponent(id)}`, {
    ttlMs: 12 * 60 * 60_000,
  });
  return res.ok && res.data ? res.data : null;
}

function similarity(a: string, b: string): number {
  return a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "") ? 1 : 0;
}

export interface CoinPaprikaEnrichment {
  id: string;
  name?: string;
  ticker?: string;
  price?: number;
  marketCap?: number;
  volume24h?: number;
  priceChange24h?: number;
  website?: string;
  xAccount?: string;
  githubUrl?: string;
  description?: string;
  launchDate?: Date;
  category?: string;
  team: { name: string; position?: string }[];
  developmentStatus?: string;
  sourceUrl: string;
}

export async function enrichProjectWithCoinPaprika(input: {
  name: string;
  ticker?: string | null;
}): Promise<{ data?: CoinPaprikaEnrichment; error?: string }> {
  const queries = [input.ticker ?? "", input.name].filter((q) => q.trim().length > 1);
  let match: CoinPaprikaCoin | undefined;
  for (const q of queries) {
    const { results, error } = await searchCoinPaprikaCurrencies(q);
    if (error) return { error };
    match = results.find(
      (r) =>
        (input.ticker && similarity(r.symbol ?? "", input.ticker) === 1) ||
        similarity(r.name ?? "", input.name) === 1,
    );
    if (match) break;
    if (!match && results.length > 0) match = results[0];
  }
  if (!match?.id) return { error: "No matching CoinPaprika coin found" };

  const [ticker, detail] = await Promise.all([
    fetchCoinPaprikaTicker(match.id),
    fetchCoinPaprikaDetail(match.id),
  ]);
  const usd = ticker?.quotes?.USD;
  const website = detail?.links?.website?.find((u) => /^https?:\/\//i.test(u));
  const github = detail?.links?.source_code?.find((u) => /github\.com/i.test(u));
  const xRaw = detail?.links?.twitter?.[0]?.trim();
  const xAccount = xRaw ? xRaw.replace(/^@/, "").replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").split(/[/?#]/)[0] : undefined;
  const tags = (detail?.tags ?? []).map((t) => t.name).filter((v): v is string => Boolean(v));
  const launchDate = detail?.started_at ? new Date(detail.started_at) : undefined;
  return {
    data: {
      id: match.id,
      name: detail?.name ?? match.name,
      ticker: detail?.symbol ?? match.symbol,
      price: usd?.price,
      marketCap: usd?.market_cap,
      volume24h: usd?.volume_24h,
      priceChange24h: usd?.percent_change_24h,
      website,
      xAccount,
      githubUrl: github,
      description: detail?.description?.slice(0, 2000),
      launchDate: launchDate && !Number.isNaN(launchDate.getTime()) ? launchDate : undefined,
      category: inferCategory([...(tags.length ? tags : []), detail?.description, inferCategory([detail?.description])]),
      team: (detail?.team ?? [])
        .filter((t): t is { name: string; position?: string } => Boolean(t.name))
        .slice(0, 8)
        .map((t) => ({ name: t.name as string, position: t.position ?? undefined })),
      developmentStatus: detail?.development_status,
      sourceUrl: `https://coinpaprika.com/coin/${match.id}/`,
    },
  };
}

export async function buildCoinPaprikaCandidates(limit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
}> {
  const errors: string[] = [];
  // The full coin directory is large; cache for 12h. It is the only endpoint exposing is_new.
  const res = await cpGet<CoinPaprikaCoin[]>(`${BASE}/coins`, { ttlMs: 12 * 60 * 60_000, timeoutMs: 30_000 });
  if (!res.ok || !Array.isArray(res.data)) {
    return { candidates: [], errors: [`CoinPaprika coins: ${res.error ?? "request failed"}`], integrationOk: false };
  }
  const newCoins = res.data
    .filter((c) => c.id && c.name && c.symbol && c.is_new && c.is_active)
    .slice(0, Math.max(1, limit));
  const candidates: Candidate[] = [];
  for (const coin of newCoins) {
    const id = coin.id as string;
    const tickerData = await fetchCoinPaprikaTicker(id);
    const usd = tickerData?.quotes?.USD;
    const sourceUrl = `https://coinpaprika.com/coin/${id}/`;
    const launch = coin.started_at ? new Date(coin.started_at) : undefined;
    const dataSources: SourceFact[] = [
      {
        field: "coinpaprika",
        value: `Newly listed on CoinPaprika${usd?.market_cap ? ` · market cap $${Math.round(usd.market_cap).toLocaleString("en-US")}` : ""}${usd?.volume_24h ? ` · 24h volume $${Math.round(usd.volume_24h).toLocaleString("en-US")}` : ""}`,
        sourceName: "CoinPaprika",
        sourceUrl,
      },
    ];
    candidates.push({
      name: coin.name as string,
      ticker: coin.symbol?.toUpperCase(),
      chains: [],
      category: inferCategory([(coin.tags ?? []).map((t) => t.name ?? "").join(" "), coin.type]),
      description: undefined,
      logoUrl: coin.logo,
      launchDate: launch && !Number.isNaN(launch.getTime()) ? launch : undefined,
      tokenStatus: "TOKEN",
      marketCap: usd?.market_cap,
      volume24h: usd?.volume_24h,
      price: usd?.price,
      priceChange24h: usd?.percent_change_24h,
      signals: ["coinpaprika_new"],
      dataSources,
      sources: ["CoinPaprika"],
    });
  }
  return { candidates, errors, integrationOk: true };
}
