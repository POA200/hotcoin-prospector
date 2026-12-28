import { fetchWithStatus } from "@/lib/http";
import { recordProviderResult } from "@/lib/integrations";
import { getPlatformSettings } from "@/lib/hunter/settings";
import { fetchFeed, type FeedEntry } from "@/lib/sources/feeds";

export const CRYPTOLISTING_JSON_URL = "https://cryptolisting.ws/data/recent-announcements.json";
export const CRYPTOLISTING_FEED_URL = "https://cryptolisting.ws/feed.xml";

export async function resolveCryptoListingJsonUrl(): Promise<string> {
  try {
    const configured = (await getPlatformSettings()).cryptoListingFeedUrl?.trim();
    if (configured && /^https?:\/\//i.test(configured)) return configured;
  } catch {
    // fall back to the public default feed
  }
  return CRYPTOLISTING_JSON_URL;
}

export interface CryptoListingEvent {
  cex: string;
  ticker: string;
  type: string;
  detected_at_us: number;
}

export async function fetchRecentCryptoListingEvents(): Promise<{
  ok: boolean;
  events: CryptoListingEvent[];
  updatedAt?: Date;
  error?: string;
}> {
  const feedUrl = await resolveCryptoListingJsonUrl();
  const res = await fetchWithStatus<{ updated_at_us?: number; events?: CryptoListingEvent[] }>(feedUrl, {
    timeoutMs: 15_000,
    ttlMs: 5 * 60_000,
    retries: 1,
  });
  await recordProviderResult("cryptolisting", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error,
    latencyMs: res.latencyMs,
  });
  if (!res.ok || !res.data) {
    return { ok: false, events: [], error: res.error ?? "CryptoListing request failed" };
  }
  const events = Array.isArray(res.data.events) ? res.data.events : [];
  return {
    ok: true,
    events: events.filter((e) => typeof e?.ticker === "string" && e.ticker.length > 0),
    updatedAt: res.data.updated_at_us ? new Date(Math.floor(res.data.updated_at_us / 1000)) : undefined,
  };
}

export function describeCryptoListingEvent(event: CryptoListingEvent): {
  type: string;
  importance: "HIGH" | "MEDIUM" | "LOW";
  title: string;
  description: string;
} {
  const cex = event.cex.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const ticker = event.ticker.toUpperCase();
  const raw = event.type.toLowerCase();
  const when = event.detected_at_us ? new Date(Math.floor(event.detected_at_us / 1000)).toISOString().slice(0, 10) : "recent";
  if (/delist|remov/.test(raw)) {
    return {
      type: "EXCHANGE_DELISTING",
      importance: "MEDIUM",
      title: `${ticker} delisting/removal notice on ${cex}`,
      description: `CryptoListing.ws public announcement feed recorded a "${event.type}" event for ${ticker} on ${cex} (${when}).`,
    };
  }
  if (/caution|warning|risk/.test(raw)) {
    return {
      type: "EXCHANGE_CAUTION",
      importance: "LOW",
      title: `${cex} caution notice for ${ticker}`,
      description: `CryptoListing.ws public announcement feed recorded a "${event.type}" event for ${ticker} on ${cex} (${when}).`,
    };
  }
  return {
    type: "EXCHANGE_LISTING",
    importance: "MEDIUM",
    title: `${ticker} listing event on ${cex}`,
    description: `CryptoListing.ws public announcement feed recorded a "${event.type}" event for ${ticker} on ${cex} (${when}).`,
  };
}

export async function fetchCryptoListingEventsForTicker(
  ticker: string | null | undefined,
  sinceMs?: number,
): Promise<CryptoListingEvent[]> {
  if (!ticker) return [];
  const { ok, events } = await fetchRecentCryptoListingEvents();
  if (!ok) return [];
  const upper = ticker.toUpperCase();
  return events
    .filter((e) => e.ticker.toUpperCase() === upper)
    .filter((e) => (sinceMs ? Math.floor(e.detected_at_us / 1000) >= sinceMs : true))
    .slice(0, 6);
}

export async function fetchCryptoListingBlogFeed(): Promise<{ ok: boolean; entries: FeedEntry[]; error?: string }> {
  const res = await fetchFeed(CRYPTOLISTING_FEED_URL, { ttlMs: 60 * 60_000 });
  await recordProviderResult("cryptolisting", {
    ok: res.ok,
    status: res.ok ? 200 : 0,
    error: res.ok ? undefined : res.error,
    latencyMs: 0,
  });
  return { ok: res.ok, entries: res.entries.slice(0, 20), error: res.error };
}
