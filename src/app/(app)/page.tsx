import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  ClipboardList,
  Clock,
  FolderKanban,
  Radar,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { listIntegrations } from "@/lib/integrations";
import { getPlatformSettings } from "@/lib/hunter/settings";
import {
  HUNTER_CLASSIFICATION_LABELS,
  HUNTER_PIPELINE_LABELS,
  HUNTER_SIGNAL_TYPES,
  serviceLabel,
} from "@/lib/hunter/constants";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  StatCard,
  buttonClass,
  classificationTone,
  integrationTone,
  scoreTone,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { chainLabel, formatDate, formatUsd, timeAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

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

export default async function GlobalDashboardPage() {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const [
    platform,
    totalProjects,
    hotcoinQualified,
    hotcoinHigh,
    hunterProfiles,
    hunterQualified,
    hunterExcellent,
    hunterStrong,
    hunterNeeds,
    hunterDecisionMakers,
    hunterContactable,
    hunterDeals,
    contactCount,
    unread,
    latestHunterRun,
    recentHunterRuns,
    integrationViews,
    topHunter,
    topHotcoin,
    recentSignals,
    recentNotifications,
    followUpsDue,
    hunterOutreachesSent,
  ] = await Promise.all([
    getPlatformSettings(),
    prisma.project.count({ where: { isActive: true } }),
    prisma.project.count({ where: { qualified: true } }),
    prisma.project.count({ where: { classification: "HIGH_PRIORITY" } }),
    prisma.hunterProfile.count({ where: { isActive: true } }),
    prisma.hunterProfile.count({ where: { qualified: true, isActive: true } }),
    prisma.hunterProfile.count({ where: { classification: "EXCELLENT", isActive: true } }),
    prisma.hunterProfile.count({ where: { classification: "STRONG", isActive: true } }),
    prisma.hunterProfile.count({ where: { serviceNeedCount: { gt: 0 }, isActive: true } }),
    prisma.hunterProfile.count({ where: { hasDecisionMaker: true, isActive: true } }),
    prisma.hunterProfile.count({ where: { contactAccessibility: { notIn: ["UNKNOWN", "NOT_VERIFIED"] }, isActive: true } }),
    prisma.hunterDeal.findMany({
      select: { stage: true, nextFollowUpAt: true, quotedAmount: true, expectedBudget: true },
    }),
    prisma.contact.count(),
    prisma.notification.count({ where: { isRead: false } }),
    prisma.hunterDiscoveryRun.findFirst({ orderBy: { startedAt: "desc" } }),
    prisma.hunterDiscoveryRun.findMany({ orderBy: { startedAt: "desc" }, take: 5 }),
    listIntegrations(),
    prisma.hunterProfile.findMany({
      where: { qualified: true, isActive: true },
      orderBy: [{ opportunityScore: "desc" }, { updatedAt: "desc" }],
      take: 6,
      include: { project: true },
    }),
    prisma.project.findMany({
      where: { qualified: true },
      orderBy: [{ leadScore: "desc" }, { updatedAt: "desc" }],
      take: 6,
    }),
    prisma.hunterSignal.findMany({
      orderBy: { detectedAt: "desc" },
      take: 8,
      include: { project: { select: { id: true, name: true } } },
    }),
    prisma.notification.findMany({ orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.hunterDeal.findMany({
      where: {
        nextFollowUpAt: { lte: endOfToday },
        stage: { notIn: ["CLIENT_WON", "REJECTED"] },
      },
      orderBy: { nextFollowUpAt: "asc" },
      take: 6,
      include: {
        project: { select: { id: true, name: true } },
        contact: { select: { name: true, position: true } },
      },
    }),
    prisma.hunterOutreach.count({ where: { direction: "OUTBOUND", status: { in: ["SENT", "REPLIED", "CLOSED", "NO_RESPONSE"] } } }),
  ]);

  const [activeNeeds, signalsForServices] = await Promise.all([
    prisma.hunterServiceNeed.findMany({
      where: { status: { not: "REJECTED" }, project: { hunterProfile: { qualified: true } } },
      select: { serviceCategory: true, verification: true },
    }),
    Promise.resolve(null),
  ]);
  void signalsForServices;
  const serviceCounts = new Map<string, number>();
  for (const need of activeNeeds) {
    serviceCounts.set(need.serviceCategory, (serviceCounts.get(need.serviceCategory) ?? 0) + 1);
  }
  const topServices = Array.from(serviceCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxService = topServices[0]?.[1] ?? 1;

  const contacted = hunterDeals.filter((d) => !["DISCOVERED", "RESEARCHING", "QUALIFIED", "READY_TO_CONTACT"].includes(d.stage)).length;
  const activeConversations = hunterDeals.filter((d) =>
    ["REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING"].includes(d.stage),
  ).length;
  const potentialClients = hunterDeals.filter((d) =>
    ["INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING"].includes(d.stage),
  ).length;
  const closedDeals = hunterDeals.filter((d) => d.stage === "CLIENT_WON").length;
  const openPipelineValue = hunterDeals
    .filter((d) => !["CLIENT_WON", "REJECTED"].includes(d.stage))
    .reduce((sum, d) => sum + (d.quotedAmount ?? 0), 0);

  const connectedIntegrations = integrationViews.filter((i) => i.enabled && i.status === "CONNECTED").length;
  const enabledIntegrations = integrationViews.filter((i) => i.enabled).length;
  const errorIntegrations = integrationViews.filter((i) => i.enabled && (i.status === "ERROR" || i.status === "RATE_LIMITED")).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-primary/40 bg-primary/15 text-[10px] font-bold text-primary">
              OR
            </span>
            <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{platform.platformName}</h1>
          </div>
          <p className="mt-1.5 max-w-3xl text-sm text-muted-foreground">{platform.platformTagline}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/integrations" className={buttonClass({ variant: "outline", size: "sm" })}>
            Data sources · {connectedIntegrations}/{enabledIntegrations} connected
          </Link>
          <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
            <Sparkles className="h-3.5 w-3.5" />
            Run opportunity discovery
          </Link>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="border-primary/20 bg-gradient-to-br from-card to-card/60 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-primary/30 bg-primary/12 text-primary">
                  <Radar className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold tracking-tight">Hotcoin Prospector</h2>
                  <p className="text-[11px] text-muted-foreground">Find legitimate projects that could become Hotcoin listing clients.</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-md border border-border/60 bg-background/40 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Qualified</div>
                  <div className="mt-0.5 text-lg font-semibold tabular-nums">{hotcoinQualified}</div>
                </div>
                <div className="rounded-md border border-border/60 bg-background/40 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">High priority</div>
                  <div className="mt-0.5 text-lg font-semibold tabular-nums text-success">{hotcoinHigh}</div>
                </div>
                <div className="rounded-md border border-border/60 bg-background/40 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Projects</div>
                  <div className="mt-0.5 text-lg font-semibold tabular-nums">{totalProjects}</div>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/hotcoin" className={buttonClass({ variant: "outline", size: "sm" })}>
              Open Hotcoin Prospector
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <Link href="/hotcoin/projects" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Browse projects
            </Link>
          </div>
        </Card>

        <Card className="border-primary/20 bg-gradient-to-br from-card to-card/60 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-purple-400/30 bg-purple-400/10 text-purple-300">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold tracking-tight">Web3 Opportunity Hunter</h2>
                  <p className="text-[11px] text-muted-foreground">Find projects with unmet design, branding, frontend and growth needs.</p>
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-md border border-border/60 bg-background/40 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Qualified</div>
                  <div className="mt-0.5 text-lg font-semibold tabular-nums">{hunterQualified}</div>
                </div>
                <div className="rounded-md border border-border/60 bg-background/40 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Excellent + strong</div>
                  <div className="mt-0.5 text-lg font-semibold tabular-nums text-purple-300">{hunterExcellent + hunterStrong}</div>
                </div>
                <div className="rounded-md border border-border/60 bg-background/40 px-2.5 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Tracked</div>
                  <div className="mt-0.5 text-lg font-semibold tabular-nums">{hunterProfiles}</div>
                </div>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/hunter" className={buttonClass({ variant: "outline", size: "sm" })}>
              Open Opportunity Hunter
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <Link href="/hunter/settings" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Service profile
            </Link>
            <Link href="/hunter/pipeline" className={buttonClass({ variant: "ghost", size: "sm" })}>
              Pipeline CRM
            </Link>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <StatCard label="Unified projects" value={totalProjects.toLocaleString("en-US")} hint={`${contactCount} contacts`} tone="info" />
        <StatCard label="Hunter qualified" value={hunterQualified} hint={`${hunterExcellent} excellent · ${hunterStrong} strong`} tone={hunterQualified > 0 ? "success" : "default"} />
        <StatCard label="With service gaps" value={hunterNeeds} hint={`${hunterDecisionMakers} with decision-makers`} tone="purple" />
        <StatCard label="Contactable" value={hunterContactable} hint={`${hunterOutreachesSent} outreach messages logged`} />
        <StatCard label="Active conversations" value={activeConversations} hint={`${potentialClients} potential clients · ${closedDeals} won`} tone={activeConversations > 0 ? "success" : "default"} />
        <StatCard
          label="Unread notifications"
          value={unread}
          hint={`${errorIntegrations} integration issue${errorIntegrations === 1 ? "" : "s"}`}
          tone={unread > 0 ? "warning" : "default"}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <Target className="h-3.5 w-3.5 text-primary" />
                Top Opportunity Hunter prospects
              </span>
            }
            description="Ranked by evidence-backed opportunity score (0–100)."
            actions={
              <Link href="/hunter/opportunities" className={buttonClass({ variant: "outline", size: "sm" })}>
                View all
              </Link>
            }
          />
          {topHunter.length === 0 ? (
            <EmptyState
              title="No qualified Hunter opportunities yet"
              description="Configure your professional service profile, check your data sources, then run a discovery pass. The engine researches candidates, collects evidence and scores real service gaps."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Link href="/hunter/settings" className={buttonClass({ variant: "outline", size: "sm" })}>
                    Configure services
                  </Link>
                  <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
                    <Sparkles className="h-3.5 w-3.5" />
                    Run discovery
                  </Link>
                </div>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Project</th>
                    <th className="px-4 py-2 font-medium">Score</th>
                    <th className="px-4 py-2 font-medium">Primary service</th>
                    <th className="px-4 py-2 text-right font-medium">Needs</th>
                    <th className="px-4 py-2 font-medium">Contact</th>
                    <th className="px-4 py-2 font-medium">Researched</th>
                  </tr>
                </thead>
                <tbody>
                  {topHunter.map((profile) => (
                    <tr key={profile.id} className="border-b border-border/40 hover:bg-muted/20">
                      <td className="px-4 py-2.5">
                        <Link href={`/hunter/opportunities/${profile.project.id}`} className="flex items-center gap-2">
                          <TokenLogo src={profile.project.logoUrl} name={profile.project.name} size={24} />
                          <span className="min-w-0">
                            <span className="block truncate font-medium text-foreground">{profile.project.name}</span>
                            <span className="block truncate text-[10px] text-muted-foreground">
                              {profile.project.category ?? "Uncategorised"}
                              {profile.project.chain ? ` · ${chainLabel(profile.project.chain)}` : ""}
                            </span>
                          </span>
                        </Link>
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="flex items-center gap-1.5">
                          <Badge tone={scoreTone(profile.opportunityScore)}>{profile.opportunityScore}</Badge>
                          <Badge tone={hunterTone(profile.classification)}>{HUNTER_CLASSIFICATION_LABELS[profile.classification] ?? profile.classification}</Badge>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">{serviceLabel(profile.primaryService)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{profile.serviceNeedCount}</td>
                      <td className="px-4 py-2.5 text-muted-foreground">{profile.bestContactChannel ?? "—"}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{profile.researchedAt ? timeAgo(profile.researchedAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <ClipboardList className="h-3.5 w-3.5 text-primary" />
                In-demand services
              </span>
            }
            description="Most frequently evidenced needs across qualified Hunter opportunities."
          />
          {topServices.length === 0 ? (
            <EmptyState title="No service demand yet" description="Service demand appears once qualified projects have confirmed or suggested service needs." />
          ) : (
            <div className="space-y-3 p-4">
              {topServices.map(([category, count]) => (
                <div key={category}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-foreground">{serviceLabel(category)}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{count}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary/80"
                      style={{ width: `${Math.max(6, Math.round((count / maxService) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
              <div className="pt-1 text-[11px] text-muted-foreground">
                Based on {activeNeeds.length} active service need{activeNeeds.length === 1 ? "" : "s"} on qualified projects.
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <Radar className="h-3.5 w-3.5 text-primary" />
                Top Hotcoin prospects
              </span>
            }
            description="Highest lead scores from Hotcoin Prospector."
            actions={
              <Link href="/hotcoin/projects?qualified=1" className={buttonClass({ variant: "ghost", size: "sm" })}>
                View
              </Link>
            }
          />
          {topHotcoin.length === 0 ? (
            <EmptyState title="No qualified Hotcoin prospects" description="Run a discovery scan from the Hotcoin Prospector dashboard." />
          ) : (
            <div className="divide-y divide-border/50">
              {topHotcoin.map((p) => (
                <Link key={p.id} href={`/projects/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted/20">
                  <span className="flex min-w-0 items-center gap-2">
                    <TokenLogo src={p.logoUrl} name={p.name} size={24} />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium">{p.name}</span>
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {p.ticker ? `$${p.ticker}` : "No ticker"} · {p.category ?? "Uncategorised"}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <Badge tone={scoreTone(p.leadScore)}>{p.leadScore}</Badge>
                    <Badge tone={classificationTone(p.classification)}>{p.classification.replace(/_/g, " ").toLowerCase()}</Badge>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-primary" />
                Recent Hunter signals
              </span>
            }
            description="Funding, launches, releases, ecosystem activity and detected changes."
            actions={
              <Link href="/hunter/signals" className={buttonClass({ variant: "ghost", size: "sm" })}>
                All signals
              </Link>
            }
          />
          {recentSignals.length === 0 ? (
            <EmptyState title="No signals yet" description="Monitoring and research ingest project feeds, GitHub releases and exchange announcements." />
          ) : (
            <div className="divide-y divide-border/50">
              {recentSignals.map((signal) => (
                <div key={signal.id} className="px-4 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Badge tone={signal.importance === "HIGH" ? "success" : signal.importance === "MEDIUM" ? "info" : "muted"}>
                        {HUNTER_SIGNAL_TYPES[signal.type] ?? signal.type}
                      </Badge>
                      <Link href={`/hunter/opportunities/${signal.project.id}?tab=signals`} className="truncate text-xs font-medium hover:text-primary">
                        {signal.project.name}
                      </Link>
                    </div>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo(signal.detectedAt)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{signal.title}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-primary" />
                  Follow-up reminders
                </span>
              }
              description="Hunter deals due for follow-up."
              actions={
                <Link href="/hunter/pipeline" className={buttonClass({ variant: "ghost", size: "sm" })}>
                  CRM
                </Link>
              }
            />
            {followUpsDue.length === 0 ? (
              <div className="px-4 py-5 text-xs text-muted-foreground">No follow-ups due. Set next follow-up dates in the Opportunity Hunter CRM.</div>
            ) : (
              <div className="divide-y divide-border/50">
                {followUpsDue.map((deal) => (
                  <Link key={deal.id} href={`/hunter/opportunities/${deal.project.id}?tab=crm`} className="flex items-center justify-between gap-2 px-4 py-2.5 hover:bg-muted/20">
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium">{deal.project.name}</span>
                      <span className="block truncate text-[10px] text-muted-foreground">
                        {HUNTER_PIPELINE_LABELS[deal.stage] ?? deal.stage}
                        {deal.contact ? ` · ${deal.contact.name}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px] text-warning">{deal.nextFollowUpAt ? formatDate(deal.nextFollowUpAt) : ""}</span>
                  </Link>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <Bell className="h-3.5 w-3.5 text-primary" />
                  Notifications
                </span>
              }
              actions={
                <Link href="/notifications" className={buttonClass({ variant: "ghost", size: "sm" })}>
                  Inbox
                </Link>
              }
            />
            {recentNotifications.length === 0 ? (
              <div className="px-4 py-5 text-xs text-muted-foreground">No notifications yet.</div>
            ) : (
              <div className="divide-y divide-border/50">
                {recentNotifications.map((n) => (
                  <div key={n.id} className="px-4 py-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5">
                        {!n.isRead ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /> : null}
                        <Badge tone={n.app === "HUNTER" ? "purple" : n.app === "HOTCOIN" ? "info" : "muted"}>
                          {n.app === "HUNTER" ? "Hunter" : n.app === "HOTCOIN" ? "Hotcoin" : "Platform"}
                        </Badge>
                        <span className="truncate text-xs font-medium">{n.title}</span>
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo(n.createdAt)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <FolderKanban className="h-3.5 w-3.5 text-primary" />
                Hunter discovery history
              </span>
            }
            description={
              latestHunterRun
                ? `Latest ${latestHunterRun.kind.toLowerCase()} run: ${latestHunterRun.status} · ${timeAgo(latestHunterRun.startedAt)}`
                : "No discovery runs yet."
            }
            actions={
              <Link href="/hunter/discovery" className={buttonClass({ variant: "outline", size: "sm" })}>
                Discovery
              </Link>
            }
          />
          {recentHunterRuns.length === 0 ? (
            <EmptyState title="No discovery runs" description="Run your first Opportunity Hunter discovery to build a ranked shortlist of up to 30 qualified opportunities." />
          ) : (
            <div className="divide-y divide-border/50">
              {recentHunterRuns.map((run) => (
                <Link
                  key={run.id}
                  href={run.kind === "MONITOR" ? `/hunter/signals?run=${run.id}` : `/hunter/discovery?run=${run.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-muted/20"
                >
                  <span className="flex items-center gap-2">
                    <Badge tone={run.status === "COMPLETED" ? "success" : run.status === "FAILED" ? "danger" : "warning"}>
                      {run.kind} · {run.status}
                    </Badge>
                    <span className="text-muted-foreground">{run.summary ?? "—"}</span>
                  </span>
                  <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo(run.startedAt)}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5 text-primary" />
                Platform health
              </span>
            }
            description="Shared integrations power both applications."
          />
          <div className="grid gap-2 p-4 sm:grid-cols-2">
            <div className="rounded-md border border-border/60 p-3 text-xs">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Enabled data sources</div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-lg font-semibold tabular-nums">{enabledIntegrations}</span>
                <span className="text-muted-foreground">of {integrationViews.length}</span>
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">{connectedIntegrations} connected successfully</div>
            </div>
            <div className="rounded-md border border-border/60 p-3 text-xs">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Integration issues</div>
              <div className="mt-1 flex items-center gap-2">
                <span className={`text-lg font-semibold tabular-nums ${errorIntegrations > 0 ? "text-danger" : "text-success"}`}>{errorIntegrations}</span>
                <span className="text-muted-foreground">{errorIntegrations === 0 ? "healthy" : "need attention"}</span>
              </div>
              <Link href="/integrations" className="mt-1 inline-block text-[11px] text-primary hover:underline">
                Manage data sources
              </Link>
            </div>
            <div className="rounded-md border border-border/60 p-3 text-xs sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Pipeline quoted value (open)</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">{formatUsd(openPipelineValue)}</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Contacted / active</div>
                  <div className="mt-1 text-sm font-medium tabular-nums">{contacted} contacted · {activeConversations} active</div>
                </div>
                <div className="text-right">
                  <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Best-classification integrations</div>
                  <div className="mt-1 flex flex-wrap justify-end gap-1">
                    {integrationViews
                      .filter((i) => i.enabled && i.status === "CONNECTED")
                      .slice(0, 6)
                      .map((i) => (
                        <Badge key={i.id} tone={integrationTone(i.status)}>
                          {i.label.split(" ")[0]}
                        </Badge>
                      ))}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3 text-success" />
                  Audit trails stored with every research run
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="h-3 w-3" />
                  {contactCount} shared contacts
                </span>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
