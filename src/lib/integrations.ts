import { prisma } from "@/lib/prisma";
import { decryptSecret, encryptSecret, keyHint } from "@/lib/crypto";
import { fetchWithStatus } from "@/lib/http";

export type ProviderId =
  | "dexscreener"
  | "geckoterminal"
  | "coingecko"
  | "coinmarketcap"
  | "defillama"
  | "openrouter"
  | "xapi"
  | "cryptorank"
  | "rootdata"
  | "hotcoin";

export interface ProviderDef {
  id: ProviderId;
  label: string;
  category: "DATA" | "AI" | "CONTACT" | "EXCHANGE";
  description: string;
  requiresKey: boolean;
  envVar?: string;
  docsUrl?: string;
  freeTier?: string;
}

export const PROVIDERS: ProviderDef[] = [
  {
    id: "dexscreener",
    label: "DexScreener",
    category: "DATA",
    description: "DEX pairs, token profiles, liquidity, volume and official project links.",
    requiresKey: false,
    docsUrl: "https://docs.dexscreener.com/",
    freeTier: "Public API, rate limited (~300 req/min)",
  },
  {
    id: "geckoterminal",
    label: "GeckoTerminal",
    category: "DATA",
    description: "Trending and new pools across chains, DEX pair discovery and token metadata.",
    requiresKey: false,
    docsUrl: "https://www.geckoterminal.com/dex-api",
    freeTier: "Public API, 30 calls/min",
  },
  {
    id: "coingecko",
    label: "CoinGecko",
    category: "DATA",
    description: "Coin market data, exchange tickers (CEX listings) and status updates.",
    requiresKey: false,
    envVar: "COINGECKO_API_KEY",
    docsUrl: "https://docs.coingecko.com/",
    freeTier: "Demo API works without key at low rate limits; Pro key increases limits",
  },
  {
    id: "coinmarketcap",
    label: "CoinMarketCap",
    category: "DATA",
    description: "Additional market data and exchange listing cross-reference.",
    requiresKey: true,
    envVar: "CMC_API_KEY",
    docsUrl: "https://coinmarketcap.com/api/documentation/v1/",
  },
  {
    id: "defillama",
    label: "DefiLlama",
    category: "DATA",
    description: "Protocol TVL, categories, chains, audits and funding info where available.",
    requiresKey: false,
    envVar: "DEFILLAMA_API_KEY",
    docsUrl: "https://defillama.com/docs/api",
    freeTier: "Free API for /protocols and TVL endpoints",
  },
  {
    id: "openrouter",
    label: "OpenRouter (AI Research)",
    category: "AI",
    description:
      "AI project research reports and personalised X DM drafts via any OpenAI-compatible endpoint (OpenRouter by default; set OPENROUTER_BASE_URL for OpenCode or another gateway).",
    requiresKey: true,
    envVar: "OPENROUTER_API_KEY",
    docsUrl: "https://openrouter.ai/docs",
  },
  {
    id: "xapi",
    label: "X (Twitter) API",
    category: "CONTACT",
    description: "Resolve and verify official X accounts and people. DM accessibility is never assumed without verification.",
    requiresKey: true,
    envVar: "X_BEARER_TOKEN",
    docsUrl: "https://docs.x.com/x-api",
  },
  {
    id: "cryptorank",
    label: "CryptoRank",
    category: "DATA",
    description: "Funding rounds and token unlock/listing intelligence when API access is configured.",
    requiresKey: true,
    envVar: "CRYPTORANK_API_KEY",
    docsUrl: "https://cryptorank.io/api",
  },
  {
    id: "rootdata",
    label: "RootData",
    category: "DATA",
    description: "Project directory, team and fundraising data through RootData's API where accessible.",
    requiresKey: true,
    envVar: "ROOTDATA_API_KEY",
    docsUrl: "https://www.rootdata.com/",
  },
  {
    id: "hotcoin",
    label: "Hotcoin Official Listing Verification",
    category: "EXCHANGE",
    description:
      "Official Hotcoin spot markets, coin/contract metadata, and listing/delisting announcements used to verify listing status.",
    requiresKey: false,
    docsUrl: "https://www.hotcoin.com/en_US/announcement/",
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
  }

  const res = await fetchWithStatus(url, {
    headers,
    timeoutMs: 12_000,
    ttlMs: 0,
    noCache: true,
    retries: 0,
    rateLimit: false,
    accept,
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
  requiresKey: boolean;
  configured: boolean;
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
    const keySource = dbKey ? "db" : envKey ? "env" : "none";
    let status = row?.status ?? "NOT_CONFIGURED";
    if (!configured) status = "NOT_CONFIGURED";
    else if (status === "NOT_CONFIGURED") status = "NOT_TESTED";
    views.push({
      id: def.id,
      label: def.label,
      category: def.category,
      description: def.description,
      requiresKey: def.requiresKey,
      configured,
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
