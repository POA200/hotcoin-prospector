import Link from "next/link";
import {
  Download,
  Filter,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import {
  buildProjectOrderBy,
  buildProjectWhere,
  filtersToQueryString,
  parseProjectFilters,
} from "@/lib/project-filters";
import {
  Badge,
  CLASSIFICATION_LABELS,
  Card,
  CardHeader,
  EmptyState,
  buttonClass,
  classificationTone,
  dmTone,
  hotcoinLabel,
  hotcoinTone,
  inputClass,
  scoreTone,
  selectClass,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { ScanButtons } from "@/components/scan-buttons";
import {
  ACCESS_LABELS,
  CATEGORIES,
  CHAIN_LABELS,
  DM_LABELS,
  PIPELINE_LABELS,
  PIPELINE_STATUSES,
  chainLabel,
  formatUsd,
  timeAgo,
} from "@/lib/utils";
import { saveFilterAction, deleteFilterAction } from "../../projects/actions";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 40;

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function pipelineTone(status: string): "default" | "success" | "warning" | "danger" | "info" | "muted" | "purple" | "orange" {
  switch (status) {
    case "READY_TO_CONTACT":
      return "warning";
    case "RESEARCHING":
    case "QUALIFIED":
      return "info";
    case "REPLIED":
      return "purple";
    case "INTERESTED":
    case "NEGOTIATING":
    case "DEAL_CLOSED":
      return "success";
    case "REJECTED":
      return "danger";
    case "DISCOVERED":
    case "FOLLOW_UP_LATER":
      return "muted";
    default:
      return "default";
  }
}

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const filters = parseProjectFilters(sp);
  const where = buildProjectWhere(filters);
  const orderBy = buildProjectOrderBy(filters);
  const page = filters.page ?? 1;
  const skip = (page - 1) * PAGE_SIZE;
  const baseQs = filtersToQueryString(filters, { includePage: false });

  const [projects, total, savedFilters] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy,
      skip,
      take: PAGE_SIZE,
      include: {
        contacts: { orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }], take: 1 },
      },
    }),
    prisma.project.count({ where }),
    prisma.savedFilter.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasAdvanced =
    filters.minMcap !== undefined ||
    filters.maxMcap !== undefined ||
    filters.minVolume !== undefined ||
    filters.minLiquidity !== undefined ||
    filters.minAgeDays !== undefined ||
    filters.maxAgeDays !== undefined ||
    Boolean(filters.contactAccessibility) ||
    Boolean(filters.hasOpenDm) ||
    Boolean(filters.hasDecisionMaker) ||
    Boolean(filters.tokenStatus) ||
    Boolean(filters.tgeStatus) ||
    Boolean(filters.activityStatus) ||
    Boolean(filters.fundingStatus) ||
    Boolean(filters.qualified);

  const presets = [
    { label: "1–5 CEX listings", query: "minCex=1&maxCex=5&sort=leadScore" },
    { label: "Open founder DMs", query: "hasOpenDm=1&hasDecisionMaker=1&sort=leadScore" },
    { label: "Never listed on Hotcoin", query: "hotcoinStatus=NEVER_LISTED&sort=leadScore" },
    { label: "Relisting opportunities", query: "classification=RELISTING_OPPORTUNITY&sort=leadScore" },
    { label: "Hotcoin status unverified", query: "hotcoinStatus=UNVERIFIED&sort=leadScore" },
    { label: "Solana active tokens", query: "chain=solana&minVolume=10000&sort=leadScore" },
    { label: "Market cap $1M–$50M", query: "minMcap=1000000&maxMcap=50000000&sort=leadScore" },
    { label: "Upcoming TGE", query: "tgeStatus=UPCOMING&sort=leadScore" },
    { label: "High-priority only", query: "classification=HIGH_PRIORITY&sort=leadScore" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Projects</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {total.toLocaleString("en-US")} project{total === 1 ? "" : "s"} matching current filters. Search by name,
            ticker, contract, founder, X username or exchange.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ScanButtons compact />
          <a
            href={`/api/export${baseQs ? `?${baseQs}` : ""}`}
            className={buttonClass({ variant: "outline", size: "sm" })}
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </a>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] uppercase tracking-wide text-muted-foreground">Quick filters</span>
        {presets.map((preset) => (
          <Link
            key={preset.label}
            href={`/projects?${preset.query}`}
            className="rounded-full border border-border/80 bg-card/60 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
          >
            {preset.label}
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-primary" />
              Filters & Search
            </span>
          }
          description="All filters combine. CEX-count filters only match projects whose CEX listings were verified."
        />
        <form method="get" action="/hotcoin/projects" className="space-y-3 p-4">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <div className="relative md:col-span-2">
              <label htmlFor="q" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                Search
              </label>
              <Search className="pointer-events-none absolute left-2.5 top-[29px] h-3.5 w-3.5 text-muted-foreground" />
              <input
                id="q"
                name="q"
                type="search"
                defaultValue={filters.q ?? ""}
                placeholder="Name, ticker, contract, founder, X handle…"
                className={`${inputClass} pl-8`}
              />
            </div>
            <div>
              <label htmlFor="chain" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                Blockchain
              </label>
              <select id="chain" name="chain" defaultValue={filters.chain ?? ""} className={selectClass}>
                <option value="">Any chain</option>
                {Object.entries(CHAIN_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="category" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                Category
              </label>
              <select id="category" name="category" defaultValue={filters.category ?? ""} className={selectClass}>
                <option value="">Any category</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="__other__">Other / non-standard</option>
                <option value="__none__">Uncategorized</option>
              </select>
            </div>
            <div>
              <label htmlFor="classification" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                Classification
              </label>
              <select
                id="classification"
                name="classification"
                defaultValue={filters.classification ?? ""}
                className={selectClass}
              >
                <option value="">Any classification</option>
                {Object.entries(CLASSIFICATION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="pipelineStatus" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                Pipeline status
              </label>
              <select
                id="pipelineStatus"
                name="pipelineStatus"
                defaultValue={filters.pipelineStatus ?? ""}
                className={selectClass}
              >
                <option value="">Any stage</option>
                {PIPELINE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {PIPELINE_LABELS[s] ?? s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="hotcoinStatus" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                Hotcoin status
              </label>
              <select
                id="hotcoinStatus"
                name="hotcoinStatus"
                defaultValue={filters.hotcoinStatus ?? ""}
                className={selectClass}
              >
                <option value="">Any Hotcoin status</option>
                <option value="NEVER_LISTED">Never listed on Hotcoin</option>
                <option value="CURRENTLY_LISTED">Currently listed on Hotcoin</option>
                <option value="PREVIOUSLY_LISTED_DELISTED">Previously listed (delisted)</option>
                <option value="UNVERIFIED">Verification incomplete / unverified</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="minCex" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  CEX min
                </label>
                <input
                  id="minCex"
                  name="minCex"
                  type="number"
                  min={0}
                  defaultValue={filters.minCex ?? ""}
                  className={inputClass}
                  placeholder="0"
                />
              </div>
              <div>
                <label htmlFor="maxCex" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  CEX max
                </label>
                <input
                  id="maxCex"
                  name="maxCex"
                  type="number"
                  min={0}
                  defaultValue={filters.maxCex ?? ""}
                  className={inputClass}
                  placeholder="5"
                />
              </div>
            </div>
            <div>
              <label htmlFor="sort" className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                Sort by
              </label>
              <select id="sort" name="sort" defaultValue={filters.sort ?? "leadScore"} className={selectClass}>
                <option value="leadScore">Lead score (default)</option>
                <option value="discoveredAt">Newest discovered</option>
                <option value="updatedAt">Recently updated</option>
                <option value="marketCap">Market cap</option>
                <option value="volume24h">24h volume</option>
                <option value="cexCount">CEX listing count</option>
                <option value="name">Name A–Z</option>
              </select>
            </div>
          </div>

          <details open={hasAdvanced} className="rounded-lg border border-border/70 bg-background/30">
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground">
              Advanced filters — market cap, volume, liquidity, token age, contacts
            </summary>
            <div className="grid gap-3 border-t border-border/60 p-3 md:grid-cols-2 lg:grid-cols-4">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                    Min market cap ($)
                  </label>
                  <input
                    name="minMcap"
                    type="number"
                    min={0}
                    defaultValue={filters.minMcap ?? ""}
                    className={inputClass}
                    placeholder="300000"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                    Max market cap ($)
                  </label>
                  <input
                    name="maxMcap"
                    type="number"
                    min={0}
                    defaultValue={filters.maxMcap ?? ""}
                    className={inputClass}
                    placeholder="50000000"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                    Min 24h volume ($)
                  </label>
                  <input
                    name="minVolume"
                    type="number"
                    min={0}
                    defaultValue={filters.minVolume ?? ""}
                    className={inputClass}
                    placeholder="10000"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                    Min liquidity ($)
                  </label>
                  <input
                    name="minLiquidity"
                    type="number"
                    min={0}
                    defaultValue={filters.minLiquidity ?? ""}
                    className={inputClass}
                    placeholder="25000"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                    Token age ≥ days
                  </label>
                  <input
                    name="minAgeDays"
                    type="number"
                    min={0}
                    defaultValue={filters.minAgeDays ?? ""}
                    className={inputClass}
                    placeholder="7"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                    Token age ≤ days
                  </label>
                  <input
                    name="maxAgeDays"
                    type="number"
                    min={0}
                    defaultValue={filters.maxAgeDays ?? ""}
                    className={inputClass}
                    placeholder="1095"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  Contact accessibility
                </label>
                <select
                  name="contactAccessibility"
                  defaultValue={filters.contactAccessibility ?? ""}
                  className={selectClass}
                >
                  <option value="">Any accessibility</option>
                  {Object.entries(ACCESS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  Token status
                </label>
                <select name="tokenStatus" defaultValue={filters.tokenStatus ?? ""} className={selectClass}>
                  <option value="">Any</option>
                  <option value="TOKEN">Live token</option>
                  <option value="UPCOMING">Upcoming token</option>
                  <option value="UNKNOWN">Unknown</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  TGE status
                </label>
                <select name="tgeStatus" defaultValue={filters.tgeStatus ?? ""} className={selectClass}>
                  <option value="">Any</option>
                  <option value="COMPLETED">TGE completed</option>
                  <option value="UPCOMING">Upcoming TGE</option>
                  <option value="UNKNOWN">Unknown</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  Activity status
                </label>
                <select name="activityStatus" defaultValue={filters.activityStatus ?? ""} className={selectClass}>
                  <option value="">Any</option>
                  <option value="ACTIVE">Active</option>
                  <option value="LOW_ACTIVITY">Low activity</option>
                  <option value="UNKNOWN">Unknown</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">
                  Funding status
                </label>
                <select name="fundingStatus" defaultValue={filters.fundingStatus ?? ""} className={selectClass}>
                  <option value="">Any</option>
                  <option value="FUNDED">Funded</option>
                  <option value="NOT_FUNDED">Not funded</option>
                  <option value="UNKNOWN">Unknown</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-4 md:col-span-2 lg:col-span-4">
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    name="hasOpenDm"
                    value="1"
                    defaultChecked={filters.hasOpenDm === "1"}
                    className="h-3.5 w-3.5 rounded border-input bg-background accent-primary"
                  />
                  Verified open DM only
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    name="hasDecisionMaker"
                    value="1"
                    defaultChecked={filters.hasDecisionMaker === "1"}
                    className="h-3.5 w-3.5 rounded border-input bg-background accent-primary"
                  />
                  Identifiable decision-maker
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    name="qualified"
                    value="1"
                    defaultChecked={filters.qualified === "1"}
                    className="h-3.5 w-3.5 rounded border-input bg-background accent-primary"
                  />
                  Qualified prospects only
                </label>
              </div>
            </div>
          </details>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button type="submit" className={buttonClass({ size: "sm" })}>
                Apply filters
              </button>
              <Link href="/hotcoin/projects" className={buttonClass({ variant: "ghost", size: "sm" })}>
                Reset
              </Link>
            </div>
            <div className="flex items-center gap-2">
              <input
                form="save-filter-form"
                name="name"
                placeholder="Name this filter…"
                className={`${inputClass} h-8 w-44 text-xs`}
              />
              <button
                type="submit"
                form="save-filter-form"
                className={buttonClass({ variant: "outline", size: "sm" })}
              >
                <Plus className="h-3.5 w-3.5" />
                Save filter
              </button>
            </div>
          </div>
        </form>
        <form id="save-filter-form" action={saveFilterAction} className="hidden">
          <input type="hidden" name="query" value={baseQs} />
        </form>
      </Card>

      {savedFilters.length > 0 ? (
        <Card>
          <CardHeader title="Saved filters" description="Reusable saved searches from your workspace." />
          <div className="flex flex-wrap gap-2 p-3">
            {savedFilters.map((sf) => {
              const data = asRecord(sf.filters);
              const query = typeof data.query === "string" ? data.query : "";
              return (
                <div
                  key={sf.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-background/40 pl-3 pr-1 text-xs"
                >
                  <Link href={`/projects${query ? `?${query}` : ""}`} className="py-1 text-muted-foreground hover:text-foreground">
                    {sf.name}
                  </Link>
                  <form action={deleteFilterAction}>
                    <input type="hidden" name="id" value={sf.id} />
                    <button
                      type="submit"
                      className="rounded-full p-1 text-muted-foreground hover:bg-danger/15 hover:text-danger"
                      aria-label={`Delete saved filter ${sf.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </form>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border/80 bg-muted/30 text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="px-3 py-2.5 font-medium">Project</th>
                <th className="px-3 py-2.5 font-medium">Chain / Category</th>
                <th className="px-3 py-2.5 font-medium">Score</th>
                <th className="px-3 py-2.5 font-medium">CEX</th>
                <th className="px-3 py-2.5 font-medium">Market cap / 24h</th>
                <th className="px-3 py-2.5 font-medium">Hotcoin</th>
                <th className="px-3 py-2.5 font-medium">Decision-maker</th>
                <th className="px-3 py-2.5 font-medium">Pipeline</th>
                <th className="px-3 py-2.5 font-medium">Updated</th>
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => {
                const cexVerified = Boolean(asRecord(p.legitimacySignals).cexVerified);
                const dm = p.contacts[0];
                return (
                  <tr key={p.id} className="border-b border-border/50 align-top transition-colors hover:bg-muted/25">
                    <td className="px-3 py-2.5">
                      <div className="flex items-start gap-2.5">
                        <TokenLogo src={p.logoUrl} name={p.name} size={30} className="mt-0.5" />
                        <div className="min-w-0">
                          <Link
                            href={`/projects/${p.id}`}
                            className="font-medium text-foreground hover:text-primary"
                          >
                            {p.name}
                          </Link>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                            {p.ticker ? <span className="font-mono">${p.ticker}</span> : null}
                            {p.contractAddress ? (
                              <span className="font-mono text-[10px]">
                                {p.contractAddress.slice(0, 6)}…{p.contractAddress.slice(-4)}
                              </span>
                            ) : null}
                            {p.riskFlags.length > 0 ? (
                              <span className="text-warning" title={p.riskFlags.join("; ")}>
                                ⚠ {p.riskFlags.length}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-foreground">{chainLabel(p.chain)}</div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">{p.category ?? "Uncategorized"}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={scoreTone(p.leadScore)}>
                        {p.leadScore}
                        <span className="opacity-70">/100</span>
                      </Badge>
                      <div className="mt-1">
                        <Badge tone={classificationTone(p.classification)}>
                          {CLASSIFICATION_LABELS[p.classification] ?? p.classification}
                        </Badge>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      {cexVerified ? (
                        <span className="font-medium tabular-nums">{p.cexCount}</span>
                      ) : (
                        <span className="text-muted-foreground" title="Not yet verified via CoinGecko ticker enrichment">
                          —
                        </span>
                      )}
                      <div className="mt-0.5 text-[10px] text-muted-foreground">DEX {p.dexCount}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="tabular-nums">{formatUsd(p.marketCap)}</div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
                        {formatUsd(p.volume24h)} 24h
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={hotcoinTone(p.hotcoinStatus)}>{hotcoinLabel(p.hotcoinStatus)}</Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      {dm ? (
                        <>
                          <div className="max-w-[170px] truncate text-foreground">{dm.name}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                            {dm.position ? <span className="max-w-[120px] truncate">{dm.position}</span> : null}
                            {dm.dmStatus !== "UNKNOWN" ? (
                              <Badge tone={dmTone(dm.dmStatus)}>{DM_LABELS[dm.dmStatus] ?? dm.dmStatus}</Badge>
                            ) : null}
                          </div>
                        </>
                      ) : p.contactPerson ? (
                        <span className="text-foreground">{p.contactPerson}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge tone={pipelineTone(p.pipelineStatus)}>
                        {PIPELINE_LABELS[p.pipelineStatus] ?? p.pipelineStatus}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-muted-foreground">
                      {timeAgo(p.lastVerifiedAt ?? p.updatedAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {projects.length === 0 ? (
          <EmptyState
            title={total === 0 && !Object.values(sp).some(Boolean) ? "No projects yet" : "No projects match these filters"}
            description={
              total === 0 && !Object.values(sp).some(Boolean)
                ? "Run Discover New Projects to populate real data from public APIs."
                : "Try widening the filters or resetting the saved search."
            }
            action={
              total === 0 && !Object.values(sp).some(Boolean) ? (
                <ScanButtons compact />
              ) : (
                <Link href="/hotcoin/projects" className={buttonClass({ variant: "outline", size: "sm" })}>
                  Reset filters
                </Link>
              )
            }
          />
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 px-3 py-2.5 text-xs text-muted-foreground">
          <div>
            Showing {total === 0 ? 0 : skip + 1}–{Math.min(skip + projects.length, total)} of {total.toLocaleString("en-US")}
          </div>
          <div className="flex items-center gap-2">
            {page > 1 ? (
              <Link
                href={`/projects?${baseQs}${baseQs ? "&" : ""}page=${page - 1}`}
                className={buttonClass({ variant: "outline", size: "sm" })}
              >
                Previous
              </Link>
            ) : null}
            <span>
              Page {page} of {totalPages}
            </span>
            {page < totalPages ? (
              <Link
                href={`/projects?${baseQs}${baseQs ? "&" : ""}page=${page + 1}`}
                className={buttonClass({ variant: "outline", size: "sm" })}
              >
                Next
              </Link>
            ) : null}
          </div>
        </div>
      </Card>
    </div>
  );
}
