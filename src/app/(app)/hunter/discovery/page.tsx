import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Clock,
  Compass,
  ListFilter,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getHunterSettings } from "@/lib/hunter/settings";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  buttonClass,
  inputClass,
  scoreTone,
  selectClass,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { SubmitButton } from "@/components/forms/submit-button";
import {
  DISCOVERY_PERIODS,
  HUNTER_CATEGORIES,
  HUNTER_CLASSIFICATION_LABELS,
  HUNTER_ECOSYSTEMS,
  serviceLabel,
} from "@/lib/hunter/constants";
import { ACCESS_LABELS, chainLabel, formatDateTime, timeAgo } from "@/lib/utils";
import { startHunterDiscoveryAction } from "../actions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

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

export default async function HunterDiscoveryPage({
  searchParams,
}: {
  searchParams: Promise<{ run?: string | string[] }>;
}) {
  const sp = await searchParams;
  const runParam = Array.isArray(sp.run) ? sp.run[0] : sp.run;
  const settings = await getHunterSettings();
  const defaults = settings.discovery;

  const [runs, selectedRun] = await Promise.all([
    prisma.hunterDiscoveryRun.findMany({
      where: { kind: "DISCOVERY" },
      orderBy: { startedAt: "desc" },
      take: 12,
    }),
    runParam && !runParam.startsWith("error-")
      ? prisma.hunterDiscoveryRun.findUnique({
          where: { id: runParam },
          include: {
            results: {
              orderBy: { rank: "asc" },
              include: {
                project: { select: { id: true, name: true, ticker: true, logoUrl: true, category: true, chain: true } },
              },
            },
          },
        })
      : Promise.resolve(null),
  ]);

  const decodedError =
    runParam && runParam.startsWith("error-") ? decodeURIComponent(runParam.slice("error-".length)) : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Compass className="h-5 w-5 text-purple-300" />
            Discovery Runs
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Collect candidates from every enabled source, resolve project identity, remove duplicates, research
            selected candidates, detect service gaps and rank qualified opportunities. The shortlist targets up to{" "}
            {defaults.maxResults} results but is never padded — if only a handful qualify, only those are shown.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/hunter/opportunities" className={buttonClass({ variant: "outline", size: "sm" })}>
            All opportunities
          </Link>
          <Link href="/hunter/signals" className={buttonClass({ variant: "ghost", size: "sm" })}>
            <RefreshCw className="h-3.5 w-3.5" />
            Monitoring
          </Link>
        </div>
      </div>

      {decodedError ? (
        <Card className="border-danger/40 bg-danger/5 p-4 text-xs text-danger">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="h-3.5 w-3.5" />
            Discovery failed to start:
          </span>{" "}
          {decodedError}
        </Card>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[380px_1fr]">
        <Card className="h-fit">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <ListFilter className="h-3.5 w-3.5 text-purple-300" />
                New discovery run
              </span>
            }
            description="Filters apply to candidate discovery and shortlist eligibility."
          />
          <form action={startHunterDiscoveryAction} className="space-y-4 p-4">
            <div>
              <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Discovery period</label>
              <select name="period" defaultValue={defaults.period} className={`${selectClass} mt-1`}>
                {DISCOVERY_PERIODS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[10px] text-muted-foreground">
                Newly discovered projects are labelled separately from older projects that developed new signals.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="flex items-center gap-2 rounded-md border border-border/60 px-2.5 py-1.5">
                <input type="checkbox" name="includeTokens" defaultChecked={defaults.includeTokens} />
                Token projects
              </label>
              <label className="flex items-center gap-2 rounded-md border border-border/60 px-2.5 py-1.5">
                <input type="checkbox" name="includeNonToken" defaultChecked={defaults.includeNonToken} />
                Non-token projects
              </label>
            </div>
            <p className="-mt-2 text-[10px] text-muted-foreground">
              Non-token projects include infrastructure companies, developer tools and Web3 SaaS platforms without a
              token — often the best design/frontend clients.
            </p>

            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Ecosystems</div>
              <div className="mt-1.5 grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded-md border border-border/60 p-2 text-[11px]">
                {Object.entries(HUNTER_ECOSYSTEMS).map(([key, label]) => (
                  <label key={key} className="flex items-center gap-1.5">
                    <input type="checkbox" name="ecosystems" value={key} defaultChecked={defaults.ecosystems.includes(key)} />
                    {label}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-muted-foreground">Leave empty for all ecosystems.</p>
            </div>

            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Categories</div>
              <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-md border border-border/60 p-2 text-[11px]">
                {HUNTER_CATEGORIES.map((cat) => (
                  <label key={cat} className="flex items-center gap-1.5">
                    <input type="checkbox" name="categories" value={cat} defaultChecked={defaults.categories.includes(cat)} />
                    {cat}
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 text-[11px]">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="requireWebsite" defaultChecked={defaults.requireWebsite} />
                Only projects with a website
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="withoutWebsite" defaultChecked={defaults.withoutWebsite} />
                Only projects without a website
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="requireGithub" defaultChecked={defaults.requireGithub} />
                Only projects with a GitHub repository
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="requireFounder" defaultChecked={defaults.requireFounder} />
                Only projects with an identifiable founder / decision-maker
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="requireContactChannel" defaultChecked={defaults.requireContactChannel} />
                Only projects with an available contact channel
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Max researched</label>
                <input
                  name="maxResearch"
                  type="number"
                  min={1}
                  max={40}
                  defaultValue={defaults.maxResearchPerRun}
                  className={`${inputClass} mt-1 h-8 text-xs`}
                />
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-[11px]">
                  <input type="checkbox" name="forceResearch" />
                  Force re-research cached projects
                </label>
              </div>
            </div>

            <SubmitButton variant="primary" size="md" pendingLabel="Running discovery…" className={buttonClass({ variant: "primary", size: "md", className: "w-full" })}>
              <Sparkles className="h-4 w-4" />
              Run discovery
            </SubmitButton>
            <p className="text-[10px] leading-relaxed text-muted-foreground">
              Research reuses cached audits and AI reports for {defaults.researchFreshnessDays} day
              {defaults.researchFreshnessDays === 1 ? "" : "s"}. A failing provider is skipped with an error note —
              it never aborts the run.
            </p>
          </form>
        </Card>

        <div className="space-y-4">
          {selectedRun ? (
            <>
              <Card>
                <CardHeader
                  title={
                    <span className="inline-flex items-center gap-2">
                      <Badge tone={selectedRun.status === "COMPLETED" ? "success" : selectedRun.status === "FAILED" ? "danger" : "warning"}>
                        {selectedRun.status}
                      </Badge>
                      <span>
                        {selectedRun.kind === "MONITOR" ? "Monitoring run" : "Discovery run"} ·{" "}
                        {formatDateTime(selectedRun.startedAt)}
                      </span>
                    </span>
                  }
                  description={
                    selectedRun.summary ??
                    `${selectedRun.candidateCount} candidates · ${selectedRun.qualifiedCount} qualified · ${selectedRun.shownCount} shown`
                  }
                  actions={
                    selectedRun.kind === "MONITOR" ? (
                      <Link href={`/hunter/signals?run=${selectedRun.id}`} className={buttonClass({ variant: "outline", size: "sm" })}>
                        View monitoring details
                      </Link>
                    ) : null
                  }
                />
                <div className="grid grid-cols-2 gap-2 p-4 md:grid-cols-4">
                  <StatCard label="Candidates collected" value={selectedRun.candidateCount} />
                  <StatCard label="Unique after dedupe" value={selectedRun.normalizedCount} />
                  <StatCard label="Eligible evaluated" value={selectedRun.evaluatedCount} tone="info" />
                  <StatCard label="Projects researched" value={selectedRun.researchedCount} />
                  <StatCard label="Qualified" value={selectedRun.qualifiedCount} tone={selectedRun.qualifiedCount > 0 ? "success" : "default"} />
                  <StatCard label="Shown (max 30)" value={selectedRun.shownCount} tone="purple" />
                  <StatCard label="New projects" value={selectedRun.newDiscovered} />
                  <StatCard label="Duration" value={selectedRun.durationMs ? `${(selectedRun.durationMs / 1000).toFixed(1)}s` : "—"} />
                </div>
                {Array.isArray(selectedRun.errors) && selectedRun.errors.length > 0 ? (
                  <div className="border-t border-border/60 px-4 py-3">
                    <div className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-warning">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Provider &amp; research notes ({selectedRun.errors.length})
                    </div>
                    <ul className="space-y-1 text-[11px] text-muted-foreground">
                      {(selectedRun.errors as string[]).slice(0, 10).map((err, i) => (
                        <li key={i}>· {err}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </Card>

              {selectedRun.kind === "DISCOVERY" && selectedRun.results.length === 0 ? (
                <Card>
                  <EmptyState
                    title={selectedRun.status === "COMPLETED" ? "No qualified opportunities from this run" : "Run did not complete"}
                    description="The list is never padded with weak candidates. Try broadening filters, adding research budget, configuring more data sources or lowering required thresholds in Hunter Settings."
                    action={
                      <Link href="/hunter/settings" className={buttonClass({ variant: "outline", size: "sm" })}>
                        Review Hunter settings
                      </Link>
                    }
                  />
                </Card>
              ) : null}

              {selectedRun.results.length > 0 ? (
                <Card>
                  <CardHeader
                    title="Ranked shortlist"
                    description={
                      selectedRun.shownCount < 30 && selectedRun.qualifiedCount === selectedRun.shownCount
                        ? `Only ${selectedRun.shownCount} project${selectedRun.shownCount === 1 ? "" : "s"} qualified for this run — not padded to 30.`
                        : `Top ${selectedRun.results.length} of ${selectedRun.qualifiedCount} qualified opportunities.`
                    }
                  />
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[980px] text-left text-xs">
                      <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2 font-medium">#</th>
                          <th className="px-4 py-2 font-medium">Project</th>
                          <th className="px-4 py-2 font-medium">Score</th>
                          <th className="px-4 py-2 font-medium">Primary service</th>
                          <th className="px-4 py-2 text-right font-medium">Needs</th>
                          <th className="px-4 py-2 font-medium">Status</th>
                          <th className="px-4 py-2 font-medium">Contact</th>
                          <th className="px-4 py-2 font-medium">Activity</th>
                          <th className="px-4 py-2 font-medium">Researched</th>
                          <th className="px-4 py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {selectedRun.results.map((r) => (
                          <tr key={r.id} className="border-b border-border/40 hover:bg-muted/20">
                            <td className="px-4 py-2.5 tabular-nums text-muted-foreground">{r.rank}</td>
                            <td className="px-4 py-2.5">
                              <Link href={`/hunter/opportunities/${r.project.id}`} className="flex items-center gap-2">
                                <TokenLogo src={r.project.logoUrl} name={r.project.name} size={24} />
                                <span className="min-w-0">
                                  <span className="block truncate font-medium hover:text-primary">{r.project.name}</span>
                                  <span className="block truncate text-[10px] text-muted-foreground">
                                    {r.project.category ?? "Uncategorised"}
                                    {r.project.chain ? ` · ${chainLabel(r.project.chain)}` : ""}
                                    {r.project.ticker ? ` · $${r.project.ticker}` : ""}
                                  </span>
                                </span>
                              </Link>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge tone={scoreTone(r.opportunityScore)}>{r.opportunityScore}</Badge>
                                <Badge tone={hunterTone(r.classification)}>
                                  {HUNTER_CLASSIFICATION_LABELS[r.classification] ?? r.classification}
                                </Badge>
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">{serviceLabel(r.primaryService)}</td>
                            <td className="px-4 py-2.5 text-right tabular-nums">{r.serviceNeedCount}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex flex-wrap gap-1">
                                {r.isNewProject ? <Badge tone="success">New</Badge> : null}
                                {r.newSignalsCount > 0 ? <Badge tone="purple">{r.newSignalsCount} new signal{r.newSignalsCount === 1 ? "" : "s"}</Badge> : null}
                                {!r.isNewProject && r.newSignalsCount === 0 ? <Badge tone="muted">Existing</Badge> : null}
                              </div>
                            </td>
                            <td className="px-4 py-2.5 text-muted-foreground">{ACCESS_LABELS[r.contactAvailability] ?? r.contactAvailability.replace(/_/g, " ").toLowerCase()}</td>
                            <td className="px-4 py-2.5 text-muted-foreground">{r.activityStatus.replace(/_/g, " ").toLowerCase()}</td>
                            <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{r.researchDate ? timeAgo(r.researchDate) : "—"}</td>
                            <td className="px-4 py-2.5 text-right">
                              <Link href={`/hunter/opportunities/${r.project.id}`} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                                Dossier
                                <ArrowUpRight className="h-3 w-3" />
                              </Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ) : null}
            </>
          ) : (
            <Card>
              <EmptyState
                title="No run selected"
                description="Start a discovery run to build a ranked shortlist of opportunities, or select a previous run below to inspect its results and errors."
              />
            </Card>
          )}

          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-purple-300" />
                  Previous discovery runs
                </span>
              }
              description="Candidate counts, qualified counts, shown results and run health."
            />
            {runs.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">No discovery runs yet.</div>
            ) : (
              <div className="divide-y divide-border/50">
                {runs.map((run) => (
                  <Link
                    key={run.id}
                    href={`/hunter/discovery?run=${run.id}`}
                    className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-muted/20 ${
                      selectedRun?.id === run.id ? "bg-primary/[0.04]" : ""
                    }`}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge tone={run.status === "COMPLETED" ? "success" : run.status === "FAILED" ? "danger" : "warning"}>
                        {run.status}
                      </Badge>
                      <span className="font-medium">{formatDateTime(run.startedAt)}</span>
                      <span className="text-muted-foreground">
                        {run.candidateCount} candidates · {run.researchedCount} researched · {run.qualifiedCount} qualified · {run.shownCount} shown
                      </span>
                    </div>
                    <span className="shrink-0 text-[10px] text-muted-foreground">
                      {run.trigger} · {run.triggeredBy ?? "—"} · {timeAgo(run.startedAt)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
