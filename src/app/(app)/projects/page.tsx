import Link from "next/link";
import { ArrowUpRight, FolderKanban, Search, Sparkles, Users } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  Badge,
  Card,
  EmptyState,
  buttonClass,
  classificationTone,
  hotcoinLabel,
  hotcoinTone,
  inputClass,
  scoreTone,
  selectClass,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { CATEGORIES, CHAIN_LABELS, chainLabel, formatUsd, timeAgo } from "@/lib/utils";
import { HUNTER_CLASSIFICATION_LABELS, serviceLabel } from "@/lib/hunter/constants";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 40;

function param(sp: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const v = sp[key];
  const raw = Array.isArray(v) ? v[0] : v;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function hunterTone(classification: string | null | undefined): "success" | "info" | "warning" | "orange" | "danger" | "muted" | "purple" {
  switch (classification) {
    case "EXCELLENT":
      return "success";
    case "STRONG":
      return "info";
    case "POTENTIAL":
      return "warning";
    case "WEAK":
      return "orange";
    case "NOT_RECOMMENDED":
      return "danger";
    default:
      return "muted";
  }
}

export default async function UnifiedProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = param(sp, "q");
  const chain = param(sp, "chain");
  const category = param(sp, "category");
  const app = param(sp, "app") ?? "ALL";
  const sort = param(sp, "sort") ?? "recent";
  const hunterMin = Number(param(sp, "hunterMin") ?? "");
  const page = Math.max(1, Math.floor(Number(param(sp, "page") ?? "1")) || 1);

  const and: Prisma.ProjectWhereInput[] = [{ isActive: true }];
  if (q) {
    and.push({
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { ticker: { contains: q, mode: "insensitive" } },
        { contractAddress: { contains: q, mode: "insensitive" } },
        { website: { contains: q, mode: "insensitive" } },
        { xAccount: { contains: q, mode: "insensitive" } },
        { category: { contains: q, mode: "insensitive" } },
        { contactPerson: { contains: q, mode: "insensitive" } },
        { contacts: { some: { OR: [{ name: { contains: q, mode: "insensitive" } }, { position: { contains: q, mode: "insensitive" } }, { xUsername: { contains: q, mode: "insensitive" } }] } } },
        { hunterNeeds: { some: { problem: { contains: q, mode: "insensitive" } } } },
      ],
    });
  }
  if (chain) and.push({ OR: [{ chain }, { chains: { has: chain } }] });
  if (category) and.push({ category });
  if (Number.isFinite(hunterMin) && hunterMin > 0) {
    and.push({ hunterProfile: { is: { opportunityScore: { gte: hunterMin } } } });
  }
  switch (app) {
    case "HOTCOIN_QUALIFIED":
      and.push({ qualified: true });
      break;
    case "HUNTER_QUALIFIED":
      and.push({ hunterProfile: { is: { qualified: true } } });
      break;
    case "BOTH":
      and.push({ qualified: true });
      and.push({ hunterProfile: { is: { qualified: true } } });
      break;
    case "HUNTER_TRACKED":
      and.push({ hunterProfile: { isNot: null } });
      break;
    case "WITH_NEEDS":
      and.push({ hunterNeeds: { some: { status: { not: "REJECTED" } } } });
      break;
    default:
      break;
  }
  const where: Prisma.ProjectWhereInput = { AND: and };

  let orderBy: Prisma.ProjectOrderByWithRelationInput[] = [{ discoveredAt: "desc" }];
  switch (sort) {
    case "hunter":
      orderBy = [{ hunterProfile: { opportunityScore: "desc" } }, { updatedAt: "desc" }];
      break;
    case "hotcoin":
      orderBy = [{ qualified: "desc" }, { leadScore: "desc" }, { updatedAt: "desc" }];
      break;
    case "name":
      orderBy = [{ name: "asc" }];
      break;
    case "marketCap":
      orderBy = [{ marketCap: { sort: "desc", nulls: "last" } }];
      break;
    case "updated":
      orderBy = [{ updatedAt: "desc" }];
      break;
    default:
      orderBy = [{ discoveredAt: "desc" }];
  }

  const [projects, total, totalActive, bothCount, hunterQualifiedCount, hotcoinQualifiedCount] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        hunterProfile: true,
        contacts: { select: { id: true, isDecisionMaker: true, dmStatus: true } },
      },
    }),
    prisma.project.count({ where }),
    prisma.project.count({ where: { isActive: true } }),
    prisma.project.count({ where: { isActive: true, qualified: true, hunterProfile: { is: { qualified: true } } } }),
    prisma.project.count({ where: { isActive: true, hunterProfile: { is: { qualified: true } } } }),
    prisma.project.count({ where: { isActive: true, qualified: true } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const buildQuery = (overrides: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    const base: Record<string, string | number | undefined> = {
      q,
      chain,
      category,
      app: app === "ALL" ? undefined : app,
      sort: sort === "recent" ? undefined : sort,
      hunterMin: Number.isFinite(hunterMin) && hunterMin > 0 ? hunterMin : undefined,
      ...overrides,
    };
    for (const [key, value] of Object.entries(base)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    const qs = params.toString();
    return qs ? `/projects?${qs}` : "/projects";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <FolderKanban className="h-5 w-5 text-primary" />
            Unified Projects
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Every project known to the platform. Hotcoin listing qualification, Opportunity Hunter classification,
            scoring and CRM history stay independent per application — a project can be a poor listing fit and an
            excellent design or frontend client.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge tone="muted">Unified database: {totalActive}</Badge>
          <Badge tone="info">Hotcoin qualified: {hotcoinQualifiedCount}</Badge>
          <Badge tone="purple">Hunter qualified: {hunterQualifiedCount}</Badge>
          <Badge tone="success">Both: {bothCount}</Badge>
        </div>
      </div>

      <Card>
        <form method="get" action="/projects" className="grid gap-3 p-4 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input name="q" defaultValue={q ?? ""} placeholder="Name, ticker, contract, founder, X handle, issue…" className={`${inputClass} pl-8`} />
          </div>
          <select name="app" defaultValue={app} className={`${selectClass} md:col-span-2`}>
            <option value="ALL">All projects</option>
            <option value="HOTCOIN_QUALIFIED">Hotcoin qualified</option>
            <option value="HUNTER_QUALIFIED">Hunter qualified</option>
            <option value="BOTH">Qualified in both apps</option>
            <option value="HUNTER_TRACKED">Tracked by Hunter</option>
            <option value="WITH_NEEDS">Hunter service gaps</option>
          </select>
          <select name="chain" defaultValue={chain ?? ""} className={`${selectClass} md:col-span-2`}>
            <option value="">All ecosystems</option>
            {Object.entries(CHAIN_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select name="category" defaultValue={category ?? ""} className={`${selectClass} md:col-span-2`}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select name="sort" defaultValue={sort} className={`${selectClass} md:col-span-1`}>
            <option value="recent">Newest</option>
            <option value="updated">Updated</option>
            <option value="hunter">Hunter score</option>
            <option value="hotcoin">Hotcoin score</option>
            <option value="marketCap">Market cap</option>
            <option value="name">Name</option>
          </select>
          <input
            name="hunterMin"
            type="number"
            min={0}
            max={100}
            defaultValue={Number.isFinite(hunterMin) && hunterMin > 0 ? hunterMin : ""}
            placeholder="Min Hunter score"
            className={`${inputClass} md:col-span-1`}
          />
          <div className="flex items-center gap-2 md:col-span-12">
            <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
              Apply filters
            </button>
            <Link href="/projects" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Reset
            </Link>
            <span className="ml-auto text-[11px] text-muted-foreground">
              {total.toLocaleString("en-US")} matching project{total === 1 ? "" : "s"}
            </span>
          </div>
        </form>
      </Card>

      <Card>
        {projects.length === 0 ? (
          <EmptyState
            title="No projects match these filters"
            description="Try clearing filters or run discovery in Hotcoin Prospector or Opportunity Hunter to add projects to the unified database."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-xs">
              <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Hotcoin Prospector</th>
                  <th className="px-4 py-2.5 font-medium">Opportunity Hunter</th>
                  <th className="px-4 py-2.5 font-medium">Contacts</th>
                  <th className="px-4 py-2.5 font-medium">Updated</th>
                  <th className="px-4 py-2.5 text-right font-medium">Dossiers</th>
                </tr>
              </thead>
              <tbody>
                {projects.map((p) => {
                  const hunter = p.hunterProfile;
                  const dms = p.contacts.filter((c) => c.isDecisionMaker).length;
                  const openDm = p.contacts.some((c) => c.dmStatus === "OPEN");
                  return (
                    <tr key={p.id} className="border-b border-border/40 hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <TokenLogo src={p.logoUrl} name={p.name} size={28} />
                          <div className="min-w-0">
                            <Link href={`/projects/${p.id}`} className="block truncate font-medium text-foreground hover:text-primary">
                              {p.name}
                              {p.ticker ? <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">${p.ticker}</span> : null}
                            </Link>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                              <span>{p.category ?? "Uncategorised"}</span>
                              {p.chains.length > 0 ? <span>· {p.chains.slice(0, 2).map(chainLabel).join(", ")}{p.chains.length > 2 ? ` +${p.chains.length - 2}` : ""}</span> : p.chain ? <span>· {chainLabel(p.chain)}</span> : null}
                              {p.marketCap ? <span>· {formatUsd(p.marketCap)}</span> : null}
                              <span>· {p.tokenStatus === "NO_TOKEN" ? "No token" : p.tokenStatus === "TOKEN" ? "Token" : "Token status unknown"}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={hotcoinTone(p.hotcoinStatus)}>{hotcoinLabel(p.hotcoinStatus)}</Badge>
                          <Badge tone={classificationTone(p.classification)}>{p.classification.replace(/_/g, " ").toLowerCase()}</Badge>
                          <span className="tabular-nums text-muted-foreground">{p.qualified ? `${p.leadScore}/100` : "—"}</span>
                        </div>
                        <div className="mt-1 text-[10px] text-muted-foreground">
                          Hotcoin pipeline: {p.pipelineStatus.replace(/_/g, " ").toLowerCase()}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {hunter ? (
                          <>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone={scoreTone(hunter.opportunityScore)}>{hunter.opportunityScore}/100</Badge>
                              <Badge tone={hunterTone(hunter.classification)}>
                                {HUNTER_CLASSIFICATION_LABELS[hunter.classification] ?? hunter.classification}
                              </Badge>
                              {hunter.qualified ? <Badge tone="success">Qualified</Badge> : null}
                            </div>
                            <div className="mt-1 text-[10px] text-muted-foreground">
                              {hunter.serviceNeedCount > 0 ? `${hunter.serviceNeedCount} service gap${hunter.serviceNeedCount === 1 ? "" : "s"}` : "No evidenced gaps"}
                              {hunter.primaryService ? ` · ${serviceLabel(hunter.primaryService)}` : ""}
                            </div>
                          </>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">Not researched in Hunter yet</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Users className="h-3 w-3 text-muted-foreground" />
                          <span className="tabular-nums">{p.contacts.length}</span>
                          {dms > 0 ? <Badge tone="info">{dms} decision-maker{dms === 1 ? "" : "s"}</Badge> : null}
                          {openDm ? <Badge tone="success">Open DM</Badge> : null}
                        </div>
                        <div className="mt-1 text-[10px] text-muted-foreground">{p.hasDecisionMaker ? "Hotcoin: decision-maker found" : "Hotcoin: none found"}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{timeAgo(p.updatedAt)}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex flex-col items-end gap-1">
                          <Link href={`/projects/${p.id}`} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                            Hotcoin dossier
                            <ArrowUpRight className="h-3 w-3" />
                          </Link>
                          <Link href={`/hunter/opportunities/${p.id}`} className="inline-flex items-center gap-1 text-[11px] text-purple-300 hover:underline">
                            <Sparkles className="h-3 w-3" />
                            Hunter dossier
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {totalPages > 1 ? (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Link href={buildQuery({ page: page - 1 })} className={buttonClass({ variant: "outline", size: "sm" })}>
                Previous
              </Link>
            ) : null}
            {page < totalPages ? (
              <Link href={buildQuery({ page: page + 1 })} className={buttonClass({ variant: "outline", size: "sm" })}>
                Next
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
