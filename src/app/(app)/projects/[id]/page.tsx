import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  AtSign,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  Globe,
  Layers,
  Link2,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { getOpenRouterConfig } from "@/lib/ai";
import { matchesBlacklist, scoreProject } from "@/lib/scoring";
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
  hotcoinTradingLabel,
  hotcoinTradingTone,
  inputClass,
  labelClass,
  scoreTone,
  selectClass,
  textareaClass,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { ScanButtons } from "@/components/scan-buttons";
import { MarketHistoryChart, type MarketPoint } from "@/components/charts/market-chart";
import { AiAnalyzeButton, CopyButton, CopyTextArea, GenerateDraftForm } from "@/components/projects/project-client";
import {
  ACCESS_LABELS,
  CATEGORIES,
  DM_LABELS,
  PIPELINE_LABELS,
  PIPELINE_STATUSES,
  chainLabel,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatUsd,
  timeAgo,
  truncateAddress,
} from "@/lib/utils";
import {
  addAlertAction,
  addChannelAction,
  addContactAction,
  addExchangeListingAction,
  createOutreachAction,
  deleteAlertAction,
  deleteChannelAction,
  deleteContactAction,
  deleteExchangeListingAction,
  deleteOutreachAction,
  updateContactAction,
  updateOutreachStatusAction,
  updatePipelineAction,
  updateProjectAction,
} from "./actions";

export const dynamic = "force-dynamic";



interface ScoreItem {
  key: string;
  label: string;
  earned: number;
  max: number;
  reasons: string[];
}

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "market", label: "Market Data" },
  { id: "exchanges", label: "Exchange Listings" },
  { id: "contacts", label: "Team & Contacts" },
  { id: "ai", label: "AI Research" },
  { id: "activity", label: "Activity & News" },
  { id: "outreach", label: "Outreach & CRM" },
] as const;

function asRecord(val: unknown): Record<string, unknown> {
  return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

function text(val: unknown, fallback = "Not enough information in the dossier."): string {
  if (typeof val === "string" && val.trim()) return val.trim();
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  return fallback;
}

function textList(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).filter(Boolean);
  if (typeof val === "string" && val.trim()) return [val.trim()];
  return [];
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border/40 py-1.5 last:border-0">
      <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className="text-right text-xs text-foreground">{children}</span>
    </div>
  );
}

function Section({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-primary/90">{title}</h3>
      <div className="space-y-2 text-xs leading-relaxed text-foreground/90">{children}</div>
    </div>
  );
}

function TextList({ items, empty = "None recorded" }: { items: string[]; empty?: string }) {
  if (!items.length) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <ul className="list-inside list-disc space-y-1 text-xs text-foreground/90">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

function LinkButton({
  href,
  label,
  icon,
}: {
  href: string;
  label: string;
  icon?: React.ReactNode;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={buttonClass({ variant: "outline", size: "sm", className: "h-7 px-2 text-[11px]" })}
    >
      {icon ?? <ExternalLink className="h-3 w-3" />}
      {label}
    </a>
  );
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
    default:
      return "muted";
  }
}

export default async function ProjectDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tabParam = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const tab = TABS.some((t) => t.id === tabParam) ? (tabParam as string) : "overview";

  const [project, settings, blacklist, aiConfig] = await Promise.all([
    prisma.project.findUnique({
      where: { id },
      include: {
        contacts: { orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }] },
        listings: { orderBy: [{ type: "asc" }, { exchange: "asc" }] },
        channels: { orderBy: [{ type: "asc" }, { label: "asc" }] },
        alerts: { orderBy: { createdAt: "desc" } },
        dataSources: { orderBy: [{ field: "asc" }, { verifiedAt: "desc" }] },
        metrics: { orderBy: { capturedAt: "asc" }, take: 100 },
        outreach: {
          orderBy: { createdAt: "desc" },
          include: { contact: { select: { name: true, xUsername: true } } },
        },
      },
    }),
    getSettings(),
    prisma.blacklistEntry.findMany(),
    getOpenRouterConfig(),
  ]);
  if (!project) notFound();

  const computed = scoreProject({
    project,
    contacts: project.contacts,
    listings: project.listings,
    alerts: project.alerts,
    blacklisted: matchesBlacklist(project, blacklist),
    weights: settings.scoring,
  });
  const storedBreakdown = asArray(project.scoreBreakdown) as unknown as ScoreItem[];
  const breakdown: ScoreItem[] = storedBreakdown.length
    ? storedBreakdown.map((b) => ({
        key: String(b.key ?? ""),
        label: String(b.label ?? ""),
        earned: Number(b.earned ?? 0),
        max: Number(b.max ?? 0),
        reasons: Array.isArray(b.reasons) ? (b.reasons as string[]) : [],
      }))
    : computed.breakdown;
  const signals = asRecord(project.legitimacySignals);
  const cexVerified = Boolean(signals.cexVerified);
  const hotcoin = project.hotcoinStatus;
  const aiConfigured = Boolean(aiConfig.key);

  const externalLinks: { label: string; url: string; icon?: React.ReactNode }[] = [];
  if (project.website) externalLinks.push({ label: "Website", url: project.website, icon: <Globe className="h-3 w-3" /> });
  if (project.xAccount)
    externalLinks.push({
      label: "X",
      url: project.xAccount.startsWith("http") ? project.xAccount : `https://x.com/${project.xAccount}`,
      icon: <AtSign className="h-3 w-3" />,
    });
  if (project.telegram) {
    const url = project.telegram.startsWith("http")
      ? project.telegram
      : project.telegram.startsWith("+")
        ? `https://t.me/${project.telegram}`
        : `https://t.me/${project.telegram.replace(/^@/, "")}`;
    externalLinks.push({ label: "Telegram", url, icon: <Send className="h-3 w-3" /> });
  }
  if (project.discord)
    externalLinks.push({
      label: "Discord",
      url: project.discord.startsWith("http") ? project.discord : `https://discord.gg/${project.discord}`,
    });
  if (project.githubUrl) externalLinks.push({ label: "GitHub", url: project.githubUrl });
  if (project.docsUrl) externalLinks.push({ label: "Docs", url: project.docsUrl, icon: <BookOpen className="h-3 w-3" /> });
  if (project.dexscreenerUrl) externalLinks.push({ label: "DexScreener", url: project.dexscreenerUrl });
  if (project.geckoterminalUrl) externalLinks.push({ label: "GeckoTerminal", url: project.geckoterminalUrl });
  if (project.coingeckoUrl) externalLinks.push({ label: "CoinGecko", url: project.coingeckoUrl });
  if (project.coinmarketcapUrl) externalLinks.push({ label: "CoinMarketCap", url: project.coinmarketcapUrl });

  const latestAlert = project.alerts[0];
  const decisionMaker = project.contacts.find((c) => c.isDecisionMaker);
  const tabsWithCounts: Record<string, string> = {
    exchanges: `Exchange Listings (${project.listings.length})`,
    contacts: `Team & Contacts (${project.contacts.length})`,
    activity: `Activity & News (${project.alerts.length})`,
    outreach: `Outreach & CRM (${project.outreach.length})`,
  };

  const tradingPairs = asArray(project.tradingPairs)
    .map((p) => asRecord(p))
    .filter((p) => p.pair || p.dexId);
  const metricsPoints: MarketPoint[] = project.metrics.map((m) => ({
    label: new Date(m.capturedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    price: m.price,
    volume24h: m.volume24h,
    marketCap: m.marketCap,
  }));

  const aiAnalysis = asRecord(project.aiAnalysis);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/hotcoin/projects" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to projects
        </Link>
        <ScanButtons compact />
      </div>

      <Card className="p-4 md:p-5">
        <div className="flex flex-wrap items-start gap-4">
          <TokenLogo src={project.logoUrl} name={project.name} size={56} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{project.name}</h1>
              {project.ticker ? (
                <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                  ${project.ticker}
                </span>
              ) : null}
              <Badge tone={classificationTone(project.classification)}>
                {CLASSIFICATION_LABELS[project.classification] ?? project.classification}
              </Badge>
              <Badge tone={scoreTone(project.leadScore)}>Lead score {project.leadScore}/100</Badge>
              <Badge tone={hotcoinTone(hotcoin)}>{hotcoinLabel(hotcoin)}</Badge>
              {project.qualified ? <Badge tone="success">Qualified</Badge> : null}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3 w-3" />
                {project.chains.length > 1
                  ? project.chains.map((c) => chainLabel(c)).join(", ")
                  : chainLabel(project.chain)}
              </span>
              <span>{project.category ?? "Uncategorized"}</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                Verified {timeAgo(project.lastVerifiedAt ?? project.updatedAt)}
              </span>
              <span>Discovered {timeAgo(project.discoveredAt)}</span>
              {project.source ? <span>Source: {project.source}</span> : null}
            </div>
            {project.description ? (
              <p className="mt-2 max-w-4xl text-xs leading-relaxed text-muted-foreground line-clamp-3">
                {project.description}
              </p>
            ) : null}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {externalLinks.map((l) => (
                <LinkButton key={l.label} href={l.url} label={l.label} icon={l.icon} />
              ))}
              {project.contractAddress ? (
                <CopyButton
                  text={project.contractAddress}
                  label={`Contract ${project.contractAddress.slice(0, 6)}…${project.contractAddress.slice(-4)}`}
                  className="h-7 px-2 text-[11px]"
                />
              ) : null}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <Badge tone={pipelineTone(project.pipelineStatus)}>
              {PIPELINE_LABELS[project.pipelineStatus] ?? project.pipelineStatus}
            </Badge>
            <div className="text-[11px] text-muted-foreground">{computed.gradeLabel}</div>
            <div className="text-[11px] text-muted-foreground">
              {decisionMaker ? `DM: ${decisionMaker.name}` : project.contactPerson ? `DM: ${project.contactPerson}` : "No DM identified"}
            </div>
          </div>
        </div>
        {project.riskFlags.length > 0 || project.exclusionReason ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-warning/30 bg-warning/8 px-3 py-2 text-[11px] text-warning">
            <AlertTriangle className="h-3.5 w-3.5" />
            {project.exclusionReason ? <span>Excluded: {project.exclusionReason}.</span> : null}
            {project.riskFlags.map((f) => (
              <span key={f} className="rounded bg-warning/10 px-1.5 py-0.5">
                {f}
              </span>
            ))}
          </div>
        ) : null}
        {latestAlert ? (
          <div className="mt-3 flex items-start gap-2 rounded-md border border-border/70 bg-muted/25 px-3 py-2 text-xs">
            <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <div>
              <span className="font-medium">{latestAlert.title}</span>
              <span className="text-muted-foreground"> — {latestAlert.whyOpportunity}</span>
            </div>
          </div>
        ) : null}
      </Card>

      <div className="flex flex-wrap gap-1 border-b border-border/70 pb-1">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <Link
              key={t.id}
              href={`/projects/${project.id}?tab=${t.id}`}
              className={
                active
                  ? "rounded-md bg-primary/12 px-3 py-1.5 text-xs font-medium text-primary"
                  : "rounded-md px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              }
            >
              {tabsWithCounts[t.id] ?? t.label}
            </Link>
          );
        })}
      </div>

      {tab === "overview" ? (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className="space-y-4 xl:col-span-2">
            <Card>
              <CardHeader title="Project Overview" description="Verified facts are labelled with their source; edit incorrect data manually below." />
              <div className="space-y-4 p-4">
                <div>
                  <div className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">What it does</div>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                    {project.description ?? "No project description recorded yet. Add verified details manually."}
                  </p>
                </div>
                <div className="grid gap-x-6 gap-y-0 sm:grid-cols-2">
                  <InfoRow label="Chain">{chainLabel(project.chain)}</InfoRow>
                  <InfoRow label="All chains">{project.chains.length ? project.chains.map(chainLabel).join(", ") : "—"}</InfoRow>
                  <InfoRow label="Category">{project.category ?? "Uncategorized"}</InfoRow>
                  <InfoRow label="Token status">{project.tokenStatus}</InfoRow>
                  <InfoRow label="TGE status">{project.tgeStatus}</InfoRow>
                  <InfoRow label="Launch date">{project.launchDate ? formatDate(project.launchDate) : "Unknown"}</InfoRow>
                  <InfoRow label="Activity">{project.activityStatus} ({project.activityScore}/100)</InfoRow>
                  <InfoRow label="Contract">{project.contractAddress ?? "—"}</InfoRow>
                  <InfoRow label="Funding total">{formatUsd(project.fundingTotal)}</InfoRow>
                  <InfoRow label="Last funding">{project.lastFundingAt ? formatDate(project.lastFundingAt) : "—"}</InfoRow>
                  <InfoRow label="TVL (DefiLlama)">{formatUsd(project.tvl)}</InfoRow>
                  <InfoRow label="Duplicate keys">{project.chain && project.contractAddress ? "Tracked by chain + contract" : "Name / ticker match"}</InfoRow>
                </div>
                {project.tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {project.tags.map((tag) => (
                      <Badge key={tag} tone="muted">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                ) : null}
                {project.notes ? (
                  <div className="rounded-md border border-border/70 bg-background/40 p-3 text-xs whitespace-pre-wrap">
                    <div className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Notes</div>
                    {project.notes}
                  </div>
                ) : null}
                {project.classificationReason ? (
                  <div className="rounded-md border border-border/70 bg-muted/20 p-3 text-xs">
                    <span className="text-muted-foreground">Classification reason: </span>
                    {project.classificationReason}
                  </div>
                ) : null}
              </div>
            </Card>

            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-1.5">
                    <Pencil className="h-3.5 w-3.5 text-primary" />
                    Edit project data
                  </span>
                }
                description="Manual corrections and notes. Existing manual values are preserved when providers refresh."
              />
              <details className="group p-4">
                <summary className="cursor-pointer select-none text-xs text-muted-foreground hover:text-foreground">
                  Show edit form
                </summary>
                <form action={updateProjectAction} className="mt-4 space-y-3">
                  <input type="hidden" name="projectId" value={project.id} />
                  <div className="grid gap-3 md:grid-cols-3">
                    <div>
                      <label className={labelClass}>Category</label>
                      <input
                        name="category"
                        list="category-list"
                        defaultValue={project.category ?? ""}
                        className={`${inputClass} mt-1`}
                        placeholder="DeFi, AI, RWA…"
                      />
                      <datalist id="category-list">
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className={labelClass}>Token status</label>
                      <select name="tokenStatus" defaultValue={project.tokenStatus} className={`${selectClass} mt-1`}>
                        <option value="UNKNOWN">Unknown</option>
                        <option value="TOKEN">Live token</option>
                        <option value="UPCOMING">Upcoming token</option>
                        <option value="NO_TOKEN">No token</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>TGE status</label>
                      <select name="tgeStatus" defaultValue={project.tgeStatus} className={`${selectClass} mt-1`}>
                        <option value="UNKNOWN">Unknown</option>
                        <option value="ANNOUNCED">Announced</option>
                        <option value="UPCOMING">Upcoming TGE</option>
                        <option value="COMPLETED">Completed</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className={labelClass}>Description</label>
                    <textarea
                      name="description"
                      rows={3}
                      defaultValue={project.description ?? ""}
                      className={`${textareaClass} mt-1`}
                      placeholder="What the project does, token utility, problem solved…"
                    />
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <div>
                      <label className={labelClass}>Website</label>
                      <input name="website" defaultValue={project.website ?? ""} className={`${inputClass} mt-1`} placeholder="https://…" />
                    </div>
                    <div>
                      <label className={labelClass}>X account</label>
                      <input name="xAccount" defaultValue={project.xAccount ?? ""} className={`${inputClass} mt-1`} placeholder="handle (without @)" />
                    </div>
                    <div>
                      <label className={labelClass}>Telegram</label>
                      <input name="telegram" defaultValue={project.telegram ?? ""} className={`${inputClass} mt-1`} placeholder="@channel or https://t.me/…" />
                    </div>
                    <div>
                      <label className={labelClass}>Discord</label>
                      <input name="discord" defaultValue={project.discord ?? ""} className={`${inputClass} mt-1`} placeholder="https://discord.gg/…" />
                    </div>
                    <div>
                      <label className={labelClass}>GitHub URL</label>
                      <input name="githubUrl" defaultValue={project.githubUrl ?? ""} className={`${inputClass} mt-1`} placeholder="https://github.com/…" />
                    </div>
                    <div>
                      <label className={labelClass}>Docs URL</label>
                      <input name="docsUrl" defaultValue={project.docsUrl ?? ""} className={`${inputClass} mt-1`} placeholder="https://docs.…" />
                    </div>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className={labelClass}>Tags (comma separated)</label>
                      <input name="tags" defaultValue={project.tags.join(", ")} className={`${inputClass} mt-1`} placeholder="must-contact, tier-2" />
                    </div>
                    <div>
                      <label className={labelClass}>Notes</label>
                      <textarea name="notes" rows={2} defaultValue={project.notes ?? ""} className={`${textareaClass} mt-1`} placeholder="Research notes, context, reminders…" />
                    </div>
                  </div>
                  <button type="submit" className={buttonClass({ size: "sm" })}>
                    Save project data
                  </button>
                </form>
              </details>
            </Card>

            <Card>
              <CardHeader
                title="Data Sources & Verification"
                description="Every important field records its source and last verified date."
              />
              {project.dataSources.length === 0 ? (
                <EmptyState title="No source records yet" description="Run a discovery/refresh scan or add data manually." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                      <tr>
                        <th className="px-4 py-2 font-medium">Field</th>
                        <th className="px-4 py-2 font-medium">Value</th>
                        <th className="px-4 py-2 font-medium">Source</th>
                        <th className="px-4 py-2 font-medium">Last verified</th>
                      </tr>
                    </thead>
                    <tbody>
                      {project.dataSources.slice(0, 40).map((d) => (
                        <tr key={d.id} className="border-b border-border/40 align-top">
                          <td className="px-4 py-2 font-mono text-[11px] text-muted-foreground">{d.field}</td>
                          <td className="max-w-[280px] break-words px-4 py-2">{d.value ?? "—"}</td>
                          <td className="px-4 py-2">
                            {d.sourceUrl ? (
                              <a href={d.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                {d.sourceName}
                              </a>
                            ) : (
                              d.sourceName
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">{formatDateTime(d.verifiedAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader title="Lead Score Breakdown" description="Transparent 0–100 score using current weights." />
              <div className="space-y-3 p-4">
                <div className="flex items-end justify-between">
                  <div>
                    <div className="text-3xl font-semibold tabular-nums">{project.leadScore}<span className="text-sm text-muted-foreground">/100</span></div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{computed.gradeLabel} · weights sum {breakdown.reduce((a, b) => a + b.max, 0)}</div>
                  </div>
                  <Badge tone={classificationTone(project.classification)}>
                    {CLASSIFICATION_LABELS[project.classification] ?? project.classification}
                  </Badge>
                </div>
                <div className="space-y-3">
                  {breakdown.map((item) => {
                    const pct = item.max > 0 ? Math.max(0, Math.min(1, item.earned / item.max)) : 0;
                    return (
                      <div key={item.key}>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-foreground">{item.label}</span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">
                            {item.earned.toFixed(1)} / {item.max}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.round(pct * 100)}%` }}
                          />
                        </div>
                        {item.reasons.length > 0 ? (
                          <ul className="mt-1 list-inside list-disc text-[11px] leading-snug text-muted-foreground">
                            {item.reasons.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className="rounded-md border border-border/70 bg-background/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                  {project.classificationReason ?? computed.classificationReason}
                </div>
                {computed.mandatoryFailures.length > 0 ? (
                  <div className="rounded-md border border-warning/30 bg-warning/8 p-2.5 text-[11px] leading-relaxed text-warning">
                    <div className="font-medium">Mandatory qualification gate failed</div>
                    <ul className="mt-1 list-inside list-disc">
                      {computed.mandatoryFailures.map((failure) => (
                        <li key={failure}>{failure}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <Link href="/settings#scoring" className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                  Adjust scoring weights
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Hotcoin Listing Verification"
                description="Checked against official announcements, current spot markets, full contract addresses and supported networks."
              />
              <div className="space-y-1 p-4 text-xs">
                <InfoRow label="Verification result">
                  <Badge tone={hotcoinTone(hotcoin)}>{hotcoinLabel(hotcoin)}</Badge>
                </InfoRow>
                <InfoRow label="Current trading status">
                  <Badge tone={hotcoinTradingTone(project.hotcoinTradingStatus)}>
                    {hotcoinTradingLabel(project.hotcoinTradingStatus)}
                  </Badge>
                </InfoRow>
                <InfoRow label="Listing announcement">
                  {project.hotcoinAnnouncementUrl ? (
                    <a
                      href={project.hotcoinAnnouncementUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all text-primary hover:underline"
                    >
                      {project.hotcoinAnnouncementUrl}
                    </a>
                  ) : (
                    <span className="text-muted-foreground">No official announcement found</span>
                  )}
                </InfoRow>
                <InfoRow label="Listing announcement date">
                  {project.hotcoinAnnouncementDate ? formatDate(project.hotcoinAnnouncementDate) : "—"}
                </InfoRow>
                <InfoRow label="Token contract matched">
                  {project.hotcoinContractMatched ? (
                    <span className="break-all font-mono">{project.hotcoinContractMatched}</span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </InfoRow>
                <InfoRow label="Network matched">
                  {project.hotcoinNetworkMatched ? chainLabel(project.hotcoinNetworkMatched) : <span className="text-muted-foreground">—</span>}
                </InfoRow>
                {project.hotcoinDelistingUrl ? (
                  <InfoRow label="Delisting announcement">
                    <a
                      href={project.hotcoinDelistingUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all text-primary hover:underline"
                    >
                      {project.hotcoinDelistingUrl}
                    </a>
                  </InfoRow>
                ) : null}
                {project.hotcoinDelistingDate ? (
                  <InfoRow label="Delisting announcement date">{formatDate(project.hotcoinDelistingDate)}</InfoRow>
                ) : null}
                {project.hotcoinSymbolUsed ? (
                  <InfoRow label="Matched pair / symbol">
                    <span className="font-mono">{project.hotcoinSymbolUsed}</span>
                  </InfoRow>
                ) : null}
                <InfoRow label="Last verification timestamp">
                  {project.hotcoinVerifiedAt ? formatDateTime(project.hotcoinVerifiedAt) : "Not yet verified"}
                </InfoRow>
                <div className="mt-2 rounded-md border border-border/70 bg-background/40 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                  {project.hotcoinEvidence ?? "Hotcoin status has not been verified yet. Run Refresh Lead Data."}
                </div>
                <p className="pt-1 text-[11px] text-muted-foreground">
                  Currently listed projects are automatically disqualified from fresh listing prospecting. Previously
                  listed and delisted projects are routed to the separate relisting opportunities category.
                </p>
              </div>
            </Card>

            <Card>
              <CardHeader title="At a Glance" description="Key qualification and contact signals." />
              <div className="space-y-0 p-4">
                <InfoRow label="CEX listing count">
                  {cexVerified ? project.cexCount : <span className="text-muted-foreground">Unverified</span>}
                </InfoRow>
                <InfoRow label="DEX listing count">{project.dexCount}</InfoRow>
                <InfoRow label="Market cap">{formatUsd(project.marketCap)}</InfoRow>
                <InfoRow label="24h volume">{formatUsd(project.volume24h)}</InfoRow>
                <InfoRow label="Liquidity">{formatUsd(project.liquidity)}</InfoRow>
                <InfoRow label="Contact accessibility">
                  {ACCESS_LABELS[project.contactAccessibility] ?? project.contactAccessibility}
                </InfoRow>
                <InfoRow label="Best contact">{project.bestContactChannel ?? "—"}</InfoRow>
                <InfoRow label="Decision-maker">{project.hasDecisionMaker ? "Identified" : "Not yet"}</InfoRow>
                <InfoRow label="Verified open DMs">{project.dmOpenCount}</InfoRow>
                <InfoRow label="Contacts on file">{project.contacts.length}</InfoRow>
                <InfoRow label="Risk flags">{project.riskFlags.length}</InfoRow>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "market" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            {[
              { label: "Price", value: formatUsd(project.price, { decimals: 6 }), hint: formatPercent(project.priceChange24h) },
              { label: "Market cap", value: formatUsd(project.marketCap) },
              { label: "FDV", value: formatUsd(project.fdv) },
              { label: "24h volume", value: formatUsd(project.volume24h) },
              { label: "DEX liquidity", value: formatUsd(project.liquidity) },
              { label: "TVL (DefiLlama)", value: formatUsd(project.tvl) },
              { label: "CEX listings", value: cexVerified ? String(project.cexCount) : "Unverified", hint: cexVerified ? "CoinGecko tickers" : "Run CoinGecko enrichment" },
              { label: "DEX listings", value: String(project.dexCount) },
              { label: "Launch date", value: project.launchDate ? formatDate(project.launchDate) : "Unknown" },
              { label: "Token status", value: project.tokenStatus },
              { label: "TGE status", value: project.tgeStatus },
              { label: "Last verified", value: timeAgo(project.lastVerifiedAt ?? project.updatedAt) },
            ].map((m) => (
              <Card key={m.label} className="p-3">
                <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{m.label}</div>
                <div className="mt-1 truncate text-lg font-semibold tabular-nums">{m.value}</div>
                {m.hint ? <div className="text-[10px] text-muted-foreground">{m.hint}</div> : null}
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader
              title="Market History"
              description="Snapshots captured during discovery and refresh scans (at most one every 6 hours per project)."
            />
            <div className="p-4">
              <MarketHistoryChart points={metricsPoints} />
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Trading Pairs"
              description="DEX pairs reported by DexScreener / GeckoTerminal. CEX markets are on the Exchange Listings tab."
            />
            {tradingPairs.length === 0 ? (
              <EmptyState title="No pair data recorded" description="Run Refresh Lead Data to fetch pair metrics from DexScreener." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Pair</th>
                      <th className="px-4 py-2 font-medium">DEX</th>
                      <th className="px-4 py-2 font-medium">Price</th>
                      <th className="px-4 py-2 font-medium">Liquidity</th>
                      <th className="px-4 py-2 font-medium">24h volume</th>
                      <th className="px-4 py-2 font-medium">Pool created</th>
                      <th className="px-4 py-2 font-medium">Link</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tradingPairs.map((p, i) => (
                      <tr key={`${String(p.pairAddress)}-${i}`} className="border-b border-border/40">
                        <td className="px-4 py-2 font-medium">{String(p.pair ?? "—")}</td>
                        <td className="px-4 py-2 text-muted-foreground">{String(p.dexId ?? "—")}</td>
                        <td className="px-4 py-2 tabular-nums">{formatUsd(typeof p.priceUsd === "number" ? p.priceUsd : null, { decimals: 6 })}</td>
                        <td className="px-4 py-2 tabular-nums">{formatUsd(typeof p.liquidityUsd === "number" ? p.liquidityUsd : null)}</td>
                        <td className="px-4 py-2 tabular-nums">{formatUsd(typeof p.volume24hUsd === "number" ? p.volume24hUsd : null)}</td>
                        <td className="px-4 py-2 text-muted-foreground">{p.createdAt ? formatDate(String(p.createdAt)) : "—"}</td>
                        <td className="px-4 py-2">
                          {typeof p.url === "string" ? (
                            <a href={p.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                              Open pair
                            </a>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "exchanges" ? (
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-3">
            <Card className="p-4">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">CEX listings</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{cexVerified ? project.cexCount : "—"}</div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {cexVerified
                  ? "Cross-referenced via CoinGecko ticker markets."
                  : "Not yet verified against an exchange listing source."}
              </div>
            </Card>
            <Card className="p-4">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">DEX listings</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{project.dexCount}</div>
              <div className="mt-1 text-[11px] text-muted-foreground">Unique DEX venues from pair data.</div>
            </Card>
            <Card className="p-4">
              <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Hotcoin status</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Badge tone={hotcoinTone(hotcoin)}>{hotcoinLabel(hotcoin)}</Badge>
                <Badge tone={hotcoinTradingTone(project.hotcoinTradingStatus)}>
                  {hotcoinTradingLabel(project.hotcoinTradingStatus)}
                </Badge>
                {project.hotcoinVerifiedAt ? (
                  <span className="text-[11px] text-muted-foreground">Verified {formatDateTime(project.hotcoinVerifiedAt)}</span>
                ) : null}
              </div>
              <div className="mt-1 space-y-1 text-[11px] leading-relaxed text-muted-foreground">
                {project.hotcoinAnnouncementUrl ? (
                  <div>
                    Listing announcement:{" "}
                    <a href={project.hotcoinAnnouncementUrl} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">
                      {project.hotcoinAnnouncementUrl}
                    </a>
                    {project.hotcoinAnnouncementDate ? ` (${formatDate(project.hotcoinAnnouncementDate)})` : ""}
                  </div>
                ) : null}
                {project.hotcoinContractMatched ? (
                  <div>
                    Contract matched: <span className="break-all font-mono text-foreground">{project.hotcoinContractMatched}</span>
                    {project.hotcoinNetworkMatched ? ` on ${chainLabel(project.hotcoinNetworkMatched)}` : ""}
                  </div>
                ) : null}
                <div>{project.hotcoinEvidence ?? "Not verified yet — run Refresh Lead Data."}</div>
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Known Exchange Listings"
              description="Projects with 1–5 CEX listings are prioritised, provided they are legitimate and reachable."
            />
            {project.listings.length === 0 ? (
              <EmptyState
                title="No exchange listings recorded"
                description="Run Refresh Lead Data or add a manually verified listing below."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Exchange</th>
                      <th className="px-4 py-2 font-medium">Type</th>
                      <th className="px-4 py-2 font-medium">Pair</th>
                      <th className="px-4 py-2 font-medium">24h volume</th>
                      <th className="px-4 py-2 font-medium">Source</th>
                      <th className="px-4 py-2 font-medium">Verified</th>
                      <th className="px-4 py-2 font-medium">Link</th>
                      <th className="px-4 py-2 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {project.listings.map((l) => (
                      <tr key={l.id} className="border-b border-border/40">
                        <td className="px-4 py-2 font-medium">
                          {l.exchange}
                          {l.isHotcoin ? (
                            <Badge tone="danger" className="ml-1.5">
                              Hotcoin
                            </Badge>
                          ) : null}
                        </td>
                        <td className="px-4 py-2">
                          <Badge tone={l.type === "CEX" ? "info" : "muted"}>{l.type}</Badge>
                        </td>
                        <td className="px-4 py-2 font-mono text-[11px]">{l.pair ?? "—"}</td>
                        <td className="px-4 py-2 tabular-nums">{formatUsd(l.volume24hUsd)}</td>
                        <td className="px-4 py-2 text-muted-foreground">{l.source}</td>
                        <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">{formatDate(l.verifiedAt)}</td>
                        <td className="px-4 py-2">
                          {l.url ? (
                            <a href={l.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                              Market
                            </a>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-2 text-right">
                          <form action={deleteExchangeListingAction} className="inline">
                            <input type="hidden" name="listingId" value={l.id} />
                            <input type="hidden" name="projectId" value={project.id} />
                            <button
                              type="submit"
                              title="Remove listing record"
                              className="rounded-md p-1 text-muted-foreground hover:bg-danger/10 hover:text-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Add Verified Listing Manually" description="Use for listing announcements or when an official source confirms a listing." />
            <form action={addExchangeListingAction} className="grid gap-3 p-4 md:grid-cols-5">
              <input type="hidden" name="projectId" value={project.id} />
              <div>
                <label className={labelClass}>Exchange</label>
                <input name="exchange" required placeholder="e.g. MEXC" className={`${inputClass} mt-1`} />
              </div>
              <div>
                <label className={labelClass}>Type</label>
                <select name="type" className={`${selectClass} mt-1`} defaultValue="CEX">
                  <option value="CEX">CEX</option>
                  <option value="DEX">DEX</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Pair</label>
                <input name="pair" placeholder="TOKEN/USDT" className={`${inputClass} mt-1`} />
              </div>
              <div>
                <label className={labelClass}>Market URL</label>
                <input name="url" placeholder="https://…" className={`${inputClass} mt-1`} />
              </div>
              <div>
                <label className={labelClass}>Source URL</label>
                <input name="sourceUrl" placeholder="Listing announcement" className={`${inputClass} mt-1`} />
              </div>
              <div>
                <label className={labelClass}>Hotcoin announcement URL</label>
                <input name="announcementUrl" placeholder="https://www.hotcoin.com/en_US/announcement/…" className={`${inputClass} mt-1`} />
              </div>
              <div>
                <label className={labelClass}>Hotcoin status</label>
                <select name="hotcoinStatus" className={`${selectClass} mt-1`} defaultValue="CURRENTLY_LISTED">
                  <option value="CURRENTLY_LISTED">Currently listed</option>
                  <option value="PREVIOUSLY_LISTED_DELISTED">Previously listed (delisted)</option>
                  <option value="NEVER_LISTED">Never listed</option>
                  <option value="UNVERIFIED">Unverified</option>
                </select>
              </div>
              <div className="md:col-span-5">
                <button type="submit" className={buttonClass({ size: "sm" })}>
                  <Plus className="h-3.5 w-3.5" />
                  Add listing
                </button>
              </div>
            </form>
          </Card>
        </div>
      ) : null}

      {tab === "contacts" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Official Channels & Contact Routes"
              description="Public project channels discovered from source profiles. They are not verified decision-maker DMs."
            />
            <div className="grid gap-3 p-4 md:grid-cols-2">
              <div className="space-y-2">
                <div className="text-[11px] uppercase tracking-wide text-muted-foreground">Project channels</div>
                <div className="space-y-1.5">
                  {project.xAccount ? (
                    <div className="flex items-center justify-between rounded-md border border-border/60 px-2.5 py-1.5 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <AtSign className="h-3.5 w-3.5 text-muted-foreground" />X: @{project.xAccount}
                      </span>
                      <a href={`https://x.com/${project.xAccount}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                        Open
                      </a>
                    </div>
                  ) : null}
                  {project.telegram ? (
                    <div className="flex items-center justify-between rounded-md border border-border/60 px-2.5 py-1.5 text-xs">
                      <span className="inline-flex items-center gap-1.5">
                        <Send className="h-3.5 w-3.5 text-muted-foreground" />Telegram: {project.telegram}
                      </span>
                      <a
                        href={
                          project.telegram.startsWith("http")
                            ? project.telegram
                            : project.telegram.startsWith("+")
                              ? `https://t.me/${project.telegram}`
                              : `https://t.me/${project.telegram.replace(/^@/, "")}`
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary hover:underline"
                      >
                        Open
                      </a>
                    </div>
                  ) : null}
                  {project.discord ? (
                    <div className="flex items-center justify-between rounded-md border border-border/60 px-2.5 py-1.5 text-xs">
                      <span className="truncate">Discord: {project.discord}</span>
                      <a
                        href={project.discord.startsWith("http") ? project.discord : `https://discord.gg/${project.discord}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary hover:underline"
                      >
                        Open
                      </a>
                    </div>
                  ) : null}
                  {!project.xAccount && !project.telegram && !project.discord ? (
                    <div className="text-xs text-muted-foreground">No official community channels recorded yet.</div>
                  ) : null}
                </div>
                <div className="pt-2 text-[11px] uppercase tracking-wide text-muted-foreground">Additional recorded channels</div>
                {project.channels.length === 0 ? (
                  <div className="text-xs text-muted-foreground">None added yet.</div>
                ) : (
                  <div className="space-y-1.5">
                    {project.channels.map((ch) => (
                      <div key={ch.id} className="flex items-start justify-between gap-2 rounded-md border border-border/60 px-2.5 py-1.5 text-xs">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone="muted">{ch.type}</Badge>
                            {ch.label ? <span className="text-muted-foreground">{ch.label}</span> : null}
                            {ch.accessClassification ? (
                              <Badge tone="info">{ACCESS_LABELS[ch.accessClassification] ?? ch.accessClassification}</Badge>
                            ) : null}
                            <Badge tone={ch.verificationStatus === "VERIFIED" ? "success" : "muted"}>
                              {ch.verificationStatus}
                            </Badge>
                          </div>
                          <a href={ch.url} target="_blank" rel="noreferrer" className="mt-0.5 block truncate text-primary hover:underline">
                            {ch.handle ? `${ch.handle} · ` : ""}
                            {ch.url}
                          </a>
                          {ch.sourceUrl ? (
                            <div className="text-[10px] text-muted-foreground">
                              Source:{" "}
                              <a href={ch.sourceUrl} target="_blank" rel="noreferrer" className="hover:underline">
                                {ch.sourceName ?? "link"}
                              </a>
                            </div>
                          ) : null}
                        </div>
                        <form action={deleteChannelAction}>
                          <input type="hidden" name="channelId" value={ch.id} />
                          <input type="hidden" name="projectId" value={project.id} />
                          <button type="submit" className="rounded p-1 text-muted-foreground hover:bg-danger/10 hover:text-danger">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </form>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <details className="rounded-lg border border-border/70 bg-background/30 p-3">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                  Add a channel / contact route
                </summary>
                <form action={addChannelAction} className="mt-3 space-y-3">
                  <input type="hidden" name="projectId" value={project.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={labelClass}>Type</label>
                      <select name="type" className={`${selectClass} mt-1`} defaultValue="Telegram">
                        {["X", "Telegram", "Telegram Group", "Discord", "Website", "Docs", "Contact Form", "Email", "Partnership Email", "Other"].map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Label</label>
                      <input name="label" placeholder="e.g. BD contact form" className={`${inputClass} mt-1`} />
                    </div>
                    <div>
                      <label className={labelClass}>Handle / username</label>
                      <input name="handle" placeholder="@handle" className={`${inputClass} mt-1`} />
                    </div>
                    <div>
                      <label className={labelClass}>URL</label>
                      <input name="url" placeholder="https://…" className={`${inputClass} mt-1`} />
                    </div>
                    <div>
                      <label className={labelClass}>Access classification</label>
                      <select name="accessClassification" className={`${selectClass} mt-1`} defaultValue="COMMUNITY_CONTACT">
                        {Object.entries(ACCESS_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Verification</label>
                      <select name="verificationStatus" className={`${selectClass} mt-1`} defaultValue="UNVERIFIED">
                        <option value="UNVERIFIED">Unverified</option>
                        <option value="VERIFIED">Verified</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Source URL</label>
                      <input name="sourceUrl" placeholder="Where this channel was found" className={`${inputClass} mt-1`} />
                    </div>
                  </div>
                  <button type="submit" className={buttonClass({ size: "sm" })}>
                    <Plus className="h-3.5 w-3.5" />
                    Add channel
                  </button>
                </form>
              </details>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Decision-Makers & Contacts"
              description="Never invent people or assume open DMs. Record only publicly verifiable contacts with their source."
              actions={
                <Badge tone="info">
                  {project.contacts.filter((c) => c.isDecisionMaker).length} decision-maker
                  {project.contacts.filter((c) => c.isDecisionMaker).length === 1 ? "" : "s"}
                </Badge>
              }
            />
            <div className="space-y-3 p-4">
              {project.contacts.length === 0 ? (
                <EmptyState
                  title="No contacts recorded"
                  description="Discovery APIs do not reliably expose founders or BD managers. Search public sources and add verified people below — the app never fabricates contacts."
                />
              ) : (
                project.contacts.map((c) => (
                  <details key={c.id} className="rounded-lg border border-border/70 bg-background/30">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">{c.name}</span>
                        {c.position ? <span className="text-xs text-muted-foreground">{c.position}</span> : null}
                        {c.isDecisionMaker ? <Badge tone="success">Decision-maker</Badge> : null}
                        <Badge tone={dmTone(c.dmStatus)}>{DM_LABELS[c.dmStatus] ?? c.dmStatus}</Badge>
                        <Badge tone={c.verificationStatus === "VERIFIED" ? "success" : "muted"}>{c.verificationStatus}</Badge>
                        {c.roleCategory ? <Badge tone="muted">{c.roleCategory}</Badge> : null}
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        {c.lastCheckedAt ? `Checked ${timeAgo(c.lastCheckedAt)}` : "Not checked yet"}
                      </span>
                    </summary>
                    <div className="border-t border-border/60 p-3">
                      <div className="grid gap-3 lg:grid-cols-2">
                        <div className="space-y-1.5 text-xs">
                          {c.xUsername ? (
                            <div className="flex items-center gap-1.5">
                              <AtSign className="h-3.5 w-3.5 text-muted-foreground" />
                              <a href={c.xProfileUrl ?? `https://x.com/${c.xUsername}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                @{c.xUsername}
                              </a>
                              <Badge tone={dmTone(c.dmStatus)}>{DM_LABELS[c.dmStatus] ?? c.dmStatus}</Badge>
                            </div>
                          ) : null}
                          {c.telegramUsername ? (
                            <div className="flex items-center gap-1.5">
                              <Send className="h-3.5 w-3.5 text-muted-foreground" />
                              <a href={c.telegramUrl ?? `https://t.me/${c.telegramUsername.replace(/^@/, "")}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                {c.telegramUsername}
                              </a>
                            </div>
                          ) : null}
                          {c.email ? (
                            <div className="flex items-center gap-1.5">
                              <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                              <a href={`mailto:${c.email}`} className="text-primary hover:underline">
                                {c.email}
                              </a>
                            </div>
                          ) : null}
                          {c.contactFormUrl ? (
                            <div className="flex items-center gap-1.5">
                              <Globe className="h-3.5 w-3.5 text-muted-foreground" />
                              <a href={c.contactFormUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                Contact form
                              </a>
                            </div>
                          ) : null}
                          {c.linkedinUrl ? (
                            <div className="flex items-center gap-1.5">
                              <Link2 className="h-3.5 w-3.5 text-muted-foreground" />
                              <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                LinkedIn profile
                              </a>
                            </div>
                          ) : null}
                          {c.discordHandle ? <div className="text-muted-foreground">Discord: {c.discordHandle}</div> : null}
                          {c.otherContact ? <div className="text-muted-foreground">Other: {c.otherContact}</div> : null}
                          {c.sourceUrl ? (
                            <div className="text-[11px] text-muted-foreground">
                              Source:{" "}
                              <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                {c.sourceName ?? "public source"}
                              </a>
                            </div>
                          ) : null}
                          {c.dmStatus !== "UNKNOWN" ? (
                            <div className="rounded-md border border-border/60 bg-background/50 p-2 text-[11px] text-muted-foreground">
                              DM verification: {c.dmVerificationMethod ?? "manual check"}
                              {c.dmEvidenceUrl ? (
                                <>
                                  {" · "}
                                  <a href={c.dmEvidenceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                    evidence
                                  </a>
                                </>
                              ) : null}
                              {c.dmVerifiedAt ? ` · ${formatDate(c.dmVerifiedAt)}` : ""}
                            </div>
                          ) : null}
                          {c.notes ? <div className="whitespace-pre-wrap text-[11px] text-muted-foreground">{c.notes}</div> : null}
                        </div>

                        <div className="space-y-2">
                          <form action={updateContactAction} className="space-y-2.5 rounded-md border border-border/60 p-3">
                            <input type="hidden" name="contactId" value={c.id} />
                            <input type="hidden" name="projectId" value={project.id} />
                            <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                              Verify / update contact
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2">
                              <div>
                                <label className={labelClass}>DM accessibility</label>
                                <select name="dmStatus" defaultValue={c.dmStatus} className={`${selectClass} mt-1 h-8 text-xs`}>
                                  <option value="UNKNOWN">Unknown (not verified)</option>
                                  <option value="OPEN">Open DM (verified)</option>
                                  <option value="CONDITIONAL">Conditional DM</option>
                                  <option value="CLOSED">Closed DM</option>
                                </select>
                              </div>
                              <div>
                                <label className={labelClass}>Verification</label>
                                <select name="verificationStatus" defaultValue={c.verificationStatus} className={`${selectClass} mt-1 h-8 text-xs`}>
                                  <option value="UNVERIFIED">Unverified</option>
                                  <option value="VERIFIED">Verified</option>
                                  <option value="OUTDATED">Outdated</option>
                                </select>
                              </div>
                              <div className="sm:col-span-2">
                                <label className={labelClass}>DM evidence URL</label>
                                <input name="dmEvidenceUrl" defaultValue={c.dmEvidenceUrl ?? ""} placeholder="Screenshot / profile URL showing DM status" className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div className="sm:col-span-2">
                                <label className={labelClass}>Verification method</label>
                                <input name="dmVerificationMethod" defaultValue={c.dmVerificationMethod ?? ""} placeholder="e.g. Manual check while logged in" className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div className="sm:col-span-2">
                                <label className={labelClass}>X username</label>
                                <input name="xUsername" defaultValue={c.xUsername ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <label className="inline-flex items-center gap-2 text-[11px] text-muted-foreground sm:col-span-2">
                                <input type="checkbox" name="isDecisionMaker" defaultChecked={c.isDecisionMaker} className="h-3.5 w-3.5 accent-primary" />
                                Is a listing decision-maker (founder / CEO / BD / listing manager)
                              </label>
                              <div className="sm:col-span-2">
                                <label className={labelClass}>Name</label>
                                <input name="name" defaultValue={c.name} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>Position</label>
                                <input name="position" defaultValue={c.position ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>Role category</label>
                                <input name="roleCategory" defaultValue={c.roleCategory ?? ""} placeholder="Founder, BD, Marketing…" className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>Telegram</label>
                                <input name="telegramUsername" defaultValue={c.telegramUsername ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>Email</label>
                                <input name="email" defaultValue={c.email ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>Contact form URL</label>
                                <input name="contactFormUrl" defaultValue={c.contactFormUrl ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>LinkedIn URL</label>
                                <input name="linkedinUrl" defaultValue={c.linkedinUrl ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>Discord handle</label>
                                <input name="discordHandle" defaultValue={c.discordHandle ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div>
                                <label className={labelClass}>Other contact</label>
                                <input name="otherContact" defaultValue={c.otherContact ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div className="sm:col-span-2">
                                <label className={labelClass}>Source URL</label>
                                <input name="sourceUrl" defaultValue={c.sourceUrl ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                              </div>
                              <div className="sm:col-span-2">
                                <label className={labelClass}>Notes</label>
                                <textarea name="notes" rows={2} defaultValue={c.notes ?? ""} className={`${textareaClass} mt-1 text-xs`} />
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <button type="submit" className={buttonClass({ size: "sm" })}>
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Save contact
                              </button>
                            </div>
                          </form>
                          <form action={deleteContactAction}>
                            <input type="hidden" name="contactId" value={c.id} />
                            <input type="hidden" name="projectId" value={project.id} />
                            <button type="submit" className={buttonClass({ variant: "ghost", size: "sm", className: "text-danger" })}>
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete contact
                            </button>
                          </form>
                        </div>
                      </div>
                    </div>
                  </details>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Add Contact" description="Only add people you have verified publicly. Link the source." />
            <details className="p-4">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                Show add-contact form
              </summary>
              <form action={addContactAction} className="mt-4 space-y-3">
                <input type="hidden" name="projectId" value={project.id} />
                <div className="grid gap-3 md:grid-cols-3">
                  <div>
                    <label className={labelClass}>Name *</label>
                    <input name="name" required className={`${inputClass} mt-1`} placeholder="Full name" />
                  </div>
                  <div>
                    <label className={labelClass}>Position</label>
                    <input name="position" className={`${inputClass} mt-1`} placeholder="CEO, Head of BD…" />
                  </div>
                  <div>
                    <label className={labelClass}>Role category</label>
                    <input name="roleCategory" className={`${inputClass} mt-1`} placeholder="Founder / BD / Listing" />
                  </div>
                  <div>
                    <label className={labelClass}>X username</label>
                    <input name="xUsername" className={`${inputClass} mt-1`} placeholder="@handle" />
                  </div>
                  <div>
                    <label className={labelClass}>Telegram username</label>
                    <input name="telegramUsername" className={`${inputClass} mt-1`} placeholder="@handle" />
                  </div>
                  <div>
                    <label className={labelClass}>Email</label>
                    <input name="email" type="email" className={`${inputClass} mt-1`} />
                  </div>
                  <div>
                    <label className={labelClass}>LinkedIn URL</label>
                    <input name="linkedinUrl" className={`${inputClass} mt-1`} />
                  </div>
                  <div>
                    <label className={labelClass}>Contact form URL</label>
                    <input name="contactFormUrl" className={`${inputClass} mt-1`} />
                  </div>
                  <div>
                    <label className={labelClass}>Discord handle</label>
                    <input name="discordHandle" className={`${inputClass} mt-1`} />
                  </div>
                  <div>
                    <label className={labelClass}>Other contact</label>
                    <input name="otherContact" className={`${inputClass} mt-1`} />
                  </div>
                  <div>
                    <label className={labelClass}>Source URL *</label>
                    <input name="sourceUrl" className={`${inputClass} mt-1`} placeholder="Where this person is publicly listed" />
                  </div>
                  <div>
                    <label className={labelClass}>Source name</label>
                    <input name="sourceName" className={`${inputClass} mt-1`} placeholder="Official website / docs" />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" name="isDecisionMaker" className="h-3.5 w-3.5 accent-primary" />
                  This person can influence exchange listing decisions
                </label>
                <div>
                  <label className={labelClass}>Notes</label>
                  <textarea name="notes" rows={2} className={`${textareaClass} mt-1`} />
                </div>
                <button type="submit" className={buttonClass({ size: "sm" })}>
                  <Plus className="h-3.5 w-3.5" />
                  Add contact
                </button>
              </form>
            </details>
          </Card>
        </div>
      ) : null}

      {tab === "ai" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  AI Project Research Analyst
                </span>
              }
              description={`OpenRouter model: ${aiConfig.model}. AI output is never treated as verified fact — it is labelled separately from source data.`}
              actions={
                <AiAnalyzeButton projectId={project.id} configured={aiConfigured} hasAnalysis={Boolean(project.aiAnalysis)} />
              }
            />
            <div className="p-4">
              {!project.aiAnalysis ? (
                <EmptyState
                  title="No AI research report yet"
                  description={
                    aiConfigured
                      ? "Run the analyst to generate a structured report covering the project, token utility, activity, exchange situation, listing opportunity, decision-makers, objections and evidence gaps. Only dossier data is sent."
                      : "Configure an OpenRouter API key in Settings → Integrations to generate AI research. All verified data is still available without it."
                  }
                />
              ) : (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                    <Badge tone="purple">AI-generated analysis</Badge>
                    <span>Last generated {project.aiAnalysisAt ? timeAgo(project.aiAnalysisAt) : "unknown"}</span>
                    {project.aiRecommendedChannel ? (
                      <span>Recommended channel: <span className="text-foreground">{project.aiRecommendedChannel}</span></span>
                    ) : null}
                    {typeof aiAnalysis.confidence === "string" ? (
                      <Badge tone={aiAnalysis.confidence === "HIGH" ? "success" : aiAnalysis.confidence === "MEDIUM" ? "warning" : "muted"}>
                        Confidence: {aiAnalysis.confidence}
                      </Badge>
                    ) : null}
                  </div>
                  {typeof aiAnalysis.raw === "string" ? (
                    <div className="rounded-md border border-warning/30 bg-warning/8 p-3 text-xs whitespace-pre-wrap">
                      <div className="mb-1 font-medium text-warning">Unstructured AI response</div>
                      {aiAnalysis.raw}
                    </div>
                  ) : null}
                  <div className="grid gap-5 lg:grid-cols-2">
                    <Section title="What the project does">
                      <p>{text(aiAnalysis.whatItDoes, "The dossier did not contain enough information to answer this.")}</p>
                    </Section>
                    <Section title="Problem it solves">
                      <p>{text(aiAnalysis.problemSolved)}</p>
                    </Section>
                    <Section title="Token utility">
                      <p>{text(aiAnalysis.tokenUtility)}</p>
                    </Section>
                    <Section title="Project maturity">
                      <p>{text(aiAnalysis.maturity)}</p>
                    </Section>
                    <Section title="Community activity">
                      <p>{text(aiAnalysis.communityActivity)}</p>
                    </Section>
                    <Section title="Development activity">
                      <p>{text(aiAnalysis.developmentActivity)}</p>
                    </Section>
                    <Section title="Exchange listing situation">
                      <p>{text(aiAnalysis.exchangeSituation)}</p>
                    </Section>
                    <Section title="CEX expansion signals">
                      <p>{text(aiAnalysis.cexExpansionSignals)}</p>
                    </Section>
                    <Section title="Listing opportunity signals">
                      <TextList items={textList(aiAnalysis.listingOpportunitySignals)} />
                    </Section>
                    <Section title="Decision-makers">
                      <p>{text(aiAnalysis.decisionMakers)}</p>
                    </Section>
                    <Section title="Recommended contact channel">
                      <p>{text(aiAnalysis.recommendedContactChannel, project.aiRecommendedChannel ?? "Not specified")}</p>
                    </Section>
                    <Section title="Why Hotcoin could be relevant">
                      <p>{text(aiAnalysis.whyHotcoinRelevant)}</p>
                    </Section>
                    <Section title="Potential objections">
                      <TextList items={textList(aiAnalysis.potentialObjections)} />
                    </Section>
                    <Section title="Should we approach now?">
                      <p>{text(aiAnalysis.shouldApproachNow)}</p>
                    </Section>
                    <Section title="Recommended outreach strategy">
                      <p>{text(aiAnalysis.recommendedStrategy, project.aiOutreachStrategy ?? "Not specified")}</p>
                    </Section>
                  </div>
                  <div className="grid gap-4 rounded-lg border border-border/70 bg-background/30 p-4 md:grid-cols-3">
                    <Section title="Verified facts (from dossier)">
                      <TextList items={textList(aiAnalysis.verifiedFacts)} empty="No verified facts listed" />
                    </Section>
                    <Section title="Reasonable inferences">
                      <TextList items={textList(aiAnalysis.inferences)} empty="No inferences listed" />
                    </Section>
                    <Section title="Unknowns / research gaps">
                      <TextList items={textList(aiAnalysis.unknowns)} empty="No open questions listed" />
                    </Section>
                  </div>
                </div>
              )}
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "activity" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Opportunity Alerts & Activity"
              description="Monitoring signals explain why a development could create a listing conversation — not a guarantee of intent."
            />
            <div className="space-y-2 p-4">
              {project.alerts.length === 0 ? (
                <EmptyState title="No activity alerts yet" description="Run Discover or Refresh to detect launches, trending activity, new exchange listings and volume spikes." />
              ) : (
                project.alerts.map((a) => (
                  <div key={a.id} className="rounded-lg border border-border/70 bg-background/30 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={a.importance === "HIGH" ? "danger" : a.importance === "MEDIUM" ? "warning" : "muted"}>
                          {a.importance}
                        </Badge>
                        <Badge tone="info">{a.type.replace(/_/g, " ")}</Badge>
                        <span className="text-sm font-medium">{a.title}</span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                        <span>{timeAgo(a.publishedAt ?? a.createdAt)}</span>
                        {a.type === "MANUAL_NOTE" ? (
                          <form action={deleteAlertAction}>
                            <input type="hidden" name="alertId" value={a.id} />
                            <input type="hidden" name="projectId" value={project.id} />
                            <button type="submit" className="rounded p-1 hover:bg-danger/10 hover:text-danger">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </form>
                        ) : null}
                      </div>
                    </div>
                    {a.description ? <p className="mt-1.5 text-xs text-muted-foreground">{a.description}</p> : null}
                    <p className="mt-1.5 text-xs">
                      <span className="font-medium text-primary/90">Why this may be a listing opportunity: </span>
                      {a.whyOpportunity}
                    </p>
                    {a.sourceUrl ? (
                      <a href={a.sourceUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-primary hover:underline">
                        <ExternalLink className="h-3 w-3" />
                        View source
                      </a>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Log a Manual Opportunity or Milestone" description="For announcements you verified manually (funding, TGE, partnerships, listing hints)." />
            <form action={addAlertAction} className="grid gap-3 p-4 md:grid-cols-4">
              <input type="hidden" name="projectId" value={project.id} />
              <div className="md:col-span-2">
                <label className={labelClass}>Title *</label>
                <input name="title" required placeholder="e.g. Announced $10M Series A" className={`${inputClass} mt-1`} />
              </div>
              <div>
                <label className={labelClass}>Importance</label>
                <select name="importance" defaultValue="MEDIUM" className={`${selectClass} mt-1`}>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Source URL</label>
                <input name="sourceUrl" placeholder="https://…" className={`${inputClass} mt-1`} />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Description</label>
                <textarea name="description" rows={2} className={`${textareaClass} mt-1`} placeholder="What happened, with facts and date…" />
              </div>
              <div className="md:col-span-2">
                <label className={labelClass}>Why it may create a listing opportunity</label>
                <textarea name="whyOpportunity" rows={2} className={`${textareaClass} mt-1`} placeholder="e.g. Fresh funding often precedes exchange listing budgets…" />
              </div>
              <div className="md:col-span-4">
                <button type="submit" className={buttonClass({ size: "sm" })}>
                  <Plus className="h-3.5 w-3.5" />
                  Add activity note
                </button>
              </div>
            </form>
          </Card>

          <Card>
            <CardHeader title="Data Provenance" description="Funding, project data and listing claims are traceable to their sources." />
            <div className="grid gap-2 p-4 text-xs sm:grid-cols-2">
              <InfoRow label="Funding total">{formatUsd(project.fundingTotal)}</InfoRow>
              <InfoRow label="Last funding">{project.lastFundingAt ? formatDate(project.lastFundingAt) : "—"}</InfoRow>
              <InfoRow label="Funding status">{project.fundingStatus}</InfoRow>
              <InfoRow label="TVL">{formatUsd(project.tvl)}</InfoRow>
              <InfoRow label="Activity status">{project.activityStatus} ({project.activityScore}/100)</InfoRow>
              <InfoRow label="Last verified">{project.lastVerifiedAt ? formatDateTime(project.lastVerifiedAt) : "—"}</InfoRow>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === "outreach" ? (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="Pipeline & Deal Management"
                description="Manual CRM fields for this prospect. Pipeline changes are stored with timestamps."
              />
              <form action={updatePipelineAction} className="space-y-3 p-4">
                <input type="hidden" name="projectId" value={project.id} />
                <div className="grid gap-3 md:grid-cols-3">
                  <div>
                    <label className={labelClass}>Pipeline status</label>
                    <select name="pipelineStatus" defaultValue={project.pipelineStatus} className={`${selectClass} mt-1`}>
                      {PIPELINE_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {PIPELINE_LABELS[s] ?? s}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Contact person</label>
                    <input name="contactPerson" defaultValue={project.contactPerson ?? ""} className={`${inputClass} mt-1`} placeholder="Person being approached" />
                  </div>
                  <div>
                    <label className={labelClass}>Contact channel</label>
                    <input name="contactChannel" defaultValue={project.contactChannel ?? ""} className={`${inputClass} mt-1`} placeholder="X DM, email, Telegram…" />
                  </div>
                  <div>
                    <label className={labelClass}>Follow-up date</label>
                    <input
                      name="followUpAt"
                      type="date"
                      defaultValue={project.followUpAt ? project.followUpAt.toISOString().slice(0, 10) : ""}
                      className={`${inputClass} mt-1`}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>Deal status</label>
                    <select name="dealStatus" defaultValue={project.dealStatus ?? ""} className={`${selectClass} mt-1`}>
                      <option value="">Not set</option>
                      <option value="IN_DISCUSSION">In discussion</option>
                      <option value="PROPOSAL_SENT">Proposal sent</option>
                      <option value="NEGOTIATING">Negotiating</option>
                      <option value="WON">Won</option>
                      <option value="LOST">Lost</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Expected listing package</label>
                    <input name="expectedListingPackage" defaultValue={project.expectedListingPackage ?? ""} className={`${inputClass} mt-1`} placeholder="e.g. Standard spot listing" />
                  </div>
                  <div>
                    <label className={labelClass}>Estimated listing fee (USD)</label>
                    <input
                      name="estimatedListingFee"
                      type="number"
                      step="any"
                      min={0}
                      defaultValue={project.estimatedListingFee ?? ""}
                      className={`${inputClass} mt-1`}
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className={labelClass}>Final outcome</label>
                    <input name="finalOutcome" defaultValue={project.finalOutcome ?? ""} className={`${inputClass} mt-1`} placeholder="Closed-won, passed, no reply…" />
                  </div>
                </div>
                <div className="grid gap-x-6 gap-y-0 rounded-md border border-border/60 bg-background/30 p-3 sm:grid-cols-2 md:grid-cols-4">
                  <InfoRow label="Discovered">{project.discoveredAt ? formatDate(project.discoveredAt) : "—"}</InfoRow>
                  <InfoRow label="Qualified">{project.qualifiedAt ? formatDate(project.qualifiedAt) : "—"}</InfoRow>
                  <InfoRow label="First contacted">{project.firstContactedAt ? formatDate(project.firstContactedAt) : "—"}</InfoRow>
                  <InfoRow label="Last contact">{project.lastContactAt ? formatDate(project.lastContactAt) : "—"}</InfoRow>
                </div>
                <button type="submit" className={buttonClass({ size: "sm" })}>
                  Save CRM fields
                </button>
              </form>
            </Card>

            <Card>
              <CardHeader title="Outreach Assistant" description="AI drafts are saved as DRAFT only — never sent automatically." />
              <div className="p-4">
                <GenerateDraftForm
                  projectId={project.id}
                  configured={aiConfigured}
                  contacts={project.contacts.map((c) => ({
                    id: c.id,
                    name: c.name,
                    position: c.position,
                    xUsername: c.xUsername,
                    email: c.email,
                  }))}
                />
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Outreach History" description="Drafts, sent messages, replies and conversation notes." />
            <div className="space-y-3 p-4">
              {project.outreach.length === 0 ? (
                <EmptyState title="No outreach recorded yet" description="Generate an AI draft or log a manual message below." />
              ) : (
                project.outreach.map((o) => (
                  <div key={o.id} className="rounded-lg border border-border/70 bg-background/30 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={o.status === "DRAFT" ? "muted" : o.status === "SENT" ? "info" : o.status === "REPLIED" ? "success" : o.status === "NO_RESPONSE" ? "warning" : "default"}>
                          {o.status}
                        </Badge>
                        <Badge tone="muted">{o.channel}</Badge>
                        {o.aiGenerated ? <Badge tone="purple">AI draft</Badge> : <Badge tone="muted">Manual</Badge>}
                        {o.contact ? (
                          <span className="text-xs text-muted-foreground">
                            to {o.contact.name}
                            {o.contact.xUsername ? ` (@${o.contact.xUsername})` : ""}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">project official channel</span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        {formatDateTime(o.sentAt ?? o.createdAt)}
                        {o.model ? ` · ${o.model}` : ""}
                      </span>
                    </div>
                    {o.subject ? <div className="mt-2 text-xs font-medium">Subject: {o.subject}</div> : null}
                    <div className="mt-2">
                      <CopyTextArea message={o.message} />
                    </div>
                    {o.notes ? <div className="mt-2 text-[11px] text-muted-foreground">Notes: {o.notes}</div> : null}
                    <div className="mt-2 flex flex-wrap items-end gap-2">
                      <form action={updateOutreachStatusAction} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="outreachId" value={o.id} />
                        <input type="hidden" name="projectId" value={project.id} />
                        <div>
                          <label className={labelClass}>Status</label>
                          <select name="status" defaultValue={o.status} className={`${selectClass} mt-1 h-8 w-32 text-xs`}>
                            <option value="DRAFT">DRAFT</option>
                            <option value="SENT">SENT</option>
                            <option value="REPLIED">REPLIED</option>
                            <option value="NO_RESPONSE">NO RESPONSE</option>
                            <option value="CLOSED">CLOSED</option>
                          </select>
                        </div>
                        <div>
                          <label className={labelClass}>Notes</label>
                          <input name="notes" defaultValue={o.notes ?? ""} placeholder="Conversation notes" className={`${inputClass} mt-1 h-8 w-56 text-xs`} />
                        </div>
                        <button type="submit" className={buttonClass({ variant: "outline", size: "sm" })}>
                          Update
                        </button>
                      </form>
                      <form action={deleteOutreachAction}>
                        <input type="hidden" name="outreachId" value={o.id} />
                        <input type="hidden" name="projectId" value={project.id} />
                        <button type="submit" className="rounded-md p-1.5 text-muted-foreground hover:bg-danger/10 hover:text-danger" title="Delete outreach record">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    </div>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Log Manual Outreach" description="Record a message you sent or plan to send. Marking it SENT advances the pipeline and timestamps contact." />
            <details className="p-4">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
                Show manual outreach form
              </summary>
              <form action={createOutreachAction} className="mt-4 space-y-3">
                <input type="hidden" name="projectId" value={project.id} />
                <div className="grid gap-3 md:grid-cols-4">
                  <div>
                    <label className={labelClass}>Channel</label>
                    <select name="channel" className={`${selectClass} mt-1`} defaultValue="X_DM">
                      <option value="X_DM">X DM</option>
                      <option value="EMAIL">Email</option>
                      <option value="TELEGRAM">Telegram</option>
                      <option value="LINKEDIN">LinkedIn</option>
                      <option value="CONTACT_FORM">Contact form</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Contact (optional)</label>
                    <select name="contactId" className={`${selectClass} mt-1`} defaultValue="">
                      <option value="">Project official channel</option>
                      {project.contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Status</label>
                    <select name="status" className={`${selectClass} mt-1`} defaultValue="DRAFT">
                      <option value="DRAFT">Draft</option>
                      <option value="SENT">Sent</option>
                      <option value="REPLIED">Replied</option>
                      <option value="NO_RESPONSE">No response</option>
                      <option value="CLOSED">Closed</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Subject (email)</label>
                    <input name="subject" className={`${inputClass} mt-1`} placeholder="Optional" />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Message *</label>
                  <textarea name="message" rows={4} required className={`${textareaClass} mt-1`} placeholder="Write your message here…" />
                </div>
                <div>
                  <label className={labelClass}>Notes</label>
                  <input name="notes" className={`${inputClass} mt-1`} placeholder="Context, follow-up plan…" />
                </div>
                <button type="submit" className={buttonClass({ size: "sm" })}>
                  <Plus className="h-3.5 w-3.5" />
                  Save outreach
                </button>
              </form>
            </details>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

// Unused import guards for icons kept available for future tabs
void [TrendingUp, Users, RefreshCw, Sparkles, Trash2, ExternalLink, Link2, Layers, formatNumber, truncateAddress];
