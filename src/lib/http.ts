import dns from "node:dns";

try {
  dns.setDefaultResultOrder("ipv4first");
} catch {
  // keep default resolver behaviour
}

const USER_AGENT = "HotcoinProspector/1.0 (+listing research platform)";

export class HttpError extends Error {
  status: number;
  retryAfterMs?: number;
  constructor(message: string, status: number, retryAfterMs?: number) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

type CacheEntry = { expiresAt: number; value: unknown };
const cache = new Map<string, CacheEntry>();

function cacheGet<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt < Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return hit.value as T;
}

function cacheSet(key: string, value: unknown, ttlMs: number) {
  if (cache.size > 500) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

type Bucket = { tokens: number; lastRefill: number; capacity: number; refillPerSec: number };
const buckets = new Map<string, Bucket>();

function takeToken(hostKey: string) {
  const now = Date.now();
  let b = buckets.get(hostKey);
  if (!b) {
    b = { tokens: 2, lastRefill: now, capacity: 3, refillPerSec: 0.5 };
    buckets.set(hostKey, b);
  }
  const elapsed = (now - b.lastRefill) / 1000;
  b.tokens = Math.min(b.capacity, b.tokens + elapsed * b.refillPerSec);
  b.lastRefill = now;
  if (b.tokens < 1) return false;
  b.tokens -= 1;
  return true;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FetchJsonOptions {
  timeoutMs?: number;
  ttlMs?: number;
  headers?: Record<string, string>;
  retries?: number;
  method?: string;
  body?: string;
  cacheKey?: string;
  noCache?: boolean;
  rateLimit?: boolean;
  accept?: string;
}

export interface ProviderResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  cached?: boolean;
  latencyMs: number;
}

export async function fetchWithStatus<T = unknown>(
  url: string,
  opts: FetchJsonOptions = {},
): Promise<ProviderResponse<T>> {
  const started = Date.now();
  const key = opts.cacheKey ?? url;
  if (!opts.noCache) {
    const cached = cacheGet<T>(key);
    if (cached !== undefined) {
      return { ok: true, status: 200, data: cached, cached: true, latencyMs: 0 };
    }
  }

  let hostKey = url;
  try {
    hostKey = new URL(url).host;
  } catch {
    // keep url
  }

  const retries = opts.retries ?? 2;
  let lastError = "Unknown error";
  let lastStatus = 0;

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (opts.rateLimit !== false && !takeToken(hostKey)) {
      await sleep(400 + attempt * 300);
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
    try {
      const res = await fetch(url, {
        method: opts.method ?? "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: opts.accept ?? "application/json",
          ...(opts.headers ?? {}),
        },
        body: opts.body,
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timeout);
      lastStatus = res.status;
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get("retry-after") ?? "2") * 1000;
        lastError = "Rate limited by provider (HTTP 429)";
        if (attempt < retries) {
          await sleep(Math.min(retryAfter, 8000));
          continue;
        }
        return { ok: false, status: 429, error: lastError, latencyMs: Date.now() - started };
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        lastError = `HTTP ${res.status}${text ? `: ${text.slice(0, 160)}` : ""}`;
        if (res.status >= 500 && attempt < retries) {
          await sleep(600 * (attempt + 1));
          continue;
        }
        return { ok: false, status: res.status, error: lastError, latencyMs: Date.now() - started };
      }
      const text = await res.text();
      let data: T;
      try {
        data = JSON.parse(text) as T;
      } catch {
        if ((opts.accept ?? "").includes("json")) {
          return { ok: false, status: res.status, error: "Invalid JSON response", latencyMs: Date.now() - started };
        }
        data = text as unknown as T;
      }
      if (opts.ttlMs && opts.ttlMs > 0) cacheSet(key, data, opts.ttlMs);
      return { ok: true, status: res.status, data, latencyMs: Date.now() - started };
    } catch (err) {
      clearTimeout(timeout);
      const e = err as Error;
      lastError = e.name === "AbortError" ? `Request timed out after ${opts.timeoutMs ?? 15000}ms` : e.message;
      if (attempt < retries) {
        await sleep(500 * (attempt + 1));
        continue;
      }
      return { ok: false, status: 0, error: lastError, latencyMs: Date.now() - started };
    }
  }
  return { ok: false, status: lastStatus, error: lastError, latencyMs: Date.now() - started };
}

export async function fetchJson<T = unknown>(url: string, opts: FetchJsonOptions = {}): Promise<T> {
  const res = await fetchWithStatus<T>(url, opts);
  if (!res.ok || res.data === undefined) {
    throw new HttpError(res.error ?? "Request failed", res.status);
  }
  return res.data;
}

export function clearHttpCache() {
  cache.clear();
}
