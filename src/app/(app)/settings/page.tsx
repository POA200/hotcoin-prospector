import Link from "next/link";
import {
  Ban,
  BookOpen,
  Globe2,
  KeyRound,
  Plug,
  Scale,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { listIntegrations } from "@/lib/integrations";
import { getSettings, DEFAULT_WEIGHTS, SCORING_CATEGORIES, DEFAULT_SCAN_SETTINGS } from "@/lib/settings";
import { getPlatformSettings } from "@/lib/hunter/settings";
import {
  Badge,
  Card,
  CardHeader,
  buttonClass,
  inputClass,
  integrationLabel,
  integrationTone,
  labelClass,
  selectClass,
} from "@/components/ui";
import { ProviderKeyControls, ScanSettingsForm, WeightsForm } from "@/components/settings/settings-forms";
import { PlatformSettingsForm } from "@/components/settings/platform-form";
import { CHAIN_LABELS, formatDateTime, timeAgo } from "@/lib/utils";
import { addBlacklistAction, deleteBlacklistAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [integrations, settings, blacklist, platform] = await Promise.all([
    listIntegrations(),
    getSettings(),
    prisma.blacklistEntry.findMany({ orderBy: { createdAt: "desc" } }),
    getPlatformSettings(),
  ]);

  const chains = Object.entries(CHAIN_LABELS).map(([value, label]) => ({ value, label }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight md:text-2xl">Global Settings</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Platform identity, shared data sources, Hotcoin Prospector scoring and discovery settings, and permanent
          exclusions. Opportunity Hunter has its own service profile, scoring weights and automation settings under{" "}
          <Link href="/hunter/settings" className="text-primary hover:underline">
            Opportunity Hunter Settings
          </Link>
          . API keys are encrypted at rest and never exposed to the browser after saving.
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          ["platform", "Platform"],
          ["integrations", "Data sources"],
          ["scoring", "Hotcoin scoring"],
          ["scan", "Hotcoin discovery"],
          ["blacklist", "Exclusions"],
        ].map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="rounded-full border border-border/80 bg-card/60 px-3 py-1 text-muted-foreground hover:border-primary/40 hover:text-foreground"
          >
            {label}
          </a>
        ))}
      </div>

      <section id="platform" className="space-y-3 scroll-mt-20">
        <div className="flex items-center gap-2">
          <Globe2 className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold tracking-tight">Platform identity & feeds</h2>
        </div>
        <Card>
          <CardHeader
            title="ORBIT Intelligence platform"
            description="Platform name and shared public feed configuration. Dedicated data-source management (enable/disable, keys, limits, status) lives under Data Sources."
            actions={
              <div className="flex flex-wrap gap-2">
                <Link href="/integrations" className={buttonClass({ variant: "outline", size: "sm" })}>
                  <Plug className="h-3.5 w-3.5" />
                  Manage data sources
                </Link>
                <Link href="/hunter/settings" className={buttonClass({ variant: "ghost", size: "sm" })}>
                  <Sparkles className="h-3.5 w-3.5" />
                  Hunter settings
                </Link>
              </div>
            }
          />
          <PlatformSettingsForm platform={platform} />
        </Card>
      </section>

      <section id="integrations" className="space-y-3 scroll-mt-20">
        <div className="flex items-center gap-2">
          <Plug className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold tracking-tight">Shared Data Sources &amp; API Keys</h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Public data providers work without keys where noted. Optional API keys unlock higher limits or AI features.
          Keys entered here are stored encrypted with AES-256-GCM; environment variables remain a fallback.
        </p>
        <div className="grid gap-3 lg:grid-cols-2">
          {integrations.map((provider) => (
            <Card key={provider.id} className="flex flex-col">
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 px-4 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold tracking-tight">{provider.label}</h3>
                    <Badge tone="muted">{provider.category}</Badge>
                    {provider.requiresKey ? <Badge tone="warning">Key optional/required</Badge> : <Badge tone="success">No key required</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{provider.description}</p>
                </div>
                <Badge tone={integrationTone(provider.status)}>{integrationLabel(provider.status)}</Badge>
              </div>
              <div className="flex flex-1 flex-col gap-3 px-4 py-3">
                <div className="grid gap-1 text-[11px] text-muted-foreground sm:grid-cols-2">
                  <div>
                    <span className="text-muted-foreground/80">Key source: </span>
                    <span className="text-foreground">
                      {provider.keySource === "db"
                        ? `Encrypted in database (${provider.keyHint ?? "••••"})`
                        : provider.keySource === "env"
                          ? `Environment variable${provider.envVar ? ` (${provider.envVar})` : ""}`
                          : provider.requiresKey
                            ? "Not configured"
                            : "Not needed"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground/80">Last checked: </span>
                    <span className="text-foreground">
                      {provider.lastCheckedAt ? `${timeAgo(provider.lastCheckedAt)} (${formatDateTime(provider.lastCheckedAt)})` : "Never"}
                    </span>
                  </div>
                  {provider.lastSuccessAt ? (
                    <div>
                      <span className="text-muted-foreground/80">Last success: </span>
                      <span className="text-foreground">{timeAgo(provider.lastSuccessAt)}</span>
                    </div>
                  ) : null}
                  {provider.latencyMs !== null ? (
                    <div>
                      <span className="text-muted-foreground/80">Latency: </span>
                      <span className="text-foreground">{provider.latencyMs} ms</span>
                    </div>
                  ) : null}
                  {provider.freeTier ? (
                    <div className="sm:col-span-2">
                      <span className="text-muted-foreground/80">Pricing / limits: </span>
                      <span className="text-foreground">{provider.freeTier}</span>
                    </div>
                  ) : null}
                  {provider.envVar ? (
                    <div className="sm:col-span-2">
                      <span className="text-muted-foreground/80">Fallback env var: </span>
                      <code className="text-foreground">{provider.envVar}</code>
                    </div>
                  ) : null}
                </div>
                {provider.lastError ? (
                  <div className="rounded-md border border-danger/30 bg-danger/8 px-2.5 py-1.5 text-[11px] text-danger">
                    Last error: {provider.lastError}
                  </div>
                ) : null}
                <div className="mt-auto space-y-2">
                  <ProviderKeyControls
                    providerId={provider.id}
                    label={provider.label}
                    configured={provider.configured}
                    hasStoredKey={provider.keySource === "db"}
                  />
                  {provider.docsUrl ? (
                    <Link
                      href={provider.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      <BookOpen className="h-3 w-3" />
                      API documentation
                    </Link>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
        <Card className="p-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <KeyRound className="h-3.5 w-3.5 text-primary" />
            Security note
          </span>{" "}
          Keys are encrypted with <code>APP_ENCRYPTION_KEY</code> (or <code>AUTH_SECRET</code> fallback) before being
          stored in <code>IntegrationState</code>. The UI only ever shows a short hint, never the secret. OpenRouter keys
          are used server-side only for project research and outreach drafts you explicitly trigger.
        </Card>
      </section>

      <section id="scoring" className="space-y-3 scroll-mt-20">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold tracking-tight">Lead Scoring Weights</h2>
        </div>
        <Card>
          <CardHeader
            title="Scoring model"
            description="Weights determine how much each category contributes to the 0–100 lead score. Saving immediately recalculates every project."
          />
          <WeightsForm
            weights={settings.scoring}
            defaults={DEFAULT_WEIGHTS}
            categories={SCORING_CATEGORIES.map((c) => ({ key: c.key, label: c.label, description: c.description }))}
          />
        </Card>
      </section>

      <section id="scan" className="space-y-3 scroll-mt-20">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold tracking-tight">Discovery & Scan Settings</h2>
        </div>
        <Card>
          <CardHeader
            title="Discovery filters and schedule"
            description="Thresholds filter noisy low-quality tokens before they enter the database. Token-age filters only apply when a verified launch date exists."
          />
          <ScanSettingsForm
            scan={{
              frequencyHours: settings.scan.frequencyHours,
              discoveryLimit: settings.scan.discoveryLimit,
              candidatePool: settings.scan.candidatePool,
              minLiquidityUsd: settings.scan.minLiquidityUsd,
              minVolumeUsd: settings.scan.minVolumeUsd,
              minMarketCapUsd: settings.scan.minMarketCapUsd,
              maxMarketCapUsd: settings.scan.maxMarketCapUsd,
              minTokenAgeDays: settings.scan.minTokenAgeDays,
              maxTokenAgeDays: settings.scan.maxTokenAgeDays,
              chains: settings.scan.chains,
              enableGeckoTerminal: settings.scan.enableGeckoTerminal,
              enableDexScreener: settings.scan.enableDexScreener,
              enableCoinGecko: settings.scan.enableCoinGecko,
              enableDefiLlama: settings.scan.enableDefiLlama,
              enrichFromWebsites: settings.scan.enrichFromWebsites,
              autoAiAnalysis: settings.scan.autoAiAnalysis,
              autoAiLimit: settings.scan.autoAiLimit,
            }}
            chains={chains}
          />
          <div className="border-t border-border/60 px-4 py-3 text-[11px] text-muted-foreground">
            Defaults: liquidity ≥ ${DEFAULT_SCAN_SETTINGS.minLiquidityUsd.toLocaleString("en-US")}, 24h volume ≥ $
            {DEFAULT_SCAN_SETTINGS.minVolumeUsd.toLocaleString("en-US")}, market cap $
            {DEFAULT_SCAN_SETTINGS.minMarketCapUsd.toLocaleString("en-US")}–$
            {DEFAULT_SCAN_SETTINGS.maxMarketCapUsd.toLocaleString("en-US")}. Manual scans are available from the
            dashboard and CLI (<code>npm run scan:discover</code>, <code>npm run scan:refresh</code>). Scheduled runs can
            be executed with <code>npm run scheduler</code> or by calling <code>POST /api/scan</code> with a{" "}
            <code>CRON_SECRET</code> bearer token.
          </div>
        </Card>
      </section>

      <section id="blacklist" className="space-y-3 scroll-mt-20">
        <div className="flex items-center gap-2">
          <Ban className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold tracking-tight">Blacklist / Exclusions</h2>
        </div>
        <Card>
          <CardHeader
            title="Permanently excluded projects"
            description="Matching projects are never recommended. By default Pocket Network (POKT) and Nosana (NOS) are excluded."
          />
          {blacklist.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground">No blacklisted projects.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="border-b border-border/70 text-[10px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Name</th>
                    <th className="px-4 py-2 font-medium">Ticker</th>
                    <th className="px-4 py-2 font-medium">Chain / contract</th>
                    <th className="px-4 py-2 font-medium">Reason</th>
                    <th className="px-4 py-2 font-medium">Source</th>
                    <th className="px-4 py-2 font-medium">Added</th>
                    <th className="px-4 py-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {blacklist.map((b) => (
                    <tr key={b.id} className="border-b border-border/40">
                      <td className="px-4 py-2 font-medium">{b.name}</td>
                      <td className="px-4 py-2 font-mono text-[11px]">{b.ticker ?? "—"}</td>
                      <td className="px-4 py-2 text-muted-foreground">
                        {b.chain ? `${b.chain} · ` : ""}
                        {b.contractAddress ?? "—"}
                      </td>
                      <td className="max-w-[240px] px-4 py-2 text-muted-foreground">{b.reason ?? "—"}</td>
                      <td className="px-4 py-2 text-muted-foreground">{b.source}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-muted-foreground">{formatDateTime(b.createdAt)}</td>
                      <td className="px-4 py-2 text-right">
                        <form action={deleteBlacklistAction}>
                          <input type="hidden" name="id" value={b.id} />
                          <button
                            type="submit"
                            className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground hover:border-danger/50 hover:text-danger"
                          >
                            Remove
                          </button>
                        </form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <form action={addBlacklistAction} className="grid gap-3 border-t border-border/60 p-4 md:grid-cols-6">
            <div>
              <label className={labelClass}>Project name</label>
              <input name="name" placeholder="e.g. Example Project" className={`${inputClass} mt-1`} />
            </div>
            <div>
              <label className={labelClass}>Ticker</label>
              <input name="ticker" placeholder="TICKER" className={`${inputClass} mt-1`} />
            </div>
            <div>
              <label className={labelClass}>Chain</label>
              <select name="chain" className={`${selectClass} mt-1`} defaultValue="">
                <option value="">Any</option>
                {chains.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>Contract (optional)</label>
              <input name="contractAddress" className={`${inputClass} mt-1`} />
            </div>
            <div className="md:col-span-2">
              <label className={labelClass}>Reason</label>
              <input name="reason" placeholder="Why exclude this project?" className={`${inputClass} mt-1`} />
            </div>
            <div className="md:col-span-6">
              <button
                type="submit"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                Add to blacklist
              </button>
            </div>
          </form>
        </Card>
      </section>
    </div>
  );
}
