import Link from "next/link";
import {
  ArrowUpRight,
  CalendarClock,
  KanbanSquare,
  Sparkles,
  Table2,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  buttonClass,
  scoreTone,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { HunterStageSelect } from "@/components/hunter/stage-select";
import {
  HUNTER_CLOSED_STAGES,
  HUNTER_PIPELINE_LABELS,
  HUNTER_PIPELINE_STAGES,
  serviceLabel,
} from "@/lib/hunter/constants";
import { chainLabel, formatDate, formatUsd, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

function stageTone(stage: string): "success" | "info" | "warning" | "danger" | "muted" | "purple" | "orange" {
  switch (stage) {
    case "QUALIFIED":
    case "READY_TO_CONTACT":
      return "info";
    case "CONTACTED":
      return "warning";
    case "REPLIED":
      return "purple";
    case "INTERESTED":
    case "DISCUSSING_SCOPE":
    case "PROPOSAL_SENT":
    case "NEGOTIATING":
      return "orange";
    case "CLIENT_WON":
      return "success";
    case "REJECTED":
      return "danger";
    default:
      return "muted";
  }
}

export default async function HunterPipelinePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const sp = await searchParams;
  const viewRaw = Array.isArray(sp.view) ? sp.view[0] : sp.view;
  const view = viewRaw === "table" ? "table" : "kanban";

  const deals = await prisma.hunterDeal.findMany({
    orderBy: [{ updatedAt: "desc" }],
    include: {
      project: { include: { hunterProfile: true } },
      contact: { select: { id: true, name: true, position: true, xUsername: true, email: true } },
    },
  });

  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  const nextWeek = new Date(new Date().getTime() + 7 * 86_400_000);

  const byStage = new Map<string, typeof deals>();
  for (const stage of HUNTER_PIPELINE_STAGES) byStage.set(stage, []);
  for (const deal of deals) {
    const list = byStage.get(deal.stage) ?? [];
    list.push(deal);
    byStage.set(deal.stage, list);
  }

  const contactedStages = ["CONTACTED", "REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING", "CLIENT_WON", "REJECTED", "FOLLOW_UP_LATER"];
  const contacted = deals.filter((d) => contactedStages.includes(d.stage) || d.firstContactAt).length;
  const activeConversations = deals.filter((d) => ["REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING"].includes(d.stage)).length;
  const negotiating = deals.filter((d) => ["PROPOSAL_SENT", "NEGOTIATING"].includes(d.stage)).length;
  const won = deals.filter((d) => d.stage === "CLIENT_WON");
  const wonValue = won.reduce((sum, d) => sum + (d.quotedAmount ?? 0), 0);
  const openValue = deals
    .filter((d) => !HUNTER_CLOSED_STAGES.includes(d.stage))
    .reduce((sum, d) => sum + (d.quotedAmount ?? 0), 0);
  const openQualified = deals.filter((d) => d.project.hunterProfile?.qualified && !HUNTER_CLOSED_STAGES.includes(d.stage)).length;
  const dueFollowUps = deals
    .filter((d) => d.nextFollowUpAt && d.nextFollowUpAt <= endOfToday && !HUNTER_CLOSED_STAGES.includes(d.stage))
    .sort((a, b) => (a.nextFollowUpAt?.getTime() ?? 0) - (b.nextFollowUpAt?.getTime() ?? 0));
  const upcomingFollowUps = deals
    .filter((d) => d.nextFollowUpAt && d.nextFollowUpAt > endOfToday && d.nextFollowUpAt <= nextWeek && !HUNTER_CLOSED_STAGES.includes(d.stage))
    .sort((a, b) => (a.nextFollowUpAt?.getTime() ?? 0) - (b.nextFollowUpAt?.getTime() ?? 0));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <KanbanSquare className="h-5 w-5 text-purple-300" />
            Opportunity Hunter CRM
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Independent pipeline for design, branding, frontend and growth engagements: Discovered → Researching →
            Qualified → Ready to Contact → Contacted → Replied → Interested → Discussing Scope → Proposal Sent →
            Negotiating → Client Won / Rejected / Follow Up Later. Hotcoin Prospector has its own separate pipeline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={view === "kanban" ? "/hunter/pipeline?view=table" : "/hunter/pipeline"} className={buttonClass({ variant: "outline", size: "sm" })}>
            {view === "kanban" ? (
              <>
                <Table2 className="h-3.5 w-3.5" />
                Table view
              </>
            ) : (
              <>
                <KanbanSquare className="h-3.5 w-3.5" />
                Kanban view
              </>
            )}
          </Link>
          <Link href="/hunter/opportunities" className={buttonClass({ variant: "ghost", size: "sm" })}>
            All opportunities
          </Link>
          <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
            <Sparkles className="h-3.5 w-3.5" />
            Run discovery
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <StatCard label="Open qualified" value={openQualified} tone="info" />
        <StatCard label="Contacted" value={contacted} />
        <StatCard label="Active conversations" value={activeConversations} tone={activeConversations > 0 ? "success" : "default"} />
        <StatCard label="Proposal / negotiating" value={negotiating} tone="purple" />
        <StatCard label="Deals won" value={won.length} hint={won.length > 0 ? formatUsd(wonValue) : undefined} tone={won.length > 0 ? "success" : "default"} />
        <StatCard label="Open quoted value" value={formatUsd(openValue)} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5 text-warning" />
                Follow-ups due
              </span>
            }
            description="Deals with a follow-up date on or before today."
          />
          {dueFollowUps.length === 0 ? (
            <div className="px-4 py-4 text-xs text-muted-foreground">No follow-ups due. You can set next follow-up dates in the dossier CRM tab.</div>
          ) : (
            <div className="divide-y divide-border/50">
              {dueFollowUps.map((deal) => (
                <div key={deal.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <Link href={`/hunter/opportunities/${deal.project.id}?tab=crm`} className="font-medium hover:text-primary">
                      {deal.project.name}
                    </Link>
                    <div className="text-[10px] text-muted-foreground">
                      {HUNTER_PIPELINE_LABELS[deal.stage] ?? deal.stage}
                      {deal.contact ? ` · ${deal.contact.name}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="warning">Due {deal.nextFollowUpAt ? formatDate(deal.nextFollowUpAt) : ""}</Badge>
                    <HunterStageSelect projectId={deal.project.id} stage={deal.stage} compact />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <CardHeader title="Upcoming follow-ups (7 days)" description="Plan the next outreach touchpoints." />
          {upcomingFollowUps.length === 0 ? (
            <div className="px-4 py-4 text-xs text-muted-foreground">Nothing scheduled in the next 7 days.</div>
          ) : (
            <div className="divide-y divide-border/50">
              {upcomingFollowUps.map((deal) => (
                <div key={deal.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <div>
                    <Link href={`/hunter/opportunities/${deal.project.id}?tab=crm`} className="font-medium hover:text-primary">
                      {deal.project.name}
                    </Link>
                    <div className="text-[10px] text-muted-foreground">
                      {deal.contact?.name ?? "No contact"} · {HUNTER_PIPELINE_LABELS[deal.stage] ?? deal.stage}
                    </div>
                  </div>
                  <Badge tone="info">{formatDate(deal.nextFollowUpAt)}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {deals.length === 0 ? (
        <Card>
          <EmptyState
            title="No deals in the Hunter pipeline yet"
            description="Qualified projects automatically create a deal record. Run discovery and research projects to populate the pipeline."
            action={
              <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
                <Sparkles className="h-3.5 w-3.5" />
                Run discovery
              </Link>
            }
          />
        </Card>
      ) : view === "kanban" ? (
        <div className="overflow-x-auto pb-2">
          <div className="flex min-w-max gap-3">
            {HUNTER_PIPELINE_STAGES.map((stage) => {
              const stageDeals = byStage.get(stage) ?? [];
              return (
                <div key={stage} className="w-[250px] shrink-0 rounded-xl border border-border/70 bg-card/60">
                  <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2.5">
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <span className={`h-2 w-2 rounded-full ${
                        stage === "CLIENT_WON"
                          ? "bg-success"
                          : stage === "REJECTED"
                            ? "bg-danger"
                            : HUNTER_CLOSED_STAGES.includes(stage)
                              ? "bg-muted-foreground"
                              : "bg-primary"
                      }`} />
                      {HUNTER_PIPELINE_LABELS[stage]}
                    </span>
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">{stageDeals.length}</span>
                  </div>
                  <div className="space-y-2 p-2">
                    {stageDeals.length === 0 ? (
                      <div className="rounded-md border border-dashed border-border/60 px-2.5 py-3 text-center text-[10px] text-muted-foreground">
                        No deals
                      </div>
                    ) : (
                      stageDeals.map((deal) => (
                        <div key={deal.id} className="rounded-lg border border-border/60 bg-background/50 p-2.5">
                          <Link href={`/hunter/opportunities/${deal.project.id}?tab=crm`} className="flex items-center gap-2">
                            <TokenLogo src={deal.project.logoUrl} name={deal.project.name} size={22} />
                            <span className="min-w-0">
                              <span className="block truncate text-xs font-medium hover:text-primary">{deal.project.name}</span>
                              <span className="block truncate text-[10px] text-muted-foreground">
                                {deal.project.category ?? "Uncategorised"}
                                {deal.project.chain ? ` · ${chainLabel(deal.project.chain)}` : ""}
                              </span>
                            </span>
                          </Link>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <Badge tone={scoreTone(deal.project.hunterProfile?.opportunityScore ?? 0)}>
                              {deal.project.hunterProfile?.opportunityScore ?? 0}
                            </Badge>
                            <Badge tone={stageTone(deal.stage)}>{HUNTER_PIPELINE_LABELS[deal.stage]}</Badge>
                          </div>
                          <div className="mt-2 space-y-1 text-[10px] text-muted-foreground">
                            <div>Service: <span className="text-foreground">{serviceLabel(deal.recommendedService ?? deal.project.hunterProfile?.primaryService)}</span></div>
                            {deal.contact ? <div>Contact: <span className="text-foreground">{deal.contact.name}</span></div> : <div>No contact assigned</div>}
                            {deal.quotedAmount || deal.expectedBudget ? (
                              <div>
                                Value: <span className="text-foreground">{formatUsd(deal.quotedAmount ?? deal.expectedBudget)}</span>
                                {deal.quotedAmount && deal.expectedBudget ? " quoted" : deal.expectedBudget ? " expected" : ""}
                              </div>
                            ) : null}
                            {deal.nextFollowUpAt ? (
                              <div className={deal.nextFollowUpAt <= endOfToday ? "text-warning" : ""}>
                                Follow-up: {formatDate(deal.nextFollowUpAt)}
                              </div>
                            ) : null}
                          </div>
                          <div className="mt-2 border-t border-border/50 pt-2">
                            <HunterStageSelect projectId={deal.project.id} stage={deal.stage} compact />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <Card>
          <CardHeader title="Pipeline table" description="All Opportunity Hunter deals with stage, contact, value and follow-up dates." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-xs">
              <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-4 py-2.5 font-medium">Score</th>
                  <th className="px-4 py-2.5 font-medium">Stage</th>
                  <th className="px-4 py-2.5 font-medium">Contact</th>
                  <th className="px-4 py-2.5 font-medium">Service</th>
                  <th className="px-4 py-2.5 text-right font-medium">Expected / quoted</th>
                  <th className="px-4 py-2.5 font-medium">Next follow-up</th>
                  <th className="px-4 py-2.5 font-medium">Last contact</th>
                  <th className="px-4 py-2.5 font-medium">Updated</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {deals.map((deal) => (
                  <tr key={deal.id} className="border-b border-border/40 hover:bg-muted/20">
                    <td className="px-4 py-2.5">
                      <Link href={`/hunter/opportunities/${deal.project.id}?tab=crm`} className="flex items-center gap-2">
                        <TokenLogo src={deal.project.logoUrl} name={deal.project.name} size={24} />
                        <span className="min-w-0">
                          <span className="block truncate font-medium hover:text-primary">{deal.project.name}</span>
                          <span className="block truncate text-[10px] text-muted-foreground">
                            {deal.project.ticker ? `$${deal.project.ticker}` : "No token"} · {deal.project.category ?? "Uncategorised"}
                          </span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={scoreTone(deal.project.hunterProfile?.opportunityScore ?? 0)}>
                        {deal.project.hunterProfile?.opportunityScore ?? 0}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <HunterStageSelect projectId={deal.project.id} stage={deal.stage} />
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">
                      {deal.contact ? (
                        <>
                          <span className="text-foreground">{deal.contact.name}</span>
                          {deal.contact.position ? <span className="block text-[10px]">{deal.contact.position}</span> : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground">{serviceLabel(deal.recommendedService ?? deal.project.hunterProfile?.primaryService)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                      {deal.expectedBudget !== null ? formatUsd(deal.expectedBudget) : "—"}
                      <span className="block text-[10px]">quoted {deal.quotedAmount !== null ? formatUsd(deal.quotedAmount) : "—"}</span>
                    </td>
                    <td className={`whitespace-nowrap px-4 py-2.5 ${deal.nextFollowUpAt && deal.nextFollowUpAt <= endOfToday && !HUNTER_CLOSED_STAGES.includes(deal.stage) ? "text-warning" : "text-muted-foreground"}`}>
                      {deal.nextFollowUpAt ? formatDate(deal.nextFollowUpAt) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{deal.lastContactAt ? timeAgo(deal.lastContactAt) : "—"}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{timeAgo(deal.updatedAt)}</td>
                    <td className="px-4 py-2.5 text-right">
                      <Link href={`/hunter/opportunities/${deal.project.id}?tab=crm`} className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                        Open
                        <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
