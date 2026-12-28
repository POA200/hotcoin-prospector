import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  AtSign,
  BookOpen,
  Brain,
  BriefcaseBusiness,
  CheckCircle2,
  Code2,
  ExternalLink,
  Globe,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getHunterSettings } from "@/lib/hunter/settings";
import { getOpenRouterConfig } from "@/lib/ai";
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  buttonClass,
  classificationTone,
  dmTone,
  inputClass,
  labelClass,
  scoreTone,
  selectClass,
  textareaClass,
} from "@/components/ui";
import { TokenLogo } from "@/components/token-logo";
import { SubmitButton } from "@/components/forms/submit-button";
import { CopyButton } from "@/components/copy-button";
import { PitchGenerator } from "@/components/hunter/pitch-generator";
import {
  CONFIDENCE_LABELS,
  HUNTER_CHANNEL_LABELS,
  HUNTER_CLASSIFICATION_LABELS,
  HUNTER_PIPELINE_LABELS,
  HUNTER_PIPELINE_STAGES,
  HUNTER_SIGNAL_TYPES,
  NEED_STATUS_LABELS,
  SERVICE_CATALOG,
  VERIFICATION_LABELS,
  serviceLabel,
} from "@/lib/hunter/constants";
import {
  ACCESS_LABELS,
  DM_LABELS,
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
  addHunterContactAction,
  addManualHunterNeedAction,
  deleteHunterContactAction,
  deleteHunterOutreachAction,
  logHunterOutreachAction,
  markHunterOutreachSentAction,
  researchHunterProjectAction,
  saveHunterDealAction,
  updateHunterContactAction,
  updateHunterOutreachStatusAction,
  updateNeedStatusAction,
} from "../../actions";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "audit", label: "Website & Product Audit" },
  { id: "development", label: "Development Activity" },
  { id: "contacts", label: "Team & Contacts" },
  { id: "needs", label: "Service Needs" },
  { id: "ai", label: "AI Research" },
  { id: "signals", label: "Activity & News" },
  { id: "crm", label: "Outreach & CRM" },
] as const;

function hunterTone(classification: string | null | undefined): "success" | "info" | "warning" | "orange" | "danger" | "muted" {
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

function verificationTone(v: string): "success" | "info" | "warning" | "muted" | "orange" {
  if (v === "VERIFIED") return "success";
  if (v === "STRONG_INFERENCE") return "info";
  if (v === "WEAK_HYPOTHESIS") return "warning";
  return "muted";
}

function confidenceTone(c: string): "success" | "info" | "warning" | "muted" {
  if (c === "HIGH") return "success";
  if (c === "MEDIUM") return "info";
  return "warning";
}

function statusTone(status: string): "success" | "info" | "danger" | "warning" | "muted" {
  if (status === "CONFIRMED") return "success";
  if (status === "MODIFIED") return "info";
  if (status === "REJECTED") return "danger";
  return "warning";
}

function importanceTone(importance: string): "danger" | "warning" | "muted" | "success" {
  if (importance === "HIGH") return "danger";
  if (importance === "MEDIUM") return "warning";
  if (importance === "LOW") return "muted";
  return "success";
}

function dateInput(value: Date | null | undefined): string {
  if (!value) return "";
  return value.toISOString().slice(0, 10);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

interface BreakdownItem {
  key?: string;
  label?: string;
  earned?: number;
  max?: number;
  fraction?: number;
  reasons?: string[];
}

export default async function HunterDossierPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const tabRaw = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const tab = TABS.some((t) => t.id === tabRaw) ? (tabRaw as string) : "overview";

  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      hunterProfile: true,
      contacts: { orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }] },
      hunterNeeds: { orderBy: { createdAt: "desc" } },
      hunterAudits: { orderBy: { auditedAt: "desc" }, take: 3 },
      hunterGithub: { orderBy: { fetchedAt: "desc" }, take: 2 },
      hunterResearch: { orderBy: { createdAt: "desc" }, take: 1 },
      hunterDeal: true,
      hunterOutreaches: { orderBy: { createdAt: "desc" }, take: 40 },
      hunterSignals: { orderBy: { detectedAt: "desc" }, take: 40 },
    },
  });
  if (!project) notFound();

  const [settings, aiConfig] = await Promise.all([getHunterSettings(), getOpenRouterConfig()]);
  const profile = project.hunterProfile;
  const latestAudit = project.hunterAudits[0] ?? null;
  const latestGithub = project.hunterGithub[0] ?? null;
  const latestReport = project.hunterResearch[0] ?? null;
  const deal = project.hunterDeal;

  const orderedNeeds = [...project.hunterNeeds].sort((a, b) => {
    const rank = { CONFIRMED: 3, MODIFIED: 2, SUGGESTED: 1, REJECTED: 0 } as Record<string, number>;
    const diff = (rank[b.status] ?? 0) - (rank[a.status] ?? 0);
    if (diff !== 0) return diff;
    const vRank = { VERIFIED: 3, STRONG_INFERENCE: 2, WEAK_HYPOTHESIS: 1, UNKNOWN: 0 } as Record<string, number>;
    return (vRank[b.verification] ?? 0) - (vRank[a.verification] ?? 0);
  });
  const needsByStatus = {
    suggested: orderedNeeds.filter((n) => n.status === "SUGGESTED").length,
    confirmed: orderedNeeds.filter((n) => n.status === "CONFIRMED").length,
    modified: orderedNeeds.filter((n) => n.status === "MODIFIED").length,
    rejected: orderedNeeds.filter((n) => n.status === "REJECTED").length,
  };

  const isToken = project.tokenStatus === "TOKEN" || Boolean(project.ticker) || Boolean(project.contractAddress);
  const breakdown = Array.isArray(profile?.scoreBreakdown)
    ? (profile?.scoreBreakdown as unknown as BreakdownItem[])
    : [];
  const buyingSignals = Array.isArray(profile?.buyingIntentSignals)
    ? (profile?.buyingIntentSignals as { type?: string; title?: string; detectedAt?: string }[])
    : [];
  const researchReport = asRecord(latestReport?.report ?? profile?.aiAnalysis);
  const recommendedContact = project.contacts.find((c) => c.id === profile?.recommendedContactId) ?? null;

  const enabledServices = settings.profile.services.filter((s) => s.enabled);
  const needCategories = Array.from(new Set(orderedNeeds.filter((n) => n.status !== "REJECTED").map((n) => n.serviceCategory)));
  const pitchServiceKeys = Array.from(new Set([...enabledServices.map((s) => s.key), ...needCategories]));
  const pitchServiceOptions = pitchServiceKeys.map((key) => ({
    key,
    label: serviceLabel(key),
    hasNeed: needCategories.includes(key),
  }));
  const defaultService =
    profile?.primaryService && pitchServiceKeys.includes(profile.primaryService)
      ? profile.primaryService
      : pitchServiceOptions[0]?.key ?? null;

  const needsCounts = {
    audit: latestAudit ? 1 : 0,
    github: latestGithub ? 1 : 0,
    contacts: project.contacts.length,
    needs: orderedNeeds.length,
    ai: latestReport ? 1 : 0,
    signals: project.hunterSignals.length,
    crm: project.hunterOutreaches.length,
  };
  const tabCount: Record<string, string> = {
    contacts: String(needsCounts.contacts),
    needs: String(needsCounts.needs),
    signals: String(needsCounts.signals),
    crm: String(needsCounts.crm),
    development: String(needsCounts.github),
    audit: latestAudit ? "1" : "",
    ai: latestReport ? "1" : "",
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <Link href="/hunter/opportunities" className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to opportunities
        </Link>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <Link href={`/projects/${project.id}`} className="text-primary hover:underline">
            Open Hotcoin Prospector dossier
          </Link>
          <span>Hotcoin and Hunter scoring/CRM are independent.</span>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <TokenLogo src={project.logoUrl} name={project.name} size={52} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight md:text-2xl">{project.name}</h1>
              {project.ticker ? <span className="rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">${project.ticker}</span> : null}
              {project.category ? <Badge tone="muted">{project.category}</Badge> : null}
              {project.chains.length > 0 ? (
                <Badge tone="info">
                  {project.chains.slice(0, 3).map(chainLabel).join(" · ")}
                  {project.chains.length > 3 ? ` +${project.chains.length - 3}` : ""}
                </Badge>
              ) : project.chain ? (
                <Badge tone="info">{chainLabel(project.chain)}</Badge>
              ) : null}
              {!isToken ? <Badge tone="purple">No token</Badge> : null}
            </div>
            <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-muted-foreground">
              {project.description ?? "No project description recorded yet."}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
              {project.website ? (
                <a href={project.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <Globe className="h-3 w-3" />
                  Website
                </a>
              ) : null}
              {project.xAccount ? (
                <a href={`https://x.com/${project.xAccount}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <AtSign className="h-3 w-3" />
                  {project.xAccount}
                </a>
              ) : null}
              {project.telegram ? (
                <a href={project.telegram.startsWith("http") ? project.telegram : `https://t.me/${project.telegram.replace(/^@/, "")}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <Send className="h-3 w-3" />
                  Telegram
                </a>
              ) : null}
              {project.githubUrl ? (
                <a href={project.githubUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <Code2 className="h-3 w-3" />
                  GitHub
                </a>
              ) : null}
              {project.docsUrl ? (
                <a href={project.docsUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <BookOpen className="h-3 w-3" />
                  Docs
                </a>
              ) : null}
              {project.coingeckoUrl ? (
                <a href={project.coingeckoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                  CoinGecko
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
              {project.dexscreenerUrl ? (
                <a href={project.dexscreenerUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                  DexScreener
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {profile ? (
              <>
                <Badge tone={scoreTone(profile.opportunityScore)}>
                  Hunter {profile.opportunityScore}/100
                </Badge>
                <Badge tone={hunterTone(profile.classification)}>
                  {HUNTER_CLASSIFICATION_LABELS[profile.classification] ?? profile.classification}
                </Badge>
                {profile.qualified ? <Badge tone="success">Qualified</Badge> : <Badge tone="muted">Not qualified</Badge>}
              </>
            ) : (
              <Badge tone="muted">Not researched in Hunter yet</Badge>
            )}
            <Badge tone={classificationTone(project.classification)}>
              Hotcoin: {project.classification.replace(/_/g, " ").toLowerCase()}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <form action={researchHunterProjectAction}>
              <input type="hidden" name="projectId" value={project.id} />
              <input type="hidden" name="force" value="true" />
              <input type="hidden" name="returnTo" value={`/hunter/opportunities/${project.id}?tab=${tab}`} />
              <SubmitButton variant="primary" pendingLabel="Researching…">
                <RefreshCw className="h-3.5 w-3.5" />
                Force re-research
              </SubmitButton>
            </form>
            <Link href={`/hunter/opportunities/${project.id}?tab=crm#pitch`} className={buttonClass({ variant: "outline", size: "sm" })}>
              <Sparkles className="h-3.5 w-3.5" />
              Generate pitch
            </Link>
          </div>
          {profile ? (
            <div className="text-right text-[10px] text-muted-foreground">
              Research: {profile.researchStatus.replace(/_/g, " ").toLowerCase()}
              {profile.researchedAt ? ` · ${timeAgo(profile.researchedAt)}` : ""}
              {profile.aiAnalysisAt ? ` · AI ${timeAgo(profile.aiAnalysisAt)}` : ""}
            </div>
          ) : null}
        </div>
      </div>

      {profile?.researchError ? (
        <Card className="border-warning/30 bg-warning/5 p-3 text-[11px] text-warning">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <AlertTriangle className="h-3.5 w-3.5" />
            Research notes:
          </span>{" "}
          <span className="whitespace-pre-wrap text-muted-foreground">{profile.researchError}</span>
        </Card>
      ) : null}

      <div className="flex flex-wrap gap-1 border-b border-border/70 pb-1 text-xs">
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <Link
              key={t.id}
              href={`/hunter/opportunities/${project.id}?tab=${t.id}`}
              className={`inline-flex items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 transition-colors ${
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:border-border hover:text-foreground"
              }`}
            >
              {t.label}
              {tabCount[t.id] ? (
                <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-none text-muted-foreground">{tabCount[t.id]}</span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {!profile && tab !== "overview" ? (
        <Card>
          <EmptyState
            title="This project has not been researched by Opportunity Hunter yet"
            description="Run research to audit its public website, analyse GitHub activity, find corroborated contacts and identify evidence-backed service needs."
            action={
              <form action={researchHunterProjectAction}>
                <input type="hidden" name="projectId" value={project.id} />
                <input type="hidden" name="force" value="true" />
                <SubmitButton variant="primary" pendingLabel="Researching…">
                  <Sparkles className="h-3.5 w-3.5" />
                  Research this project
                </SubmitButton>
              </form>
            }
          />
        </Card>
      ) : null}

      {tab === "overview" ? (
        <div className="space-y-4">
          {!profile ? (
            <Card>
              <EmptyState
                title="Not researched yet"
                description="Run Opportunity Hunter research to evaluate this project's public presence, evidence-backed service gaps and commercial fit for your services."
                action={
                  <form action={researchHunterProjectAction}>
                    <input type="hidden" name="projectId" value={project.id} />
                    <input type="hidden" name="force" value="true" />
                    <SubmitButton variant="primary" pendingLabel="Researching…">
                      <Sparkles className="h-3.5 w-3.5" />
                      Research this project
                    </SubmitButton>
                  </form>
                }
              />
            </Card>
          ) : null}

          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="Opportunity score & reasoning"
                description="Transparent 0–100 score built from evidence. Every category lists its reasoning."
                actions={
                  <Link href="/hunter/settings#weights" className="text-[11px] text-primary hover:underline">
                    Adjust weights
                  </Link>
                }
              />
              <div className="grid gap-4 p-4 md:grid-cols-[200px_1fr]">
                <div className="flex flex-col items-center justify-center rounded-lg border border-border/70 bg-background/30 p-4 text-center">
                  <div className="text-4xl font-semibold tabular-nums">{profile?.opportunityScore ?? 0}<span className="text-base text-muted-foreground">/100</span></div>
                  <Badge tone={hunterTone(profile?.classification)} className="mt-2">
                    {HUNTER_CLASSIFICATION_LABELS[profile?.classification ?? "NOT_ASSESSED"] ?? profile?.classification}
                  </Badge>
                  {profile?.qualified ? (
                    <span className="mt-2 inline-flex items-center gap-1 text-[11px] text-success">
                      <CheckCircle2 className="h-3 w-3" />
                      Qualified opportunity
                    </span>
                  ) : (
                    <span className="mt-2 text-[11px] text-muted-foreground">Not qualified yet</span>
                  )}
                  {profile?.primaryService ? (
                    <div className="mt-3 text-[11px] text-muted-foreground">
                      Primary service
                      <div className="mt-0.5 text-[11px] font-medium text-foreground">{serviceLabel(profile.primaryService)}</div>
                    </div>
                  ) : null}
                </div>
                <div className="space-y-2.5">
                  {profile?.classificationReason ? (
                    <p className="text-xs leading-relaxed text-muted-foreground">{profile.classificationReason}</p>
                  ) : null}
                  {breakdown.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No score breakdown recorded yet.</p>
                  ) : (
                    breakdown.map((item) => {
                      const fraction = typeof item.fraction === "number" ? item.fraction : (item.max ? (item.earned ?? 0) / item.max : 0);
                      return (
                        <div key={item.key ?? item.label} className="rounded-md border border-border/60 p-2.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium">{item.label}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {Math.round((item.earned ?? 0) * 10) / 10} / {item.max ?? "—"}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted">
                            <div
                              className={`h-full rounded-full ${
                                fraction >= 0.75 ? "bg-success/80" : fraction >= 0.45 ? "bg-primary/80" : fraction > 0 ? "bg-warning/80" : "bg-muted"
                              }`}
                              style={{ width: `${Math.max(2, Math.round(Math.max(0, Math.min(1, fraction)) * 100))}%` }}
                            />
                          </div>
                          {item.reasons && item.reasons.length > 0 ? (
                            <ul className="mt-1.5 space-y-0.5 text-[11px] text-muted-foreground">
                              {item.reasons.map((reason, i) => (
                                <li key={i}>· {reason}</li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
              {profile && profile.riskFlags.length > 0 ? (
                <div className="border-t border-border/60 px-4 py-3">
                  <div className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-warning">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Risk flags
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.riskFlags.map((flag) => (
                      <Badge key={flag} tone="warning">
                        {flag}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader title="Recommended services" description="Ranked from evidenced service needs." />
                <div className="space-y-2 p-4">
                  {(profile?.recommendedServices ?? []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">No service recommendation yet.</p>
                  ) : (
                    (profile?.recommendedServices ?? []).map((key, index) => (
                      <div key={key} className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2.5 py-2 text-xs">
                        <span className="flex items-center gap-2">
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary/12 text-[10px] font-semibold text-primary">
                            {index + 1}
                          </span>
                          {serviceLabel(key)}
                        </span>
                        <Badge tone="muted">
                          {orderedNeeds.filter((n) => n.serviceCategory === key && n.status !== "REJECTED").length} gap
                          {orderedNeeds.filter((n) => n.serviceCategory === key && n.status !== "REJECTED").length === 1 ? "" : "s"}
                        </Badge>
                      </div>
                    ))
                  )}
                </div>
              </Card>

              <Card>
                <CardHeader title="Project & market data" description={isToken ? "Token project metrics." : "No token metrics shown — non-token client opportunity."} />
                <div className="grid grid-cols-2 gap-2 p-4 text-xs">
                  {isToken ? (
                    <>
                      <MetricBox label="Market cap" value={formatUsd(project.marketCap)} />
                      <MetricBox label="FDV" value={formatUsd(project.fdv)} />
                      <MetricBox label="24h volume" value={formatUsd(project.volume24h)} />
                      <MetricBox label="Liquidity" value={formatUsd(project.liquidity)} />
                      <MetricBox label="Price" value={formatUsd(project.price, { decimals: 6 })} />
                      <MetricBox label="24h change" value={formatPercent(project.priceChange24h)} />
                      <MetricBox label="CEX / DEX" value={`${project.cexCount} / ${project.dexCount}`} />
                      <MetricBox label="TVL" value={formatUsd(project.tvl)} />
                    </>
                  ) : (
                    <>
                      <MetricBox label="TVL" value={formatUsd(project.tvl)} />
                      <MetricBox label="Funding" value={formatUsd(project.fundingTotal)} />
                      <MetricBox label="Last funding" value={project.lastFundingAt ? formatDate(project.lastFundingAt) : "—"} />
                      <MetricBox label="Activity" value={project.activityStatus.replace(/_/g, " ").toLowerCase()} />
                    </>
                  )}
                  <MetricBox label="Funding total" value={formatUsd(project.fundingTotal)} />
                  <MetricBox label="Last funding" value={project.lastFundingAt ? formatDate(project.lastFundingAt) : "—"} />
                  <MetricBox label="Token contract" value={project.contractAddress ? `${project.chain ?? "?"} · ${truncateAddress(project.contractAddress, 6, 4)}` : "—"} />
                  <MetricBox label="Website status" value={(profile?.websiteStatus ?? "UNKNOWN").replace(/_/g, " ").toLowerCase()} />
                  <MetricBox label="Development" value={(profile?.developmentActivity ?? "UNKNOWN").toLowerCase()} />
                  <MetricBox label="Funding status" value={(profile?.fundingStatus ?? "UNKNOWN").toLowerCase()} />
                  <MetricBox label="Contact access" value={ACCESS_LABELS[profile?.contactAccessibility ?? "UNKNOWN"] ?? "Unknown"} />
                </div>
              </Card>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title="Buying-intent & activity signals" description="Recent monitored signals and funding/product developments." />
              {buyingSignals.length === 0 ? (
                <div className="px-4 py-5 text-xs text-muted-foreground">No buying-intent signals recorded yet. Monitoring ingests project feeds, GitHub releases and exchange announcements over time.</div>
              ) : (
                <div className="divide-y divide-border/50">
                  {buyingSignals.map((signal, index) => (
                    <div key={index} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                      <span className="flex items-center gap-2">
                        <Badge tone="info">{HUNTER_SIGNAL_TYPES[signal.type ?? ""] ?? (signal.type ?? "SIGNAL").replace(/_/g, " ")}</Badge>
                        <span>{signal.title ?? "—"}</span>
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {signal.detectedAt ? `${formatDate(signal.detectedAt)} · ${timeAgo(signal.detectedAt)}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <CardHeader title="Contact summary" description="Decision-maker and channel evidence." />
              <div className="space-y-2 p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Decision-makers</span>
                  <Badge tone={(profile?.decisionMakerCount ?? 0) > 0 ? "success" : "muted"}>
                    {profile?.decisionMakerCount ?? 0} identified
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Contact accessibility</span>
                  <Badge tone="info">{ACCESS_LABELS[profile?.contactAccessibility ?? "UNKNOWN"] ?? "Unknown"}</Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Best channel</span>
                  <span>{profile?.bestContactChannel ?? "—"}</span>
                </div>
                {profile?.recommendedContactReason ? (
                  <div className="rounded-md border border-border/60 bg-background/30 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
                    <span className="mb-0.5 block font-medium text-foreground">
                      Recommended contact{recommendedContact ? `: ${recommendedContact.name}` : ""}
                    </span>
                    {profile.recommendedContactReason}
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-1.5">
                  {project.xAccount ? <Badge tone="info">Official X @{project.xAccount}</Badge> : null}
                  {project.telegram ? <Badge tone="info">Telegram</Badge> : null}
                  {project.discord ? <Badge tone="info">Discord</Badge> : null}
                  {project.website ? <Badge tone="info">Website</Badge> : null}
                </div>
                <div className="text-[10px] text-muted-foreground">
                  Last verified: {profile?.lastVerifiedAt ? formatDateTime(profile.lastVerifiedAt) : "—"}
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === "audit" ? (
        <div className="space-y-4">
          {!latestAudit ? (
            <Card>
              <EmptyState
                title={project.website ? "No website audit yet" : "No official website recorded"}
                description={
                  project.website
                    ? "Run research to fetch and inspect the public homepage and (when configured) Google PageSpeed Insights results."
                    : "No website URL was found in connected sources. This is itself an evidenced finding (website opportunity) if the project has a public product/token presence."
                }
              />
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
                <MiniStat label="Website status" value={(profile?.websiteStatus ?? "UNKNOWN").replace(/_/g, " ").toLowerCase()} tone={latestAudit.reachable ? "success" : "danger"} />
                <MiniStat label="HTTP status" value={latestAudit.statusCode ? String(latestAudit.statusCode) : "—"} tone={latestAudit.reachable ? "success" : "danger"} />
                <MiniStat label="HTTPS" value={latestAudit.httpsEnabled === null ? "—" : latestAudit.httpsEnabled ? "Yes" : "No"} tone={latestAudit.httpsEnabled ? "success" : "warning"} />
                <MiniStat label="Response time" value={latestAudit.responseTimeMs ? `${latestAudit.responseTimeMs} ms` : "—"} tone={latestAudit.responseTimeMs && latestAudit.responseTimeMs > 3000 ? "warning" : "default"} />
                <MiniStat label="Mobile performance" value={latestAudit.mobilePerformance !== null ? `${latestAudit.mobilePerformance}/100` : "—"} tone={latestAudit.mobilePerformance !== null && latestAudit.mobilePerformance < 50 ? "danger" : latestAudit.mobilePerformance !== null && latestAudit.mobilePerformance < 70 ? "warning" : "success"} />
                <MiniStat label="Accessibility" value={latestAudit.mobileAccessibility !== null ? `${latestAudit.mobileAccessibility}/100` : "—"} tone={latestAudit.mobileAccessibility !== null && latestAudit.mobileAccessibility < 70 ? "warning" : "success"} />
              </div>

              <div className="grid gap-4 xl:grid-cols-3">
                <Card className="xl:col-span-2">
                  <CardHeader
                    title="Detected website issues"
                    description={`Automated inspection of ${latestAudit.url} · ${formatDateTime(latestAudit.auditedAt)}. Public HTML / PageSpeed only — no private or logged-in interfaces.`}
                    actions={
                      <a href={latestAudit.url} target="_blank" rel="noreferrer" className={buttonClass({ variant: "outline", size: "sm" })}>
                        Visit website
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    }
                  />
                  {Array.isArray(latestAudit.issues) && (latestAudit.issues as unknown[]).length > 0 ? (
                    <div className="divide-y divide-border/50">
                      {(latestAudit.issues as { code?: string; severity?: string; message?: string; evidenceUrl?: string; area?: string }[]).map((issue, i) => (
                        <div key={`${issue.code}-${i}`} className="flex items-start justify-between gap-3 px-4 py-2.5">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge tone={issue.severity === "HIGH" ? "danger" : issue.severity === "MEDIUM" ? "warning" : "muted"}>
                                {issue.severity ?? "LOW"}
                              </Badge>
                              {issue.area ? <Badge tone="muted">{issue.area}</Badge> : null}
                              <span className="text-[11px] font-mono text-muted-foreground">{issue.code}</span>
                            </div>
                            <p className="mt-1 text-xs text-muted-foreground">{issue.message}</p>
                          </div>
                          {issue.evidenceUrl ? (
                            <a href={issue.evidenceUrl} target="_blank" rel="noreferrer" className="shrink-0 text-[11px] text-primary hover:underline">
                              Evidence
                            </a>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 py-5 text-xs text-muted-foreground">No automated issues detected in this audit.</div>
                  )}
                </Card>

                <div className="space-y-4">
                  <Card>
                    <CardHeader title="Page & technical details" />
                    <div className="space-y-1.5 p-4 text-[11px] text-muted-foreground">
                      <DetailRow label="Page title" value={latestAudit.title ?? "—"} />
                      <DetailRow label="Meta description" value={latestAudit.metaDescription ?? "—"} />
                      <DetailRow label="H1 headings" value={latestAudit.h1Count === null ? "—" : String(latestAudit.h1Count)} />
                      <DetailRow label="Viewport meta" value={latestAudit.viewportMeta === null ? "—" : latestAudit.viewportMeta ? "Present" : "Missing"} />
                      <DetailRow label="Open Graph / Twitter card" value={latestAudit.hasOpenGraph || latestAudit.hasTwitterCard ? "Present" : "Missing"} />
                      <DetailRow label="Favicon" value={latestAudit.hasFavicon === null ? "—" : latestAudit.hasFavicon ? "Present" : "Missing"} />
                      <DetailRow label="Analytics detected" value={latestAudit.hasAnalytics === null ? "—" : latestAudit.hasAnalytics ? "Yes" : "No"} />
                      <DetailRow label="HTML size" value={latestAudit.pageSizeBytes ? `${Math.round(latestAudit.pageSizeBytes / 1024)} KB` : "—"} />
                      <DetailRow label="RSS / Atom feed" value={latestAudit.feedUrl ?? "None discovered"} />
                    </div>
                    {Array.isArray(latestAudit.detectedStack) && (latestAudit.detectedStack as string[]).length > 0 ? (
                      <div className="border-t border-border/60 px-4 py-3">
                        <div className="mb-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">Technology hints</div>
                        <div className="flex flex-wrap gap-1">
                          {(latestAudit.detectedStack as string[]).map((t) => (
                            <Badge key={t} tone="muted">{t}</Badge>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    {Array.isArray(latestAudit.socialLinks) && (latestAudit.socialLinks as { type?: string; url?: string }[]).length > 0 ? (
                      <div className="border-t border-border/60 px-4 py-3">
                        <div className="mb-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">Links found on website</div>
                        <div className="flex flex-wrap gap-2 text-[11px]">
                          {(latestAudit.socialLinks as { type?: string; url?: string }[]).map((s, i) => (
                            <a key={i} href={s.url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                              {s.type}
                            </a>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </Card>

                  {latestAudit.pagespeedMobile ? (
                    <Card>
                      <CardHeader title="PageSpeed Insights (mobile)" description="Google Lighthouse categories and Core Web Vitals." />
                      <div className="space-y-2 p-4 text-[11px]">
                        <div className="grid grid-cols-2 gap-2">
                          <DetailRow label="Performance" value={latestAudit.mobilePerformance !== null ? `${latestAudit.mobilePerformance}/100` : "—"} />
                          <DetailRow label="Accessibility" value={latestAudit.mobileAccessibility !== null ? `${latestAudit.mobileAccessibility}/100` : "—"} />
                          <DetailRow label="SEO" value={latestAudit.mobileSeo !== null ? `${latestAudit.mobileSeo}/100` : "—"} />
                          <DetailRow label="Best practices" value={latestAudit.mobileBestPractices !== null ? `${latestAudit.mobileBestPractices}/100` : "—"} />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <DetailRow label="LCP" value={(latestAudit.pagespeedMobile as { metrics?: { lcp?: string } }).metrics?.lcp ?? "—"} />
                          <DetailRow label="CLS" value={(latestAudit.pagespeedMobile as { metrics?: { cls?: string } }).metrics?.cls ?? "—"} />
                          <DetailRow label="TBT" value={(latestAudit.pagespeedMobile as { metrics?: { tbt?: string } }).metrics?.tbt ?? "—"} />
                          <DetailRow label="FCP" value={(latestAudit.pagespeedMobile as { metrics?: { fcp?: string } }).metrics?.fcp ?? "—"} />
                        </div>
                        {Array.isArray((latestAudit.pagespeedMobile as { opportunities?: { title?: string; displayValue?: string; savingsMs?: number }[] }).opportunities) ? (
                          <div>
                            <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Top opportunities</div>
                            <ul className="space-y-1 text-muted-foreground">
                                {((latestAudit.pagespeedMobile as { opportunities?: { title?: string; displayValue?: string; savingsMs?: number }[] }).opportunities ?? []).slice(0, 5).map((o, i) => (
                                  <li key={i}>
                                    · {o.title}
                                    {o.displayValue ? ` (${o.displayValue})` : o.savingsMs ? ` (~${Math.round(o.savingsMs)} ms savings)` : ""}
                                  </li>
                                ))}
                            </ul>
                          </div>
                        ) : null}
                        <a
                          href={(latestAudit.pagespeedMobile as { sourceUrl?: string }).sourceUrl ?? latestAudit.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block text-primary hover:underline"
                        >
                          Open PageSpeed report
                        </a>
                      </div>
                    </Card>
                  ) : (
                    <Card className="p-3 text-[11px] text-muted-foreground">
                      PageSpeed Insights results are not available for this audit. Configure a Google API key under Data Sources and re-run research to add Lighthouse performance, accessibility and SEO evidence.
                    </Card>
                  )}
                </div>
              </div>

              {Array.isArray(latestAudit.brokenLinks) && (latestAudit.brokenLinks as unknown[]).length > 0 ? (
                <Card>
                  <CardHeader title="Broken internal links" description="Same-origin links checked during the audit." />
                  <div className="divide-y divide-border/50">
                    {(latestAudit.brokenLinks as { url?: string; status?: number; error?: string }[]).map((b, i) => (
                      <div key={i} className="flex items-center justify-between gap-3 px-4 py-2 text-[11px]">
                        <a href={b.url} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">
                          {b.url}
                        </a>
                        <Badge tone="danger">{b.status ? `HTTP ${b.status}` : b.error ?? "Failed"}</Badge>
                      </div>
                    ))}
                  </div>
                </Card>
              ) : null}

              {Array.isArray(latestAudit.evidence) && (latestAudit.evidence as unknown[]).length > 0 ? (
                <Card>
                  <CardHeader title="Collected evidence" description="Every audit fact with source URL and observation timestamp." />
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-[11px]">
                      <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2 font-medium">Fact</th>
                          <th className="px-4 py-2 font-medium">Source</th>
                          <th className="px-4 py-2 font-medium">Type</th>
                          <th className="px-4 py-2 font-medium">Observed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(latestAudit.evidence as { fact?: string; sourceUrl?: string; sourceType?: string; observedAt?: string }[]).map((ev, i) => (
                          <tr key={i} className="border-b border-border/40">
                            <td className="px-4 py-2 text-muted-foreground">{ev.fact}</td>
                            <td className="max-w-[260px] truncate px-4 py-2">
                              {ev.sourceUrl ? (
                                <a href={ev.sourceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                  {ev.sourceUrl}
                                </a>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="px-4 py-2"><Badge tone="muted">{ev.sourceType ?? "—"}</Badge></td>
                            <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">{ev.observedAt ? formatDateTime(ev.observedAt) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {tab === "development" ? (
        <div className="space-y-4">
          {!latestGithub ? (
            <Card>
              <EmptyState
                title={project.githubUrl ? "No GitHub analysis yet" : "No GitHub repository linked"}
                description={
                  project.githubUrl
                    ? "Run research to collect repository activity, contributors, releases and frontend repository signals from the public GitHub API."
                    : "No public GitHub URL is recorded for this project. The AI research report may still infer development maturity from other evidence."
                }
              />
            </Card>
          ) : (
            <>
              {latestGithub.error ? (
                <Card className="border-warning/30 bg-warning/5 p-3 text-[11px] text-warning">
                  GitHub note: {latestGithub.error}
                </Card>
              ) : null}
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
                <MiniStat label="Stars" value={latestGithub.stars !== null ? formatNumber(latestGithub.stars) : "—"} />
                <MiniStat label="Forks" value={latestGithub.forks !== null ? formatNumber(latestGithub.forks) : "—"} />
                <MiniStat label="Commits (30d)" value={latestGithub.commitsLast30d !== null ? String(latestGithub.commitsLast30d) : "—"} tone={(latestGithub.commitsLast30d ?? 0) > 0 ? "success" : "default"} />
                <MiniStat label="Commits (90d)" value={latestGithub.commitsLast90d !== null ? String(latestGithub.commitsLast90d) : "—"} />
                <MiniStat label="Contributors" value={latestGithub.contributorsCount !== null ? String(latestGithub.contributorsCount) : "—"} />
                <MiniStat label="Activity level" value={latestGithub.activityLevel.toLowerCase()} tone={latestGithub.activityLevel === "HIGH" ? "success" : latestGithub.activityLevel === "INACTIVE" ? "warning" : "default"} />
              </div>

              <div className="grid gap-4 xl:grid-cols-3">
                <Card className="xl:col-span-2">
                  <CardHeader
                    title={
                      <span className="inline-flex items-center gap-1.5">
                        <Code2 className="h-3.5 w-3.5 text-primary" />
                        {latestGithub.identifier ?? "GitHub repository"}
                      </span>
                    }
                    description={latestGithub.description ?? "Public GitHub development activity."}
                    actions={
                      latestGithub.repoUrl ? (
                        <a href={latestGithub.repoUrl} target="_blank" rel="noreferrer" className={buttonClass({ variant: "outline", size: "sm" })}>
                          Open repository
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null
                    }
                  />
                  <div className="grid gap-3 p-4 text-[11px] sm:grid-cols-2">
                    <DetailRow label="Primary language" value={latestGithub.primaryLanguage ?? "—"} />
                    <DetailRow label="License" value={latestGithub.license ?? "—"} />
                    <DetailRow label="Open issues" value={latestGithub.openIssues !== null ? String(latestGithub.openIssues) : "—"} />
                    <DetailRow label="Archived / fork" value={`${latestGithub.archived ? "Archived" : "Active"} · ${latestGithub.isFork ? "fork" : "original"}`} />
                    <DetailRow label="Last push" value={latestGithub.pushedAt ? `${formatDate(latestGithub.pushedAt)} (${timeAgo(latestGithub.pushedAt)})` : "—"} />
                    <DetailRow label="Fetched" value={formatDateTime(latestGithub.fetchedAt)} />
                  </div>
                  {Array.isArray(latestGithub.recentCommits) && (latestGithub.recentCommits as unknown[]).length > 0 ? (
                    <div className="border-t border-border/60 px-4 py-3">
                      <div className="mb-1.5 text-[10px] uppercase tracking-wide text-muted-foreground">Recent commits</div>
                      <ul className="space-y-1.5 text-[11px]">
                        {(latestGithub.recentCommits as { sha?: string; message?: string; date?: string; url?: string; author?: string }[]).map((c, i) => (
                          <li key={i} className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-muted-foreground">
                              <span className="font-mono text-[10px]">{c.sha}</span> {c.message}
                              {c.author ? ` — ${c.author}` : ""}
                            </span>
                            <span className="shrink-0 text-[10px] text-muted-foreground">
                              {c.date ? timeAgo(c.date) : ""}
                              {c.url ? (
                                <a href={c.url} target="_blank" rel="noreferrer" className="ml-1.5 text-primary hover:underline">
                                  commit
                                </a>
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </Card>

                <div className="space-y-4">
                  <Card>
                    <CardHeader title="Releases" description="Recent public releases." />
                    {Array.isArray(latestGithub.recentReleases) && (latestGithub.recentReleases as unknown[]).length > 0 ? (
                      <div className="divide-y divide-border/50">
                        {(latestGithub.recentReleases as { tag?: string; name?: string; url?: string; publishedAt?: string }[]).map((r, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 px-4 py-2 text-[11px]">
                            <a href={r.url} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">
                              {r.name || r.tag || "Release"}
                            </a>
                            <span className="shrink-0 text-[10px] text-muted-foreground">{r.publishedAt ? timeAgo(r.publishedAt) : ""}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-4 py-4 text-[11px] text-muted-foreground">No public releases returned.</div>
                    )}
                  </Card>

                  <Card>
                    <CardHeader title="Contributors" description="Public contributor profiles (not automatically decision-makers)." />
                    {Array.isArray(latestGithub.topContributors) && (latestGithub.topContributors as unknown[]).length > 0 ? (
                      <div className="divide-y divide-border/50">
                        {(latestGithub.topContributors as { login?: string; url?: string; contributions?: number }[]).map((c, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 px-4 py-2 text-[11px]">
                            <a href={c.url ?? `https://github.com/${c.login}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                              @{c.login}
                            </a>
                            <span className="text-[10px] text-muted-foreground">{c.contributions ?? 0} contributions</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-4 py-4 text-[11px] text-muted-foreground">No contributor data returned.</div>
                    )}
                  </Card>

                  <Card>
                    <CardHeader title="Frontend / product repos" description="Repositories that look like websites, dashboards or apps." />
                    {Array.isArray(latestGithub.frontendRepos) && (latestGithub.frontendRepos as unknown[]).length > 0 ? (
                      <div className="divide-y divide-border/50">
                        {(latestGithub.frontendRepos as { name?: string; url?: string; language?: string | null; pushedAt?: string | null; description?: string | null }[]).map((r, i) => (
                          <div key={i} className="px-4 py-2 text-[11px]">
                            <a href={r.url} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
                              {r.name}
                            </a>
                            <div className="mt-0.5 text-[10px] text-muted-foreground">
                              {r.language ?? "—"}
                              {r.pushedAt ? ` · pushed ${timeAgo(r.pushedAt)}` : ""}
                              {r.description ? ` · ${r.description}` : ""}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="px-4 py-4 text-[11px] text-muted-foreground">No frontend-oriented repositories detected in the public account/repo data.</div>
                    )}
                  </Card>
                </div>
              </div>
              <div className="text-[10px] text-muted-foreground">
                Public GitHub data only · fetched {formatDateTime(latestGithub.fetchedAt)} · {latestGithub.sourceUrl}
              </div>
            </>
          )}
        </div>
      ) : null}

      {tab === "contacts" ? (
        <div className="space-y-4">
          {recommendedContact ? (
            <Card className="border-primary/25 bg-primary/[0.03] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <Star className="h-3.5 w-3.5 text-primary" />
                    Recommended contact: {recommendedContact.name}
                    {recommendedContact.position ? ` — ${recommendedContact.position}` : ""}
                  </div>
                  <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-muted-foreground">
                    {profile?.recommendedContactReason}
                  </p>
                </div>
                {recommendedContact.isDecisionMaker ? <Badge tone="success">Decision-maker</Badge> : null}
              </div>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="Team & contacts"
              description="Only publicly sourced people are recorded, each with a source URL. Never assume DM availability without evidence — set OPEN only when you have verified it."
            />
            {project.contacts.length === 0 ? (
              <EmptyState
                title="No contacts identified yet"
                description="Research discovers public GitHub contributor profiles and third-party directory team entries conservatively. You can also add a verified contact manually."
              />
            ) : (
              <div className="divide-y divide-border/50">
                {project.contacts.map((c) => (
                  <div key={c.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-medium">{c.name}</span>
                          <span className="text-[11px] text-muted-foreground">{c.position ?? "Role unknown"}{c.roleCategory ? ` · ${c.roleCategory}` : ""}</span>
                          {c.isDecisionMaker ? <Badge tone="info">Decision-maker</Badge> : null}
                          <Badge tone={c.verificationStatus === "VERIFIED" ? "success" : "muted"}>{c.verificationStatus}</Badge>
                          <Badge tone={dmTone(c.dmStatus)}>{DM_LABELS[c.dmStatus] ?? c.dmStatus}</Badge>
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-2.5 text-[11px]">
                          {c.xUsername ? (
                            <a href={c.xProfileUrl ?? `https://x.com/${c.xUsername}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <AtSign className="h-3 w-3" />
                              {c.xUsername}
                            </a>
                          ) : null}
                          {c.email ? (
                            <a href={`mailto:${c.email}`} className="inline-flex items-center gap-1 text-primary hover:underline">
                              <Mail className="h-3 w-3" />
                              {c.email}
                            </a>
                          ) : null}
                          {c.telegramUsername ? (
                            <a href={c.telegramUrl ?? `https://t.me/${c.telegramUsername}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <Send className="h-3 w-3" />
                              {c.telegramUsername}
                            </a>
                          ) : null}
                          {c.linkedinUrl ? (
                            <a href={c.linkedinUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <BriefcaseBusiness className="h-3 w-3" />
                              LinkedIn
                            </a>
                          ) : null}
                          {c.contactFormUrl ? (
                            <a href={c.contactFormUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                              <Globe className="h-3 w-3" />
                              Contact form
                            </a>
                          ) : null}
                          {c.sourceUrl ? (
                            <a href={c.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                              <ExternalLink className="h-3 w-3" />
                              {c.sourceName ?? "Source"}
                            </a>
                          ) : null}
                        </div>
                        {c.notes ? <p className="mt-1.5 max-w-3xl text-[11px] text-muted-foreground">{c.notes}</p> : null}
                        <div className="mt-1.5 text-[10px] text-muted-foreground">
                          Last checked {c.lastCheckedAt ? timeAgo(c.lastCheckedAt) : "—"}
                          {c.verifiedAt ? ` · verified ${formatDate(c.verifiedAt)}` : ""}
                          {c.dmEvidenceUrl ? (
                            <>
                              {" · "}
                              <a href={c.dmEvidenceUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                                DM evidence
                              </a>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <details className="mt-3 rounded-md border border-border/60 bg-background/30">
                      <summary className="cursor-pointer px-3 py-2 text-[11px] font-medium text-muted-foreground hover:text-foreground">
                        Edit contact / update verification
                      </summary>
                      <form action={updateHunterContactAction} className="grid gap-3 border-t border-border/60 p-3 md:grid-cols-4">
                        <input type="hidden" name="contactId" value={c.id} />
                        <input type="hidden" name="projectId" value={project.id} />
                        <div>
                          <label className={labelClass}>Position</label>
                          <input name="position" defaultValue={c.position ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                        </div>
                        <div>
                          <label className={labelClass}>Role category</label>
                          <input name="roleCategory" defaultValue={c.roleCategory ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                        </div>
                        <div>
                          <label className={labelClass}>X username</label>
                          <input name="xUsername" defaultValue={c.xUsername ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                        </div>
                        <div>
                          <label className={labelClass}>Email</label>
                          <input name="email" defaultValue={c.email ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                        </div>
                        <div>
                          <label className={labelClass}>DM status</label>
                          <select name="dmStatus" defaultValue={c.dmStatus} className={`${selectClass} mt-1 h-8 text-xs`}>
                            {Object.entries(DM_LABELS).map(([key, label]) => (
                              <option key={key} value={key}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className={labelClass}>DM evidence URL</label>
                          <input name="dmEvidenceUrl" defaultValue={c.dmEvidenceUrl ?? ""} placeholder="https://…" className={`${inputClass} mt-1 h-8 text-xs`} />
                        </div>
                        <div>
                          <label className={labelClass}>Source URL</label>
                          <input name="sourceUrl" defaultValue={c.sourceUrl ?? ""} placeholder="https://…" className={`${inputClass} mt-1 h-8 text-xs`} />
                        </div>
                        <div className="flex items-end gap-3 pb-1.5 text-[11px]">
                          <label className="flex items-center gap-1.5">
                            <input type="checkbox" name="isDecisionMaker" defaultChecked={c.isDecisionMaker} />
                            Decision-maker
                          </label>
                          <label className="flex items-center gap-1.5">
                            <input type="checkbox" name="verified" defaultChecked={c.verificationStatus === "VERIFIED"} />
                            Verified
                          </label>
                        </div>
                        <div className="md:col-span-4">
                          <label className={labelClass}>Notes</label>
                          <textarea name="notes" rows={2} defaultValue={c.notes ?? ""} className={`${textareaClass} mt-1 text-xs`} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 md:col-span-4">
                          <SubmitButton variant="primary" pendingLabel="Saving…">
                            Save contact
                          </SubmitButton>
                        </div>
                      </form>
                      <form action={deleteHunterContactAction} className="border-t border-border/60 px-3 py-2">
                        <input type="hidden" name="contactId" value={c.id} />
                        <input type="hidden" name="projectId" value={project.id} />
                        <button type="submit" className={buttonClass({ variant: "ghost", size: "sm", className: "text-danger hover:text-danger" })}>
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete contact
                        </button>
                      </form>
                    </details>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Add a contact manually" description="Only add people you can cite with a source URL." />
            <details>
              <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-primary hover:underline">
                <Plus className="mr-1 inline h-3.5 w-3.5" />
                New contact form
              </summary>
              <form action={addHunterContactAction} className="grid gap-3 border-t border-border/60 p-4 md:grid-cols-4">
                <input type="hidden" name="projectId" value={project.id} />
                <div>
                  <label className={labelClass}>Name *</label>
                  <input name="name" required className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Position / role</label>
                  <input name="position" placeholder="e.g. Founder, Head of Product" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Role category</label>
                  <input name="roleCategory" placeholder="e.g. Founder, Design, Marketing" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>X username</label>
                  <input name="xUsername" placeholder="@handle" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Email</label>
                  <input name="email" type="email" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Telegram</label>
                  <input name="telegramUsername" placeholder="@username" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>LinkedIn URL</label>
                  <input name="linkedinUrl" placeholder="https://…" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Contact form URL</label>
                  <input name="contactFormUrl" placeholder="https://…" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Source URL *</label>
                  <input name="sourceUrl" required placeholder="https://…" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Source name</label>
                  <input name="sourceName" placeholder="e.g. Official team page" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>DM status</label>
                  <select name="dmStatus" defaultValue="UNKNOWN" className={`${selectClass} mt-1 h-8 text-xs`}>
                    {Object.entries(DM_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end gap-3 pb-1.5 text-[11px]">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" name="isDecisionMaker" />
                    Decision-maker
                  </label>
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" name="verified" />
                    Verified
                  </label>
                </div>
                <div className="md:col-span-4">
                  <label className={labelClass}>Notes</label>
                  <textarea name="notes" rows={2} className={`${textareaClass} mt-1 text-xs`} />
                </div>
                <div className="md:col-span-4">
                  <SubmitButton variant="primary" pendingLabel="Adding…">
                    Add contact
                  </SubmitButton>
                </div>
              </form>
            </details>
          </Card>
        </div>
      ) : null}

      {tab === "needs" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge tone="warning">Suggested: {needsByStatus.suggested}</Badge>
            <Badge tone="success">Confirmed: {needsByStatus.confirmed}</Badge>
            <Badge tone="info">Modified: {needsByStatus.modified}</Badge>
            <Badge tone="danger">Rejected: {needsByStatus.rejected}</Badge>
            <span className="ml-auto text-[11px] text-muted-foreground">
              Verified findings come from deterministic website/GitHub audits. AI findings are evidence-gated and labelled.
            </span>
          </div>

          {orderedNeeds.length === 0 ? (
            <Card>
              <EmptyState
                title="No service needs identified"
                description="Research audits the public website, PageSpeed, GitHub and project feeds, then runs evidence-gated AI reasoning. No need is recorded without a source URL supporting it."
              />
            </Card>
          ) : (
            orderedNeeds.map((need) => {
              const evidence = Array.isArray(need.evidence)
                ? (need.evidence as { observation?: string; sourceUrl?: string; sourceType?: string; observedAt?: string }[])
                : [];
              return (
                <Card key={need.id} className={need.status === "REJECTED" ? "opacity-70" : ""}>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-semibold tracking-tight">{need.serviceLabel || serviceLabel(need.serviceCategory)}</h3>
                        <Badge tone={verificationTone(need.verification)}>{VERIFICATION_LABELS[need.verification] ?? need.verification}</Badge>
                        <Badge tone={confidenceTone(need.confidence)}>{CONFIDENCE_LABELS[need.confidence] ?? need.confidence}</Badge>
                        <Badge tone={need.commercialPriority === "HIGH" ? "purple" : need.commercialPriority === "LOW" ? "muted" : "info"}>
                          {need.commercialPriority} priority
                        </Badge>
                        <Badge tone={statusTone(need.status)}>{NEED_STATUS_LABELS[need.status] ?? need.status}</Badge>
                        <Badge tone="muted">{need.sourceOrigin === "DETERMINISTIC_AUDIT" ? "Verified audit" : need.sourceOrigin === "AI_REASONING" ? "AI reasoning" : "Manual"}</Badge>
                      </div>
                      <p className="mt-2 text-xs font-medium leading-relaxed text-foreground">{need.problem}</p>
                      {need.statusNote ? <p className="mt-1 text-[11px] text-muted-foreground">Review note: {need.statusNote}</p> : null}
                    </div>
                    <div className="text-right text-[10px] text-muted-foreground">
                      Evidence {need.evidenceAt ? timeAgo(need.evidenceAt) : ""}
                      {need.model ? <div>model: {need.model}</div> : null}
                    </div>
                  </div>
                  <div className="grid gap-4 p-4 text-xs lg:grid-cols-2">
                    <div className="space-y-2">
                      <div>
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Evidence</div>
                        <ul className="space-y-1.5">
                          {evidence.map((ev, i) => (
                            <li key={i} className="rounded-md border border-border/60 bg-background/30 px-2.5 py-2 text-[11px] leading-relaxed text-muted-foreground">
                              <span>{ev.observation}</span>
                              {ev.sourceUrl ? (
                                <a href={ev.sourceUrl} target="_blank" rel="noreferrer" className="mt-1 block break-all text-primary hover:underline">
                                  {ev.sourceUrl}
                                </a>
                              ) : null}
                              <span className="mt-1 block text-[10px] text-muted-foreground/80">
                                {ev.sourceType ?? "SOURCE"}
                                {ev.observedAt ? ` · ${formatDateTime(ev.observedAt)}` : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Why it matters</div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">{need.whyItMatters}</p>
                      </div>
                      {need.commercialRelevance ? (
                        <div>
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Commercial relevance</div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">{need.commercialRelevance}</p>
                        </div>
                      ) : null}
                    </div>
                    <div className="space-y-2">
                      <div>
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Recommended solution</div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">{need.recommendedSolution}</p>
                      </div>
                      <div>
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Suggested deliverables</div>
                        <div className="flex flex-wrap gap-1">
                          {need.recommendedDeliverables.map((d) => (
                            <Badge key={d} tone="muted">{d}</Badge>
                          ))}
                        </div>
                      </div>
                      {need.aiExplanation ? (
                        <div>
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">AI explanation</div>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">{need.aiExplanation}</p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <details className="border-t border-border/60">
                    <summary className="cursor-pointer px-4 py-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground">
                      Review this finding (confirm, reject or modify)
                    </summary>
                    <form action={updateNeedStatusAction} className="grid gap-3 border-t border-border/50 p-4 md:grid-cols-3">
                      <input type="hidden" name="needId" value={need.id} />
                      <input type="hidden" name="projectId" value={project.id} />
                      <div>
                        <label className={labelClass}>Decision</label>
                        <select name="status" defaultValue={need.status === "SUGGESTED" ? "CONFIRMED" : need.status} className={`${selectClass} mt-1 h-8 text-xs`}>
                          <option value="SUGGESTED">Reset to suggested</option>
                          <option value="CONFIRMED">Confirm finding</option>
                          <option value="REJECTED">Reject finding</option>
                          <option value="MODIFIED">Modify finding</option>
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className={labelClass}>Review note</label>
                        <input name="statusNote" defaultValue={need.statusNote ?? ""} placeholder="Optional note about your review" className={`${inputClass} mt-1 h-8 text-xs`} />
                      </div>
                      <div className="md:col-span-3">
                        <label className={labelClass}>Problem (edit when choosing Modify)</label>
                        <textarea name="problem" rows={2} defaultValue={need.problem} className={`${textareaClass} mt-1 text-xs`} />
                      </div>
                      <div className="md:col-span-3">
                        <label className={labelClass}>Recommended solution (edit when choosing Modify)</label>
                        <textarea name="recommendedSolution" rows={2} defaultValue={need.recommendedSolution} className={`${textareaClass} mt-1 text-xs`} />
                      </div>
                      <div className="md:col-span-3">
                        <label className={labelClass}>Deliverables (comma separated, used when choosing Modify)</label>
                        <input name="recommendedDeliverables" defaultValue={need.recommendedDeliverables.join(", ")} className={`${inputClass} mt-1 h-8 text-xs`} />
                      </div>
                      <div className="md:col-span-3">
                        <SubmitButton variant="primary" pendingLabel="Saving review…">
                          Save review
                        </SubmitButton>
                      </div>
                    </form>
                  </details>
                </Card>
              );
            })
          )}

          <Card>
            <CardHeader title="Add a manually verified need" description="Record an observation you verified yourself with a source URL. Manual needs are marked verified and confirmed." />
            <details>
              <summary className="cursor-pointer px-4 py-3 text-xs font-medium text-primary hover:underline">
                <Plus className="mr-1 inline h-3.5 w-3.5" />
                New manual need
              </summary>
              <form action={addManualHunterNeedAction} className="grid gap-3 border-t border-border/60 p-4 md:grid-cols-3">
                <input type="hidden" name="projectId" value={project.id} />
                <div>
                  <label className={labelClass}>Service *</label>
                  <select name="serviceCategory" required className={`${selectClass} mt-1 h-8 text-xs`}>
                    {SERVICE_CATALOG.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Commercial priority</label>
                  <select name="commercialPriority" defaultValue="MEDIUM" className={`${selectClass} mt-1 h-8 text-xs`}>
                    <option value="HIGH">High</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LOW">Low</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Source URL *</label>
                  <input name="sourceUrl" type="url" required placeholder="https://…" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div className="md:col-span-3">
                  <label className={labelClass}>Problem / observation *</label>
                  <textarea name="problem" required rows={2} className={`${textareaClass} mt-1 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Why it matters</label>
                  <textarea name="whyItMatters" rows={2} className={`${textareaClass} mt-1 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Recommended solution</label>
                  <textarea name="recommendedSolution" rows={2} className={`${textareaClass} mt-1 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Deliverables (comma separated)</label>
                  <input name="recommendedDeliverables" className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div className="md:col-span-3">
                  <SubmitButton variant="primary" pendingLabel="Adding…">
                    Add verified need
                  </SubmitButton>
                </div>
              </form>
            </details>
          </Card>
        </div>
      ) : null}

      {tab === "ai" ? (
        <div className="space-y-4">
          {!profile?.aiAnalysis && !latestReport ? (
            <Card>
              <EmptyState
                title="No AI research report yet"
                description="AI research produces a structured report on business model, product maturity, growth signals, budget indicators, weaknesses, objections and recommended approach. It requires an OpenRouter-compatible API key and a research run."
              />
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader
                  title={
                    <span className="inline-flex items-center gap-1.5">
                      <Brain className="h-3.5 w-3.5 text-purple-300" />
                      AI research report
                    </span>
                  }
                  description={`Model ${latestReport?.model ?? profile?.aiModel ?? "—"} · generated ${profile?.aiAnalysisAt ? formatDateTime(profile.aiAnalysisAt) : "—"} · clearly separated from verified source data.`}
                  actions={
                    <Badge tone={confidenceTone(String(researchReport.confidence ?? "LOW"))}>
                      {confidenceTone(String(researchReport.confidence ?? "LOW")) === "success" ? "High confidence" : `${researchReport.confidence ?? "LOW"} confidence`}
                    </Badge>
                  }
                />
                <div className="grid gap-4 p-4 text-xs md:grid-cols-2">
                  <ReportText label="Overview" value={researchReport.overview} />
                  <ReportText label="Business model" value={researchReport.businessModel} />
                  <ReportText label="Product maturity" value={researchReport.productMaturity} />
                  <ReportText label="Funding & budget indicators" value={researchReport.fundingAndBudgetIndicators} />
                  <ReportList label="Current growth signals" items={asStringArray(researchReport.currentGrowthSignals)} />
                  <ReportList label="Identified weaknesses" items={asStringArray(researchReport.identifiedWeaknesses)} />
                  <ReportList label="Potential service opportunities" items={asStringArray(researchReport.potentialServiceOpportunities)} />
                  <ReportList label="Potential objections" items={asStringArray(researchReport.potentialObjections)} />
                  <ReportText label="Commercial assessment" value={researchReport.commercialAssessment} />
                  <ReportText label="Recommended approach" value={researchReport.recommendedApproach} />
                </div>
                {(() => {
                  const rec = asRecord(researchReport.recommendedContact);
                  if (!rec.role && !rec.reason) return null;
                  return (
                    <div className="border-t border-border/60 px-4 py-3 text-[11px]">
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">AI-recommended contact profile</div>
                      <div className="text-xs font-medium text-foreground">{String(rec.role ?? "")}</div>
                      {rec.reason ? <p className="mt-1 text-muted-foreground">{String(rec.reason)}</p> : null}
                    </div>
                  );
                })()}
              </Card>

              <div className="grid gap-4 lg:grid-cols-3">
                <Card>
                  <CardHeader title="Verified facts" description="Directly observed from collected sources." />
                  <div className="p-4 text-[11px]">
                    {asStringArray(researchReport.verifiedFacts).length === 0 ? (
                      <span className="text-muted-foreground">No verified facts listed.</span>
                    ) : (
                      <ul className="space-y-1.5 text-muted-foreground">
                        {asStringArray(researchReport.verifiedFacts).map((f, i) => (
                          <li key={i}>· {f}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>
                <Card>
                  <CardHeader title="Inferences" description="Reasoned interpretations, not confirmed facts." />
                  <div className="p-4 text-[11px]">
                    {asStringArray(researchReport.inferences).length === 0 ? (
                      <span className="text-muted-foreground">No inferences listed.</span>
                    ) : (
                      <ul className="space-y-1.5 text-muted-foreground">
                        {asStringArray(researchReport.inferences).map((f, i) => (
                          <li key={i}>· {f}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>
                <Card>
                  <CardHeader title="Unknowns" description="Evidence gaps to verify before outreach." />
                  <div className="p-4 text-[11px]">
                    {asStringArray(researchReport.unknowns).length === 0 ? (
                      <span className="text-muted-foreground">No unknowns listed.</span>
                    ) : (
                      <ul className="space-y-1.5 text-muted-foreground">
                        {asStringArray(researchReport.unknowns).map((f, i) => (
                          <li key={i}>· {f}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </Card>
              </div>
            </>
          )}
        </div>
      ) : null}

      {tab === "signals" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              Recent announcements, funding, partnerships, launches, hiring, release and monitored change signals. Every
              signal links to its source and preserves its detection timestamp.
            </p>
            <Link href="/hunter/signals" className={buttonClass({ variant: "outline", size: "sm" })}>
              <Activity className="h-3.5 w-3.5" />
              Monitoring feed
            </Link>
          </div>
          {project.hunterSignals.length === 0 ? (
            <Card>
              <EmptyState
                title="No signals recorded yet"
                description="Research and monitoring ingest project blog/RSS feeds, GitHub releases, exchange announcements and stored funding/launch facts. Enable monitoring under Hunter Settings → Automation."
              />
            </Card>
          ) : (
            <Card>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-xs">
                  <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                    <tr>
                      <th className="px-4 py-2 font-medium">Type</th>
                      <th className="px-4 py-2 font-medium">Signal</th>
                      <th className="px-4 py-2 font-medium">Importance</th>
                      <th className="px-4 py-2 font-medium">Published</th>
                      <th className="px-4 py-2 font-medium">Detected</th>
                      <th className="px-4 py-2 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {project.hunterSignals.map((s) => (
                      <tr key={s.id} className="border-b border-border/40 align-top">
                        <td className="px-4 py-2.5">
                          <Badge tone="info">{HUNTER_SIGNAL_TYPES[s.type] ?? s.type}</Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{s.title}</div>
                          {s.description ? <p className="mt-0.5 text-[11px] text-muted-foreground">{s.description}</p> : null}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge tone={importanceTone(s.importance)}>{s.importance}</Badge>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{s.publishedAt ? formatDate(s.publishedAt) : "—"}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">{timeAgo(s.detectedAt)}</td>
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
            </Card>
          )}
        </div>
      ) : null}

      {tab === "crm" ? (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="Deal & follow-up"
                description="Independent Opportunity Hunter pipeline — separate from Hotcoin Prospector CRM records."
                actions={
                  <Link href="/hunter/pipeline" className="text-[11px] text-primary hover:underline">
                    Open pipeline
                  </Link>
                }
              />
              <form action={saveHunterDealAction} className="grid gap-3 p-4 md:grid-cols-3">
                <input type="hidden" name="projectId" value={project.id} />
                <div>
                  <label className={labelClass}>Pipeline stage</label>
                  <select name="stage" defaultValue={deal?.stage ?? "DISCOVERED"} className={`${selectClass} mt-1 h-8 text-xs`}>
                    {HUNTER_PIPELINE_STAGES.map((stage) => (
                      <option key={stage} value={stage}>
                        {HUNTER_PIPELINE_LABELS[stage]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Contact person</label>
                  <select name="contactId" defaultValue={deal?.contactId ?? profile?.recommendedContactId ?? ""} className={`${selectClass} mt-1 h-8 text-xs`}>
                    <option value="">No specific contact</option>
                    {project.contacts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.position ? ` — ${c.position}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Contact channel</label>
                  <input name="contactChannel" defaultValue={deal?.contactChannel ?? profile?.bestContactChannel ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Recommended service</label>
                  <select name="recommendedService" defaultValue={deal?.recommendedService ?? profile?.primaryService ?? ""} className={`${selectClass} mt-1 h-8 text-xs`}>
                    <option value="">—</option>
                    {SERVICE_CATALOG.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelClass}>Expected budget (USD)</label>
                  <input name="expectedBudget" type="number" min={0} step="100" defaultValue={deal?.expectedBudget ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Quoted amount (USD)</label>
                  <input name="quotedAmount" type="number" min={0} step="100" defaultValue={deal?.quotedAmount ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Next follow-up</label>
                  <input name="nextFollowUpAt" type="date" defaultValue={dateInput(deal?.nextFollowUpAt)} className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div className="md:col-span-2">
                  <label className={labelClass}>Project scope</label>
                  <textarea name="projectScope" rows={2} defaultValue={deal?.projectScope ?? ""} className={`${textareaClass} mt-1 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Outcome / deal status</label>
                  <input name="outcome" defaultValue={deal?.outcome ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div>
                  <label className={labelClass}>Lost reason (if rejected)</label>
                  <input name="lostReason" defaultValue={deal?.lostReason ?? ""} className={`${inputClass} mt-1 h-8 text-xs`} />
                </div>
                <div className="md:col-span-3">
                  <label className={labelClass}>Add note</label>
                  <textarea name="notes" rows={2} placeholder="Notes are appended with the current date; existing notes are preserved." className={`${textareaClass} mt-1 text-xs`} />
                </div>
                {deal?.notes ? (
                  <div className="md:col-span-3">
                    <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Saved notes</div>
                    <pre className="whitespace-pre-wrap rounded-md border border-border/60 bg-background/30 p-2.5 font-sans text-[11px] text-muted-foreground">{deal.notes}</pre>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2 md:col-span-3">
                  <SubmitButton variant="primary" pendingLabel="Saving deal…">
                    Save deal
                  </SubmitButton>
                  <span className="text-[10px] text-muted-foreground">
                    {deal?.firstContactAt ? `First contact ${formatDate(deal.firstContactAt)} · ` : ""}
                    {deal?.lastContactAt ? `Last contact ${formatDate(deal.lastContactAt)} · ` : ""}
                    {deal?.closedAt ? `Closed ${formatDate(deal.closedAt)}` : ""}
                  </span>
                </div>
              </form>
            </Card>

            <Card>
              <CardHeader title="Deal summary" description="Current CRM state for this project." />
              <div className="space-y-2 p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Stage</span>
                  <Badge tone={deal?.stage === "CLIENT_WON" ? "success" : deal?.stage === "REJECTED" ? "danger" : "info"}>
                    {HUNTER_PIPELINE_LABELS[deal?.stage ?? "DISCOVERED"] ?? "Discovered"}
                  </Badge>
                </div>
                <DetailRow label="Expected budget" value={formatUsd(deal?.expectedBudget ?? null)} />
                <DetailRow label="Quoted amount" value={formatUsd(deal?.quotedAmount ?? null)} />
                <DetailRow label="Next follow-up" value={deal?.nextFollowUpAt ? formatDate(deal.nextFollowUpAt) : "—"} />
                <DetailRow label="Last contact" value={deal?.lastContactAt ? formatDate(deal.lastContactAt) : "—"} />
                <DetailRow label="Recommended service" value={serviceLabel(deal?.recommendedService ?? profile?.primaryService)} />
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  Never send outreach automatically. Generate a draft, copy it, send from your own account, then mark it
                  as sent. Incoming replies can be logged here.
                </p>
              </div>
            </Card>
          </div>

          <PitchGenerator
            projectId={project.id}
            contacts={project.contacts.map((c) => ({
              id: c.id,
              name: c.name,
              position: c.position,
              roleCategory: c.roleCategory,
              xUsername: c.xUsername,
              isDecisionMaker: c.isDecisionMaker,
            }))}
            serviceOptions={pitchServiceOptions}
            defaultService={defaultService}
            defaultContactId={profile?.recommendedContactId ?? null}
            aiConfigured={Boolean(aiConfig.key)}
          />

          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5 text-primary" />
                  Conversation & outreach history
                </span>
              }
              description={`${project.hunterOutreaches.length} message${project.hunterOutreaches.length === 1 ? "" : "s"} · Opportunity Hunter history only (Hotcoin outreach is tracked separately).`}
            />
            {project.hunterOutreaches.length === 0 ? (
              <EmptyState
                title="No outreach yet"
                description="Generate an AI pitch draft above or log a manual conversation message below. Nothing is sent automatically."
              />
            ) : (
              <div className="divide-y divide-border/50">
                {project.hunterOutreaches.map((o) => (
                  <div key={o.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={o.direction === "INBOUND" ? "info" : "muted"}>{o.direction}</Badge>
                        <Badge
                          tone={
                            o.status === "DRAFT"
                              ? "warning"
                              : o.status === "SENT"
                                ? "info"
                                : o.status === "REPLIED"
                                  ? "success"
                                  : "muted"
                          }
                        >
                          {o.status}
                        </Badge>
                        <Badge tone="muted">{HUNTER_CHANNEL_LABELS[o.channel] ?? o.channel}</Badge>
                        {o.pitchType ? <Badge tone="purple">{o.pitchType}</Badge> : null}
                        {o.tone ? <Badge tone="muted">{o.tone}</Badge> : null}
                        {o.serviceCategory ? <Badge tone="info">{serviceLabel(o.serviceCategory)}</Badge> : null}
                        {o.aiGenerated ? <Badge tone="purple">AI draft</Badge> : null}
                        {o.contactId ? (
                          <span className="text-[11px] text-muted-foreground">
                            → {project.contacts.find((c) => c.id === o.contactId)?.name ?? "contact"}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {formatDateTime(o.createdAt)}
                        {o.sentAt ? ` · sent ${timeAgo(o.sentAt)}` : ""}
                        {o.repliedAt ? ` · replied ${timeAgo(o.repliedAt)}` : ""}
                        {o.model ? ` · ${o.model}` : ""}
                      </div>
                    </div>
                    {o.subject ? <div className="mt-2 text-xs font-medium">Subject: {o.subject}</div> : null}
                    <pre className="mt-2 whitespace-pre-wrap rounded-md border border-border/60 bg-background/30 p-3 font-sans text-xs leading-relaxed">{o.message}</pre>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <CopyButton text={o.subject ? `Subject: ${o.subject}\n\n${o.message}` : o.message} label="Copy" />
                      {o.status === "DRAFT" ? (
                        <form action={markHunterOutreachSentAction}>
                          <input type="hidden" name="outreachId" value={o.id} />
                          <input type="hidden" name="projectId" value={project.id} />
                          <SubmitButton variant="outline" pendingLabel="Updating…">
                            <Send className="h-3.5 w-3.5" />
                            Mark as sent
                          </SubmitButton>
                        </form>
                      ) : null}
                      <form action={updateHunterOutreachStatusAction} className="flex items-center gap-1.5">
                        <input type="hidden" name="outreachId" value={o.id} />
                        <input type="hidden" name="projectId" value={project.id} />
                        <select name="status" defaultValue={o.status} className={`${selectClass} h-8 w-32 text-[11px]`}>
                          <option value="DRAFT">Draft</option>
                          <option value="SENT">Sent</option>
                          <option value="REPLIED">Replied</option>
                          <option value="NO_RESPONSE">No response</option>
                          <option value="CLOSED">Closed</option>
                        </select>
                        <SubmitButton variant="ghost" pendingLabel="…">
                          Update
                        </SubmitButton>
                      </form>
                      <form action={deleteHunterOutreachAction}>
                        <input type="hidden" name="outreachId" value={o.id} />
                        <input type="hidden" name="projectId" value={project.id} />
                        <button type="submit" className={buttonClass({ variant: "ghost", size: "sm", className: "text-danger hover:text-danger" })}>
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </form>
                    </div>
                    {o.notes ? <p className="mt-1.5 text-[11px] text-muted-foreground">Notes: {o.notes}</p> : null}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="Log a conversation message" description="Record an outbound message you sent elsewhere or an inbound reply. Inbound replies advance the deal to Replied." />
            <form action={logHunterOutreachAction} className="grid gap-3 p-4 md:grid-cols-4">
              <input type="hidden" name="projectId" value={project.id} />
              <div>
                <label className={labelClass}>Direction</label>
                <select name="direction" defaultValue="INBOUND" className={`${selectClass} mt-1 h-8 text-xs`}>
                  <option value="INBOUND">Inbound reply</option>
                  <option value="OUTBOUND">Outbound message I sent</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Channel</label>
                <select name="channel" defaultValue="X_DM" className={`${selectClass} mt-1 h-8 text-xs`}>
                  {Object.entries(HUNTER_CHANNEL_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Contact</label>
                <select name="contactId" defaultValue={deal?.contactId ?? ""} className={`${selectClass} mt-1 h-8 text-xs`}>
                  <option value="">Unspecified</option>
                  {project.contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Subject (email)</label>
                <input name="subject" className={`${inputClass} mt-1 h-8 text-xs`} />
              </div>
              <div className="md:col-span-4">
                <label className={labelClass}>Message *</label>
                <textarea name="message" required rows={3} className={`${textareaClass} mt-1 text-xs`} />
              </div>
              <div className="md:col-span-3">
                <label className={labelClass}>Notes</label>
                <input name="notes" className={`${inputClass} mt-1 h-8 text-xs`} />
              </div>
              <div className="flex items-end">
                <SubmitButton variant="primary" pendingLabel="Logging…" className={buttonClass({ variant: "primary", size: "sm", className: "w-full" })}>
                  Log message
                </SubmitButton>
              </div>
            </form>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function MetricBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/60 bg-background/30 px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-xs font-medium text-foreground">{value}</div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "success" | "warning" | "danger" | "info";
}) {
  const toneClass =
    tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning"
        : tone === "danger"
          ? "text-danger"
          : tone === "info"
            ? "text-primary"
            : "text-foreground";
  return (
    <Card className="p-3">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={`mt-1 truncate text-base font-semibold tabular-nums ${toneClass}`}>{value}</div>
    </Card>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 text-[11px]">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="break-words text-right text-foreground">{value}</span>
    </div>
  );
}

function ReportText({ label, value }: { label: string; value: unknown }) {
  const text = typeof value === "string" && value.trim() ? value : "—";
  return (
    <div>
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">{text}</p>
    </div>
  );
}

function ReportList({ label, items }: { label: string; items: string[] }) {
  return (
    <div>
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      {items.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">—</p>
      ) : (
        <ul className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
          {items.map((item, i) => (
            <li key={i}>· {item}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
