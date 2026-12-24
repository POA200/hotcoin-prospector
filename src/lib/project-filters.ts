import type { Prisma } from "@prisma/client";
import { CATEGORIES, PIPELINE_STATUSES } from "@/lib/utils";

export interface ProjectFilters {
  q?: string;
  chain?: string;
  category?: string;
  classification?: string;
  pipelineStatus?: string;
  hotcoinStatus?: string;
  contactAccessibility?: string;
  tokenStatus?: string;
  tgeStatus?: string;
  activityStatus?: string;
  fundingStatus?: string;
  qualified?: string;
  hasOpenDm?: string;
  hasDecisionMaker?: string;
  minMcap?: number;
  maxMcap?: number;
  minVolume?: number;
  minLiquidity?: number;
  minCex?: number;
  maxCex?: number;
  minAgeDays?: number;
  maxAgeDays?: number;
  sort?: string;
  page?: number;
}

type RawInput = Record<string, string | string[] | undefined> | URLSearchParams;

function getRaw(input: RawInput, key: string): string | undefined {
  if (input instanceof URLSearchParams) {
    const v = input.get(key);
    return v ?? undefined;
  }
  const v = input[key];
  if (Array.isArray(v)) return v[0];
  return v;
}

function num(input: RawInput, key: string): number | undefined {
  const raw = getRaw(input, key);
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function str(input: RawInput, key: string): string | undefined {
  const raw = getRaw(input, key)?.trim();
  return raw ? raw : undefined;
}

function normalizeHotcoinFilter(value: string | undefined): string | undefined {
  switch (value) {
    case "NOT_LISTED":
      return "NEVER_LISTED";
    case "LISTED":
      return "CURRENTLY_LISTED";
    case "UNKNOWN":
      return "UNVERIFIED";
    default:
      return value;
  }
}

export function parseProjectFilters(input: RawInput): ProjectFilters {
  return {
    q: str(input, "q"),
    chain: str(input, "chain"),
    category: str(input, "category"),
    classification: str(input, "classification"),
    pipelineStatus: str(input, "pipelineStatus"),
    hotcoinStatus: normalizeHotcoinFilter(str(input, "hotcoinStatus")),
    contactAccessibility: str(input, "contactAccessibility"),
    tokenStatus: str(input, "tokenStatus"),
    tgeStatus: str(input, "tgeStatus"),
    activityStatus: str(input, "activityStatus"),
    fundingStatus: str(input, "fundingStatus"),
    qualified: str(input, "qualified"),
    hasOpenDm: str(input, "hasOpenDm"),
    hasDecisionMaker: str(input, "hasDecisionMaker"),
    minMcap: num(input, "minMcap"),
    maxMcap: num(input, "maxMcap"),
    minVolume: num(input, "minVolume"),
    minLiquidity: num(input, "minLiquidity"),
    minCex: num(input, "minCex"),
    maxCex: num(input, "maxCex"),
    minAgeDays: num(input, "minAgeDays"),
    maxAgeDays: num(input, "maxAgeDays"),
    sort: str(input, "sort"),
    page: Math.max(1, Math.floor(num(input, "page") ?? 1)),
  };
}

export function buildProjectWhere(f: ProjectFilters): Prisma.ProjectWhereInput {
  const and: Prisma.ProjectWhereInput[] = [];

  if (f.q) {
    const q = f.q;
    and.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { ticker: { contains: q, mode: "insensitive" } },
        { contractAddress: { contains: q, mode: "insensitive" } },
        { website: { contains: q, mode: "insensitive" } },
        { xAccount: { contains: q, mode: "insensitive" } },
        { category: { contains: q, mode: "insensitive" } },
        { contactPerson: { contains: q, mode: "insensitive" } },
        { contacts: { some: { OR: [{ name: { contains: q, mode: "insensitive" } }, { xUsername: { contains: q, mode: "insensitive" } }, { position: { contains: q, mode: "insensitive" } }] } } },
        { channels: { some: { OR: [{ handle: { contains: q, mode: "insensitive" } }, { label: { contains: q, mode: "insensitive" } }] } } },
        { listings: { some: { exchange: { contains: q, mode: "insensitive" } } } },
      ],
    });
  }

  if (f.chain) {
    and.push({ OR: [{ chain: f.chain }, { chains: { has: f.chain } }] });
  }
  if (f.category) {
    if (f.category === "__none__") and.push({ category: null });
    else if (f.category === "__other__") and.push({ NOT: { category: { in: [...CATEGORIES] } } });
    else if (CATEGORIES.includes(f.category as (typeof CATEGORIES)[number])) and.push({ category: f.category });
    else and.push({ category: f.category });
  }
  if (f.classification) and.push({ classification: f.classification });
  if (f.pipelineStatus) {
    if (PIPELINE_STATUSES.includes(f.pipelineStatus as (typeof PIPELINE_STATUSES)[number])) {
      and.push({ pipelineStatus: f.pipelineStatus });
    }
  }
  if (f.hotcoinStatus) and.push({ hotcoinStatus: f.hotcoinStatus });
  if (f.contactAccessibility) and.push({ contactAccessibility: f.contactAccessibility });
  if (f.tokenStatus) and.push({ tokenStatus: f.tokenStatus });
  if (f.tgeStatus) and.push({ tgeStatus: f.tgeStatus });
  if (f.activityStatus) and.push({ activityStatus: f.activityStatus });
  if (f.fundingStatus) and.push({ fundingStatus: f.fundingStatus });
  if (f.qualified === "1") and.push({ qualified: true });
  if (f.qualified === "0") and.push({ qualified: false });
  if (f.hasOpenDm === "1") {
    and.push({ OR: [{ dmOpenCount: { gt: 0 } }, { contacts: { some: { dmStatus: "OPEN" } } }] });
  }
  if (f.hasDecisionMaker === "1") {
    and.push({ OR: [{ hasDecisionMaker: true }, { contacts: { some: { isDecisionMaker: true } } }, { contactPerson: { not: null } }] });
  }
  if (f.minMcap !== undefined || f.maxMcap !== undefined) {
    and.push({
      marketCap: {
        ...(f.minMcap !== undefined ? { gte: f.minMcap } : {}),
        ...(f.maxMcap !== undefined ? { lte: f.maxMcap } : {}),
      },
    });
  }
  if (f.minVolume !== undefined) and.push({ volume24h: { gte: f.minVolume } });
  if (f.minLiquidity !== undefined) and.push({ liquidity: { gte: f.minLiquidity } });
  if (f.minCex !== undefined || f.maxCex !== undefined) {
    and.push({
      legitimacySignals: { path: ["cexVerified"], equals: true },
    });
    and.push({
      cexCount: {
        ...(f.minCex !== undefined ? { gte: f.minCex } : {}),
        ...(f.maxCex !== undefined ? { lte: f.maxCex } : {}),
      },
    });
  }
  if (f.minAgeDays !== undefined || f.maxAgeDays !== undefined) {
    const now = Date.now();
    and.push({
      launchDate: {
        not: null,
        ...(f.minAgeDays !== undefined ? { lte: new Date(now - f.minAgeDays * 86_400_000) } : {}),
        ...(f.maxAgeDays !== undefined ? { gte: new Date(now - f.maxAgeDays * 86_400_000) } : {}),
      },
    });
  }

  return and.length ? { AND: and } : {};
}

export function buildProjectOrderBy(f: ProjectFilters): Prisma.ProjectOrderByWithRelationInput[] {
  switch (f.sort) {
    case "discoveredAt":
      return [{ discoveredAt: "desc" }];
    case "updatedAt":
      return [{ updatedAt: "desc" }];
    case "marketCap":
      return [{ marketCap: { sort: "desc", nulls: "last" } }];
    case "volume24h":
      return [{ volume24h: { sort: "desc", nulls: "last" } }];
    case "cexCount":
      return [{ cexCount: "desc" }, { leadScore: "desc" }];
    case "name":
      return [{ name: "asc" }];
    default:
      return [{ qualified: "desc" }, { leadScore: "desc" }, { updatedAt: "desc" }];
  }
}

export function filtersToQueryString(f: ProjectFilters, opts: { includePage?: boolean } = {}): string {
  const params = new URLSearchParams();
  const entries: [string, string | number | undefined][] = [
    ["q", f.q],
    ["chain", f.chain],
    ["category", f.category],
    ["classification", f.classification],
    ["pipelineStatus", f.pipelineStatus],
    ["hotcoinStatus", f.hotcoinStatus],
    ["contactAccessibility", f.contactAccessibility],
    ["tokenStatus", f.tokenStatus],
    ["tgeStatus", f.tgeStatus],
    ["activityStatus", f.activityStatus],
    ["fundingStatus", f.fundingStatus],
    ["qualified", f.qualified],
    ["hasOpenDm", f.hasOpenDm],
    ["hasDecisionMaker", f.hasDecisionMaker],
    ["minMcap", f.minMcap],
    ["maxMcap", f.maxMcap],
    ["minVolume", f.minVolume],
    ["minLiquidity", f.minLiquidity],
    ["minCex", f.minCex],
    ["maxCex", f.maxCex],
    ["minAgeDays", f.minAgeDays],
    ["maxAgeDays", f.maxAgeDays],
    ["sort", f.sort],
  ];
  for (const [key, value] of entries) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  if (opts.includePage && f.page && f.page > 1) params.set("page", String(f.page));
  return params.toString();
}
