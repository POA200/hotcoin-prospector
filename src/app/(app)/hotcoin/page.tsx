import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock,
  MessageSquare,
  TrendingUp,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { ScanButtons } from "@/components/scan-buttons";
import { TokenLogo } from "@/components/token-logo";
import { DiscoveryTrend, DonutChart, HorizontalBars } from "@/components/charts/dashboard-charts";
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
  hotcoinLabel,
  hotcoinTone,
  integrationLabel,
  integrationTone,
  scoreTone,
} from "@/components/ui";
import { ACCESS_LABELS, CLASSIFICATION_LABELS as UTIL_CLASSIFICATION_LABELS, DM_LABELS, chainLabel, formatUsd, timeAgo } from "@/lib/utils";
import { daysAgo } from "@/lib/dates";

export const dynamic = "force-dynamic";

const ACCESS_COLORS: Record<string, string> = {
  DIRECT_CONTACT: "#34d399",
  EMAIL: "#60a5fa",
  CONTACT_FORM: "#22d3ee",
  COMMUNITY_CONTACT: "#fbbf24",
  NOT_VERIFIED: "#fb923c",
  UNKNOWN: "#64748b",
};

const CLASS_COLORS: Record<string, string> = {
  HIGH_PRIORITY: "#34d399",
  MEDIUM_PRIORITY: "#60a5fa",
  LOW_PRIORITY: "#fbbf24",
  RELISTING_OPPORTUNITY: "#fb923c",
  WATCHLIST: "#a78bfa",
  DISQUALIFIED: "#f87171",
};

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function countMap(items: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const item of items) m.set(item, (m.get(item) ?? 0) + 1);
  return m;
}

function topData(map: Map<string, number>, limit = 8) {
  return Array.from(map.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

export default async function DashboardPage() {
  const [projects, latestScan, lastSuccess, unreadNotifications, integrationRows] = await Promise.all([
    prisma.project.findMany({
      include: {
        contacts: {
          orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }],
          select: { name: true, position: true, isDecisionMaker: true, dmStatus: true, xUsername: true },
        },
        alerts: { orderBy: { createdAt: "desc" }, take: 1 },
      },
      orderBy: [{ leadScore: "desc" }, { updatedAt: "desc" }],
    }),
    prisma.scanRun.findFirst({ orderBy: { startedAt: "desc" } }),
    prisma.scanRun.findFirst({ where: { status: "COMPLETED" }, orderBy: { finishedAt: "desc" } }),
    prisma.notification.count({ where: { isRead: false } }),
    prisma.integrationState.findMany(),
  ]);

  const total = projects.length;
  const qualified = projects.filter((p) => p.qualified).length;
  const highPriority = projects.filter((p) => p.classification === "HIGH_PRIORITY").length;
  const openDm = projects.filter(
    (p) => p.dmOpenCount > 0 || p.contacts.some((c) => c.dmStatus === "OPEN"),
  ).length;
  const decisionMaker = projects.filter((p) => p.hasDecisionMaker).length;
  const recentCutoff = daysAgo(30).getTime();
  const withRecentOpportunity = projects.filter(
    (p) => p.alerts.some((a) => a.createdAt.getTime() >= recentCutoff),
  ).length;
  const awaitingResearch = projects.filter(
    (p) => p.classification !== "DISQUALIFIED" && !p.aiAnalysis,
  ).length;
  const contacted = projects.filter(
    (p) =>
      p.firstContactedAt ||
      ["CONTACTED", "REPLIED", "INTERESTED", "NEGOTIATING", "DEAL_CLOSED", "REJECTED"].includes(p.pipelineStatus),
  ).length;
  const activeConversations = projects.filter((p) =>
    ["REPLIED", "INTERESTED", "NEGOTIATING"].includes(p.pipelineStatus),
  ).length;
  const potentialDeals = projects.filter((p) =>
    ["INTERESTED", "NEGOTIATING", "DEAL_CLOSED"].includes(p.pipelineStatus),
  ).length;
  const disqualified = projects.filter((p) => p.classification === "DISQUALIFIED").length;

  const chainCounts = countMap(
    projects.flatMap((p) => (p.chains.length ? p.chains : p.chain ? [p.chain] : ["unknown"])),
  );
  const byChain = topData(
    new Map(Array.from(chainCounts.entries()).map(([k, v]) => [chainLabel(k), v])),
    8,
  );
  const byCategory = topData(countMap(projects.map((p) => p.category ?? "Uncategorized")), 8);
  const cexBuckets = new Map<string, number>();
  for (const p of projects) {
    const signals = asRecord(p.legitimacySignals);
    let bucket: string;
    if (!signals.cexVerified) bucket = "Unverified";
    else if (p.cexCount === 0) bucket = "0 (DEX only)";
    else if (p.cexCount <= 2) bucket = "1–2";
    else if (p.cexCount <= 5) bucket = "3–5";
    else if (p.cexCount <= 10) bucket = "6–10";
    else bucket = "11+";
    cexBuckets.set(bucket, (cexBuckets.get(bucket) ?? 0) + 1);
  }
  const byCex = ["0 (DEX only)", "1–2", "3–5", "6–10", "11+", "Unverified"]
    .filter((k) => cexBuckets.has(k))
    .map((name) => ({ name, value: cexBuckets.get(name) ?? 0 }));

  const accessibilityData = Array.from(
    countMap(projects.map((p) => p.contactAccessibility || "UNKNOWN")).entries(),
  ).map(([key, value]) => ({
    name: ACCESS_LABELS[key] ?? key,
    value,
    color: ACCESS_COLORS[key] ?? "#94a3b8",
  }));
  const classificationData = ["HIGH_PRIORITY", "MEDIUM_PRIORITY", "LOW_PRIORITY", "RELISTING_OPPORTUNITY", "WATCHLIST", "DISQUALIFIED"]
    .map((key) => ({
      name: CLASSIFICATION_LABELS[key] ?? UTIL_CLASSIFICATION_LABELS[key] ?? key,
      value: projects.filter((p) => p.classification === key).length,
      color: CLASS_COLORS[key],
    }))
    .filter((d) => d.value > 0);

  const today = new Date();
  const discoveryDays = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today.getTime() - (13 - i) * 86_400_000);
    return {
      key: d.toISOString().slice(0, 10),
      name: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      value: 0,
    };
  });
  const dayIndex = new Map(discoveryDays.map((d, i) => [d.key, i]));
  for (const p of projects) {
    const key = p.discoveredAt.toISOString().slice(0, 10);
    const idx = dayIndex.get(key);
    if (idx !== undefined) discoveryDays[idx].value += 1;
  }

  const bestOpportunities = projects
    .filter((p) => p.qualified || p.classification === "HIGH_PRIORITY" || p.classification === "MEDIUM_PRIORITY")
    .slice(0, 6);

  const integrationStatus = new Map(integrationRows.map((r) => [r.provider, r.status]));
  const trackedProviders = [
    ["dexscreener", "DexScreener"],
    ["geckoterminal", "GeckoTerminal"],
    ["coingecko", "CoinGecko"],
    ["defillama", "DefiLlama"],
    ["hotcoin", "Hotcoin"],
    ["openrouter", "OpenRouter"],
  ] as const;

  const scanStats = asRecord(latestScan?.stats);
  const scanErrors = Array.isArray(scanStats.errors) ? (scanStats.errors as string[]) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Hotcoin Prospector</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Find legitimate Web3 projects that could become Hotcoin listing clients, verify their exchange listings,
            identify reachable decision-makers and prioritise the next conversations.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ScanButtons />
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {latestScan
                ? `Last ${latestScan.kind.toLowerCase()} ${timeAgo(latestScan.startedAt)} · ${latestScan.status}`
                : "No scans yet"}
            </span>
            {unreadNotifications > 0 ? (
              <Link href="/alerts" className="inline-flex items-center gap-1 text-primary hover:underline">
                <Bell className="h-3 w-3" />
                {unreadNotifications} unread
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      {total === 0 ? (
        <Card>
          <EmptyState
            title="No projects discovered yet"
            description="Run the discovery engine to pull real token projects from DexScreener, GeckoTerminal, CoinGecko and DefiLlama, verify their Hotcoin and CEX status and score them. No mock data is inserted."
            action={<ScanButtons compact />}
          />
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Total discovered" value={formatNumberSafe(total)} hint="Unique merged projects" />
        <StatCard label="Qualified prospects" value={qualified} tone="success" hint="Score ≥ 55, not excluded" />
        <StatCard label="High priority" value={highPriority} tone="info" hint="Score ≥ 70" />
        <StatCard label="Verified open DMs" value={openDm} tone="success" hint="Manually or API verified only" />
        <StatCard label="Identifiable founders" value={decisionMaker} hint="Decision-maker on file" />
        <StatCard label="Recent opportunities" value={withRecentOpportunity} tone="warning" hint="Signals in last 30 days" />
        <StatCard label="Awaiting research" value={awaitingResearch} hint="No AI research yet" />
        <StatCard label="Contacted" value={contacted} hint="CRM outreach started" />
        <StatCard label="Active conversations" value={activeConversations} tone="info" />
        <StatCard label="Potential deals" value={potentialDeals} tone="success" />
        <StatCard label="Disqualified" value={disqualified} tone="danger" hint="Excluded or < 40 score" />
        <StatCard
          label="Last scan"
          value={latestScan ? timeAgo(latestScan.startedAt) : "—"}
          tone={latestScan?.status === "FAILED" ? "danger" : "default"}
          hint={lastSuccess ? `Last success ${timeAgo(lastSuccess.finishedAt ?? lastSuccess.startedAt)}` : "Not yet completed"}
        />
      </div>

      <Card>
        <CardHeader
          title="Best Opportunities to Approach"
          description="Ranked automatically by the transparent lead-scoring system. Click through for the full research profile."
          actions={
            <Link href="/hotcoin/projects?classification=HIGH_PRIORITY&sort=leadScore" className={buttonClass({ variant: "outline", size: "sm" })}>
              View all projects
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          }
        />
        {bestOpportunities.length === 0 ? (
          <EmptyState
            title="No qualified opportunities yet"
            description="Run discovery and refresh lead data, or add a contact / verify a DM to improve scores."
          />
        ) : (
          <div className="grid gap-3 p-3 lg:grid-cols-2">
            {bestOpportunities.map((p) => {
              const dm = p.contacts.find((c) => c.isDecisionMaker) ?? p.contacts[0];
              const alert = p.alerts[0];
              const why =
                alert?.title ??
                (p.classificationReason && p.classificationReason.length < 220
                  ? p.classificationReason
                  : "Qualified by lead score — review profile for details.");
              return (
                <div
                  key={p.id}
                  className="rounded-lg border border-border/80 bg-background/40 p-3 transition-colors hover:border-primary/40"
                >
                  <div className="flex items-start gap-3">
                    <TokenLogo src={p.logoUrl} name={p.name} size={38} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/projects/${p.id}`}
                          className="truncate text-sm font-semibold tracking-tight hover:text-primary"
                        >
                          {p.name}
                        </Link>
                        {p.ticker ? (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                            ${p.ticker}
                          </span>
                        ) : null}
                        <Badge tone={classificationTone(p.classification)}>
                          {CLASSIFICATION_LABELS[p.classification] ?? p.classification}
                        </Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-2 text-[11px] text-muted-foreground">
                        <span>{chainLabel(p.chain)}</span>
                        {p.category ? <span>· {p.category}</span> : null}
                        <Badge tone={hotcoinTone(p.hotcoinStatus)}>{hotcoinLabel(p.hotcoinStatus)}</Badge>
                        <Badge tone={scoreTone(p.leadScore)}>
                          Score {p.leadScore}/100
                        </Badge>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                      <div className="text-[10px] uppercase text-muted-foreground">CEX listings</div>
                      <div className="mt-0.5 font-medium">
                        {asRecord(p.legitimacySignals).cexVerified ? p.cexCount : "Unverified"}
                      </div>
                    </div>
                    <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                      <div className="text-[10px] uppercase text-muted-foreground">Market cap</div>
                      <div className="mt-0.5 font-medium">{formatUsd(p.marketCap)}</div>
                    </div>
                    <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                      <div className="text-[10px] uppercase text-muted-foreground">24h volume</div>
                      <div className="mt-0.5 font-medium">{formatUsd(p.volume24h)}</div>
                    </div>
                    <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                      <div className="text-[10px] uppercase text-muted-foreground">Updated</div>
                      <div className="mt-0.5 font-medium">{timeAgo(p.lastVerifiedAt ?? p.updatedAt)}</div>
                    </div>
                  </div>

                  <div className="mt-3 rounded-md border border-border/60 bg-muted/25 px-2.5 py-2 text-xs">
                    <div className="flex items-start gap-1.5 text-muted-foreground">
                      <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                      <span>{why}</span>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2 text-xs">
                      <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                      {dm ? (
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate font-medium">{dm.name}</span>
                          {dm.position ? (
                            <span className="truncate text-muted-foreground">· {dm.position}</span>
                          ) : null}
                          <Badge tone={dmTone(dm.dmStatus)}>{DM_LABELS[dm.dmStatus] ?? dm.dmStatus}</Badge>
                        </span>
                      ) : (
                        <span className="text-muted-foreground">No decision-maker identified yet</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {p.bestContactUrl ? (
                        <a
                          href={p.bestContactUrl}
                          target="_blank"
                          rel="noreferrer"
                          className={buttonClass({ variant: "outline", size: "sm" })}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          {p.bestContactChannel ? p.bestContactChannel.slice(0, 18) : "Open contact"}
                        </a>
                      ) : null}
                      <Link href={`/projects/${p.id}`} className={buttonClass({ variant: "primary", size: "sm" })}>
                        Profile
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Prospects by Blockchain" description="Projects spread across ecosystems" />
          <div className="p-3">
            <HorizontalBars data={byChain} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Prospects by Category" description="Sector distribution" />
          <div className="p-3">
            <HorizontalBars data={byCategory} color="#34d399" />
          </div>
        </Card>
        <Card>
          <CardHeader title="Prospects by CEX Listing Count" description="Unverified counts are shown separately" />
          <div className="p-3">
            <HorizontalBars data={byCex} color="#a78bfa" />
          </div>
        </Card>
        <Card>
          <CardHeader title="Contact Accessibility" description="Verified channels only — open DM is never assumed" />
          <div className="p-4">
            <DonutChart
              data={accessibilityData.map((d) => ({ name: d.name, value: d.value }))}
              colors={accessibilityData.map((d) => d.color)}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Qualification Distribution" description="Hotcoin opportunity classification" />
          <div className="p-4">
            <DonutChart
              data={classificationData.map((d) => ({ name: d.name, value: d.value }))}
              colors={classificationData.map((d) => d.color)}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="Discovery Trend" description="New projects discovered in the last 14 days" />
          <div className="p-3">
            {total === 0 ? (
              <div className="flex h-[180px] items-center justify-center text-xs text-muted-foreground">
                No discovery data yet
              </div>
            ) : (
              <DiscoveryTrend data={discoveryDays} />
            )}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Latest Scan"
            description="Discovery and refresh runs are logged with real provider outcomes."
            actions={
              latestScan ? (
                <Badge tone={latestScan.status === "COMPLETED" ? "success" : latestScan.status === "RUNNING" ? "info" : "danger"}>
                  {latestScan.status}
                </Badge>
              ) : null
            }
          />
          <div className="space-y-3 p-4 text-xs">
            {latestScan ? (
              <>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Activity className="h-3.5 w-3.5" />
                    {latestScan.kind} · trigger {latestScan.trigger}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {timeAgo(latestScan.startedAt)}
                  </span>
                  {latestScan.triggeredBy ? <span>by {latestScan.triggeredBy}</span> : null}
                </div>
                <div className="text-sm text-foreground">{latestScan.summary ?? "No summary"}</div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(asRecord(scanStats.integrations)).map(([k, v]) => (
                    <Badge key={k} tone={v === "CONNECTED" ? "success" : v === "DISABLED" ? "muted" : "danger"}>
                      {k}: {String(v).toLowerCase()}
                    </Badge>
                  ))}
                </div>
                {scanErrors.length > 0 ? (
                  <div className="rounded-md border border-warning/30 bg-warning/8 p-2.5">
                    <div className="mb-1 flex items-center gap-1.5 text-warning">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Integration notes ({scanErrors.length})
                    </div>
                    <ul className="list-inside list-disc space-y-0.5 text-muted-foreground">
                      {scanErrors.slice(0, 4).map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="text-muted-foreground">
                No scans have been run yet. Use “Discover New Projects” to pull live data from public APIs.
              </div>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Integration Health"
            description="Live status from the last provider calls."
            actions={
              <Link href="/settings" className={buttonClass({ variant: "ghost", size: "sm" })}>
                Configure
              </Link>
            }
          />
          <div className="space-y-1.5 p-3">
            {trackedProviders.map(([id, label]) => {
              const status = integrationStatus.get(id) ?? "NOT_CONFIGURED";
              return (
                <div key={id} className="flex items-center justify-between rounded-md px-2 py-1.5 text-xs hover:bg-muted/40">
                  <span className="text-muted-foreground">{label}</span>
                  <Badge tone={integrationTone(status)}>{integrationLabel(status)}</Badge>
                </div>
              );
            })}
            <div className="flex items-center gap-2 px-2 pt-2 text-[11px] text-muted-foreground">
              {scanErrors.length === 0 && latestScan?.status === "COMPLETED" ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  All providers responded in the last scan
                </>
              ) : latestScan?.status === "FAILED" ? (
                <>
                  <XCircle className="h-3.5 w-3.5 text-danger" />
                  Last scan failed — review notes
                </>
              ) : (
                <>
                  <UserCheck className="h-3.5 w-3.5" />
                  Add optional API keys in Settings for richer data
                </>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function formatNumberSafe(n: number): string {
  return n.toLocaleString("en-US");
}
