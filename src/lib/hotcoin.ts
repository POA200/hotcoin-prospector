import { fetchWithStatus } from "@/lib/http";

export const HOTCOIN_STATUSES = [
  "NEVER_LISTED",
  "CURRENTLY_LISTED",
  "PREVIOUSLY_LISTED_DELISTED",
  "UNVERIFIED",
] as const;

export type HotcoinStatus = (typeof HOTCOIN_STATUSES)[number];
export type HotcoinTradingStatus = "ACTIVE" | "NOT_TRADING" | "UNKNOWN";
export type HotcoinAnnouncementKind = "SPOT_LISTING" | "SPOT_DELISTING" | "OTHER";

export interface HotcoinProjectIdentity {
  name: string;
  ticker?: string | null;
  contractAddress?: string | null;
  chain?: string | null;
  chains?: string[] | string | null;
}

export interface HotcoinMarketContract {
  address: string;
  normalizedAddress: string;
  network: string | null;
  networkRaw: string | null;
  web3ChainId: number | null;
}

export interface HotcoinSpotMarket {
  baseSymbol: string;
  normalizedBase: string;
  quoteSymbol: string;
  pair: string;
  symbol: string;
  isOpen: boolean;
  listingTime: Date | null;
  fullName: string | null;
  contracts: HotcoinMarketContract[];
  networks: string[];
  sources: string[];
}

export interface HotcoinMarketsSnapshot {
  ok: boolean;
  markets: HotcoinSpotMarket[];
  errors: string[];
  fetchedAt: Date;
  sources: string[];
}

export interface HotcoinAnnouncement {
  slug: string;
  url: string;
  title: string;
  publishedAt: Date | null;
  kind: HotcoinAnnouncementKind;
  text: string;
  contracts: string[];
  networks: string[];
  symbols: string[];
  source: string;
}

export interface HotcoinAnnouncementSearchHit {
  slug: string;
  url: string;
  title: string;
  content: string;
  catalogTitles: string[];
  publishedAt: Date | null;
  kind: HotcoinAnnouncementKind;
}

export interface HotcoinSearchResponse {
  ok: boolean;
  hits: HotcoinAnnouncementSearchHit[];
  error?: string;
}

export interface HotcoinPageResponse {
  ok: boolean;
  announcement?: HotcoinAnnouncement;
  error?: string;
}

export interface HotcoinVerificationContext {
  markets: HotcoinMarketsSnapshot;
  search: (query: string) => Promise<HotcoinSearchResponse>;
  fetchAnnouncement: (hit: HotcoinAnnouncementSearchHit) => Promise<HotcoinPageResponse>;
}

export interface HotcoinEvaluationInput {
  project: HotcoinProjectIdentity;
  markets: HotcoinSpotMarket[];
  marketsOk: boolean;
  listingAnnouncements: HotcoinAnnouncement[];
  delistingAnnouncements: HotcoinAnnouncement[];
  announcementsOk: boolean;
  marketErrors?: string[];
  announcementErrors?: string[];
  verifiedAt?: Date;
}

export interface HotcoinVerificationResult {
  status: HotcoinStatus;
  tradingStatus: HotcoinTradingStatus;
  announcementUrl: string | null;
  announcementDate: Date | null;
  announcementTitle: string | null;
  delistingUrl: string | null;
  delistingDate: Date | null;
  contractMatched: string | null;
  networkMatched: string | null;
  symbolUsed: string | null;
  pair: string | null;
  evidence: string;
  sources: string[];
  verifiedAt: Date;
  errors: string[];
}

export const HOTCOIN_SYMBOLS_URL = "https://api.hotcoinfin.com/v1/common/symbols";
export const HOTCOIN_SPOT_SYMBOLS_URL = "https://www.hotcoin.com/hk-web/symbol/list?lang=en_US";
export const HOTCOIN_COIN_INFO_URL = "https://www.hotcoin.com/hk-web/coinInfo/list?lang=en_US";
export const HOTCOIN_SEARCH_URL = "https://www.hotcoin.com/hk-web/support/search";
export const HOTCOIN_ANNOUNCEMENT_BASE = "https://www.hotcoin.com/en_US/announcement/";
export const HOTCOIN_ANNOUNCEMENT_SITEMAP_URL = "https://www.hotcoin.com/notice-en_US-sitemap.xml";

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const SEARCH_TIMEOUT_MS = 15_000;
const PAGE_TIMEOUT_MS = 20_000;

let nextHotcoinRequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function hotcoinFetch<T>(
  url: string,
  options: { timeoutMs: number; ttlMs?: number; accept?: string; cacheKey?: string } = { timeoutMs: 15_000 },
) {
  const now = Date.now();
  const waitMs = Math.max(0, nextHotcoinRequestAt - now);
  nextHotcoinRequestAt = Math.max(now, nextHotcoinRequestAt) + 80;
  if (waitMs > 0) await sleep(waitMs);
  return fetchWithStatus<T>(url, {
    timeoutMs: options.timeoutMs,
    ttlMs: options.ttlMs,
    accept: options.accept,
    cacheKey: options.cacheKey,
    rateLimit: false,
    retries: 1,
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      "Accept-Language": "en-US,en;q=0.9",
    },
  });
}

export function normalizeTicker(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toUpperCase()
    .replace(/^\$+/, "")
    .replace(/[^A-Z0-9]/g, "");
}

export function normalizeName(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

export function normalizeContractAddress(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return "";
  if (/^0x[0-9a-fA-F]{40,64}$/.test(trimmed)) return trimmed.toLowerCase();
  return trimmed;
}

function contractsEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizeContractAddress(a);
  const nb = normalizeContractAddress(b);
  if (!na || !nb) return false;
  if (/^0x/i.test(na) && /^0x/i.test(nb)) return na.toLowerCase() === nb.toLowerCase();
  return na === nb;
}

export function isLikelyContractAddress(value: string | null | undefined): boolean {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return false;
  if (/^0x[0-9a-fA-F]{40,64}$/.test(trimmed)) return true;
  if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(trimmed)) return true;
  if (/^(?:bc1|tb1)[a-z0-9]{20,70}$/i.test(trimmed)) return true;
  if (/^(?:EQ|UQ)[A-Za-z0-9_-]{20,60}$/.test(trimmed)) return true;
  return false;
}

const NETWORK_PATTERNS: { re: RegExp; key: string }[] = [
  { re: /bnb\s*smart\s*chain|\bbep[\s-]?20\b|\bbsc\b/i, key: "bsc" },
  { re: /ethereum|\berc[\s-]?20\b|\beth\b/i, key: "ethereum" },
  { re: /solana|\bspl\b/i, key: "solana" },
  { re: /arbitrum|arbiscan/i, key: "arbitrum" },
  { re: /optimism|optimistic\.etherscan|\bop\b/i, key: "optimism" },
  { re: /polygon|polygonscan|\bmatic\b/i, key: "polygon" },
  { re: /\bavax\b|avalanche|snowtrace/i, key: "avalanche" },
  { re: /\btron\b|\btrc[\s-]?20\b|tronscan/i, key: "tron" },
  { re: /robinhood/i, key: "robinhood" },
  { re: /\bink\b/i, key: "ink" },
  { re: /\bsui\b/i, key: "sui" },
  { re: /aptos|\bapt\b/i, key: "aptos" },
  { re: /the\s*open\s*network|tonscan/i, key: "ton" },
  { re: /basescan/i, key: "base" },
  { re: /\bbase\b/i, key: "base" },
  { re: /bitcoin|\bbtc\b/i, key: "bitcoin" },
  { re: /chiliz/i, key: "chiliz" },
  { re: /zcash/i, key: "zcash" },
  { re: /pi\s*network/i, key: "pi" },
];

export function canonicalNetwork(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  for (const pattern of NETWORK_PATTERNS) {
    if (pattern.re.test(raw)) return pattern.key || null;
  }
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || null;
}

function projectChainKeys(project: HotcoinProjectIdentity): string[] {
  const raw = [project.chain, ...(Array.isArray(project.chains) ? project.chains : project.chains ? [project.chains] : [])];
  const keys = new Set<string>();
  for (const value of raw) {
    const key = canonicalNetwork(value);
    if (key) keys.add(key);
  }
  return Array.from(keys);
}

function networkMatchesProject(project: HotcoinProjectIdentity, network: string | null | undefined): boolean {
  const target = canonicalNetwork(network);
  if (!target) return false;
  const chains = projectChainKeys(project);
  return chains.includes(target);
}

const EXPLORER_NETWORKS: { re: RegExp; key: string }[] = [
  { re: /bscscan\.com/i, key: "bsc" },
  { re: /(?:^|[^a-z])etherscan\.io/i, key: "ethereum" },
  { re: /basescan\.org/i, key: "base" },
  { re: /arbiscan\.io/i, key: "arbitrum" },
  { re: /optimistic\.etherscan\.io/i, key: "optimism" },
  { re: /polygonscan\.com/i, key: "polygon" },
  { re: /snowtrace\.io/i, key: "avalanche" },
  { re: /solscan\.io|explorer\.solana\.com/i, key: "solana" },
  { re: /tronscan\.org/i, key: "tron" },
  { re: /suiscan\.xyz|suivision\.xyz/i, key: "sui" },
  { re: /aptoscan\.com|explorer\.aptoslabs\.com/i, key: "aptos" },
  { re: /tonscan\.org|tonviewer\.com/i, key: "ton" },
];

function extractNetworks(text: string): string[] {
  const found = new Set<string>();
  for (const pattern of EXPLORER_NETWORKS) {
    if (pattern.re.test(text)) found.add(pattern.key);
  }
  const labelRe = /(?:token\s*type|network|blockchain|chain)\s*[:：]\s*([A-Za-z0-9 ()/_+.-]{2,50})/gi;
  for (const match of text.matchAll(labelRe)) {
    const key = canonicalNetwork(match[1]);
    if (key) found.add(key);
  }
  for (const pattern of NETWORK_PATTERNS) {
    if (pattern.re.test(text)) found.add(pattern.key);
  }
  if (/\bBase\b/.test(text)) found.add("base");
  if (/\bTON\b/.test(text)) found.add("ton");
  return Array.from(found);
}

function extractContractAddresses(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(/0x[0-9a-fA-F]{40,64}\b/g)) {
    found.add(normalizeContractAddress(match[0]));
  }
  const explorerRe =
    /(?:solscan\.io\/token\/|explorer\.solana\.com\/token\/|suiscan\.xyz\/coin\/|suivision\.xyz\/account\/|aptoscan\.com\/account\/|tonscan\.org\/address\/|tronscan\.org\/token\/|bscscan\.com\/token\/|etherscan\.io\/token\/|basescan\.org\/token\/|arbiscan\.io\/token\/|polygonscan\.com\/token\/)([A-Za-z0-9:_-]{20,80})/gi;
  for (const match of text.matchAll(explorerRe)) {
    const candidate = match[1].split(/[?#&\s]/)[0];
    if (isLikelyContractAddress(candidate)) found.add(normalizeContractAddress(candidate));
  }
  const labelledRe = /contract(?:\s*address)?\s*[:：]\s*([A-Za-z0-9:_-]{25,80})/gi;
  for (const match of text.matchAll(labelledRe)) {
    const candidate = match[1].replace(/[.,;]+$/, "");
    if (isLikelyContractAddress(candidate)) found.add(normalizeContractAddress(candidate));
  }
  return Array.from(found);
}

const TICKER_TOKEN_STOPWORDS = new Set([
  "HOTCOIN",
  "ANNOUNCEMENT",
  "LISTING",
  "DELISTING",
  "DELIST",
  "LIST",
  "WILL",
  "SPOT",
  "USDT",
  "USDC",
  "USD",
  "BTC",
  "ETH",
  "BUSD",
  "TRADING",
  "PAIR",
  "PAIRS",
  "SELECTED",
  "THE",
  "AND",
  "FOR",
  "NEW",
  "API",
  "FAQ",
  "VIP",
  "WALLET",
  "RESERVE",
  "FUND",
  "ADDRESSES",
  "BLOCKCHAIN",
  "FUTURES",
  "PERPETUAL",
  "LAUNCH",
  "OPENING",
  "DEPOSIT",
  "WITHDRAWAL",
  "MAINTENANCE",
  "SYSTEM",
  "UPDATE",
  "SUPPORT",
  "TOKEN",
  "TOKENS",
  "ALERT",
  "SECURITY",
]);

function extractSymbols(title: string, text: string): string[] {
  const found = new Set<string>();
  const pairRe = /\b([A-Za-z0-9$._-]{1,20})\s*\/\s*(?:USDT|USDC|BTC|ETH|USD|EUR|BUSD)\b/gi;
  for (const match of text.matchAll(pairRe)) {
    const symbol = normalizeTicker(match[1]);
    if (symbol.length >= 1) found.add(symbol);
  }
  for (const match of title.matchAll(/\$([A-Za-z0-9._-]{1,20})/g)) {
    const symbol = normalizeTicker(match[1]);
    if (symbol) found.add(symbol);
  }
  for (const match of title.matchAll(/\(([A-Za-z0-9$._-]{1,20})\)/g)) {
    const symbol = normalizeTicker(match[1]);
    if (symbol.length >= 2 && !TICKER_TOKEN_STOPWORDS.has(symbol)) found.add(symbol);
  }
  for (const match of title.matchAll(/\b[A-Z][A-Z0-9]{1,15}\b/g)) {
    const symbol = normalizeTicker(match[0]);
    if (symbol.length >= 2 && !TICKER_TOKEN_STOPWORDS.has(symbol)) found.add(symbol);
  }
  const titlePatterns = [
    /(?:listing|list|lists)\s+of\s+(?:the\s+)?([A-Za-z0-9$._-]{1,24})/gi,
    /opening[^.]{0,80}?\bof\s+(?:the\s+)?([A-Za-z0-9$._-]{1,24})/gi,
    /will\s+list\s+([A-Za-z0-9$._-]{1,24})/gi,
  ];
  for (const pattern of titlePatterns) {
    for (const match of title.matchAll(pattern)) {
      const symbol = normalizeTicker(match[1]);
      if (symbol.length >= 2 && !TICKER_TOKEN_STOPWORDS.has(symbol)) found.add(symbol);
    }
  }
  return Array.from(found);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)));
}

export function stripHtml(input: string | null | undefined): string {
  return decodeHtmlEntities(
    String(input ?? "")
      .replace(/<\/?(?:font|mark|em|strong|b|i)\b[^>]*>/gi, "")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function htmlToText(html: string): string {
  const withoutScripts = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ");
  return decodeHtmlEntities(
    withoutScripts
      .replace(/<\/?(?:font|mark)\b[^>]*>/gi, "")
      .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function parseCatalogTitles(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === "object" && item && "title" in item ? String((item as { title?: unknown }).title ?? "") : ""))
      .filter(Boolean);
  }
  const raw = String(value ?? "");
  const titles: string[] = [];
  for (const match of raw.matchAll(/['"]title['"]\s*:\s*['"]([^'"]+)['"]/g)) {
    if (match[1]) titles.push(match[1]);
  }
  return titles;
}

function parseTimestamp(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (Number.isFinite(num) && num > 0) {
    const ms = num < 10_000_000_000 ? num * 1000 : num;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function classifyAnnouncement(
  title: string,
  catalogTitles: string[] = [],
  text = "",
): HotcoinAnnouncementKind {
  const titleLower = title.toLowerCase();
  const catalogs = catalogTitles.map((c) => c.toLowerCase()).join(" ");
  const contentLower = text.toLowerCase();
  const futuresSignal =
    /\b(?:perpetual|futures?|contracts?)\b/.test(titleLower) ||
    /new futures|perpetual futures/.test(catalogs);
  if (futuresSignal) return "OTHER";
  const delistSignal =
    /removal notice|delist/.test(catalogs) ||
    /\b(?:will\s+delist|delisting|delist|removal|removing\s+trading|suspension\s+of\s+trading)\b/.test(titleLower);
  if (delistSignal) return "SPOT_DELISTING";
  if (/\b(?:will\s+delist|delisting|delist)\b/.test(contentLower) && !/\blist(?:ing)?\b/.test(titleLower)) {
    return "SPOT_DELISTING";
  }
  const listingSignal =
    /new spot trading pairs|spot trading pairs|new listing/.test(catalogs) ||
    /(?:announcement\s+on\s+the\s+listing|listing\s+of|will\s+list|will\s+open|opening[^.]{0,80}?trading|launch\s+of)/.test(
      titleLower,
    );
  if (listingSignal) return "SPOT_LISTING";
  if (/\blist(?:ing)?\b/.test(titleLower) && /\b(?:spot|trading\s+pair|usdt)\b/.test(contentLower)) {
    return "SPOT_LISTING";
  }
  return "OTHER";
}

export function announcementUrl(slug: string): string {
  return `${HOTCOIN_ANNOUNCEMENT_BASE}${slug.replace(/^\/+|\/+$/g, "")}/`;
}

export function parseHotcoinAnnouncementPage(
  html: string,
  meta: {
    slug: string;
    title?: string | null;
    publishedAt?: Date | null;
    kind?: HotcoinAnnouncementKind;
    catalogTitles?: string[];
  },
): HotcoinAnnouncement {
  const bodyHtml =
    /<section[^>]*contentInnerHtml[^>]*>([\s\S]*?)<\/section>/i.exec(html)?.[1] ??
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1] ??
    html;
  const bodyText = htmlToText(bodyHtml);
  const text = meta.title ? `${meta.title}\n${bodyText}` : bodyText;
  const pageTitle = meta.title?.trim() || stripHtml(/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? meta.slug);
  const kind = meta.kind ?? classifyAnnouncement(pageTitle, meta.catalogTitles ?? [], text);
  const contracts = extractContractAddresses(text);
  const networks = extractNetworks(text);
  const symbols = extractSymbols(pageTitle, text);
  return {
    slug: meta.slug,
    url: announcementUrl(meta.slug),
    title: pageTitle,
    publishedAt: meta.publishedAt ?? null,
    kind,
    text,
    contracts,
    networks,
    symbols,
    source: `https://www.hotcoin.com/en_US/announcement/${meta.slug}/`,
  };
}

export function normalizeHotcoinStatus(status: string | null | undefined): HotcoinStatus {
  switch ((status ?? "").trim().toUpperCase()) {
    case "CURRENTLY_LISTED":
    case "LISTED":
      return "CURRENTLY_LISTED";
    case "PREVIOUSLY_LISTED_DELISTED":
    case "DELISTED":
      return "PREVIOUSLY_LISTED_DELISTED";
    case "NEVER_LISTED":
    case "NOT_LISTED":
      return "NEVER_LISTED";
    default:
      return "UNVERIFIED";
  }
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function asNumber(value: unknown): number | null {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function buildCoinProfiles(coinRows: unknown[]): Map<
  string,
  {
    nameEn: string | null;
    contracts: HotcoinMarketContract[];
    networks: string[];
  }
> {
  const profiles = new Map<
    string,
    { nameEn: string | null; contracts: HotcoinMarketContract[]; networks: string[] }
  >();

  const addContract = (
    baseKey: string,
    record: Record<string, unknown>,
  ) => {
    if (!baseKey) return;
    const profile = profiles.get(baseKey) ?? { nameEn: null, contracts: [], networks: [] };
    const addressRaw = asString(record.contractAccount).trim();
    const networkRaw = asString(record.networkName || record.chainName).trim() || null;
    const network = canonicalNetwork(networkRaw);
    if (network && !profile.networks.includes(network)) profile.networks.push(network);
    if (isLikelyContractAddress(addressRaw)) {
      const normalizedAddress = normalizeContractAddress(addressRaw);
      const duplicate = profile.contracts.some(
        (c) => c.normalizedAddress === normalizedAddress && (c.network ?? "") === (network ?? ""),
      );
      if (!duplicate) {
        profile.contracts.push({
          address: addressRaw,
          normalizedAddress,
          network,
          networkRaw,
          web3ChainId: asNumber(record.web3ChainId),
        });
      }
    }
    profiles.set(baseKey, profile);
  };

  for (const rawRow of coinRows) {
    const row = asObject(rawRow);
    const shortName = asString(row.shortName).trim();
    if (!shortName) continue;
    const baseKey = normalizeTicker(shortName.replace(/\([^)]*\)/g, ""));
    if (!baseKey) continue;
    const profile = profiles.get(baseKey) ?? { nameEn: null, contracts: [], networks: [] };
    const nameEn = asString(row.nameEn).trim();
    if (nameEn && !profile.nameEn) profile.nameEn = nameEn;
    profiles.set(baseKey, profile);
    addContract(baseKey, row);
    const subCoins = Array.isArray(row.subCoinList) ? row.subCoinList : [];
    for (const subRaw of subCoins) {
      const sub = asObject(subRaw);
      const subShort = asString(sub.shortName).trim();
      const subBaseKey = subShort
        ? normalizeTicker(subShort.replace(/\([^)]*\)/g, "")) || baseKey
        : baseKey;
      if (subBaseKey !== baseKey) {
        const subProfile = profiles.get(subBaseKey) ?? { nameEn: null, contracts: [], networks: [] };
        profiles.set(subBaseKey, subProfile);
      }
      addContract(subBaseKey, sub);
    }
  }
  return profiles;
}

export function buildHotcoinSpotMarkets(
  symbolApiRows: unknown[],
  hkSymbolRows: unknown[],
  coinInfoRows: unknown[],
): HotcoinSpotMarket[] {
  const profiles = buildCoinProfiles(coinInfoRows);
  const markets = new Map<string, HotcoinSpotMarket>();

  const ensureMarket = (base: string, quote: string, symbol: string, source: string): HotcoinSpotMarket | null => {
    const normalizedBase = normalizeTicker(base);
    const normalizedQuote = normalizeTicker(quote);
    if (!normalizedBase || !normalizedQuote) return null;
    const key = `${normalizedBase}:${normalizedQuote}`;
    let market = markets.get(key);
    if (!market) {
      const pendingSymbol = symbol.trim() || `${base.toLowerCase()}_${quote.toLowerCase()}`;
      market = {
        baseSymbol: base.trim().toUpperCase(),
        normalizedBase,
        quoteSymbol: quote.trim().toUpperCase(),
        pair: `${base.trim().toUpperCase()}/${quote.trim().toUpperCase()}`,
        symbol: pendingSymbol.toLowerCase(),
        isOpen: true,
        listingTime: null,
        fullName: null,
        contracts: [],
        networks: [],
        sources: [],
      };
      markets.set(key, market);
    }
    if (!market.sources.includes(source)) market.sources.push(source);
    return market;
  };

  for (const rawRow of hkSymbolRows) {
    const row = asObject(rawRow);
    const isOpenRaw = row.isOpen;
    if (isOpenRaw !== undefined && isOpenRaw !== null) {
      const open = String(isOpenRaw).toLowerCase();
      if (open === "0" || open === "false") continue;
    }
    const base = asString(row.sellSymbol || row.sellShortName).trim();
    const quote = asString(row.buySymbol).trim();
    const market = ensureMarket(base, quote, "", HOTCOIN_SPOT_SYMBOLS_URL);
    if (!market) continue;
    const listingTime = parseTimestamp(row.listingTime);
    if (listingTime && !market.listingTime) market.listingTime = listingTime;
    const fullNameRaw = asString(row.sellCoinFullName).trim();
    const localized = asObject(row.sellCoinName);
    const localizedName = asString(localized.en_US).trim();
    if (!market.fullName && (fullNameRaw || localizedName)) market.fullName = fullNameRaw || localizedName;
  }

  for (const rawRow of symbolApiRows) {
    const row = asObject(rawRow);
    const state = asString(row.state).trim().toLowerCase();
    if (state && state !== "enable") continue;
    const base = asString(row.baseCurrency).trim();
    const quote = asString(row.quoteCurrency).trim();
    const symbol = asString(row.symbol).trim();
    const market = ensureMarket(base, quote, symbol, HOTCOIN_SYMBOLS_URL);
    if (!market) continue;
    if (symbol) market.symbol = symbol.toLowerCase();
    const listingTime = parseTimestamp(row.listTime);
    if (listingTime && !market.listingTime) market.listingTime = listingTime;
  }

  for (const market of markets.values()) {
    const profile = profiles.get(market.normalizedBase);
    if (profile) {
      if (!market.fullName && profile.nameEn) market.fullName = profile.nameEn;
      market.contracts = profile.contracts;
      market.networks = [...profile.networks];
    }
  }

  return Array.from(markets.values());
}

export async function fetchHotcoinMarketsSnapshot(): Promise<HotcoinMarketsSnapshot> {
  const fetchedAt = new Date();
  const errors: string[] = [];
  const sources: string[] = [];

  const [symbolApiRes, hkSymbolRes, coinInfoRes] = await Promise.all([
    hotcoinFetch<{ code?: number; data?: unknown[] }>(HOTCOIN_SYMBOLS_URL, {
      timeoutMs: 15_000,
      ttlMs: 10 * 60_000,
    }),
    hotcoinFetch<{ code?: number; data?: unknown[] }>(HOTCOIN_SPOT_SYMBOLS_URL, {
      timeoutMs: 15_000,
      ttlMs: 10 * 60_000,
    }),
    hotcoinFetch<{ code?: number; data?: unknown[] }>(HOTCOIN_COIN_INFO_URL, {
      timeoutMs: 20_000,
      ttlMs: 10 * 60_000,
    }),
  ]);

  const symbolRows: unknown[] = [];
  const symbolApiOk =
    symbolApiRes.ok &&
    Boolean(symbolApiRes.data) &&
    (symbolApiRes.data?.code === undefined || symbolApiRes.data?.code === 200) &&
    Array.isArray(symbolApiRes.data?.data);
  if (symbolApiOk) {
    symbolRows.push(...(symbolApiRes.data?.data ?? []));
    sources.push(HOTCOIN_SYMBOLS_URL);
  } else {
    errors.push(
      `Hotcoin public symbols API unavailable: ${symbolApiRes.error ?? (symbolApiRes.ok ? "unexpected response" : `HTTP ${symbolApiRes.status}`)}`,
    );
  }

  const hkSymbolRows: unknown[] = [];
  const hkSymbolOk =
    hkSymbolRes.ok &&
    Boolean(hkSymbolRes.data) &&
    (hkSymbolRes.data?.code === undefined || hkSymbolRes.data?.code === 200) &&
    Array.isArray(hkSymbolRes.data?.data);
  if (hkSymbolOk) {
    hkSymbolRows.push(...(hkSymbolRes.data?.data ?? []));
    sources.push(HOTCOIN_SPOT_SYMBOLS_URL);
  } else {
    errors.push(
      `Hotcoin spot symbol list unavailable: ${hkSymbolRes.error ?? (hkSymbolRes.ok ? "unexpected response" : `HTTP ${hkSymbolRes.status}`)}`,
    );
  }

  const coinInfoRows: unknown[] = [];
  const coinInfoOk =
    coinInfoRes.ok &&
    Boolean(coinInfoRes.data) &&
    (coinInfoRes.data?.code === undefined || coinInfoRes.data?.code === 200) &&
    Array.isArray(coinInfoRes.data?.data);
  if (coinInfoOk) {
    coinInfoRows.push(...(coinInfoRes.data?.data ?? []));
    sources.push(HOTCOIN_COIN_INFO_URL);
  } else {
    errors.push(
      `Hotcoin coin/network metadata unavailable: ${coinInfoRes.error ?? (coinInfoRes.ok ? "unexpected response" : `HTTP ${coinInfoRes.status}`)}`,
    );
  }

  const markets = buildHotcoinSpotMarkets(symbolRows, hkSymbolRows, coinInfoRows);
  const ok = (symbolApiOk || hkSymbolOk) && markets.length > 0;
  return { ok, markets, errors, fetchedAt, sources };
}

export function parseHotcoinSearchResponse(payload: {
  code?: number;
  msg?: string;
  data?: unknown[];
} | null | undefined): HotcoinSearchResponse {
  if (!payload) return { ok: false, hits: [], error: "Empty Hotcoin search response" };
  if (payload.code !== undefined && payload.code !== 200) {
    return { ok: false, hits: [], error: payload.msg ?? `Hotcoin search returned code ${payload.code}` };
  }
  if (!Array.isArray(payload.data)) {
    return { ok: false, hits: [], error: "Unexpected Hotcoin search response" };
  }
  const hits: HotcoinAnnouncementSearchHit[] = [];
  for (const raw of payload.data) {
    const row = asObject(raw);
    const slug = asString(row.slug).trim();
    if (!slug) continue;
    const title = stripHtml(asString(row.title));
    const content = stripHtml(asString(row.content));
    const catalogTitles = parseCatalogTitles(row.catalogPath);
    const kind = classifyAnnouncement(title, catalogTitles, content);
    if (kind === "OTHER") continue;
    hits.push({
      slug,
      url: announcementUrl(slug),
      title,
      content,
      catalogTitles,
      publishedAt: parseTimestamp(row.createdTime),
      kind,
    });
  }
  return { ok: true, hits };
}

export async function searchHotcoinAnnouncements(query: string): Promise<HotcoinSearchResponse> {
  const keywords = query.trim();
  if (!keywords) return { ok: true, hits: [] };
  const fetchPage = async (pageNum: number) => {
    const params = new URLSearchParams({
      keywords,
      lang: "en_US",
      pageNum: String(pageNum),
    });
    const url = `${HOTCOIN_SEARCH_URL}?${params.toString()}`;
    return hotcoinFetch<{
      code?: number;
      msg?: string;
      data?: unknown[];
      totalPages?: number;
      totalCount?: number;
    }>(url, {
      timeoutMs: SEARCH_TIMEOUT_MS,
      ttlMs: 15 * 60_000,
      accept: "application/json",
      cacheKey: url,
    });
  };

  let firstRes: Awaited<ReturnType<typeof fetchPage>> | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    firstRes = await fetchPage(1);
    if (firstRes.ok && firstRes.data) break;
    if (attempt === 0) await sleep(500);
  }
  if (!firstRes || !firstRes.ok || !firstRes.data) {
    return {
      ok: false,
      hits: [],
      error: firstRes?.error ?? `HTTP ${firstRes?.status ?? 0}`,
    };
  }
  const first = parseHotcoinSearchResponse(firstRes.data);
  if (!first.ok) return first;

  const seen = new Set(first.hits.map((h) => h.slug));
  const hits = [...first.hits];
  const totalPages = Number(firstRes.data.totalPages);
  const maxPages = Number.isFinite(totalPages) ? Math.min(Math.max(1, totalPages), 3) : 1;
  for (let pageNum = 2; pageNum <= maxPages; pageNum += 1) {
    const pageRes = await fetchPage(pageNum);
    if (!pageRes.ok || !pageRes.data) break;
    const parsed = parseHotcoinSearchResponse(pageRes.data);
    if (!parsed.ok) break;
    for (const hit of parsed.hits) {
      if (seen.has(hit.slug)) continue;
      seen.add(hit.slug);
      hits.push(hit);
    }
  }
  return { ok: true, hits };
}

export async function fetchHotcoinAnnouncement(hit: HotcoinAnnouncementSearchHit): Promise<HotcoinPageResponse> {
  const res = await hotcoinFetch<string>(hit.url, {
    timeoutMs: PAGE_TIMEOUT_MS,
    ttlMs: 60 * 60_000,
    accept: "text/html,application/xhtml+xml",
  });
  if (!res.ok || typeof res.data !== "string") {
    return { ok: false, error: res.error ?? `HTTP ${res.status}` };
  }
  const announcement = parseHotcoinAnnouncementPage(res.data, {
    slug: hit.slug,
    title: hit.title,
    publishedAt: hit.publishedAt,
    kind: hit.kind,
    catalogTitles: hit.catalogTitles,
  });
  return { ok: true, announcement };
}

export async function fetchHotcoinVerificationContext(): Promise<HotcoinVerificationContext> {
  const markets = await fetchHotcoinMarketsSnapshot();
  const searchCache = new Map<string, Promise<HotcoinSearchResponse>>();
  const pageCache = new Map<string, Promise<HotcoinPageResponse>>();
  return {
    markets,
    search: (query: string) => {
      const key = query.trim().toLowerCase();
      if (!searchCache.has(key)) searchCache.set(key, searchHotcoinAnnouncements(query));
      return searchCache.get(key)!;
    },
    fetchAnnouncement: (hit: HotcoinAnnouncementSearchHit) => {
      if (!pageCache.has(hit.slug)) pageCache.set(hit.slug, fetchHotcoinAnnouncement(hit));
      return pageCache.get(hit.slug)!;
    },
  };
}

function symbolMatchesProject(symbols: string[], project: HotcoinProjectIdentity): boolean {
  const ticker = normalizeTicker(project.ticker);
  if (ticker.length < 2) return false;
  if (symbols.includes(ticker)) return true;
  // Ticker variations such as 1000XXX / XXX2 or $TICKER are already normalised above.
  const aliases = new Set<string>([ticker]);
  if (ticker.startsWith("1000") && ticker.length > 4) aliases.add(ticker.slice(4));
  if (ticker.endsWith("2") && ticker.length > 3) aliases.add(ticker.slice(0, -1));
  return symbols.some((s) => aliases.has(s));
}

function containsNamePhrase(text: string, name: string | null | undefined): boolean {
  const words = (name ?? "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return false;
  const pattern = new RegExp(
    `(?:^|[^a-z0-9])${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^a-z0-9]*")}(?:$|[^a-z0-9])`,
    "i",
  );
  return pattern.test(text);
}

function nameMatchesTitle(title: string, project: HotcoinProjectIdentity): boolean {
  const name = normalizeName(project.name);
  if (name.length < 3) return false;
  return containsNamePhrase(title, project.name);
}

function matchListingAnnouncement(
  project: HotcoinProjectIdentity,
  announcement: HotcoinAnnouncement,
): { strength: number; contractMatched: string | null; networkMatched: string | null; method: string } | null {
  const projectContract = normalizeContractAddress(project.contractAddress);
  const chains = projectChainKeys(project);
  const networks = announcement.networks;

  if (projectContract) {
    const matchedContract = announcement.contracts.find((c) => contractsEqual(c, projectContract));
    if (matchedContract) {
      const matchingNetwork = networks.find((n) => networkMatchesProject(project, n)) ?? null;
      return {
        strength: 3,
        contractMatched: normalizeContractAddress(matchedContract),
        networkMatched: matchingNetwork ?? networks[0] ?? chains[0] ?? null,
        method: "contract",
      };
    }
    if (announcement.contracts.length > 0) {
      // The announcement identifies a different contract for the same ticker/name.
      return null;
    }
  }

  const tickerMatch = symbolMatchesProject(announcement.symbols, project);
  const titleNameMatch = nameMatchesTitle(announcement.title, project);
  if (!tickerMatch && !titleNameMatch) return null;
  // Name-only evidence cannot identify a token that has no usable ticker on file.
  if (!tickerMatch && normalizeTicker(project.ticker).length < 2) return null;

  const matchingNetwork = networks.find((n) => networkMatchesProject(project, n)) ?? null;
  if (chains.length > 0 && networks.length > 0 && !matchingNetwork) return null;

  const bodyNameMatch = tickerMatch && containsNamePhrase(announcement.text, project.name);
  return {
    strength: tickerMatch && (titleNameMatch || bodyNameMatch) ? 2.4 : tickerMatch ? 2 : 1.5,
    contractMatched: null,
    networkMatched: matchingNetwork ?? networks[0] ?? chains[0] ?? null,
    method: tickerMatch ? "ticker" : "name",
  };
}

function matchDelistingAnnouncement(
  project: HotcoinProjectIdentity,
  announcement: HotcoinAnnouncement,
): { contractMatched: string | null; networkMatched: string | null; method: string } | null {
  const projectContract = normalizeContractAddress(project.contractAddress);
  const chains = projectChainKeys(project);
  const networks = announcement.networks;

  if (projectContract && announcement.contracts.length > 0) {
    const matchedContract = announcement.contracts.find((c) => contractsEqual(c, projectContract));
    if (!matchedContract) return null;
    const matchingNetwork = networks.find((n) => networkMatchesProject(project, n));
    if (chains.length > 0 && networks.length > 0 && !matchingNetwork) return null;
    return {
      contractMatched: normalizeContractAddress(matchedContract),
      networkMatched: matchingNetwork ?? networks[0] ?? null,
      method: "contract",
    };
  }

  const ticker = normalizeTicker(project.ticker);
  let tickerMatch = false;
  if (ticker.length >= 2) {
    tickerMatch = announcement.symbols.includes(ticker);
  } else if (ticker.length === 1) {
    tickerMatch = new RegExp(`\\b${ticker}/USDT\\b`, "i").test(announcement.text);
  }
  const nameMatch = nameMatchesTitle(announcement.title, project);
  if (!tickerMatch && !nameMatch) return null;

  const matchingNetwork = networks.find((n) => networkMatchesProject(project, n)) ?? null;
  if (chains.length > 0 && networks.length > 0 && !matchingNetwork) return null;
  return {
    contractMatched: null,
    networkMatched: matchingNetwork ?? (chains.length === 0 ? networks[0] ?? null : chains[0] ?? null),
    method: tickerMatch ? "ticker" : "name",
  };
}

function matchCurrentMarket(
  project: HotcoinProjectIdentity,
  markets: HotcoinSpotMarket[],
): {
  market: HotcoinSpotMarket;
  strength: number;
  contractMatched: string | null;
  networkMatched: string | null;
  method: string;
  networkMismatch: string | null;
} | null {
  const projectContract = normalizeContractAddress(project.contractAddress);
  const chains = projectChainKeys(project);
  const ticker = normalizeTicker(project.ticker);
  const name = normalizeName(project.name);

  type Candidate = {
    market: HotcoinSpotMarket;
    strength: number;
    contractMatched: string | null;
    networkMatched: string | null;
    method: string;
    networkMismatch: string | null;
  };
  let best: Candidate | null = null;

  for (const market of markets) {
    if (!market.isOpen) continue;
    if (projectContract && market.contracts.some((c) => contractsEqual(c.normalizedAddress, projectContract))) {
      const contract = market.contracts.find((c) => contractsEqual(c.normalizedAddress, projectContract))!;
      const matchingNetwork = contract.network && networkMatchesProject(project, contract.network);
      const candidate: Candidate = {
        market,
        strength: 3,
        contractMatched: normalizeContractAddress(contract.normalizedAddress),
        networkMatched: contract.network ?? market.networks[0] ?? chains[0] ?? null,
        method: "contract",
        networkMismatch: !matchingNetwork && contract.network ? contract.network : null,
      };
      if (!best || candidate.strength > best.strength || (candidate.strength === best.strength && market.quoteSymbol === "USDT" && best.market.quoteSymbol !== "USDT")) {
        best = candidate;
      }
      continue;
    }

    const tickerMatch = ticker.length >= 1 && market.normalizedBase === ticker;
    const nameMatch =
      name.length >= 3 && market.fullName !== null && normalizeName(market.fullName) === name;
    if (!tickerMatch && !nameMatch) continue;

    const hasContractConflict = Boolean(projectContract && market.contracts.length > 0);
    // A single ticker match against a market that exposes a different contract is ambiguous;
    // require ticker + name to agree before treating it as the same token.
    if (hasContractConflict && !(tickerMatch && nameMatch)) continue;

    const marketNetwork = market.networks.find((n) => networkMatchesProject(project, n)) ?? null;
    const networkMismatch =
      chains.length > 0 && market.networks.length > 0 && !marketNetwork ? market.networks.join(", ") : null;
    if (networkMismatch && !(tickerMatch && nameMatch)) continue;
    if (hasContractConflict && networkMismatch) continue;

    const candidate: Candidate = {
      market,
      strength: tickerMatch && nameMatch ? 2.5 : tickerMatch ? 2 : 1.6,
      contractMatched: market.contracts[0] ? normalizeContractAddress(market.contracts[0].normalizedAddress) : null,
      networkMatched: marketNetwork ?? market.networks[0] ?? chains[0] ?? null,
      method: tickerMatch && nameMatch ? "ticker+name" : tickerMatch ? "ticker" : "name",
      networkMismatch,
    };
    if (!best || candidate.strength > best.strength || (candidate.strength === best.strength && market.quoteSymbol === "USDT" && best.market.quoteSymbol !== "USDT")) {
      best = candidate;
    }
  }
  return best;
}

function hasMeaningfulTicker(project: HotcoinProjectIdentity): boolean {
  const ticker = normalizeTicker(project.ticker);
  return ticker.length >= 2;
}

function hasMeaningfulContract(project: HotcoinProjectIdentity): boolean {
  return Boolean(normalizeContractAddress(project.contractAddress));
}

function formatDateOnly(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "date unknown";
}

function announcementMentionsProject(
  project: HotcoinProjectIdentity,
  announcement: HotcoinAnnouncement,
): { titleNameMatch: boolean; symbolMatch: boolean; contractMatch: boolean; networkMatch: boolean } {
  const projectContract = normalizeContractAddress(project.contractAddress);
  const chains = projectChainKeys(project);
  const contractMatch =
    Boolean(projectContract) && announcement.contracts.some((c) => contractsEqual(c, projectContract));
  const symbolMatch =
    symbolMatchesProject(announcement.symbols, project) ||
    (normalizeTicker(project.ticker).length === 1 &&
      new RegExp(`\\b${normalizeTicker(project.ticker)}/USDT\\b`, "i").test(announcement.text));
  const titleNameMatch =
    nameMatchesTitle(announcement.title, project) ||
    (normalizeName(project.name).length >= 5 && normalizeName(announcement.text).includes(normalizeName(project.name)));
  const networkMatch =
    chains.length === 0 ||
    announcement.networks.length === 0 ||
    announcement.networks.some((network) => networkMatchesProject(project, network));
  return { titleNameMatch, symbolMatch, contractMatch, networkMatch };
}

export function evaluateHotcoinVerification(input: HotcoinEvaluationInput): HotcoinVerificationResult {
  const { project } = input;
  const verifiedAt = input.verifiedAt ?? new Date();
  const errors = [...(input.marketErrors ?? []), ...(input.announcementErrors ?? [])];
  const sources = new Set<string>();
  if (input.marketsOk) {
    sources.add(HOTCOIN_SYMBOLS_URL);
    sources.add(HOTCOIN_SPOT_SYMBOLS_URL);
    sources.add(HOTCOIN_COIN_INFO_URL);
  }
  sources.add("https://www.hotcoin.com/en_US/announcement/");

  const currentMatch = matchCurrentMarket(project, input.markets);
  const listingMatches = input.listingAnnouncements
    .map((announcement) => ({ announcement, match: matchListingAnnouncement(project, announcement) }))
    .filter((entry): entry is { announcement: HotcoinAnnouncement; match: NonNullable<ReturnType<typeof matchListingAnnouncement>> } => Boolean(entry.match))
    .sort((a, b) => {
      if (b.match.strength !== a.match.strength) return b.match.strength - a.match.strength;
      const ad = a.announcement.publishedAt?.getTime() ?? 0;
      const bd = b.announcement.publishedAt?.getTime() ?? 0;
      return bd - ad;
    });
  const bestListing = listingMatches[0] ?? null;

  const delistingMatches = input.delistingAnnouncements
    .map((announcement) => ({ announcement, match: matchDelistingAnnouncement(project, announcement) }))
    .filter((entry): entry is { announcement: HotcoinAnnouncement; match: NonNullable<ReturnType<typeof matchDelistingAnnouncement>> } => Boolean(entry.match))
    .sort((a, b) => {
      const ad = a.announcement.publishedAt?.getTime() ?? 0;
      const bd = b.announcement.publishedAt?.getTime() ?? 0;
      return bd - ad;
    });
  const delistingAfterListing =
    bestListing?.announcement.publishedAt
      ? delistingMatches.find(
          ({ announcement }) =>
            !announcement.publishedAt ||
            announcement.publishedAt.getTime() >= bestListing.announcement.publishedAt!.getTime(),
        )
      : undefined;
  const bestDelisting = delistingAfterListing ?? delistingMatches[0] ?? null;

  // A listing announcement that names the same ticker/name but carries a different
  // contract proves Hotcoin's token is a different asset, so ticker-only delisting
  // evidence must not be attributed to this project.
  const conflictingListing = input.listingAnnouncements.some((announcement) => {
    if (!normalizeContractAddress(project.contractAddress)) return false;
    if (announcement.contracts.length === 0) return false;
    const mentions = announcementMentionsProject(project, announcement);
    return (mentions.titleNameMatch || mentions.symbolMatch) && !mentions.contractMatch;
  });

  let status: HotcoinStatus;
  let tradingStatus: HotcoinTradingStatus;
  let evidenceReason: string;

  if (currentMatch) {
    status = "CURRENTLY_LISTED";
    tradingStatus = "ACTIVE";
    evidenceReason = `Currently listed and trading on Hotcoin: ${currentMatch.market.pair} is active in official spot markets (matched by ${currentMatch.method}).`;
  } else if (bestListing) {
    const listingDate = bestListing.announcement.publishedAt;
    const delisted = Boolean(
      bestDelisting &&
        (!listingDate ||
          !bestDelisting.announcement.publishedAt ||
          bestDelisting.announcement.publishedAt.getTime() >= listingDate.getTime()),
    );
    if (delisted || input.marketsOk) {
      status = "PREVIOUSLY_LISTED_DELISTED";
      tradingStatus = "NOT_TRADING";
      evidenceReason = delisted
        ? "Historical Hotcoin listing announcement found and an official delisting announcement exists; the token is not currently tradable on Hotcoin."
        : "Historical Hotcoin listing announcement found, but the token is absent from active Hotcoin spot markets; classified as previously listed and delisted.";
    } else {
      status = "UNVERIFIED";
      tradingStatus = "UNKNOWN";
      evidenceReason =
        "Historical Hotcoin listing announcement found, but current spot-market data could not be verified, so current trading status is unconfirmed.";
    }
  } else if (bestDelisting && !conflictingListing) {
    if (input.marketsOk) {
      status = "PREVIOUSLY_LISTED_DELISTED";
      tradingStatus = "NOT_TRADING";
      evidenceReason =
        "An official Hotcoin delisting announcement references this token and it is absent from active Hotcoin spot markets; classified as previously listed and delisted.";
    } else {
      status = "UNVERIFIED";
      tradingStatus = "UNKNOWN";
      evidenceReason =
        "An official Hotcoin delisting announcement was found, but current spot-market data could not be verified, so current trading status is unconfirmed.";
    }
  } else {
    const identifiable = hasMeaningfulTicker(project) || hasMeaningfulContract(project);
    if (input.marketsOk && input.announcementsOk && identifiable) {
      status = "NEVER_LISTED";
      tradingStatus = "NOT_TRADING";
      evidenceReason =
        "No official Hotcoin spot listing announcement found and token is absent from active Hotcoin spot markets; no historical listing evidence was found.";
    } else {
      status = "UNVERIFIED";
      tradingStatus = "UNKNOWN";
      const reasons: string[] = [];
      if (!identifiable) reasons.push("no ticker or contract address available to verify");
      if (!input.marketsOk) reasons.push("official spot-market data unavailable");
      if (!input.announcementsOk) reasons.push("official announcement search incomplete");
      evidenceReason = `Hotcoin listing status could not be verified: ${reasons.join("; ") || "insufficient evidence"}.`;
    }
  }

  // Only keep historical delisting evidence when it actually applies to the historical
  // listing (a delisting announcement predating a current listing is not relevant).
  const announcement = bestListing?.announcement ?? null;
  const delistingAnnouncement =
    status === "PREVIOUSLY_LISTED_DELISTED" &&
    bestDelisting &&
    (!bestListing?.announcement.publishedAt ||
      !bestDelisting.announcement.publishedAt ||
      bestDelisting.announcement.publishedAt.getTime() >=
        bestListing.announcement.publishedAt.getTime())
      ? bestDelisting.announcement
      : null;

  const contractMatched =
    currentMatch?.contractMatched ??
    bestListing?.match.contractMatched ??
    bestDelisting?.match.contractMatched ??
    (announcement?.contracts.length === 1 ? announcement.contracts[0] : null);

  const networkMatched =
    currentMatch?.networkMatched ??
    bestListing?.match.networkMatched ??
    bestDelisting?.match.networkMatched ??
    null;

  const symbolUsed = currentMatch
    ? currentMatch.market.symbol
    : announcement
      ? announcement.symbols.includes(normalizeTicker(project.ticker))
        ? normalizeTicker(project.ticker)
        : announcement.symbols[0] ?? null
      : delistingAnnouncement
        ? normalizeTicker(project.ticker) || delistingAnnouncement.symbols[0] || null
        : null;

  const pair = currentMatch
    ? currentMatch.market.pair
    : announcement
      ? normalizeTicker(project.ticker)
        ? `${normalizeTicker(project.ticker)}/USDT`
        : null
      : null;

  const evidenceParts: string[] = [evidenceReason];
  if (announcement) {
    evidenceParts.push(
      `Official listing announcement: "${announcement.title}" (${formatDateOnly(announcement.publishedAt)}) — ${announcement.url}.`,
    );
  }
  if (delistingAnnouncement) {
    evidenceParts.push(
      `Official delisting announcement: "${delistingAnnouncement.title}" (${formatDateOnly(delistingAnnouncement.publishedAt)}) — ${delistingAnnouncement.url}.`,
    );
  }
  if (contractMatched) {
    evidenceParts.push(
      `Token contract matched: ${contractMatched}${networkMatched ? ` on network ${networkMatched}` : ""}.`,
    );
  } else if (project.contractAddress) {
    evidenceParts.push(`Project contract on file: ${project.contractAddress} (not matched in official Hotcoin evidence).`);
  }
  if (currentMatch) {
    evidenceParts.push(`Current market: ${currentMatch.market.pair} (${currentMatch.market.symbol}).`);
    if (currentMatch.networkMismatch) {
      evidenceParts.push(
        `Note: Hotcoin network metadata (${currentMatch.networkMismatch}) differs from the recorded project chain.`,
      );
    }
  } else {
    if (input.marketsOk) {
      evidenceParts.push("Token is not present in the active Hotcoin spot markets snapshot.");
    }
    if (
      networkMatched &&
      projectChainKeys(project).length > 0 &&
      !networkMatchesProject(project, networkMatched)
    ) {
      evidenceParts.push(
        `Note: official Hotcoin network evidence (${networkMatched}) differs from the recorded project chain.`,
      );
    }
  }
  if (bestListing?.match.method && bestListing.match.method !== "contract") {
    evidenceParts.push(`Historical announcement matched by ${bestListing.match.method}.`);
  }
  if (errors.length > 0) {
    evidenceParts.push(`Verification notes: ${errors.join("; ")}.`);
  }

  return {
    status,
    tradingStatus,
    announcementUrl: announcement?.url ?? null,
    announcementDate: announcement?.publishedAt ?? null,
    announcementTitle: announcement?.title ?? null,
    delistingUrl: delistingAnnouncement?.url ?? null,
    delistingDate: delistingAnnouncement?.publishedAt ?? null,
    contractMatched,
    networkMatched,
    symbolUsed,
    pair,
    evidence: evidenceParts.join(" "),
    sources: Array.from(sources),
    verifiedAt,
    errors,
  };
}

function isRelevantHit(project: HotcoinProjectIdentity, query: string, hit: HotcoinAnnouncementSearchHit): boolean {
  const ticker = normalizeTicker(project.ticker);
  const name = normalizeName(project.name);
  const contract = normalizeContractAddress(project.contractAddress);
  const queryCompact = query.toLowerCase().replace(/[^a-z0-9]/g, "");
  const titleCompact = normalizeName(hit.title);
  const contentCompact = normalizeName(hit.content);
  const slugCompact = normalizeName(hit.slug);

  if (contract && normalizeContractAddress(query) === contract) {
    const contractCompact = contract.toLowerCase().replace(/^0x/, "");
    if (contentCompact.includes(contractCompact) || titleCompact.includes(contractCompact)) return true;
    if (ticker.length >= 2 && (titleCompact.includes(ticker.toLowerCase()) || contentCompact.includes(ticker.toLowerCase()))) {
      return true;
    }
    if (name.length >= 3 && titleCompact.includes(name)) return true;
    return false;
  }

  if (ticker.length >= 2 && (titleCompact.includes(ticker.toLowerCase()) || slugCompact.includes(ticker.toLowerCase()))) {
    return true;
  }
  if (name.length >= 3 && (titleCompact.includes(name) || contentCompact.includes(name) || slugCompact.includes(name))) {
    return true;
  }
  if (queryCompact.length >= 3 && (titleCompact.includes(queryCompact) || slugCompact.includes(queryCompact))) return true;
  return false;
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (true) {
      const current = index++;
      if (current >= items.length) return;
      results[current] = await fn(items[current]);
    }
  });
  await Promise.all(workers);
  return results;
}

export async function verifyHotcoinProject(
  project: HotcoinProjectIdentity,
  context: HotcoinVerificationContext,
): Promise<HotcoinVerificationResult> {
  const announcementErrors: string[] = [];
  const queries: string[] = [];
  const pushQuery = (value: string | null | undefined) => {
    const trimmed = (value ?? "").trim();
    if (!trimmed) return;
    if (!queries.some((q) => q.toLowerCase() === trimmed.toLowerCase())) queries.push(trimmed);
  };

  const ticker = normalizeTicker(project.ticker);
  const tickerQuery = (project.ticker ?? "").trim().replace(/^\$+/, "");
  if (ticker.length >= 2) pushQuery(tickerQuery);
  const nameQuery = (project.name ?? "").trim();
  if (nameQuery.length >= 3 && normalizeName(nameQuery) !== ticker.toLowerCase()) pushQuery(nameQuery);
  const contractQuery = normalizeContractAddress(project.contractAddress);
  if (contractQuery && isLikelyContractAddress(contractQuery)) pushQuery(contractQuery);

  let announcementsOk = true;
  if (queries.length === 0) {
    announcementsOk = false;
  }

  const candidateHits = new Map<string, HotcoinAnnouncementSearchHit>();
  const searchResults = await mapWithConcurrency(queries, 2, async (query) => ({
    query,
    response: await context.search(query),
  }));
  for (const { query, response } of searchResults) {
    if (!response.ok) {
      announcementsOk = false;
      announcementErrors.push(`Announcement search failed for "${query}": ${response.error ?? "unknown error"}`);
      continue;
    }
    const isContractQuery = normalizeContractAddress(query) === contractQuery && Boolean(contractQuery);
    let relevantForQuery = 0;
    for (const hit of response.hits) {
      if (hit.kind === "OTHER") continue;
      if (!isRelevantHit(project, query, hit)) continue;
      relevantForQuery += 1;
      candidateHits.set(hit.slug, hit);
    }
    if (isContractQuery && relevantForQuery === 0) {
      // Contract addresses can be tokenised by the search index. Fall back to inspecting
      // the top spot-listing/delisting hits to find an exact full-address match.
      for (const hit of response.hits.filter((h) => h.kind !== "OTHER").slice(0, 4)) {
        candidateHits.set(hit.slug, hit);
      }
    }
  }

  const listingAnnouncements: HotcoinAnnouncement[] = [];
  const delistingAnnouncements: HotcoinAnnouncement[] = [];
  const pageResults = await mapWithConcurrency(
    Array.from(candidateHits.values()).slice(0, 16),
    3,
    async (hit) => ({ hit, response: await context.fetchAnnouncement(hit) }),
  );
  for (const { hit, response } of pageResults) {
    if (!response.ok || !response.announcement) {
      announcementsOk = false;
      announcementErrors.push(`Announcement page ${hit.url} unavailable: ${response.error ?? "unknown error"}`);
      continue;
    }
    if (response.announcement.kind === "SPOT_LISTING") listingAnnouncements.push(response.announcement);
    else if (response.announcement.kind === "SPOT_DELISTING") delistingAnnouncements.push(response.announcement);
  }

  return evaluateHotcoinVerification({
    project,
    markets: context.markets.markets,
    marketsOk: context.markets.ok,
    listingAnnouncements,
    delistingAnnouncements,
    announcementsOk,
    marketErrors: context.markets.errors,
    announcementErrors,
    verifiedAt: new Date(),
  });
}
