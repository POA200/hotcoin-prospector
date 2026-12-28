import { fetchWithStatus } from "@/lib/http";
import { getProviderKey, recordProviderResult } from "@/lib/integrations";

export type PageSpeedStrategy = "mobile" | "desktop";

export interface PageSpeedResult {
  strategy: PageSpeedStrategy;
  url: string;
  performance: number | null;
  accessibility: number | null;
  seo: number | null;
  bestPractices: number | null;
  metrics: {
    lcp?: string;
    cls?: string;
    tbt?: string;
    fcp?: string;
    speedIndex?: string;
    interactive?: string;
  };
  opportunities: { title: string; displayValue?: string; savingsMs?: number }[];
  fetchedAt: string;
  sourceUrl: string;
}

export interface PageSpeedResponse {
  ok: boolean;
  result?: PageSpeedResult;
  error?: string;
  notConfigured?: boolean;
}

interface RawPageSpeed {
  error?: { message?: string; code?: number };
  lighthouseResult?: {
    finalUrl?: string;
    categories?: Record<string, { score?: number | null }>;
    audits?: Record<string, { title?: string; displayValue?: string; score?: number | null; numericValue?: number; details?: { overallSavingsMs?: number } }>;
  };
}

function scoreToInt(value: number | null | undefined): number | null {
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  return Math.round(Math.max(0, Math.min(1, value)) * 100);
}

export async function runPageSpeedInsights(
  url: string,
  strategy: PageSpeedStrategy = "mobile",
): Promise<PageSpeedResponse> {
  const apiKey = await getProviderKey("pagespeed");
  if (!apiKey) {
    return {
      ok: false,
      notConfigured: true,
      error: "PageSpeed Insights API key is not configured (Settings → Data Sources).",
    };
  }
  const categories = ["performance", "accessibility", "seo", "best-practices"]
    .map((c) => `category=${c}`)
    .join("&");
  const endpoint = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}&${categories}&key=${encodeURIComponent(apiKey)}`;
  const res = await fetchWithStatus<RawPageSpeed>(endpoint, {
    timeoutMs: 60_000,
    ttlMs: 6 * 60 * 60_000,
    retries: 0,
    noCache: false,
  });
  await recordProviderResult("pagespeed", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error,
    latencyMs: res.latencyMs,
  });
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error ?? "PageSpeed request failed" };
  }
  const raw = res.data;
  if (raw.error?.message) {
    return { ok: false, error: `PageSpeed: ${raw.error.message}` };
  }
  const lh = raw.lighthouseResult;
  const categoriesMap = lh?.categories ?? {};
  const audits = lh?.audits ?? {};
  const metric = (key: string) => audits[key]?.displayValue;
  const opportunities = Object.values(audits)
    .filter(
      (a): a is { title: string; displayValue?: string; score?: number | null; details?: { overallSavingsMs?: number } } =>
        Boolean(a?.title && typeof a.score === "number" && a.score < 0.9 && (a.details?.overallSavingsMs ?? 0) >= 150),
    )
    .sort((a, b) => (b.details?.overallSavingsMs ?? 0) - (a.details?.overallSavingsMs ?? 0))
    .slice(0, 8)
    .map((a) => ({ title: a.title, displayValue: a.displayValue, savingsMs: a.details?.overallSavingsMs }));

  const publicUrl = `https://pagespeed.web.dev/analysis?url=${encodeURIComponent(url)}&form_factor=${strategy}`;
  return {
    ok: true,
    result: {
      strategy,
      url: lh?.finalUrl ?? url,
      performance: scoreToInt(categoriesMap.performance?.score),
      accessibility: scoreToInt(categoriesMap.accessibility?.score),
      seo: scoreToInt(categoriesMap.seo?.score),
      bestPractices: scoreToInt(categoriesMap["best-practices"]?.score),
      metrics: {
        lcp: metric("largest-contentful-paint"),
        cls: metric("cumulative-layout-shift"),
        tbt: metric("total-blocking-time"),
        fcp: metric("first-contentful-paint"),
        speedIndex: metric("speed-index"),
        interactive: metric("interactive"),
      },
      opportunities,
      fetchedAt: new Date().toISOString(),
      sourceUrl: publicUrl,
    },
  };
}
