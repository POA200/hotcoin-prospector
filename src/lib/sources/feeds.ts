import { fetchWithStatus } from "@/lib/http";
import { recordProviderResult } from "@/lib/integrations";

export interface FeedEntry {
  id?: string;
  title: string;
  link?: string;
  summary?: string;
  publishedAt?: Date;
  author?: string;
}

export type FeedSignalType =
  | "FUNDING"
  | "PRODUCT_LAUNCH"
  | "PARTNERSHIP"
  | "HIRING"
  | "ECOSYSTEM_EXPANSION"
  | "CONTRIBUTOR_CALL"
  | "TOKEN_LAUNCH"
  | "COMMUNITY_GROWTH"
  | "ANNOUNCEMENT";

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function stripTags(input: string): string {
  return input
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tagContent(block: string, names: string[]): string | undefined {
  for (const name of names) {
    const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
    if (match?.[1]) {
      const cleaned = decodeXmlEntities(match[1]).trim();
      if (cleaned) return cleaned;
    }
  }
  return undefined;
}

function linkFromBlock(block: string): string | undefined {
  const atom = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (atom?.[1]) return decodeXmlEntities(atom[1]).trim();
  const rss = block.match(/<link>([\s\S]*?)<\/link>/i);
  if (rss?.[1]) {
    const value = decodeXmlEntities(rss[1]).trim();
    if (value) return value;
  }
  const guid = block.match(/<guid[^>]*>([\s\S]*?)<\/guid>/i);
  if (guid?.[1] && /^https?:\/\//i.test(guid[1].trim())) return decodeXmlEntities(guid[1]).trim();
  return undefined;
}

function parseDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value.trim());
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function parseFeed(xml: string): FeedEntry[] {
  const entries: FeedEntry[] = [];
  const blocks = [
    ...Array.from(xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)).map((m) => m[1]),
    ...Array.from(xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)).map((m) => m[1]),
  ];
  for (const block of blocks) {
    const rawTitle = tagContent(block, ["title"]);
    if (!rawTitle) continue;
    const title = stripTags(rawTitle).slice(0, 300);
    const link = linkFromBlock(block);
    const rawSummary = tagContent(block, ["summary", "description", "content", "content:encoded"]);
    const summary = rawSummary ? stripTags(rawSummary).slice(0, 1200) : undefined;
    const published = parseDate(tagContent(block, ["published", "updated", "pubDate", "dc:date"]));
    const id = tagContent(block, ["id", "guid"])?.trim();
    const author = tagContent(block, ["name", "author", "dc:creator"]);
    entries.push({
      id,
      title,
      link,
      summary,
      publishedAt: published,
      author: author ? stripTags(author).slice(0, 120) : undefined,
    });
  }
  return entries;
}

export function discoverFeedUrl(websiteUrl: string, html: string): string | undefined {
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of linkTags) {
    if (!/type=["']application\/(?:rss|atom)\+xml["']/i.test(tag)) continue;
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1];
    if (!href) continue;
    try {
      return new URL(decodeXmlEntities(href), websiteUrl).toString();
    } catch {
      // keep looking
    }
  }
  return undefined;
}

export async function fetchFeed(url: string, opts: { ttlMs?: number } = {}): Promise<{
  ok: boolean;
  entries: FeedEntry[];
  error?: string;
}> {
  const res = await fetchWithStatus<string>(url, {
    timeoutMs: 15_000,
    ttlMs: opts.ttlMs ?? 30 * 60_000,
    accept: "application/atom+xml, application/rss+xml, application/xml, text/xml, */*",
    retries: 1,
  });
  await recordProviderResult("feeds", {
    ok: res.ok,
    status: res.status,
    error: res.ok ? undefined : res.error ?? "Feed request failed",
    latencyMs: res.latencyMs,
  });
  if (!res.ok || typeof res.data !== "string") {
    return { ok: false, entries: [], error: res.error ?? "Feed request failed" };
  }
  const entries = parseFeed(res.data);
  if (entries.length === 0 && !/<(rss|feed|rdf:RDF)\b/i.test(res.data)) {
    return { ok: false, entries: [], error: "Response is not a valid RSS/Atom feed" };
  }
  return { ok: true, entries };
}

export function classifyFeedEntry(entry: Pick<FeedEntry, "title" | "summary">): {
  type: FeedSignalType;
  importance: "HIGH" | "MEDIUM" | "LOW";
} {
  const text = `${entry.title} ${entry.summary ?? ""}`;
  const rules: { type: FeedSignalType; re: RegExp; importance: "HIGH" | "MEDIUM" | "LOW" }[] = [
    {
      type: "FUNDING",
      re: /\b(raises?|raised|funding round|seed round|pre-seed|series [a-c]|strategic round|investment|investors?|backed by)\b/i,
      importance: "HIGH",
    },
    {
      type: "TOKEN_LAUNCH",
      re: /\b(tge|token generation event|token launch|fair launch|ido|ico|token sale|tokenomics)\b/i,
      importance: "HIGH",
    },
    {
      type: "PRODUCT_LAUNCH",
      re: /\b(launch(es|ed|ing)?|new product|v[2-9]|mainnet|beta|public release|ships?|introducing|now live|upgrade)\b/i,
      importance: "MEDIUM",
    },
    {
      type: "HIRING",
      re: /\b(hiring|we'?re hiring|open roles?|join (our|the) team|careers?|job opening|recruiting|looking for (a |an )?(designer|developer|engineer|marketer|manager|contributor))\b/i,
      importance: "HIGH",
    },
    {
      type: "PARTNERSHIP",
      re: /\b(partner(s|ship|ed|ing)?|collaborat(e|ion|ing)|integration|integrates|teams? up|alliance|joins? (the |an |a )?(ecosystem|network|protocol|initiative|alliance|program))\b/i,
      importance: "MEDIUM",
    },
    {
      type: "CONTRIBUTOR_CALL",
      re: /\b(bounty|bounties|grants?|contributors? wanted|open source contributors?|call for builders|rfp|ambassador program)\b/i,
      importance: "MEDIUM",
    },
    {
      type: "ECOSYSTEM_EXPANSION",
      re: /\b(expands?|expansion|new ecosystem|multichain|multi-chain|listing|lists? on|deploys? on|launches? on)\b/i,
      importance: "MEDIUM",
    },
    {
      type: "COMMUNITY_GROWTH",
      re: /\b(community|milestone|followers|members|airdrop|campaign|quest)\b/i,
      importance: "LOW",
    },
  ];
  for (const rule of rules) {
    if (rule.re.test(text)) return { type: rule.type, importance: rule.importance };
  }
  return { type: "ANNOUNCEMENT", importance: "LOW" };
}
