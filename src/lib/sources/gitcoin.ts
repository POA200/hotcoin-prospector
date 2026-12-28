import { fetchWithStatus } from "@/lib/http";
import { recordProviderResult } from "@/lib/integrations";
import { getPlatformSettings } from "@/lib/hunter/settings";
import { parseFeed } from "@/lib/sources/feeds";
import type { Candidate } from "@/lib/providers";

async function resolveGitcoinFeedUrl(): Promise<string> {
  const envUrl = process.env.GITCOIN_FEED_URL?.trim();
  if (envUrl) return envUrl;
  try {
    return (await getPlatformSettings()).gitcoinFeedUrl?.trim() ?? "";
  } catch {
    return "";
  }
}

export interface GitcoinItem {
  name: string;
  website?: string;
  githubUrl?: string;
  xAccount?: string;
  description?: string;
  link?: string;
  publishedAt?: Date;
  amount?: number;
}

function toStr(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function mapJsonItems(payload: unknown): GitcoinItem[] {
  const list =
    Array.isArray(payload)
      ? payload
      : payload && typeof payload === "object"
        ? ((payload as Record<string, unknown>).items ??
          (payload as Record<string, unknown>).grants ??
          (payload as Record<string, unknown>).projects ??
          (payload as Record<string, unknown>).data)
        : [];
  if (!Array.isArray(list)) return [];
  const items: GitcoinItem[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as Record<string, unknown>;
    const name = toStr(row.name) ?? toStr(row.title) ?? toStr(row.projectName);
    if (!name) continue;
    const website = toStr(row.website) ?? toStr(row.url) ?? toStr(row.projectUrl);
    const link = toStr(row.link) ?? toStr(row.sourceUrl) ?? website;
    items.push({
      name,
      website: website && /^https?:\/\//i.test(website) ? website : undefined,
      githubUrl: toStr(row.github) ?? toStr(row.githubUrl) ?? toStr(row.repo),
      xAccount: (toStr(row.twitter) ?? toStr(row.x) ?? toStr(row.xAccount))?.replace(/^@/, ""),
      description: (toStr(row.description) ?? toStr(row.summary))?.slice(0, 1200),
      link,
      publishedAt: row.publishedAt || row.createdAt ? new Date(String(row.publishedAt ?? row.createdAt)) : undefined,
      amount: typeof row.amount === "number" ? row.amount : typeof row.funding === "number" ? row.funding : undefined,
    });
  }
  return items;
}

/**
 * Gitcoin's public indexer endpoints have historically changed hostnames and are not
 * reliably reachable. This provider only activates when GITCOIN_FEED_URL points at a
 * public grants JSON or RSS/Atom feed; it never scrapes authenticated/private data.
 */
export async function fetchGitcoinItems(limit: number): Promise<{
  available: boolean;
  items: GitcoinItem[];
  error?: string;
}> {
  const feedUrl = await resolveGitcoinFeedUrl();
  if (!feedUrl) {
    return {
      available: false,
      items: [],
      error:
        "Gitcoin public indexer is not configured. Set GITCOIN_FEED_URL or configure the Gitcoin grants feed URL in Global Settings to enable this provider.",
    };
  }
  const res = await fetchWithStatus<unknown>(feedUrl, {
    timeoutMs: 20_000,
    ttlMs: 30 * 60_000,
    accept: "application/atom+xml, application/rss+xml, application/xml, text/xml, */*",
    retries: 1,
  });
  await recordProviderResult("gitcoin", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error,
    latencyMs: res.latencyMs,
  });
  if (!res.ok || res.data === undefined) {
    return { available: false, items: [], error: res.error ?? "Gitcoin feed request failed" };
  }
  if (typeof res.data === "object" && res.data !== null) {
    return { available: true, items: mapJsonItems(res.data).slice(0, limit) };
  }
  if (typeof res.data !== "string") {
    return { available: false, items: [], error: "Gitcoin feed returned an unsupported response" };
  }
  const text = res.data.trim();
  if (text.startsWith("{") || text.startsWith("[")) {
    try {
      return { available: true, items: mapJsonItems(JSON.parse(text)).slice(0, limit) };
    } catch {
      return { available: false, items: [], error: "Gitcoin feed returned invalid JSON" };
    }
  }
  const entries = parseFeed(text);
  if (entries.length === 0) {
    return { available: false, items: [], error: "Gitcoin feed is neither valid JSON nor a valid RSS/Atom feed" };
  }
  return {
    available: true,
    items: entries.slice(0, limit).map((e) => ({
      name: e.title,
      link: e.link,
      description: e.summary,
      publishedAt: e.publishedAt,
    })),
  };
}

export async function buildGitcoinCandidates(limit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
  available: boolean;
}> {
  const { available, items, error } = await fetchGitcoinItems(limit);
  if (!available) {
    return { candidates: [], errors: error ? [error] : [], integrationOk: false, available: false };
  }
  const candidates: Candidate[] = items
    .filter((item) => item.website || item.githubUrl || item.link)
    .map((item) => ({
      name: item.name,
      chains: [],
      website: item.website,
      githubUrl: item.githubUrl,
      xAccount: item.xAccount,
      description: item.description,
      tokenStatus: "NO_TOKEN",
      signals: ["gitcoin_grant"],
      dataSources: [
        {
          field: "funding",
          value: `Gitcoin grants feed entry${item.amount ? ` (${item.amount})` : ""}${item.publishedAt ? ` · ${item.publishedAt.toISOString().slice(0, 10)}` : ""}`,
          sourceName: "Gitcoin",
          sourceUrl: item.link ?? item.website ?? item.githubUrl,
        },
      ],
      sources: ["Gitcoin"],
    }));
  return { candidates, errors: [], integrationOk: true, available: true };
}
