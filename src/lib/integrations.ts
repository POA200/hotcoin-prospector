import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, keyHint } from "@/lib/crypto";
import { fetchWithStatus } from "@/lib/http";
import { getPlatformSettings } from "@/lib/hunter/settings";

export type ProviderId =
  | "dexscreener"
  | "geckoterminal"
  | "coingecko"
  | "coinmarketcap"
  | "defillama"
  | "coinpaprika"
  | "github"
  | "pagespeed"
  | "cryptolisting"
  | "feeds"
  | "alchemy"
  | "etherscan"
  | "gitcoin"
  | "openrouter"
  | "xapi"
  | "cryptorank"
  | "rootdata"
  | "hotcoin";

export type ProviderCategory =
  | "DATA"
  | "AI"
  | "CONTACT"
  | "EXCHANGE"
  | "DEVELOPMENT"
  | "BLOCKCHAIN"
  | "WEBSITE"
  | "FUNDING"
  | "FEEDS";

export interface ProviderDef {
  id: ProviderId;
  label: string;
  category: ProviderCategory;
  description: string;
  /** What this provider contributes to the platform. */
  contributes: string;
  /** Known limitations / constraints the user must understand. */
  limitations: string;
  dataCategories: string[];
  requiresKey: boolean;
  envVar?: string;
  docsUrl?: string;
  freeTier?: string;
  requestLimits?: string;
  enabledByDefault?: boolean;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: "dexscreener",
    label: "DexScreener",
    category: "DATA",
    description: "DEX pairs, token profiles, liquidity, volume and official project links.",
    contributes: "Newly published token profiles, DEX pair liquidity/volume and official social links for identity resolution.",
    limitations: "Public API only exposes DEX data; no CEX listings or team information. Cached and rate limited.",
    dataCategories: ["Token discovery", "DEX market data", "Project identity", "Social links"],
    requiresKey: false,
    docsUrl: "https://docs.dexscreener.com/",
    freeTier: "Public API, rate limited (~300 req/min)",
    requestLimits: "~300 requests/min (public, best-effort)",
    enabledByDefault: true,
  },
  {
    id: "geckoterminal",
    label: "GeckoTerminal",
    category: "DATA",
    description: "Trending and new pools across chains, DEX pair discovery and token metadata.",
    contributes: "Trending DEX pools across chains, token metadata and CoinGecko IDs for cross-source merging.",
    limitations: "Trending lists are sample-based, not exhaustive. Public rate limit is low (about 30 calls/min).",
    dataCategories: ["Token discovery", "DEX market data", "Trending pools"],
    requiresKey: false,
    docsUrl: "https://www.geckoterminal.com/dex-api",
    freeTier: "Public API, 30 calls/min",
    requestLimits: "30 calls/min",
    enabledByDefault: true,
  },
  {
    id: "coingecko",
    label: "CoinGecko",
    category: "DATA",
    description: "Coin market data, exchange tickers (CEX listings) and status updates.",
    contributes: "Trending coins, project descriptions, contracts, official links and CEX ticker cross-reference.",
    limitations: "Free/demo tier has low per-minute limits and partial ticker coverage; tickers can lag exchange announcements.",
    dataCategories: ["Token discovery", "Market data", "CEX listing cross-reference", "Project metadata"],
    requiresKey: false,
    envVar: "COINGECKO_API_KEY",
    docsUrl: "https://docs.coingecko.com/",
    freeTier: "Demo API works without key at low rate limits; Pro key increases limits",
    requestLimits: "Demo: ~30 calls/min; Pro key raises limits",
    enabledByDefault: true,
  },
  {
    id: "coinpaprika",
    label: "CoinPaprika",
    category: "DATA",
    description: "Independent coin directory, tickers, events and market data.",
    contributes: "Additional token discovery/verification, independent market metrics and event history to corroborate other sources.",
    limitations: "Public tier is rate limited and coverage of brand-new micro-cap tokens can lag. Not a funding or team database.",
    dataCategories: ["Token discovery", "Market data", "Token events", "Project metadata"],
    requiresKey: false,
    envVar: "COINPAPRIKA_API_KEY",
    docsUrl: "https://api.coinpaprika.com/",
    freeTier: "Free public API without key; optional key for higher limits",
    requestLimits: "Public tier rate limited; cache responses",
    enabledByDefault: true,
  },
  {
    id: "github",
    label: "GitHub REST API",
    category: "DEVELOPMENT",
    description: "Public repositories, organizations, commits, releases, issues and contributors.",
    contributes: "Verified development activity, frontend/product repositories and publicly listed contributor profiles as conservative contact signals.",
    limitations: "Unauthenticated GitHub API allows only 60 requests/hour and search is stricter. A personal access token is strongly recommended. Contributor identities are not decision-makers unless verified.",
    dataCategories: ["Development intelligence", "Repository activity", "Releases", "Contributors", "Project discovery"],
    requiresKey: false,
    envVar: "GITHUB_TOKEN",
    docsUrl: "https://docs.github.com/en/rest",
    freeTier: "Anonymous REST API: 60 requests/hour per IP; personal access token: 5,000 requests/hour",
    requestLimits: "60 req/hour anonymous · 5,000 req/hour with token",
    enabledByDefault: true,
  },
  {
    id: "pagespeed",
    label: "Google PageSpeed Insights",
    category: "WEBSITE",
    description: "Lighthouse performance, accessibility, SEO and best-practice audits for project websites.",
    contributes: "Verified mobile/desktop Lighthouse scores and Core Web Vitals evidence for website/frontend service gaps.",
    limitations: "Requires a Google API key; quota is per Google Cloud project and can be exhausted. Only audits public URLs — never private interfaces.",
    dataCategories: ["Website quality", "Performance", "Accessibility", "SEO", "Mobile experience"],
    requiresKey: true,
    envVar: "PAGESPEED_API_KEY",
    docsUrl: "https://developers.google.com/speed/docs/insights/v5/get-started",
    freeTier: "Free quota per Google Cloud project (key required)",
    requestLimits: "Per-key daily quota set in Google Cloud console",
    enabledByDefault: true,
  },
  {
    id: "cryptolisting",
    label: "CryptoListing.ws",
    category: "EXCHANGE",
    description: "Public JSON feed of recent exchange listing/caution/delisting announcements plus Atom blog feed.",
    contributes: "Exchange announcement signals matched to known project tickers, and public market-structure articles.",
    limitations: "The public JSON snapshot is a static recent-announcements file (not real-time) and only covers a limited set of exchanges. Real-time WebSocket access requires a separate key not used here.",
    dataCategories: ["Exchange announcements", "Listing events", "Activity signals"],
    requiresKey: false,
    docsUrl: "https://cryptolisting.ws/crypto-listing-api/",
    freeTier: "Public JSON snapshot and Atom feed, no key required",
    requestLimits: "Static file; poll no more than every few minutes",
    enabledByDefault: true,
  },
  {
    id: "feeds",
    label: "RSS / Atom & Project Blogs",
    category: "FEEDS",
    description: "Generic RSS/Atom feed parser for official project blogs and public announcement feeds.",
    contributes: "Product launches, partnerships, funding and hiring announcements published on project blogs/feeds, used as buying-intent signals.",
    limitations: "Only publicly published feed entries are read; projects without a feed cannot be monitored. Entry classification is heuristic and always linked to the source URL.",
    dataCategories: ["Activity & news", "Product launches", "Partnerships", "Funding announcements", "Hiring signals"],
    requiresKey: false,
    docsUrl: "https://www.rssboard.org/rss-specification",
    freeTier: "Public feeds, no key required",
    requestLimits: "Per-source; fetched with caching during research and monitoring",
    enabledByDefault: true,
  },
  {
    id: "etherscan",
    label: "Etherscan API (V2 multichain)",
    category: "BLOCKCHAIN",
    description: "Contract verification, source availability, token supply and recent transactions across supported EVM chains.",
    contributes: "Verified contract evidence, contract verification status and on-chain activity for EVM projects.",
    limitations: "Requires a free Etherscan API key. V2 covers supported Etherscan chains only; non-EVM chains (Solana, Sui, Aptos, TON, Stacks) are not supported. Free tier is rate limited.",
    dataCategories: ["Blockchain intelligence", "Contract verification", "On-chain activity"],
    requiresKey: true,
    envVar: "ETHERSCAN_API_KEY",
    docsUrl: "https://docs.etherscan.io/v2-migration",
    freeTier: "Free key: 5 calls/sec, 100,000 calls/day",
    requestLimits: "5 calls/sec · 100,000 calls/day (free tier)",
    enabledByDefault: true,
  },
  {
    id: "alchemy",
    label: "Alchemy",
    category: "BLOCKCHAIN",
    description: "JSON-RPC and token metadata APIs for supported EVM networks.",
    contributes: "Token metadata (name, symbol, decimals, logo) and native/token balances for public addresses.",
    limitations: "Requires an Alchemy API key. Compute-unit free tier varies by plan. EVM networks only.",
    dataCategories: ["Blockchain intelligence", "Token metadata", "On-chain balances"],
    requiresKey: true,
    envVar: "ALCHEMY_API_KEY",
    docsUrl: "https://docs.alchemy.com/reference/",
    freeTier: "Free tier with monthly compute-unit allowance (limits vary)",
    requestLimits: "Plan-dependent compute units per month",
    enabledByDefault: true,
  },
  {
    id: "gitcoin",
    label: "Gitcoin Grants (public)",
    category: "FUNDING",
    description: "Public Gitcoin grants ecosystem data when a public feed or API is reachable.",
    contributes: "Grant-funded ecosystem projects and funding evidence when a public Gitcoin grants feed is configured.",
    limitations: "Gitcoin's public grants indexer endpoints are not reliably reachable and have changed over time. Disabled by default; set GITCOIN_FEED_URL or the Gitcoin feed URL in Global Settings to a public grants JSON or RSS/Atom feed, then enable this provider. No scraping of private data.",
    dataCategories: ["Funding and ecosystem intelligence", "Grants", "Ecosystem project discovery"],
    requiresKey: false,
    envVar: "GITCOIN_FEED_URL",
    docsUrl: "https://www.gitcoin.co/",
    freeTier: "Public data only; feed URL must be supplied",
    requestLimits: "Depends on configured public feed",
    enabledByDefault: false,
  },
  {
    id: "openrouter",
    label: "OpenRouter (AI Research)",
    category: "AI",
    description:
      "AI project research reports, opportunity reasoning and personalised outreach drafts via any OpenAI-compatible endpoint (OpenRouter by default; set OPENROUTER_BASE_URL for OpenCode or another gateway).",
    contributes: "Structured AI reasoning, research reports, service-gap hypotheses (evidence-gated) and cold/warm pitch generation.",
    limitations: "Requires an API key and consumes model tokens. AI findings are clearly separated from verified source data and can never create evidence URLs outside collected sources.",
    dataCategories: ["AI research", "Opportunity reasoning", "Pitch generation"],
    requiresKey: true,
    envVar: "OPENROUTER_API_KEY",
    docsUrl: "https://openrouter.ai/docs",
    enabledByDefault: true,
  },
  {
    id: "xapi",
    label: "X (Twitter) API",
    category: "CONTACT",
    description: "Resolve and verify official X accounts and people. DM accessibility is never assumed without verification.",
    contributes: "X account/profile verification and DM accessibility evidence when configured.",
    limitations: "Requires paid X API access. Without a key, X links are recorded as unverified public channels and DMs are never assumed open.",
    dataCategories: ["Contact discovery", "X account verification", "DM availability evidence"],
    requiresKey: true,
    envVar: "X_BEARER_TOKEN",
    docsUrl: "https://docs.x.com/x-api",
    enabledByDefault: true,
  },
  {
    id: "cryptorank",
    label: "CryptoRank",
    category: "DATA",
    description: "Funding rounds and token unlock/listing intelligence when API access is configured.",
    contributes: "Funding round history and investor/token intelligence when configured.",
    limitations: "Requires a CryptoRank API key; availability depends on your plan.",
    dataCategories: ["Funding intelligence", "Market data"],
    requiresKey: true,
    envVar: "CRYPTORANK_API_KEY",
    docsUrl: "https://cryptorank.io/api",
    enabledByDefault: true,
  },
  {
    id: "rootdata",
    label: "RootData",
    category: "DATA",
    description: "Project directory, team and fundraising data through RootData's API where accessible.",
    contributes: "Project profile, team and fundraising data when API access is configured.",
    limitations: "Requires RootData API access; coverage and field availability depend on their API.",
    dataCategories: ["Project directory", "Team data", "Funding intelligence"],
    requiresKey: true,
    envVar: "ROOTDATA_API_KEY",
    docsUrl: "https://www.rootdata.com/",
    enabledByDefault: true,
  },
  {
    id: "coinmarketcap",
    label: "CoinMarketCap",
    category: "DATA",
    description: "Additional market data and exchange listing cross-reference.",
    contributes: "Market cap/volume verification and listing cross-reference when configured.",
    limitations: "Requires a CMC API key; free tier is limited.",
    dataCategories: ["Market data", "CEX listing cross-reference"],
    requiresKey: true,
    envVar: "CMC_API_KEY",
    docsUrl: "https://coinmarketcap.com/api/documentation/v1/",
    enabledByDefault: true,
  },
  {
    id: "hotcoin",
    label: "Hotcoin Official Listing Verification",
    category: "EXCHANGE",
    description:
      "Official Hotcoin spot markets, coin/contract metadata, and listing/delisting announcements used to verify listing status.",
    contributes: "Authoritative Hotcoin spot-market and announcement evidence for listing status verification.",
    limitations: "Hotcoin-specific; does not inform Hunter opportunity scoring beyond shared project identity.",
    dataCategories: ["Exchange listings", "Official announcements", "Listing verification"],
    requiresKey: false,
    docsUrl: "https://www.hotcoin.com/en_US/announcement/",
    freeTier: "Public endpoints",
    requestLimits: "Polite polling during scans",
    enabledByDefault: true,
  },
];

export function providerDef(id: string): ProviderDef | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

const DEFAULT_AI_BASE_URL = "https://openrouter.ai/api/v1";

export function openRouterBaseUrl(): string {
  const configured = process.env.OPENROUTER_BASE_URL?.trim();
  return (configured || DEFAULT_AI_BASE_URL).replace(/\/+$/, "");
}

function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isOpenRouterBaseUrl(url: string): boolean {
  const host = hostnameOf(url);
  return host === "openrouter.ai" || (host?.endsWith(".openrouter.ai") ?? false);
}

export function isOpenCodeBaseUrl(url: string): boolean {
  const host = hostnameOf(url);
  return host === "opencode.ai" || (host?.endsWith(".opencode.ai") ?? false);
}

export async function getProviderKey(id: ProviderId): Promise<string | null> {
  const def = providerDef(id);
  const row = await prisma.integrationState.findUnique({ where: { provider: id } }).catch(() => null);
  if (row?.encryptedKey) {
    const dec = decryptSecret(row.encryptedKey);
    if (dec) return dec;
  }
  if (def?.envVar && process.env[def.envVar]) return process.env[def.envVar] as string;
  return null;
}

export async function setProviderKey(id: ProviderId, apiKey: string | null): Promise<void> {
  const def = providerDef(id);
  if (!def) throw new Error(`Unknown provider ${id}`);
  const trimmed = (apiKey ?? "").trim();
  if (!trimmed) {
    await prisma.integrationState.upsert({
      where: { provider: id },
      create: { provider: id, label: def.label, category: def.category, requiresKey: def.requiresKey, status: "NOT_CONFIGURED" },
      update: { encryptedKey: null, keyHint: null, status: "NOT_CONFIGURED", lastError: null },
    });
    return;
  }
  await prisma.integrationState.upsert({
    where: { provider: id },
    create: {
      provider: id,
      label: def.label,
      category: def.category,
      requiresKey: def.requiresKey,
      encryptedKey: encryptSecret(trimmed),
      keyHint: keyHint(trimmed),
    },
    update: { encryptedKey: encryptSecret(trimmed), keyHint: keyHint(trimmed) },
  });
}

export async function isProviderEnabled(id: ProviderId): Promise<boolean> {
  const def = providerDef(id);
  const row = await prisma.integrationState.findUnique({ where: { provider: id } }).catch(() => null);
  if (row) return row.enabled;
  return def?.enabledByDefault ?? true;
}

export async function setProviderEnabled(id: ProviderId, enabled: boolean): Promise<void> {
  const def = providerDef(id);
  if (!def) throw new Error(`Unknown provider ${id}`);
  await prisma.integrationState.upsert({
    where: { provider: id },
    create: {
      provider: id,
      label: def.label,
      category: def.category,
      requiresKey: def.requiresKey,
      enabled,
      status: "NOT_CONFIGURED",
    },
    update: { enabled },
  });
}

export function isProviderConfigured(id: ProviderId, key: string | null): boolean {
  const def = providerDef(id);
  if (!def) return false;
  return !def.requiresKey || Boolean(key);
}

export async function recordProviderResult(
  id: ProviderId,
  result: { ok: boolean; status: number; error?: string; latencyMs: number },
): Promise<void> {
  const def = providerDef(id);
  if (!def) return;
  const now = new Date();
  const status = result.ok ? "CONNECTED" : result.status === 429 ? "RATE_LIMITED" : "ERROR";
  const data: {
    status: string;
    lastCheckedAt: Date;
    latencyMs: number;
    lastError: string | null;
    lastSuccessAt?: Date;
  } = {
    status,
    lastCheckedAt: now,
    latencyMs: result.latencyMs,
    lastError: result.ok ? null : result.error ?? "Unknown error",
  };
  if (result.ok) data.lastSuccessAt = now;
  try {
    await prisma.integrationState.upsert({
      where: { provider: id },
      create: {
        provider: id,
        label: def.label,
        category: def.category,
        requiresKey: def.requiresKey,
        ...data,
      },
      update: data,
    });
  } catch {
    // do not let status tracking break discovery
  }
}

export interface ProviderTestResult {
  ok: boolean;
  status: string;
  message: string;
  latencyMs: number;
}

export async function testProvider(id: ProviderId): Promise<ProviderTestResult> {
  const key = await getProviderKey(id);
  if (!(await isProviderEnabled(id))) {
    return { ok: false, status: "DISABLED", message: "Provider is disabled. Enable it in Data Sources first.", latencyMs: 0 };
  }
  if (!isProviderConfigured(id, key)) {
    return { ok: false, status: "NOT_CONFIGURED", message: "API key is not configured.", latencyMs: 0 };
  }
  const authHeaders = (): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {});
  let url = "";
  let headers: Record<string, string> = {};
  let accept = "application/json";

  switch (id) {
    case "dexscreener":
      url = "https://api.dexscreener.com/token-profiles/latest/v1";
      break;
    case "geckoterminal":
      url = "https://api.geckoterminal.com/api/v2/networks/trending_pools?page=1";
      accept = "application/json;version=20230302";
      break;
    case "coingecko":
      url = "https://api.coingecko.com/api/v3/ping";
      headers = key ? { "x-cg-demo-api-key": key } : {};
      break;
    case "coinmarketcap":
      url = "https://pro-api.coinmarketcap.com/v1/cryptocurrency/listings/latest?limit=1";
      headers = { "X-CMC_PRO_API_KEY": key ?? "" };
      break;
    case "defillama":
      url = "https://api.llama.fi/protocols";
      break;
    case "openrouter":
      url = `${openRouterBaseUrl()}/models`;
      headers = authHeaders();
      break;
    case "xapi":
      url = "https://api.x.com/2/users/by/username/X";
      headers = authHeaders();
      break;
    case "cryptorank":
      url = "https://api.cryptorank.io/v1/currencies?limit=1";
      headers = { "X-Api-Key": key ?? "" };
      break;
    case "rootdata":
      url = "https://api.rootdata.com/open/sch_project";
      headers = key ? { apikey: key } : {};
      break;
    case "hotcoin":
      url = "https://api.hotcoinfin.com/v1/common/symbols";
      break;
    case "coinpaprika":
      url = "https://api.coinpaprika.com/v1/tickers?limit=1";
      break;
    case "github":
      url = "https://api.github.com/rate_limit";
      headers = key
        ? { Authorization: `Bearer ${key}`, Accept: "application/vnd.github+json" }
        : { Accept: "application/vnd.github+json" };
      break;
    case "pagespeed":
      url = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent("https://example.com")}&strategy=mobile&category=performance&key=${encodeURIComponent(key ?? "")}`;
      break;
    case "cryptolisting":
      url =
        (await getPlatformSettings()).cryptoListingFeedUrl?.trim() ||
        "https://cryptolisting.ws/data/recent-announcements.json";
      break;
    case "feeds":
      url = "https://cryptolisting.ws/feed.xml";
      accept = "application/atom+xml, application/xml, text/xml";
      break;
    case "alchemy":
      url = `https://eth-mainnet.g.alchemy.com/v2/${encodeURIComponent(key ?? "")}`;
      headers = { "Content-Type": "application/json" };
      accept = "application/json";
      break;
    case "etherscan":
      url = `https://api.etherscan.io/v2/api?chainid=1&module=stats&action=ethsupply&apikey=${encodeURIComponent(key ?? "")}`;
      break;
    case "gitcoin": {
      const feedUrl =
        process.env.GITCOIN_FEED_URL?.trim() || (await getPlatformSettings()).gitcoinFeedUrl?.trim();
      if (!feedUrl) {
        return {
          ok: false,
          status: "NOT_CONFIGURED",
          message:
            "Gitcoin public indexer endpoints are not reliably available. Set GITCOIN_FEED_URL or configure the Gitcoin grants feed URL in Global Settings to enable this provider.",
          latencyMs: 0,
        };
      }
      url = feedUrl;
      accept = "application/json, application/atom+xml, application/rss+xml, application/xml, text/xml";
      break;
    }
  }

  const res = await fetchWithStatus(url, {
    headers,
    timeoutMs: id === "pagespeed" ? 45_000 : 12_000,
    ttlMs: 0,
    noCache: true,
    retries: 0,
    rateLimit: false,
    accept,
    ...(id === "alchemy"
      ? { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }) }
      : {}),
  });
  await recordProviderResult(id, res);
  if (res.ok) {
    return {
      ok: true,
      status: "CONNECTED",
      message: `Connected in ${res.latencyMs}ms`,
      latencyMs: res.latencyMs,
    };
  }
  return {
    ok: false,
    status: res.status === 429 ? "RATE_LIMITED" : "ERROR",
    message: res.error ?? `HTTP ${res.status}`,
    latencyMs: res.latencyMs,
  };
}

export interface IntegrationView {
  id: ProviderId;
  label: string;
  category: string;
  description: string;
  contributes: string;
  limitations: string;
  dataCategories: string[];
  requestLimits?: string;
  requiresKey: boolean;
  configured: boolean;
  enabled: boolean;
  enabledByDefault: boolean;
  keySource: "db" | "env" | "none";
  keyHint: string | null;
  status: string;
  lastCheckedAt: Date | null;
  lastSuccessAt: Date | null;
  lastError: string | null;
  latencyMs: number | null;
  docsUrl?: string;
  freeTier?: string;
  envVar?: string;
}

export async function listIntegrations(): Promise<IntegrationView[]> {
  const rows = await prisma.integrationState.findMany().catch(() => []);
  const byId = new Map(rows.map((r) => [r.provider, r]));
  const views: IntegrationView[] = [];
  for (const def of PROVIDERS) {
    const row = byId.get(def.id);
    const dbKey = row?.encryptedKey ? decryptSecret(row.encryptedKey) : null;
    const envKey = def.envVar ? process.env[def.envVar] ?? null : null;
    const key = dbKey ?? envKey;
    const configured = isProviderConfigured(def.id, key);
    const enabled = row ? row.enabled : def.enabledByDefault ?? true;
    const keySource = dbKey ? "db" : envKey ? "env" : "none";
    let status = row?.status ?? "NOT_CONFIGURED";
    if (!configured) status = "NOT_CONFIGURED";
    else if (status === "NOT_CONFIGURED") status = "NOT_TESTED";
    if (!enabled) status = "DISABLED";
    views.push({
      id: def.id,
      label: def.label,
      category: def.category,
      description: def.description,
      contributes: def.contributes,
      limitations: def.limitations,
      dataCategories: def.dataCategories,
      requestLimits: def.requestLimits,
      requiresKey: def.requiresKey,
      configured,
      enabled,
      enabledByDefault: def.enabledByDefault ?? true,
      keySource,
      keyHint: dbKey ? keyHint(dbKey) : envKey ? keyHint(envKey) : null,
      status,
      lastCheckedAt: row?.lastCheckedAt ?? null,
      lastSuccessAt: row?.lastSuccessAt ?? null,
      lastError: row?.lastError ?? null,
      latencyMs: row?.latencyMs ?? null,
      docsUrl: def.docsUrl,
      freeTier: def.freeTier,
      envVar: def.envVar,
    });
  }
  return views;
}
