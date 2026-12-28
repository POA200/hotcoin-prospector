import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Compass,
  FileSearch,
  Phone,
  Settings2,
  Sparkles,
  Target,
  TrendingUp,
  Users,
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
import {
  HUNTER_CLASSIFICATION_LABELS,
  HUNTER_PIPELINE_LABELS,
  HUNTER_SIGNAL_TYPES,
  serviceLabel,
} from "@/lib/hunter/constants";
import { formatDate, formatUsd, timeAgo } from "@/lib/utils";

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

export default async function HunterDashboardPage() {
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const [
    totalProfiles,
    qualified,
    excellent,
    strong,
    potential,
    withGaps,
    withDecisionMaker,
    contactable,
    deals,
    latestRun,
    runs,
    topProfiles,
    signals,
    activeNeeds,
    followUpsDue,
    outreachLogged,
  ] = await Promise.all([
    prisma.hunterProfile.count({ where: { isActive: true } }),
    prisma.hunterProfile.count({ where: { qualified: true, isActive: true } }),
    prisma.hunterProfile.count({ where: { classification: "EXCELLENT", isActive: true } }),
    prisma.hunterProfile.count({ where: { classification: "STRONG", isActive: true } }),
    prisma.hunterProfile.count({ where: { classification: "POTENTIAL", isActive: true } }),
    prisma.hunterProfile.count({ where: { serviceNeedCount: { gt: 0 }, isActive: true } }),
    prisma.hunterProfile.count({ where: { hasDecisionMaker: true, isActive: true } }),
    prisma.hunterProfile.count({ where: { contactAccessibility: { notIn: ["UNKNOWN", "NOT_VERIFIED"] }, isActive: true } }),
    prisma.hunterDeal.findMany({
      select: { stage: true, quotedAmount: true, nextFollowUpAt: true, firstContactAt: true },
    }),
    prisma.hunterDiscoveryRun.findFirst({ orderBy: { startedAt: "desc" } }),
    prisma.hunterDiscoveryRun.findMany({ orderBy: { startedAt: "desc" }, take: 6 }),
    prisma.hunterProfile.findMany({
      where: { qualified: true, isActive: true },
      orderBy: [{ opportunityScore: "desc" }, { updatedAt: "desc" }],
      take: 8,
      include: { project: true },
    }),
    prisma.hunterSignal.findMany({
      orderBy: { detectedAt: "desc" },
      take: 8,
      include: { project: { select: { id: true, name: true } } },
    }),
    prisma.hunterServiceNeed.findMany({
      where: { status: { not: "REJECTED" }, project: { hunterProfile: { qualified: true } } },
      select: { serviceCategory: true },
    }),
    prisma.hunterDeal.findMany({
      where: { nextFollowUpAt: { lte: endOfToday }, stage: { notIn: ["CLIENT_WON", "REJECTED"] } },
      orderBy: { nextFollowUpAt: "asc" },
      take: 6,
      include: {
        project: { select: { id: true, name: true } },
        contact: { select: { name: true, position: true } },
      },
    }),
    prisma.hunterOutreach.count({ where: { direction: "OUTBOUND", status: { in: ["SENT", "REPLIED", "CLOSED", "NO_RESPONSE"] } } }),
  ]);

  const contactedStages = ["CONTACTED", "REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING", "CLIENT_WON", "REJECTED", "FOLLOW_UP_LATER"];
  const contacted = deals.filter((d) => contactedStages.includes(d.stage) || d.firstContactAt).length;
  const activeConversations = deals.filter((d) => ["REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING"].includes(d.stage)).length;
  const potentialClients = deals.filter((d) => ["INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING"].includes(d.stage)).length;
  const closedWon = deals.filter((d) => d.stage === "CLIENT_WON").length;
  const pipelineValue = deals.filter((d) => !["CLIENT_WON", "REJECTED"].includes(d.stage)).reduce((s, d) => s + (d.quotedAmount ?? 0), 0);

  const serviceCounts = new Map<string, number>();
  for (const n of activeNeeds) serviceCounts.set(n.serviceCategory, (serviceCounts.get(n.serviceCategory) ?? 0) + 1);
  const topServices = Array.from(serviceCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const maxService = topServices[0]?.[1] ?? 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Sparkles className="h-5 w-5 text-purple-300" />
            Web3 Opportunity Hunter
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Discover Web3 projects and identify evidence-backed design, branding, frontend and growth opportunities.
            Research what a project actually lacks, match it to your services, score commercial fit and prepare
            tailored outreach — never invented problems or auto-sent messages.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/hunter/settings" className={buttonClass({ variant: "ghost", size: "sm" })}>
            <Settings2 className="h-3.5 w-3.5" />
            Service profile
          </Link>
          <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
            <Compass className="h-3.5 w-3.5" />
            Run discovery
          </Link>
        </div>
      </div>

      {totalProfiles === 0 ? (
        <Card className="border-purple-400/25 bg-gradient-to-br from-card to-purple-950/10 p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <h2 className="text-sm font-semibold tracking-tight">Set up your opportunity engine</h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Opportunity Hunter researches public project presence and checks it against your professional services.
                Three steps to get your first ranked shortlist of up to 30 opportunities:
              </p>
              <ol className="mt-3 space-y-2 text-xs text-muted-foreground">
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary/40 text-[9px] font-semibold text-primary">1</span>
                  <span>
                    <span className="font-medium text-foreground">Configure your service profile</span> — primary services
                    (Graphic Design &amp; Branding, UI/UX Design, Frontend Development, Website &amp; Landing Pages),
                    secondary services, skills and preferences.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary/40 text-[9px] font-semibold text-primary">2</span>
                  <span>
                    <span className="font-medium text-foreground">Review data sources</span> — GitHub token, PageSpeed
                    Insights key, Etherscan key and OpenRouter AI are optional but unlock deeper verified evidence.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-primary/40 text-[9px] font-semibold text-primary">3</span>
                  <span>
                    <span className="font-medium text-foreground">Run discovery</span> — the engine collects candidates,
                    resolves identities, audits websites and GitHub, reasons over evidence and ranks qualified
                    opportunities (target top 30, never padded).
                  </span>
                </li>
              </ol>
            </div>
            <div className="flex flex-col gap-2">
              <Link href="/hunter/settings" className={buttonClass({ variant: "outline", size: "sm" })}>
                <Settings2 className="h-3.5 w-3.5" />
                Edit service profile
              </Link>
              <Link href="/integrations" className={buttonClass({ variant: "outline", size: "sm" })}>
                <FileSearch className="h-3.5 w-3.5" />
                Data sources
              </Link>
              <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
                <Compass className="h-3.5 w-3.5" />
                Run first discovery
              </Link>
            </div>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Projects discovered" value={totalProfiles} hint={`${latestRun ? `Last run ${timeAgo(latestRun.startedAt)}` : "No runs yet"}`} tone="info" />
        <StatCard label="Qualified opportunities" value={qualified} hint={`${potential} potential · ${strong} strong`} tone={qualified > 0 ? "success" : "default"} />
        <StatCard label="Excellent opportunities" value={excellent} hint="Score 85–100" tone={excellent > 0 ? "success" : "default"} />
        <StatCard label="Strong opportunities" value={strong} hint="Score 70–84" tone={strong > 0 ? "info" : "default"} />
        <StatCard label="With service gaps" value={withGaps} hint={`${activeNeeds.length} active needs`} tone="purple" />
        <StatCard label="Verified decision-makers" value={withDecisionMaker} hint={`${contactable} contactable`} />
        <StatCard label="Contacted" value={contacted} hint={`${outreachLogged} messages logged`} />
        <StatCard label="Active conversations" value={activeConversations} hint={`${potentialClients} potential clients`} tone={activeConversations > 0 ? "success" : "default"} />
        <StatCard label="Potential clients" value={potentialClients} hint="Interested → negotiating" tone="purple" />
        <StatCard label="Closed deals" value={closedWon} hint="Client won" tone={closedWon > 0 ? "success" : "default"} />
        <StatCard label="Open quoted value" value={formatUsd(pipelineValue)} hint="Hunter CRM" tone="info" />
        <StatCard label="Last discovery" value={latestRun ? timeAgo(latestRun.startedAt) : "—"} hint={latestRun ? `${latestRun.status} · ${latestRun.shownCount} shown` : "Run one to begin"} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <Target className="h-3.5 w-3.5 text-purple-300" />
                Top opportunities
              </span>
            }
            description="Highest-ranked qualified projects with evidenced service needs."
            actions={
              <Link href="/hunter/opportunities" className={buttonClass({ variant: "outline", size: "sm" })}>
                View all opportunities
              </Link>
            }
          />
          {topProfiles.length === 0 ? (
            <EmptyState
              title="No qualified opportunities yet"
              description="Run a discovery to research candidates. Not every discovered project will qualify — the list is only filled with opportunities that have real evidence."
              action={
                <Link href="/hunter/discovery" className={buttonClass({ variant: "primary", size: "sm" })}>
                  <Compass className="h-3.5 w-3.5" />
                  Run discovery
                </Link>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Project</th>
                    <th className="px-4 py-2 font-medium">Score</th>
                    <th className="px-4 py-2 font-medium">Primary service</th>
                    <th className="px-4 py-2 text-right font-medium">Opportunities</th>
                    <th className="px-4 py-2 font-medium">Activity</th>
                    <th className="px-4 py-2 font-medium">Contact</th>
                    <th className="px-4 py-2 font-medium">Research</th>
                  </tr>
                </thead>
                <tbody>
                  {topProfiles.map((p) => (
                    <tr key={p.id} className="border-b border-border/40 hover:bg-muted/20">
                      <td className="px-4 py-2.5">
                        <Link href={`/hunter/opportunities/${p.project.id}`} className="flex items-center gap-2">
                          <TokenLogo src={p.project.logoUrl} name={p.project.name} size={26} />
                          <span className="min-w-0">
                            <span className="block truncate font-medium hover:text-primary">{p.project.name}</span>
                            <span className="block truncate text-[10px] text-muted-foreground">
                              {p.project.category ?? "Uncategorised"}
                              {p.project.chain ? ` · ${p.project.chain}` : ""}
                              {p.project.ticker ? ` · $${p.project.ticker}` : " · no token"}
                            </span>
                          </span>
                        </Link>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={scoreTone(p.opportunityScore)}>{p.opportunityScore}</Badge>
                          <Badge tone={hunterTone(p.classification)}>
                            {HUNTER_CLASSIFICATION_LABELS[p.classification] ?? p.classification}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">{serviceLabel(p.primaryService)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{p.serviceNeedCount}</td>
                      <td className="px-4 py-2.5">
                        <Badge tone={p.activityStatus === "ACTIVE" ? "success" : p.activityStatus === "LOW_ACTIVITY" ? "warning" : "muted"}>
                          {p.activityStatus === "LOW_ACTIVITY" ? "Low activity" : p.activityStatus === "ACTIVE" ? "Active" : "Unknown"}
                        </Badge>
                      </td>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        {p.bestContactChannel ?? "—"}
                        {p.hasDecisionMaker ? <span className="ml-1 text-[10px] text-success">DM ✓</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{p.researchedAt ? timeAgo(p.researchedAt) : "—"}</td>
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
                <TrendingUp className="h-3.5 w-3.5 text-purple-300" />
                Recommended services
              </span>
            }
            description="Services appearing most often among qualified opportunities."
          />
          {topServices.length === 0 ? (
            <EmptyState title="No service demand yet" description="Once opportunities qualify, evidenced service needs are aggregated here." />
          ) : (
            <div className="space-y-3 p-4">
              {topServices.map(([category, count]) => (
                <div key={category}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate">{serviceLabel(category)}</span>
                    <span className="tabular-nums text-muted-foreground">{count}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-purple-400/80"
                      style={{ width: `${Math.max(6, Math.round((count / maxService) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
              <div className="pt-1 text-[11px] text-muted-foreground">
                Counted from active (not rejected) needs across qualified projects.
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
                <Activity className="h-3.5 w-3.5 text-purple-300" />
                Recent signals
              </span>
            }
            description="Funding, launches, expansions, hiring, releases and detected changes."
            actions={
              <Link href="/hunter/signals" className={buttonClass({ variant: "ghost", size: "sm" })}>
                All signals
              </Link>
            }
          />
          {signals.length === 0 ? (
            <EmptyState title="No signals yet" description="Signals are collected during research and monitoring from project feeds, GitHub releases and exchange announcements." />
          ) : (
            <div className="divide-y divide-border/50">
              {signals.map((s) => (
                <div key={s.id} className="px-4 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Badge tone={s.importance === "HIGH" ? "success" : s.importance === "MEDIUM" ? "info" : "muted"}>
                        {HUNTER_SIGNAL_TYPES[s.type] ?? s.type}
                      </Badge>
                      <Link href={`/hunter/opportunities/${s.project.id}?tab=signals`} className="truncate text-xs font-medium hover:text-primary">
                        {s.project.name}
                      </Link>
                    </div>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{timeAgo(s.detectedAt)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">{s.title}</p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <ClipboardList className="h-3.5 w-3.5 text-purple-300" />
                Discovery history
              </span>
            }
            description="Previous runs, candidate counts, qualified counts and shown results."
            actions={
              <Link href="/hunter/discovery" className={buttonClass({ variant: "ghost", size: "sm" })}>
                Discovery
              </Link>
            }
          />
          {runs.length === 0 ? (
            <EmptyState title="No runs yet" description="Run discovery or monitoring to see history here." />
          ) : (
            <div className="divide-y divide-border/50">
              {runs.map((run) => (
                <Link
                  key={run.id}
                  href={run.kind === "MONITOR" ? `/hunter/signals?run=${run.id}` : `/hunter/discovery?run=${run.id}`}
                  className="block px-4 py-2.5 hover:bg-muted/20"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Badge tone={run.status === "COMPLETED" ? "success" : run.status === "FAILED" ? "danger" : "warning"}>
                        {run.kind} · {run.status}
                      </Badge>
                      <span className="text-[11px] text-muted-foreground">{run.trigger}</span>
                    </span>
                    <span className="text-[10px] text-muted-foreground">{timeAgo(run.startedAt)}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {run.kind === "MONITOR"
                      ? run.summary ?? "Monitoring run"
                      : `${run.candidateCount} candidates · ${run.qualifiedCount} qualified · ${run.shownCount} shown · ${run.researchedCount} researched`}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5 text-purple-300" />
                Follow-up reminders
              </span>
            }
            description="Prospects that need outreach or follow-up."
            actions={
              <Link href="/hunter/pipeline" className={buttonClass({ variant: "ghost", size: "sm" })}>
                Pipeline CRM
              </Link>
            }
          />
          {followUpsDue.length === 0 ? (
            <EmptyState
              title="No follow-ups due"
              description="Set next follow-up dates on deals in the Hunter CRM to see reminders here."
            />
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
      </div>

      <Card className="p-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
          How scoring works
        </span>{" "}
        Scores are transparent and evidence-based: alignment with your services, strength of evidenced service needs,
        legitimacy, commercial potential (capped without budget/funding signals), activity, decision-makers and contact
        accessibility. Tune the weights under{" "}
        <Link href="/hunter/settings#weights" className="text-primary hover:underline">
          Hunter Settings → Scoring weights
        </Link>
        . AI findings are clearly separated from verified source evidence and cannot cite URLs outside collected sources.
      </Card>

      <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
        <Link href="/hunter/opportunities" className={buttonClass({ variant: "ghost", size: "sm" })}>
          <Users className="h-3.5 w-3.5" />
          All opportunities
        </Link>
        <Link href="/hunter/pipeline" className={buttonClass({ variant: "ghost", size: "sm" })}>
          <Phone className="h-3.5 w-3.5" />
          Hunter CRM
        </Link>
        <Link href="/hunter/signals" className={buttonClass({ variant: "ghost", size: "sm" })}>
          <Activity className="h-3.5 w-3.5" />
          Signals &amp; monitoring
        </Link>
        <Link href="/hunter/discovery" className={buttonClass({ variant: "ghost", size: "sm" })}>
          <ArrowUpRight className="h-3.5 w-3.5" />
          Discovery runs
        </Link>
      </div>
    </div>
  );
}
