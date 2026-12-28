import Link from "next/link";
import {
  Activity,
  BookOpen,
  CircleSlash,
  Database,
  KeyRound,
  Plug,
  ShieldCheck,
} from "lucide-react";
import { listIntegrations } from "@/lib/integrations";
import {
  Badge,
  Card,
  EmptyState,
  StatCard,
  buttonClass,
  integrationLabel,
  integrationTone,
} from "@/components/ui";
import { DataSourceControls } from "@/components/integrations/data-source-controls";
import { formatDateTime, timeAgo } from "@/lib/utils";
import { toggleDataSourceAction } from "./actions";

export const dynamic = "force-dynamic";

const SETUP_GUIDE: Record<string, string> = {
  coingecko: "Optional demo API key. Create one at coingecko.com/en/api.",
  coinpaprika: "Works without a key; optional key increases limits.",
  github: "Create a fine-grained read-only personal access token at github.com/settings/tokens to lift the 60 req/hour anonymous limit to 5,000 req/hour.",
  pagespeed: "Enable PageSpeed Insights API in Google Cloud Console and paste an API key. Lighthouse audits need this key.",
  etherscan: "Create a free Etherscan API key (V2 multichain supports 60+ EVM chains).",
  alchemy: "Create a free Alchemy app key. Used for token metadata and balance reads.",
  gitcoin: "Configure a public grants feed URL here or in Global Settings (or set GITCOIN_FEED_URL), then enable Gitcoin in Data Sources. Indexer endpoints are not reliably reachable.",
  cryptolisting: "No key needed for the public recent-announcements JSON snapshot and Atom feed.",
  feeds: "No key needed; reads public RSS/Atom feeds discovered on project websites.",
  openrouter: "Required for AI research, opportunity reasoning and pitch generation. Use OpenRouter or set OPENROUTER_BASE_URL to another OpenAI-compatible gateway.",
  xapi: "Optional paid X API access for profile/DM verification. Without it, X profiles stay unverified and DMs are never assumed open.",
  defillama: "Public API without a key.",
  dexscreener: "Public API without a key.",
  geckoterminal: "Public API without a key.",
  hotcoin: "Official Hotcoin public endpoints — no key required.",
};

const CATEGORY_GROUPS: { title: string; description: string; ids: string[] }[] = [
  {
    title: "Cryptocurrency & token discovery",
    description: "Project identity, token discovery, market data and cross-source corroboration.",
    ids: ["dexscreener", "geckoterminal", "coingecko", "coinpaprika", "defillama", "coinmarketcap"],
  },
  {
    title: "Development intelligence",
    description: "Public GitHub repositories, commits, releases and contributors.",
    ids: ["github"],
  },
  {
    title: "Blockchain intelligence",
    description: "Contract verification and on-chain token metadata.",
    ids: ["etherscan", "alchemy"],
  },
  {
    title: "Website quality intelligence",
    description: "Lighthouse performance, accessibility, SEO and technical checks.",
    ids: ["pagespeed"],
  },
  {
    title: "Exchange, announcements & feeds",
    description: "Exchange listing events, official announcements, project blogs and RSS/Atom feeds.",
    ids: ["cryptolisting", "feeds", "hotcoin"],
  },
  {
    title: "Funding & ecosystem intelligence",
    description: "Grant funding and funding-round data where public access allows.",
    ids: ["gitcoin", "cryptorank", "rootdata"],
  },
  {
    title: "AI & contact intelligence",
    description: "AI research and public contact/channel verification.",
    ids: ["openrouter", "xapi"],
  },
];

export default async function IntegrationsPage() {
  const integrations = await listIntegrations();
  const byId = new Map<string, (typeof integrations)[number]>(integrations.map((i) => [String(i.id), i]));
  const enabled = integrations.filter((i) => i.enabled).length;
  const connected = integrations.filter((i) => i.enabled && i.status === "CONNECTED").length;
  const errored = integrations.filter((i) => i.enabled && (i.status === "ERROR" || i.status === "RATE_LIMITED")).length;
  const notConfigured = integrations.filter((i) => i.enabled && !i.configured).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Plug className="h-5 w-5 text-primary" />
            Data Sources & Integrations
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Modular provider architecture shared by Hotcoin Prospector and Web3 Opportunity Hunter. Enable or disable
            each source independently, configure API keys and review what it contributes and its known limitations.
            A failing provider never stops discovery — errors are recorded per provider and shown below.
          </p>
        </div>
        <Link href="/settings" className={buttonClass({ variant: "outline", size: "sm" })}>
          Back to settings
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Providers" value={integrations.length} tone="info" />
        <StatCard label="Enabled" value={enabled} hint={`${integrations.length - enabled} disabled`} />
        <StatCard label="Connected" value={connected} tone="success" />
        <StatCard label="Need key / setup" value={notConfigured} tone={notConfigured > 0 ? "warning" : "default"} />
        <StatCard label="Errors / rate-limited" value={errored} tone={errored > 0 ? "danger" : "success"} />
      </div>

      <Card className="p-3.5 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            Security &amp; compliance
          </span>
          <span>API keys are encrypted at rest (AES-256-GCM) and never returned to the browser after saving.</span>
          <span className="inline-flex items-center gap-1.5">
            <CircleSlash className="h-3.5 w-3.5" />
            Only public data and documented free-tier APIs are used — rate limits and terms are respected.
          </span>
        </div>
      </Card>

      {integrations.length === 0 ? (
        <Card>
          <EmptyState title="No providers registered" description="Provider definitions could not be loaded." />
        </Card>
      ) : (
        CATEGORY_GROUPS.map((group) => {
          const items = group.ids.map((id) => byId.get(id)).filter((i): i is NonNullable<typeof i> => Boolean(i));
          if (items.length === 0) return null;
          return (
            <section key={group.title} className="space-y-3">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-primary" />
                <h2 className="text-base font-semibold tracking-tight">{group.title}</h2>
              </div>
              <p className="text-xs text-muted-foreground">{group.description}</p>
              <div className="grid gap-3 xl:grid-cols-2">
                {items.map((provider) => (
                  <Card key={provider.id} className={`flex flex-col ${provider.enabled ? "" : "opacity-80"}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold tracking-tight">{provider.label}</h3>
                          <Badge tone="muted">{provider.category}</Badge>
                          <Badge tone={integrationTone(provider.status)}>{integrationLabel(provider.status)}</Badge>
                          {provider.requiresKey ? (
                            <Badge tone={provider.configured ? "success" : "warning"}>
                              {provider.configured ? "Key configured" : "Key / setup required"}
                            </Badge>
                          ) : (
                            <Badge tone="success">No key required</Badge>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">{provider.description}</p>
                      </div>
                      <form action={toggleDataSourceAction}>
                        <input type="hidden" name="providerId" value={provider.id} />
                        <input type="hidden" name="enabled" value={provider.enabled ? "false" : "true"} />
                        <button
                          type="submit"
                          className={buttonClass({ variant: provider.enabled ? "ghost" : "primary", size: "sm" })}
                        >
                          {provider.enabled ? "Disable" : "Enable"}
                        </button>
                      </form>
                    </div>

                    <div className="flex flex-1 flex-col gap-3 px-4 py-3">
                      <div className="grid gap-1.5 text-[11px] text-muted-foreground sm:grid-cols-2">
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
                        <div>
                          <span className="text-muted-foreground/80">Last successful request: </span>
                          <span className="text-foreground">
                            {provider.lastSuccessAt ? `${timeAgo(provider.lastSuccessAt)} (${formatDateTime(provider.lastSuccessAt)})` : "Never"}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground/80">Latency: </span>
                          <span className="text-foreground">{provider.latencyMs !== null ? `${provider.latencyMs} ms` : "—"}</span>
                        </div>
                        {provider.freeTier ? (
                          <div className="sm:col-span-2">
                            <span className="text-muted-foreground/80">Free tier: </span>
                            <span className="text-foreground">{provider.freeTier}</span>
                          </div>
                        ) : null}
                        {provider.requestLimits ? (
                          <div className="sm:col-span-2">
                            <span className="text-muted-foreground/80">Request limits: </span>
                            <span className="text-foreground">{provider.requestLimits}</span>
                          </div>
                        ) : null}
                        {provider.envVar ? (
                          <div className="sm:col-span-2">
                            <span className="text-muted-foreground/80">Environment fallback: </span>
                            <code className="text-foreground">{provider.envVar}</code>
                          </div>
                        ) : null}
                      </div>

                      <div>
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Data categories
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {provider.dataCategories.map((cat) => (
                            <Badge key={cat} tone="info">
                              {cat}
                            </Badge>
                          ))}
                        </div>
                      </div>

                      <div className="grid gap-2 rounded-md border border-border/60 bg-background/30 p-2.5 text-[11px] leading-relaxed sm:grid-cols-2">
                        <div>
                          <div className="mb-0.5 font-medium text-foreground">What it contributes</div>
                          <p className="text-muted-foreground">{provider.contributes}</p>
                        </div>
                        <div>
                          <div className="mb-0.5 font-medium text-foreground">Limitations</div>
                          <p className="text-muted-foreground">{provider.limitations}</p>
                        </div>
                      </div>

                      {SETUP_GUIDE[provider.id] ? (
                        <div className="text-[11px] text-muted-foreground">
                          <span className="font-medium text-foreground">Setup: </span>
                          {SETUP_GUIDE[provider.id]}
                        </div>
                      ) : null}

                      {provider.lastError ? (
                        <div className="rounded-md border border-danger/30 bg-danger/8 px-2.5 py-1.5 text-[11px] text-danger">
                          <span className="inline-flex items-center gap-1 font-medium">
                            <Activity className="h-3 w-3" />
                            Last error:
                          </span>{" "}
                          {provider.lastError}
                        </div>
                      ) : null}

                      <div className="mt-auto space-y-2 border-t border-border/50 pt-3">
                        <DataSourceControls
                          providerId={provider.id}
                          label={provider.label}
                          requiresKey={provider.requiresKey}
                          configured={provider.configured}
                          hasStoredKey={provider.keySource === "db"}
                          enabled={provider.enabled}
                        />
                        {provider.docsUrl ? (
                          <Link
                            href={provider.docsUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                          >
                            <BookOpen className="h-3 w-3" />
                            Provider documentation
                          </Link>
                        ) : null}
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          );
        })
      )}

      <Card className="p-3 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <KeyRound className="h-3.5 w-3.5 text-primary" />
          Key storage
        </span>{" "}
        Keys saved here are encrypted with <code>APP_ENCRYPTION_KEY</code> (falling back to <code>AUTH_SECRET</code>) in
        the <code>IntegrationState</code> table. Environment variables remain a fallback, and the UI only shows a short
        key hint. All providers can be disabled individually — discovery skips disabled providers and records provider
        failures without aborting a run.
      </Card>
    </div>
  );
}
