import { fetchWithStatus } from "@/lib/http";
import { recordProviderResult } from "@/lib/integrations";
import { extractSocialLinks, type Candidate } from "@/lib/providers";

const GIVETH_GRAPHQL_URL = "https://mainnet.serve.giveth.io/graphql";
const CACHE_TTL_MS = 30 * 60_000;

const LIST_QUERY = `query GivethDiscoveryProjects($limit: Int!) {
  allProjects(skip: 0, limit: $limit, sortingBy: RecentlyUpdated, filters: [Verified]) {
    totalCount
    projects {
      id
      title
      slug
      descriptionSummary
      website
      projectUrl
      creationDate
      updatedAt
      totalDonations
      totalRaised
      verified
      listed
      adminUser { name twitterName }
      categories { name }
    }
  }
}`;

const DETAIL_FIELDS = `
  id
  title
  slug
  website
  projectUrl
  description
  descriptionSummary
  creationDate
  updatedAt
  totalDonations
  totalRaised
  verified
  listed
  socialMedia { type link }
  adminUser { name twitterName }
  categories { name }
`;

const ALLOWED_SOCIAL_TYPES = new Set([
  "website",
  "x",
  "twitter",
  "github",
  "telegram",
  "discord",
  "docs",
  "documentation",
  "gitbook",
]);

interface GraphqlError {
  message?: unknown;
}

interface GraphqlEnvelope<T> {
  data?: T;
  errors?: GraphqlError[];
}

interface GivethListPayload {
  allProjects?: {
    totalCount?: number;
    projects?: unknown[];
  };
}

interface GivethQueryResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  status: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function normalizeUrl(value: unknown): string | undefined {
  const raw = asString(value);
  if (!raw) return undefined;
  let candidate = raw;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    candidate = candidate.startsWith("//") ? `https:${candidate}` : `https://${candidate}`;
  }
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function cleanText(value: unknown, max = 1200): string | undefined {
  const raw = asString(value);
  if (!raw) return undefined;
  const text = raw
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.slice(0, max) : undefined;
}

function asDate(value: unknown): Date | undefined {
  const raw = asString(value);
  if (!raw) return undefined;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function parseId(value: unknown): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  if (typeof value === "string" && /^\d{1,15}$/.test(value.trim())) return value.trim();
  return null;
}

function buildDetailQuery(ids: string[]): string {
  const selections = ids
    .map((id, index) => `p${index}: projectById(id: ${Number(id)}) { ${DETAIL_FIELDS} }`)
    .join("\n");
  return `query GivethProjectDetails {\n${selections}\n}`;
}

async function givethGraphql<T>(query: string, variables?: Record<string, unknown>): Promise<GivethQueryResult<T>> {
  const res = await fetchWithStatus<GraphqlEnvelope<T>>(GIVETH_GRAPHQL_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://giveth.io" },
    body: JSON.stringify({ query, variables }),
    accept: "application/json",
    timeoutMs: 20_000,
    ttlMs: CACHE_TTL_MS,
    cacheKey: `giveth:${query}:${JSON.stringify(variables ?? {})}`,
    retries: 1,
  });
  const payload = res.data;
  const graphqlErrors = Array.isArray(payload?.errors)
    ? payload.errors
        .map((entry) => (typeof entry?.message === "string" ? entry.message.trim() : ""))
        .filter(Boolean)
        .join("; ")
    : "";
  let error: string | undefined;
  if (!res.ok) {
    error = res.error ?? `HTTP ${res.status}`;
  } else if (graphqlErrors) {
    error = graphqlErrors;
  } else if (!payload) {
    error = "Giveth API returned an empty response";
  } else if (payload.data === undefined) {
    error = "Giveth API returned no data";
  }
  const ok = error === undefined;
  await recordProviderResult("giveth", {
    ok,
    status: res.status,
    error,
    latencyMs: res.latencyMs,
  });
  if (!ok) {
    return { ok: false, error: error ?? "Giveth API request failed", status: res.status };
  }
  return { ok: true, data: payload?.data, status: res.status };
}

export function mapGivethProject(raw: unknown): Candidate | null {
  const project = asRecord(raw);
  if (!project) return null;
  const name = cleanText(project.title, 200);
  if (!name) return null;

  const slug = asString(project.slug);
  const link =
    normalizeUrl(project.projectUrl) ?? (slug ? `https://giveth.io/project/${slug}` : undefined);
  const links: { type?: string; label?: string; url?: string }[] = [];
  const directWebsite = normalizeUrl(project.website);
  if (directWebsite) links.push({ type: "website", url: directWebsite });

  const socialMedia = Array.isArray(project.socialMedia) ? project.socialMedia : [];
  for (const entry of socialMedia) {
    const row = asRecord(entry);
    if (!row) continue;
    const type = asString(row.type)?.toLowerCase();
    if (!type || !ALLOWED_SOCIAL_TYPES.has(type)) continue;
    const url = normalizeUrl(row.link);
    if (url) links.push({ type, url });
  }

  const social = extractSocialLinks(links, { sourceName: "Giveth" });
  const admin = asRecord(project.adminUser);
  const adminTwitter = cleanText(admin?.twitterName, 100)?.replace(/^@/, "");
  const xAccount = social.xAccount ?? (adminTwitter && !/\s/.test(adminTwitter) ? adminTwitter : undefined);
  const description = cleanText(project.descriptionSummary, 1200) ?? cleanText(project.description, 1200);
  const publishedAt = asDate(project.creationDate) ?? asDate(project.updatedAt);
  const raised = asNumber(project.totalRaised);
  const donated = asNumber(project.totalDonations);
  const amount = raised && raised > 0 ? raised : donated && donated > 0 ? donated : undefined;
  const verified = project.verified === true;
  const categories = Array.isArray(project.categories)
    ? project.categories
        .map((entry) => cleanText(asRecord(entry)?.name, 80))
        .filter((value): value is string => Boolean(value))
    : [];

  const fundingParts = [
    verified ? "Verified Giveth project" : "Giveth project",
    amount !== undefined
      ? `$${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} raised/donated`
      : undefined,
    publishedAt ? publishedAt.toISOString().slice(0, 10) : undefined,
    categories.length ? categories.slice(0, 3).join(", ") : undefined,
  ].filter((part): part is string => Boolean(part));

  return {
    name,
    chains: [],
    website: social.website,
    githubUrl: social.githubUrl,
    xAccount,
    telegram: social.telegram,
    discord: social.discord,
    docsUrl: social.docsUrl,
    description,
    tokenStatus: "NO_TOKEN",
    signals: ["giveth_grant"],
    dataSources: [
      ...social.dataSources,
      {
        field: "funding",
        value: fundingParts.join(" · ").slice(0, 1000),
        sourceName: "Giveth",
        sourceUrl: link ?? social.website ?? social.githubUrl,
      },
    ],
    sources: ["Giveth"],
  };
}

export async function buildGivethCandidates(limit: number): Promise<{
  candidates: Candidate[];
  errors: string[];
  integrationOk: boolean;
  available: boolean;
}> {
  const requested = Math.max(1, Math.min(Math.floor(limit) || 1, 25));
  const take = Math.min(25, requested + 2);
  const list = await givethGraphql<GivethListPayload>(LIST_QUERY, { limit: take });
  if (!list.ok || !list.data) {
    return {
      candidates: [],
      errors: [list.error ?? "Giveth API request failed"],
      integrationOk: false,
      available: false,
    };
  }

  const rawProjects = Array.isArray(list.data.allProjects?.projects) ? list.data.allProjects.projects : [];
  const baseRows = rawProjects
    .filter((row) => {
      const record = asRecord(row);
      return Boolean(record && cleanText(record.title, 200) && record.listed !== false);
    })
    .slice(0, take);

  const idsByRow = baseRows.map((row) => parseId(asRecord(row)?.id));
  const detailIds = Array.from(new Set(idsByRow.filter((id): id is string => id !== null)));
  const detailById = new Map<string, Record<string, unknown>>();
  const errors: string[] = [];
  if (detailIds.length > 0) {
    const detail = await givethGraphql<Record<string, unknown>>(buildDetailQuery(detailIds));
    if (detail.ok && detail.data) {
      detailIds.forEach((id, index) => {
        const row = asRecord(detail.data?.[`p${index}`]);
        if (row) detailById.set(id, row);
      });
    } else if (detail.error) {
      errors.push(`Giveth project details failed: ${detail.error}`);
    }
  }

  const candidates: Candidate[] = [];
  for (const row of baseRows) {
    const record = asRecord(row);
    if (!record) continue;
    const id = parseId(record.id);
    const detail = id ? detailById.get(id) : undefined;
    const candidate = mapGivethProject(detail ? { ...record, ...detail, id: record.id } : record);
    if (!candidate) continue;
    candidates.push(candidate);
    if (candidates.length >= requested) break;
  }

  return { candidates, errors, integrationOk: true, available: true };
}
