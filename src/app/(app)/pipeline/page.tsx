import Link from "next/link";
import { CalendarClock, KanbanSquare, Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import {
  Badge,
  CLASSIFICATION_LABELS,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  buttonClass,
  classificationTone,
  dmTone,
  scoreTone,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { PipelineStatusSelect } from "@/components/projects/pipeline-status-select";
import { DM_LABELS, PIPELINE_LABELS, PIPELINE_STATUSES, chainLabel, formatDate, formatUsd, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  const projects = await prisma.project.findMany({
    orderBy: [{ leadScore: "desc" }, { updatedAt: "desc" }],
    include: {
      contacts: { orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }], take: 1 },
    },
  });

  const byStage = new Map<string, typeof projects>();
  for (const s of PIPELINE_STATUSES) byStage.set(s, []);
  for (const p of projects) {
    const list = byStage.get(p.pipelineStatus) ?? [];
    list.push(p);
    byStage.set(p.pipelineStatus, list);
  }

  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const dueFollowUps = projects
    .filter(
      (p) =>
        p.followUpAt &&
        p.followUpAt.getTime() <= endOfToday.getTime() &&
        !["DEAL_CLOSED", "REJECTED"].includes(p.pipelineStatus),
    )
    .sort((a, b) => (a.followUpAt?.getTime() ?? 0) - (b.followUpAt?.getTime() ?? 0));

  const contactedStages = ["CONTACTED", "REPLIED", "INTERESTED", "NEGOTIATING", "DEAL_CLOSED"];
  const contacted = projects.filter((p) => contactedStages.includes(p.pipelineStatus) || p.firstContactedAt).length;
  const activeConversations = projects.filter((p) => ["REPLIED", "INTERESTED", "NEGOTIATING"].includes(p.pipelineStatus)).length;
  const deals = projects.filter((p) => ["NEGOTIATING", "DEAL_CLOSED"].includes(p.pipelineStatus)).length;
  const openPipeline = projects.filter((p) => !["DEAL_CLOSED", "REJECTED"].includes(p.pipelineStatus) && p.qualified).length;
  const pipelineValue = projects
    .filter((p) => p.estimatedListingFee && !["DEAL_CLOSED", "REJECTED"].includes(p.pipelineStatus))
    .reduce((sum, p) => sum + (p.estimatedListingFee ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <KanbanSquare className="h-5 w-5 text-primary" />
            Hotcoin Pipeline CRM
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Track every prospect from discovery to deal. Stages advance automatically when outreach is marked sent or
            replied; you can always move a project manually.
          </p>
        </div>
        <Link href="/hotcoin/projects" className={buttonClass({ variant: "outline", size: "sm" })}>
          Browse projects
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Open qualified pipeline" value={openPipeline} tone="info" />
        <StatCard label="Contacted" value={contacted} />
        <StatCard label="Active conversations" value={activeConversations} tone="success" />
        <StatCard label="Negotiating / closed" value={deals} tone="purple" />
        <StatCard label="Estimated pipeline fees" value={formatUsd(pipelineValue)} hint="From manual deal estimates" />
      </div>

      {dueFollowUps.length > 0 ? (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5 text-warning" />
                Follow-ups due ({dueFollowUps.length})
              </span>
            }
            description="Projects whose follow-up date is today or overdue."
          />
          <div className="grid gap-2 p-3 md:grid-cols-2 xl:grid-cols-3">
            {dueFollowUps.map((p) => (
              <Link
                key={p.id}
                href={`/projects/${p.id}?tab=outreach`}
                className="flex items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-xs hover:border-warning/60"
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">{p.name}</div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    {p.contactPerson ?? p.contacts[0]?.name ?? "No contact person"} · {PIPELINE_LABELS[p.pipelineStatus] ?? p.pipelineStatus}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-warning">
                  {p.followUpAt ? formatDate(p.followUpAt) : ""}
                </span>
              </Link>
            ))}
          </div>
        </Card>
      ) : null}

      {projects.length === 0 ? (
        <Card>
          <EmptyState
            title="No projects in the pipeline"
            description="Discover projects first, then qualify and move them through the CRM."
            action={
              <Link href="/" className={buttonClass({ size: "sm" })}>
                Go to dashboard
              </Link>
            }
          />
        </Card>
      ) : (
        <div className="overflow-x-auto pb-2">
          <div className="flex min-w-max items-start gap-3">
            {PIPELINE_STATUSES.map((stage) => {
              const list = byStage.get(stage) ?? [];
              const isTerminal = ["DEAL_CLOSED", "REJECTED"].includes(stage);
              return (
                <div key={stage} className="w-[250px] shrink-0">
                  <div className="mb-2 flex items-center justify-between px-1">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-foreground">{PIPELINE_LABELS[stage] ?? stage}</span>
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
                        {list.length}
                      </span>
                    </div>
                  </div>
                  <div className="space-y-2 rounded-lg border border-border/60 bg-card/30 p-1.5">
                    {list.length === 0 ? (
                      <div className="rounded-md border border-dashed border-border/60 px-2 py-4 text-center text-[11px] text-muted-foreground">
                        Empty
                      </div>
                    ) : (
                      list.map((p) => {
                        const dm = p.contacts[0];
                        return (
                          <div
                            key={p.id}
                            className={`rounded-lg border bg-card p-2.5 text-xs ${
                              isTerminal ? "border-border/50 opacity-80" : "border-border/80"
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <TokenLogo src={p.logoUrl} name={p.name} size={26} />
                              <div className="min-w-0 flex-1">
                                <Link href={`/projects/${p.id}?tab=outreach`} className="block truncate font-medium hover:text-primary">
                                  {p.name}
                                </Link>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-muted-foreground">
                                  {p.ticker ? <span className="font-mono">${p.ticker}</span> : null}
                                  <span>{chainLabel(p.chain)}</span>
                                </div>
                              </div>
                              <Badge tone={scoreTone(p.leadScore)}>{p.leadScore}</Badge>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-1">
                              <Badge tone={classificationTone(p.classification)}>
                                {CLASSIFICATION_LABELS[p.classification] ?? p.classification}
                              </Badge>
                              {p.followUpAt ? (
                                <Badge tone={p.followUpAt.getTime() <= Date.now() ? "warning" : "muted"}>
                                  Follow-up {formatDate(p.followUpAt)}
                                </Badge>
                              ) : null}
                            </div>
                            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              <Users className="h-3 w-3 shrink-0" />
                              {dm ? (
                                <span className="flex min-w-0 items-center gap-1">
                                  <span className="truncate">{dm.name}</span>
                                  <Badge tone={dmTone(dm.dmStatus)}>{DM_LABELS[dm.dmStatus] ?? dm.dmStatus}</Badge>
                                </span>
                              ) : p.contactPerson ? (
                                <span className="truncate">{p.contactPerson}</span>
                              ) : (
                                <span>No contact yet</span>
                              )}
                            </div>
                            <div className="mt-1.5 flex items-center justify-between gap-1">
                              <PipelineStatusSelect projectId={p.id} current={p.pipelineStatus} />
                            </div>
                            <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
                              <span>{p.lastContactAt ? `Last contact ${timeAgo(p.lastContactAt)}` : p.firstContactedAt ? `First contact ${timeAgo(p.firstContactedAt)}` : "Not contacted"}</span>
                              {p.estimatedListingFee ? <span>{formatUsd(p.estimatedListingFee)}</span> : null}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
