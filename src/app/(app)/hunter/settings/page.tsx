import Link from "next/link";
import { Bot, FileSearch, Plug, Scale, Settings2, SlidersHorizontal, UserRound, Workflow } from "lucide-react";
import { listIntegrations } from "@/lib/integrations";
import {
  HUNTER_WEIGHT_CATEGORIES,
  getHunterSettings,
  hunterWeightTotal,
} from "@/lib/hunter/settings";
import { HUNTER_CATEGORIES, HUNTER_ECOSYSTEMS } from "@/lib/hunter/constants";
import { Badge, Card, CardHeader, buttonClass, integrationLabel, integrationTone } from "@/components/ui";
import {
  HunterDiscoverySettingsForm,
  HunterProfileForm,
  HunterWeightsForm,
} from "@/components/hunter/settings-forms";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const KEY_PROVIDERS = ["openrouter", "github", "pagespeed", "etherscan", "alchemy", "feeds", "cryptolisting", "coinpaprika"] as const;

export default async function HunterSettingsPage() {
  const [settings, integrations, trackedProjects] = await Promise.all([
    getHunterSettings(),
    listIntegrations(),
    prisma.hunterProfile.count(),
  ]);
  const byId = new Map(integrations.map((i) => [i.id, i]));
  const ecosystems = Object.entries(HUNTER_ECOSYSTEMS).map(([key, label]) => ({ key, label }));
  const weightCategories = HUNTER_WEIGHT_CATEGORIES.map((c) => ({
    key: c.key,
    label: c.label,
    description: c.description,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="inline-flex items-center gap-2 text-xl font-semibold tracking-tight md:text-2xl">
            <Settings2 className="h-5 w-5 text-purple-300" />
            Opportunity Hunter Settings
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
            Configure your professional profile, service priorities, opportunity scoring weights, discovery filters,
            research behaviour and automation. Changes to your profile or weights immediately re-score{" "}
            {trackedProjects} tracked project{trackedProjects === 1 ? "" : "s"} from stored evidence without new API
            calls.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/integrations" className={buttonClass({ variant: "outline", size: "sm" })}>
            <Plug className="h-3.5 w-3.5" />
            Data sources &amp; API keys
          </Link>
          <Link href="/hunter" className={buttonClass({ variant: "ghost", size: "sm" })}>
            Hunter dashboard
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {[
          ["profile", "Professional profile", UserRound],
          ["weights", "Scoring weights", Scale],
          ["discovery", "Discovery & automation", SlidersHorizontal],
        ].map(([id, label, Icon]) => {
          const I = Icon as typeof UserRound;
          return (
            <a
              key={id as string}
              href={`#${id}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-card/60 px-3 py-1 text-muted-foreground hover:border-primary/40 hover:text-foreground"
            >
              <I className="h-3 w-3" />
              {label as string}
            </a>
          );
        })}
      </div>

      <Card className="p-3.5">
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <Bot className="h-3.5 w-3.5 text-primary" />
            Evidence sources status:
          </span>
          {KEY_PROVIDERS.map((id) => {
            const provider = byId.get(id);
            if (!provider) return null;
            return (
              <Link key={id} href="/integrations" className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/40 px-2 py-1 hover:border-primary/40">
                <span>{provider.label.replace(" (AI Research)", "").replace(" REST API", "").replace(" API (V2 multichain)", "")}</span>
                <Badge tone={integrationTone(provider.status)}>{integrationLabel(provider.status)}</Badge>
              </Link>
            );
          })}
          <span className="text-muted-foreground">Disabled or unconfigured sources are skipped gracefully.</span>
        </div>
      </Card>

      <section id="profile" className="scroll-mt-20 space-y-3">
        <div className="flex items-center gap-2">
          <UserRound className="h-4 w-4 text-purple-300" />
          <h2 className="text-base font-semibold tracking-tight">Professional service profile</h2>
        </div>
        <p className="text-xs text-muted-foreground">
          This profile drives alignment scoring, which services the AI is allowed to recommend and which evidence counts
          as a fit. Be accurate — do not claim skills or portfolio work you cannot back up.
        </p>
        <Card>
          <CardHeader
            title="Services, skills, preferences & portfolio"
            description="Editable at any time. Primary services (Graphic Design & Branding, UI/UX Design, Frontend Development, Website & Landing Page Development) are prioritised; secondary services (Marketing & Creative, Social Media, Community, Business Development, Growth Outreach) also contribute."
          />
          <HunterProfileForm profile={settings.profile} ecosystems={ecosystems} />
        </Card>
      </section>

      <section id="weights" className="scroll-mt-20 space-y-3">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-purple-300" />
          <h2 className="text-base font-semibold tracking-tight">Opportunity scoring weights</h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Transparent 0–100 scoring across seven criteria. Classification bands are fixed: 85–100 Excellent, 70–84
          Strong, 55–69 Potential, 40–54 Weak, 0–39 Not Recommended. A project qualifies only when score ≥ 55, at least
          one evidenced service need exists and legitimacy evidence is sufficient.
        </p>
        <Card>
          <CardHeader
            title="Scoring model"
            description="Default weighting: alignment 25, service needs 20, legitimacy 15, commercial potential 15, activity & growth 10, decision-makers 10, contact accessibility 5."
          />
          <HunterWeightsForm
            weights={settings.weights}
            categories={weightCategories}
            total={hunterWeightTotal(settings.weights)}
          />
        </Card>
      </section>

      <section id="discovery" className="scroll-mt-20 space-y-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-purple-300" />
          <h2 className="text-base font-semibold tracking-tight">Discovery, research & automation</h2>
        </div>
        <p className="text-xs text-muted-foreground">
          Defaults for discovery runs, how much research budget each run spends, evidence collectors and scheduled
          monitoring. Manual runs can override these on the Discovery page.
        </p>
        <Card>
          <CardHeader
            title="Discovery and monitoring defaults"
            description="A failed provider never stops a run; errors are recorded per run. Top 30 is a target, never padded."
          />
          <HunterDiscoverySettingsForm
            discovery={settings.discovery}
            ecosystems={ecosystems}
            categories={[...HUNTER_CATEGORIES]}
          />
        </Card>
        <Card className="p-3.5 text-[11px] leading-relaxed text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
            <Workflow className="h-3.5 w-3.5 text-primary" />
            Automation endpoints
          </div>
          <p className="mt-1.5">
            <code>POST /api/cron/hunter</code> (Authorization: Bearer CRON_SECRET) enqueues and processes due
            scheduled discovery/monitoring jobs. <code>npm run scheduler</code> runs the same loop continuously, and{" "}
            <code>npm run hunter:discover -- --once</code> / <code>npm run hunter:monitor -- --once</code> run a single
            job locally. You can also trigger manual discovery and monitoring from their pages.
          </p>
          <div className="mt-2 flex flex-wrap gap-3">
            <Link href="/hunter/discovery" className="inline-flex items-center gap-1 text-primary hover:underline">
              <FileSearch className="h-3 w-3" />
              Discovery runs
            </Link>
            <Link href="/hunter/signals" className="inline-flex items-center gap-1 text-primary hover:underline">
              Signals &amp; monitoring
            </Link>
          </div>
        </Card>
      </section>
    </div>
  );
}
