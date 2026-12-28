import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BellRing,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  buttonClass,
  selectClass,
} from "@/components/ui";
import { SubmitButton } from "@/components/forms/submit-button";
import { HUNTER_SIGNAL_TYPES, serviceLabel } from "@/lib/hunter/constants";
import { formatDate, formatDateTime, timeAgo } from "@/lib/utils";
import { runHunterMonitoringAction } from "../actions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function importanceTone(importance: string): "danger" | "warning" | "muted" | "success" {
  if (importance === "HIGH") return "danger";
  if (importance === "MEDIUM") return "warning";
  return "muted";
}

export default async function HunterSignalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const get = (key: string) => {
    const v = sp[key];
    const raw = Array.isArray(v) ? v[0] : v;
    return raw?.trim() || undefined;
  };
  const runId = get("run");
  const type = get("type");
  const importance = get("importance");
  const sevenDaysAgo = new Date(new Date().getTime() - 7 * 86_400_000);

  const where: Prisma.HunterSignalWhereInput = {
    ...(type && type in HUNTER_SIGNAL_TYPES ? { type } : {}),
    ...(importance && ["HIGH", "MEDIUM", "LOW"].includes(importance) ? { importance } : {}),
  };

  const [signals, total, highCount, last7d, monitorRuns, selectedRun, researchedCount] = await Promise.all([
    prisma.hunterSignal.findMany({
      where,
      orderBy: { detectedAt: "desc" },
      take: 80,
      include: { project: { select: { id: true, name: true, ticker: true } } },
    }),
    prisma.hunterSignal.count({ where }),
    prisma.hunterSignal.count({ where: { importance: "HIGH" } }),
    prisma.hunterSignal.count({ where: { detectedAt: { gte: sevenDaysAgo } } }),
    prisma.hunterDiscoveryRun.findMany({ where: { kind: "MONITOR" }, orderBy: { startedAt: "desc" }, take: 8 }),
    runId
      ? prisma.hunterDiscoveryRun.findUnique({
          where: { id: runId },
          include: {
            results: {
              orderBy: { rank: "asc" },
              include: { project: { select: { id: true, name: true, logoUrl: true } } },
            },
          },
        })
      : Promise.resolve(null),
    prisma.hunterProfile.count({ where: { isActive: true, researchStatus: { in: ["COMPLETED", "PARTIAL"] } } }),
  ]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Activity className="h-5 w-5 text-purple-300" />
            Signals &amp; Monitoring
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Buying-intent and activity signals detected from project feeds, GitHub releases, exchange announcements and
            stored funding/launch facts. Monitoring re-checks tracked projects, detects meaningful new developments,
            re-evaluates their opportunities and notifies once per unique change.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/hunter/opportunities" className={buttonClass({ variant: "outline", size: "sm" })}>
            Opportunities
          </Link>
          <form action={runHunterMonitoringAction}>
            <SubmitButton variant="primary" pendingLabel="Monitoring projects…">
              <RefreshCw className="h-3.5 w-3.5" />
              Run monitoring now
            </SubmitButton>
          </form>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Total signals" value={total} tone="info" />
        <StatCard label="High importance" value={highCount} tone={highCount > 0 ? "danger" : "default"} />
        <StatCard label="Signals in last 7 days" value={last7d} tone={last7d > 0 ? "success" : "default"} />
        <StatCard label="Tracked (researched) projects" value={researchedCount} />
        <StatCard label="Monitoring runs" value={monitorRuns.length} />
      </div>

      {researchedCount === 0 ? (
        <Card className="border-info/30 bg-info/5 p-3.5 text-xs text-muted-foreground">
          <BellRing className="mr-1.5 inline h-3.5 w-3.5 text-primary" />
          No projects have completed research yet. Run discovery first, then monitoring can watch those projects for new
          funding, launches, releases, website changes and ecosystem activity.
        </Card>
      ) : null}

      {selectedRun ? (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Badge tone={selectedRun.status === "COMPLETED" ? "success" : selectedRun.status === "FAILED" ? "danger" : "warning"}>
                  {selectedRun.kind} · {selectedRun.status}
                </Badge>
                <span>{formatDateTime(selectedRun.startedAt)}</span>
              </span>
            }
            description={selectedRun.summary ?? "Monitoring run"}
          />
          <div className="grid grid-cols-2 gap-2 p-4 md:grid-cols-4">
            <StatCard label="Projects checked" value={selectedRun.candidateCount} />
            <StatCard label="Projects re-evaluated" value={selectedRun.researchedCount} tone="info" />
            <StatCard
              label="New signals"
              value={Number((selectedRun.scoringSummary as { signalsCreated?: number } | null)?.signalsCreated ?? 0)}
              tone="purple"
            />
            <StatCard
              label="Meaningful signals"
              value={Number((selectedRun.scoringSummary as { meaningfulSignals?: number } | null)?.meaningfulSignals ?? 0)}
            />
          </div>
          {Array.isArray(selectedRun.errors) && selectedRun.errors.length > 0 ? (
            <div className="border-t border-border/60 px-4 py-3">
              <div className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-warning">
                <AlertTriangle className="h-3.5 w-3.5" />
                Monitoring notes
              </div>
              <ul className="space-y-1 text-[11px] text-muted-foreground">
                {(selectedRun.errors as string[]).slice(0, 10).map((err, i) => (
                  <li key={i}>· {err}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {selectedRun.results.length > 0 ? (
            <div className="border-t border-border/60 px-4 py-3">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Projects re-evaluated</div>
              <div className="flex flex-wrap gap-2">
                {selectedRun.results.map((r) => (
                  <Link
                    key={r.id}
                    href={`/hunter/opportunities/${r.project.id}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border/60 bg-background/40 px-2.5 py-1.5 text-[11px] hover:border-primary/40"
                  >
                    {r.project.name}
                    <Badge tone="info">{r.opportunityScore}</Badge>
                    {r.primaryService ? <span className="text-muted-foreground">{serviceLabel(r.primaryService)}</span> : null}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card>
        <form method="get" action="/hunter/signals" className="flex flex-wrap items-end gap-3 border-b border-border/60 p-4">
          <div>
            <label className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Signal type</label>
            <select name="type" defaultValue={type ?? ""} className={`${selectClass} mt-1 h-8 w-52 text-xs`}>
              <option value="">All signal types</option>
              {Object.entries(HUNTER_SIGNAL_TYPES).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Importance</label>
            <select name="importance" defaultValue={importance ?? ""} className={`${selectClass} mt-1 h-8 w-40 text-xs`}>
              <option value="">Any importance</option>
              <option value="HIGH">High</option>
              <option value="MEDIUM">Medium</option>
              <option value="LOW">Low</option>
            </select>
          </div>
          <button type="submit" className={buttonClass({ variant: "primary", size: "sm" })}>
            Filter signals
          </button>
          <Link href="/hunter/signals" className={buttonClass({ variant: "ghost", size: "sm" })}>
            Reset
          </Link>
          <span className="ml-auto text-[11px] text-muted-foreground">{total} signals</span>
        </form>
        {signals.length === 0 ? (
          <EmptyState
            title="No signals recorded"
            description="Signals appear during research (project blog/RSS feeds, GitHub releases, exchange announcements and stored funding/launch dates) and from monitoring runs."
            action={
              <form action={runHunterMonitoringAction}>
                <SubmitButton variant="primary" pendingLabel="Monitoring projects…">
                  <RefreshCw className="h-3.5 w-3.5" />
                  Run monitoring
                </SubmitButton>
              </form>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Signal</th>
                  <th className="px-4 py-2.5 font-medium">Importance</th>
                  <th className="px-4 py-2.5 font-medium">Published</th>
                  <th className="px-4 py-2.5 font-medium">Detected</th>
                  <th className="px-4 py-2.5 font-medium">Source</th>
                </tr>
              </thead>
              <tbody>
                {signals.map((s) => (
                  <tr key={s.id} className="border-b border-border/40 align-top hover:bg-muted/20">
                    <td className="px-4 py-2.5">
                      <Link href={`/hunter/opportunities/${s.project.id}?tab=signals`} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-primary">
                        {s.project.name}
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                      {s.project.ticker ? <div className="font-mono text-[10px] text-muted-foreground">${s.project.ticker}</div> : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone="info">{HUNTER_SIGNAL_TYPES[s.type] ?? s.type}</Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{s.title}</div>
                      {s.description ? <p className="mt-0.5 max-w-[520px] text-[11px] leading-relaxed text-muted-foreground">{s.description}</p> : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={importanceTone(s.importance)}>{s.importance}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{s.publishedAt ? formatDate(s.publishedAt) : "—"}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                      {timeAgo(s.detectedAt)}
                      <div className="text-[10px]">{formatDate(s.detectedAt)}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      {s.sourceUrl ? (
                        <a href={s.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                          {s.sourceName ?? "Source"}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-muted-foreground">{s.sourceName ?? "—"}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardHeader title="Monitoring run history" description="Previous monitoring passes and what they found." />
        {monitorRuns.length === 0 ? (
          <div className="px-4 py-5 text-xs text-muted-foreground">No monitoring runs yet.</div>
        ) : (
          <div className="divide-y divide-border/50">
            {monitorRuns.map((run) => (
              <Link
                key={run.id}
                href={`/hunter/signals?run=${run.id}`}
                className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-muted/20 ${
                  selectedRun?.id === run.id ? "bg-primary/[0.04]" : ""
                }`}
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Badge tone={run.status === "COMPLETED" ? "success" : run.status === "FAILED" ? "danger" : "warning"}>
                    {run.status}
                  </Badge>
                  <span className="font-medium">{formatDateTime(run.startedAt)}</span>
                  <span className="text-muted-foreground">{run.summary ?? `${run.candidateCount} projects checked`}</span>
                </div>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                  {run.trigger} · {timeAgo(run.startedAt)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
