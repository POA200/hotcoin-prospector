import Link from "next/link";
import {
  ArrowUpRight,
  Bookmark,
  ClipboardList,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  Badge,
  Card,
  EmptyState,
  buttonClass,
  inputClass,
  scoreTone,
  selectClass,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { SubmitButton } from "@/components/forms/submit-button";
import {
  DISCOVERY_PERIODS,
  HUNTER_CLASSIFICATIONS,
  HUNTER_CLASSIFICATION_LABELS,
  HUNTER_ECOSYSTEMS,
  HUNTER_PIPELINE_LABELS,
  SERVICE_CATALOG,
  serviceLabel,
} from "@/lib/hunter/constants";
import { ACCESS_LABELS, chainLabel, timeAgo } from "@/lib/utils";
import {
  deleteHunterFilterAction,
  researchHunterProjectAction,
  saveHunterFilterAction,
} from "../actions";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

function param(sp: Record<string, string | string[] | undefined>, key: string): string | undefined {
  const v = sp[key];
  const raw = Array.isArray(v) ? v[0] : v;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function hunterTone(classification: string): "success" | "info" | "warning" | "orange" | "danger" | "muted" {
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

export default async function HunterOpportunitiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const q = param(sp, "q");
  const classification = param(sp, "classification");
  const service = param(sp, "service");
  const ecosystem = param(sp, "ecosystem");
  const period = param(sp, "period");
  const minScore = Number(param(sp, "minScore") ?? "");
  const activity = param(sp, "activity");
  const accessibility = param(sp, "accessibility");
  const hasDm = param(sp, "dm") === "1";
  const scope = param(sp, "scope") ?? "qualified";
  const sort = param(sp, "sort") ?? "score";
  const page = Math.max(1, Math.floor(Number(param(sp, "page") ?? "1")) || 1);

  const and: Prisma.HunterProfileWhereInput[] = [{ isActive: true }];
  if (scope === "qualified") and.push({ qualified: true });
  else if (scope === "researched") and.push({ researchStatus: { in: ["COMPLETED", "PARTIAL"] } });
  if (q) {
    and.push({
      OR: [
        { project: { name: { contains: q, mode: "insensitive" } } },
        { project: { ticker: { contains: q, mode: "insensitive" } } },
        { project: { category: { contains: q, mode: "insensitive" } } },
        { project: { description: { contains: q, mode: "insensitive" } } },
        { project: { hunterNeeds: { some: { problem: { contains: q, mode: "insensitive" } } } } },
        { primaryService: { contains: q, mode: "insensitive" } },
      ],
    });
  }
  if (classification) and.push({ classification });
  if (service) and.push({ recommendedServices: { has: service } });
  if (ecosystem) {
    and.push({ project: { OR: [{ chain: ecosystem }, { chains: { has: ecosystem } }] } });
  }
  if (period) {
    const days = DISCOVERY_PERIODS.find((p) => p.key === period)?.days;
    if (days) {
      const cutoff = new Date(new Date().getTime() - days * 86_400_000);
      and.push({ OR: [{ researchedAt: { gte: cutoff } }, { updatedAt: { gte: cutoff } }] });
    }
  }
  if (Number.isFinite(minScore) && minScore > 0) and.push({ opportunityScore: { gte: minScore } });
  if (activity) and.push({ activityStatus: activity });
  if (accessibility) and.push({ contactAccessibility: accessibility });
  if (hasDm) and.push({ hasDecisionMaker: true });

  const where: Prisma.HunterProfileWhereInput = { AND: and };
  const orderBy: Prisma.HunterProfileOrderByWithRelationInput[] =
    sort === "recent"
      ? [{ researchedAt: { sort: "desc", nulls: "last" } }, { opportunityScore: "desc" }]
      : sort === "discovered"
        ? [{ discoveredAt: "desc" }]
        : sort === "lowscore"
          ? [{ opportunityScore: "asc" }]
          : [{ opportunityScore: "desc" }, { updatedAt: "desc" }];

  const [profiles, total, qualifiedCount, allCount, savedFilters] = await Promise.all([
    prisma.hunterProfile.findMany({
      where,
      orderBy,
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: {
        project: {
          include: {
            hunterDeal: { select: { stage: true, nextFollowUpAt: true } },
          },
        },
      },
    }),
    prisma.hunterProfile.count({ where }),
    prisma.hunterProfile.count({ where: { isActive: true, qualified: true } }),
    prisma.hunterProfile.count({ where: { isActive: true } }),
    prisma.savedFilter.findMany({ where: { app: "HUNTER" }, orderBy: { createdAt: "desc" }, take: 12 }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const filterParams = {
    q,
    classification,
    service,
    ecosystem,
    period,
    minScore: Number.isFinite(minScore) && minScore > 0 ? String(minScore) : undefined,
    activity,
    accessibility,
    dm: hasDm ? "1" : undefined,
    scope: scope === "qualified" ? undefined : scope,
    sort: sort === "score" ? undefined : sort,
  };
  const queryString = (() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filterParams)) {
      if (value) params.set(key, value);
    }
    return params.toString();
  })();
  const currentUrl = `/hunter/opportunities${queryString ? `?${queryString}` : ""}`;
  const pageLink = (p: number) => {
    const params = new URLSearchParams(queryString);
    if (p > 1) params.set("page", String(p));
    const qs = params.toString();
    return qs ? `/hunter/opportunities?${qs}` : "/hunter/opportunities";
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <ClipboardList className="h-5 w-5 text-purple-300" />
            Opportunities
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Every project researched by Opportunity Hunter with its independent classification, evidenced service gaps,
            recommended services and contact availability. {qualifiedCount} qualified of {allCount} tracked projects.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
            <Sparkles className="h-3.5 w-3.5" />
            Run discovery
          </Link>
          <Link href="/hunter/pipeline" className={buttonClass({ variant: "outline", size: "sm" })}>
            Pipeline CRM
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          { key: "qualified", label: `Qualified (${qualifiedCount})` },
          { key: "researched", label: "Researched" },
          { key: "all", label: `All tracked (${allCount})` },
        ].map((tab) => {
          const params = new URLSearchParams(queryString);
          if (tab.key === "qualified") params.delete("scope");
          else params.set("scope", tab.key);
          const qs = params.toString();
          return (
            <Link
              key={tab.key}
              href={qs ? `/hunter/opportunities?${qs}` : "/hunter/opportunities"}
              className={`rounded-full border px-3 py-1 transition-colors ${
                scope === tab.key
                  ? "border-primary/50 bg-primary/12 text-foreground"
                  : "border-border/80 bg-card/60 text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <Card>
        <form method="get" action="/hunter/opportunities" className="grid gap-3 p-4 md:grid-cols-12">
          {scope !== "qualified" ? <input type="hidden" name="scope" value={scope} /> : null}
          <div className="relative md:col-span-3">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input name="q" defaultValue={q ?? ""} placeholder="Project, ticker, need, service…" className={`${inputClass} pl-8`} />
          </div>
          <select name="classification" defaultValue={classification ?? ""} className={`${selectClass} md:col-span-2`}>
            <option value="">All classifications</option>
            {HUNTER_CLASSIFICATIONS.map((c) => (
              <option key={c} value={c}>
                {HUNTER_CLASSIFICATION_LABELS[c]}
              </option>
            ))}
            <option value="NOT_ASSESSED">Not assessed</option>
          </select>
          <select name="service" defaultValue={service ?? ""} className={`${selectClass} md:col-span-2`}>
            <option value="">Any service</option>
            {SERVICE_CATALOG.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <select name="ecosystem" defaultValue={ecosystem ?? ""} className={`${selectClass} md:col-span-2`}>
            <option value="">All ecosystems</option>
            {Object.entries(HUNTER_ECOSYSTEMS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select name="period" defaultValue={period ?? ""} className={`${selectClass} md:col-span-1`}>
            <option value="">Any time</option>
            {DISCOVERY_PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <input name="minScore" type="number" min={0} max={100} defaultValue={Number.isFinite(minScore) && minScore > 0 ? minScore : ""} placeholder="Min score" className={`${inputClass} md:col-span-1`} />
          <select name="activity" defaultValue={activity ?? ""} className={`${selectClass} md:col-span-1`}>
            <option value="">Any activity</option>
            <option value="ACTIVE">Active</option>
            <option value="LOW_ACTIVITY">Low activity</option>
            <option value="UNKNOWN">Unknown</option>
          </select>
          <select name="accessibility" defaultValue={accessibility ?? ""} className={`${selectClass} md:col-span-2`}>
            <option value="">Any contact access</option>
            {Object.entries(ACCESS_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-2 rounded-md border border-border/60 px-2.5 text-[11px] md:col-span-2">
            <input type="checkbox" name="dm" value="1" defaultChecked={hasDm} />
            Has decision-maker
          </label>
          <select name="sort" defaultValue={sort} className={`${selectClass} md:col-span-2`}>
            <option value="score">Highest score</option>
            <option value="recent">Recently researched</option>
            <option value="discovered">Recently discovered</option>
            <option value="lowscore">Lowest score</option>
          </select>
          <div className="flex flex-wrap items-center gap-2 md:col-span-12">
            <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
              Apply filters
            </button>
            <Link href="/hunter/opportunities" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Reset
            </Link>
            <span className="ml-auto text-[11px] text-muted-foreground">{total} matching</span>
          </div>
        </form>
        <div className="flex flex-wrap items-end gap-3 border-t border-border/60 bg-background/30 p-3">
          <form action={saveHunterFilterAction} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="query" value={queryString} />
            <div>
              <label className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Save current filters</label>
              <input name="name" required placeholder="e.g. High-score DeFi with DM" className={`${inputClass} mt-1 h-8 w-56 text-xs`} />
            </div>
            <SubmitButton variant="outline" pendingLabel="Saving…">
              <Bookmark className="h-3.5 w-3.5" />
              Save filter
            </SubmitButton>
          </form>
          {savedFilters.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Saved:</span>
              {savedFilters.map((f) => {
                const query = (f.filters as { query?: string } | null)?.query ?? "";
                const display = f.name.replace(/^HUNTER · /, "");
                return (
                  <span key={f.id} className="inline-flex items-center overflow-hidden rounded-md border border-border/70 bg-card text-[11px]">
                    <Link href={query ? `/hunter/opportunities?${query}` : "/hunter/opportunities"} className="px-2 py-1 text-primary hover:bg-muted">
                      {display}
                    </Link>
                    <form action={deleteHunterFilterAction}>
                      <input type="hidden" name="id" value={f.id} />
                      <button type="submit" className="px-1.5 py-1 text-muted-foreground hover:bg-muted hover:text-danger" title="Delete saved filter">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </form>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>
      </Card>

      <Card>
        {profiles.length === 0 ? (
          <EmptyState
            title="No opportunities match"
            description="Try a different scope or clear filters. If no projects have been researched yet, run a discovery from the Discovery page."
            action={
              <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
                <Sparkles className="h-3.5 w-3.5" />
                Run discovery
              </Link>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-xs">
              <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Score</th>
                  <th className="px-4 py-2.5 font-medium">Primary service</th>
                  <th className="px-4 py-2.5 text-right font-medium">Gaps</th>
                  <th className="px-4 py-2.5 font-medium">Decision-maker / contact</th>
                  <th className="px-4 py-2.5 font-medium">Activity</th>
                  <th className="px-4 py-2.5 font-medium">Research</th>
                  <th className="px-4 py-2.5 font-medium">Pipeline</th>
                  <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((p) => (
                  <tr key={p.id} className="border-b border-border/40 hover:bg-muted/20">
                    <td className="px-4 py-3">
                      <Link href={`/hunter/opportunities/${p.project.id}`} className="flex items-center gap-2.5">
                        <TokenLogo src={p.project.logoUrl} name={p.project.name} size={28} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium hover:text-primary">
                            {p.project.name}
                            {p.project.ticker ? <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">${p.project.ticker}</span> : null}
                          </span>
                          <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                            {p.project.category ?? "Uncategorised"}
                            {p.project.chain ? ` · ${chainLabel(p.project.chain)}` : ""}
                            {p.project.tokenStatus === "NO_TOKEN" ? " · no token" : ""}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={scoreTone(p.opportunityScore)}>{p.opportunityScore}</Badge>
                        <Badge tone={hunterTone(p.classification)}>
                          {HUNTER_CLASSIFICATION_LABELS[p.classification] ?? p.classification}
                        </Badge>
                        {p.qualified ? <Badge tone="success">Qualified</Badge> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {serviceLabel(p.primaryService)}
                      {p.recommendedServices.length > 1 ? (
                        <span className="block text-[10px] text-muted-foreground/80">+{p.recommendedServices.length - 1} more</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {p.serviceNeedCount}
                      <span className="block text-[10px] text-muted-foreground">{p.verifiedNeedCount} verified</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={p.hasDecisionMaker ? "text-foreground" : "text-muted-foreground"}>
                        {p.hasDecisionMaker ? `${p.decisionMakerCount} decision-maker${p.decisionMakerCount === 1 ? "" : "s"}` : "None identified"}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">{p.bestContactChannel ?? ACCESS_LABELS[p.contactAccessibility] ?? p.contactAccessibility}</span>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={p.activityStatus === "ACTIVE" ? "success" : p.activityStatus === "LOW_ACTIVITY" ? "warning" : "muted"}>
                        {p.activityStatus === "LOW_ACTIVITY" ? "Low activity" : p.activityStatus === "ACTIVE" ? "Active" : "Unknown"}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {p.researchedAt ? timeAgo(p.researchedAt) : "Not researched"}
                      <span className="block text-[10px]">{p.researchStatus.replace(/_/g, " ").toLowerCase()}</span>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {p.project.hunterDeal ? HUNTER_PIPELINE_LABELS[p.project.hunterDeal.stage] ?? p.project.hunterDeal.stage : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-end gap-1.5">
                        <Link href={`/hunter/opportunities/${p.project.id}`} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                          Open dossier
                          <ArrowUpRight className="h-3 w-3" />
                        </Link>
                        <form action={researchHunterProjectAction}>
                          <input type="hidden" name="projectId" value={p.project.id} />
                          <input type="hidden" name="returnTo" value={currentUrl} />
                          <input type="hidden" name="force" value="true" />
                          <SubmitButton variant="ghost" pendingLabel="Researching…">
                            <RefreshCw className="h-3 w-3" />
                            Re-research
                          </SubmitButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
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
              <Link href={pageLink(page - 1)} className={buttonClass({ variant: "outline", size: "sm" })}>
                Previous
              </Link>
            ) : null}
            {page < totalPages ? (
              <Link href={pageLink(page + 1)} className={buttonClass({ variant: "outline", size: "sm" })}>
                Next
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
