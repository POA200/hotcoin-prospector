"use client";

import { useActionState } from "react";
import { Save } from "lucide-react";
import {
  inputClass,
  labelClass,
  selectClass,
  textareaClass,
} from "@/components/ui";
import { SubmitButton } from "@/components/forms/submit-button";
import { HUNTER_CHANNEL_LABELS, HUNTER_CHANNELS } from "@/lib/hunter/constants";
import type {
  HunterDiscoveryDefaults,
  HunterWeights,
  ServiceProfile,
} from "@/lib/hunter/settings";
import type { SimpleActionState } from "@/app/(app)/hunter/action-types";
import {
  saveHunterDiscoverySettingsAction,
  saveHunterProfileAction,
  saveHunterWeightsAction,
} from "@/app/(app)/hunter/settings/actions";

function StateMessage({ state }: { state: SimpleActionState | undefined }) {
  if (!state) return null;
  if (state.error) return <div className="text-[11px] text-danger">{state.error}</div>;
  if (state.ok && state.message) return <div className="text-[11px] text-success">{state.message}</div>;
  return null;
}

export function HunterProfileForm({
  profile,
  ecosystems,
}: {
  profile: ServiceProfile;
  ecosystems: { key: string; label: string }[];
}) {
  const [state, action] = useActionState<SimpleActionState | undefined, FormData>(saveHunterProfileAction, undefined);
  const primary = profile.services.filter((s) => s.tier === "PRIMARY").sort((a, b) => a.priority - b.priority);
  const secondary = profile.services.filter((s) => s.tier === "SECONDARY").sort((a, b) => a.priority - b.priority);
  const ordered = [...primary, ...secondary];

  return (
    <form action={action} className="space-y-5 p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className={labelClass}>Display name / positioning</label>
          <input name="displayName" defaultValue={profile.displayName} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Headline</label>
          <input name="headline" defaultValue={profile.headline} className={`${inputClass} mt-1`} />
        </div>
        <div className="md:col-span-2">
          <label className={labelClass}>Professional summary used by AI</label>
          <textarea name="summary" rows={3} defaultValue={profile.summary} className={`${textareaClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Portfolio URL (optional context for AI)</label>
          <input name="portfolioUrl" type="url" defaultValue={profile.portfolioUrl} placeholder="https://…" className={`${inputClass} mt-1`} />
          <p className="mt-1 text-[10px] text-muted-foreground">Only real portfolio links — AI never invents portfolio projects.</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Experience level</label>
            <select name="experienceLevel" defaultValue={profile.experienceLevel} className={`${selectClass} mt-1`}>
              <option value="JUNIOR">Junior</option>
              <option value="MID">Mid-level</option>
              <option value="SENIOR">Senior</option>
              <option value="LEAD">Lead</option>
              <option value="PRINCIPAL">Principal</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>Remote preference</label>
            <select name="remotePreference" defaultValue={profile.remotePreference} className={`${selectClass} mt-1`}>
              <option value="REMOTE_ONLY">Remote only</option>
              <option value="REMOTE_FRIENDLY">Remote friendly</option>
              <option value="ANY">Any arrangement</option>
            </select>
          </div>
        </div>
        <div className="md:col-span-2">
          <label className={labelClass}>Experience summary</label>
          <textarea name="experienceSummary" rows={2} defaultValue={profile.experienceSummary} className={`${textareaClass} mt-1`} />
        </div>
      </div>

      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Services offered</div>
        <div className="overflow-x-auto rounded-md border border-border/70">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-border/70 bg-background/30 text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">Enabled</th>
                <th className="px-3 py-2 font-medium">Service label (editable)</th>
                <th className="px-3 py-2 font-medium">Tier</th>
                <th className="px-3 py-2 font-medium">Priority</th>
                <th className="px-3 py-2 font-medium">Default description</th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((service) => (
                <tr key={service.key} className="border-b border-border/40">
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      name={`service_${service.key}_enabled`}
                      defaultChecked={service.enabled}
                      aria-label={`Enable ${service.label}`}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      name={`service_${service.key}_label`}
                      defaultValue={service.label}
                      className={`${inputClass} h-8 text-xs`}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select name={`service_${service.key}_tier`} defaultValue={service.tier} className={`${selectClass} h-8 text-xs`}>
                      <option value="PRIMARY">Primary</option>
                      <option value="SECONDARY">Secondary</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input
                      name={`service_${service.key}_priority`}
                      type="number"
                      min={1}
                      max={99}
                      defaultValue={service.priority}
                      className={`${inputClass} h-8 w-20 text-xs`}
                    />
                  </td>
                  <td className="px-3 py-2 text-[11px] text-muted-foreground">{service.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Primary services carry more weight in alignment scoring. Disable services you do not offer so the engine never
          recommends them — AI is only given enabled service keys.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className={labelClass}>Design skills &amp; tools (comma separated)</label>
          <textarea name="designSkills" rows={2} defaultValue={profile.skills.design.join(", ")} className={`${textareaClass} mt-1 text-xs`} />
        </div>
        <div>
          <label className={labelClass}>Development skills &amp; tools (comma separated)</label>
          <textarea name="developmentSkills" rows={2} defaultValue={profile.skills.development.join(", ")} className={`${textareaClass} mt-1 text-xs`} />
        </div>
        <div>
          <label className={labelClass}>Design/creative tools</label>
          <input name="tools" defaultValue={profile.tools.join(", ")} className={`${inputClass} mt-1 text-xs`} />
        </div>
        <div>
          <label className={labelClass}>Preferred roles / engagements (comma separated)</label>
          <input name="roles" defaultValue={profile.roles.join(", ")} className={`${inputClass} mt-1 text-xs`} />
        </div>
        <div>
          <label className={labelClass}>Employment interests (comma separated)</label>
          <input name="employmentInterests" defaultValue={profile.employmentInterests.join(", ")} className={`${inputClass} mt-1 text-xs`} />
        </div>
        <div>
          <label className={labelClass}>Preferred industries (comma separated)</label>
          <input name="preferredIndustries" defaultValue={profile.preferredIndustries.join(", ")} className={`${inputClass} mt-1 text-xs`} />
        </div>
        <div>
          <label className={labelClass}>Preferred project maturity (comma separated)</label>
          <input name="preferredMaturity" defaultValue={profile.preferredMaturity.join(", ")} placeholder="EARLY_STAGE, GROWTH, ESTABLISHED" className={`${inputClass} mt-1 text-xs`} />
        </div>
        <div>
          <label className={labelClass}>Preferred compensation / compensation note</label>
          <input name="preferredCompensation" defaultValue={profile.preferredCompensation} className={`${inputClass} mt-1 text-xs`} />
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Preferred ecosystems</div>
          <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded-md border border-border/70 p-2 text-[11px]">
            {ecosystems.map((eco) => (
              <label key={eco.key} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  name="preferredEcosystems"
                  value={eco.key}
                  defaultChecked={profile.preferredEcosystems.includes(eco.key)}
                />
                {eco.label}
              </label>
            ))}
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">Leave empty for all ecosystems.</p>
        </div>
        <div className="space-y-3">
          <div>
            <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Preferred contact channels</div>
            <div className="flex flex-wrap gap-3 rounded-md border border-border/70 p-2.5 text-[11px]">
              {HUNTER_CHANNELS.map((channel) => (
                <label key={channel} className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    name="preferredContactChannels"
                    value={channel}
                    defaultChecked={profile.preferredContactChannels.includes(channel)}
                  />
                  {HUNTER_CHANNEL_LABELS[channel]}
                </label>
              ))}
            </div>
          </div>
          <div>
            <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Engagement preferences</div>
            <div className="flex flex-wrap gap-4 rounded-md border border-border/70 p-2.5 text-[11px]">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="freelancePreference" defaultChecked={profile.freelancePreference} />
                Freelance / project work
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="fullTimePreference" defaultChecked={profile.fullTimePreference} />
                Full-time remote
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" name="partTimePreference" defaultChecked={profile.partTimePreference} />
                Part-time
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel="Saving & re-scoring…">
          <Save className="h-3.5 w-3.5" />
          Save professional profile
        </SubmitButton>
        <StateMessage state={state} />
      </div>
    </form>
  );
}

export function HunterWeightsForm({
  weights,
  categories,
  total,
}: {
  weights: HunterWeights;
  categories: { key: string; label: string; description: string }[];
  total: number;
}) {
  const [state, action] = useActionState<SimpleActionState | undefined, FormData>(saveHunterWeightsAction, undefined);
  return (
    <form action={action} className="space-y-4 p-4">
      <div className="grid gap-3 md:grid-cols-2">
        {categories.map((cat) => (
          <div key={cat.key} className="rounded-md border border-border/60 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <label className="text-xs font-medium text-foreground">{cat.label}</label>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{cat.description}</p>
              </div>
              <input
                name={`weight_${cat.key}`}
                type="number"
                min={0}
                max={100}
                step="0.5"
                defaultValue={weights[cat.key as keyof HunterWeights]}
                className={`${inputClass} h-8 w-20 text-xs`}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel="Saving & re-scoring…">
          <Save className="h-3.5 w-3.5" />
          Save weights
        </SubmitButton>
        <span className="text-[11px] text-muted-foreground">
          Current total: {total} (normalised to 100 when calculating). Weights are relative, so any positive total works.
        </span>
        <StateMessage state={state} />
      </div>
    </form>
  );
}

export function HunterDiscoverySettingsForm({
  discovery,
  ecosystems,
  categories,
}: {
  discovery: HunterDiscoveryDefaults;
  ecosystems: { key: string; label: string }[];
  categories: string[];
}) {
  const [state, action] = useActionState<SimpleActionState | undefined, FormData>(saveHunterDiscoverySettingsAction, undefined);
  return (
    <form action={action} className="space-y-4 p-4">
      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <label className={labelClass}>Default discovery period</label>
          <select name="period" defaultValue={discovery.period} className={`${selectClass} mt-1`}>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
            <option value="all">All discovered projects</option>
          </select>
        </div>
        <div>
          <label className={labelClass}>Candidate pool (max evaluated)</label>
          <input name="candidatePool" type="number" min={20} max={2000} defaultValue={discovery.candidatePool} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Max projects researched per run</label>
          <input name="maxResearchPerRun" type="number" min={1} max={40} defaultValue={discovery.maxResearchPerRun} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Max ranked results</label>
          <input name="maxResults" type="number" min={5} max={100} defaultValue={discovery.maxResults} className={`${inputClass} mt-1`} />
          <p className="mt-1 text-[10px] text-muted-foreground">Default 30. Results are never padded to fill the list.</p>
        </div>
        <div>
          <label className={labelClass}>Research cache freshness (days)</label>
          <input name="researchFreshnessDays" type="number" min={1} max={90} defaultValue={discovery.researchFreshnessDays} className={`${inputClass} mt-1`} />
        </div>
        <label className="flex items-end gap-2 pb-2 text-[11px]">
          <input type="checkbox" name="reuseCachedResearch" defaultChecked={discovery.reuseCachedResearch} />
          Reuse cached research within freshness window
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <label className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
          <input type="checkbox" name="includeTokens" defaultChecked={discovery.includeTokens} />
          Include token projects
        </label>
        <label className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
          <input type="checkbox" name="includeNonToken" defaultChecked={discovery.includeNonToken} />
          Include non-token projects
        </label>
        <label className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
          <input type="checkbox" name="requireWebsite" defaultChecked={discovery.requireWebsite} />
          Require website
        </label>
        <label className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
          <input type="checkbox" name="withoutWebsite" defaultChecked={discovery.withoutWebsite} />
          Only projects without website
        </label>
        <label className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
          <input type="checkbox" name="requireGithub" defaultChecked={discovery.requireGithub} />
          Require GitHub repository
        </label>
        <label className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
          <input type="checkbox" name="requireFounder" defaultChecked={discovery.requireFounder} />
          Require identifiable founder / decision-maker
        </label>
        <label className="flex items-center gap-2 rounded-md border border-border/60 px-3 py-2 text-[11px]">
          <input type="checkbox" name="requireContactChannel" defaultChecked={discovery.requireContactChannel} />
          Require contact channel
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Default ecosystems (empty = all)</div>
          <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded-md border border-border/70 p-2 text-[11px]">
            {ecosystems.map((eco) => (
              <label key={eco.key} className="flex items-center gap-1.5">
                <input type="checkbox" name="ecosystems" value={eco.key} defaultChecked={discovery.ecosystems.includes(eco.key)} />
                {eco.label}
              </label>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">Default categories (empty = all)</div>
          <div className="grid max-h-40 grid-cols-2 gap-1 overflow-y-auto rounded-md border border-border/70 p-2 text-[11px]">
            {categories.map((cat) => (
              <label key={cat} className="flex items-center gap-1.5">
                <input type="checkbox" name="categories" value={cat} defaultChecked={discovery.categories.includes(cat)} />
                {cat}
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2 rounded-md border border-border/60 p-3">
          <div className="text-xs font-semibold">Evidence &amp; AI research</div>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="pagespeedEnabled" defaultChecked={discovery.pagespeedEnabled} />
            Run PageSpeed Insights when key is configured
          </label>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="pagespeedDesktop" defaultChecked={discovery.pagespeedDesktop} />
            Also run desktop PageSpeed (uses extra quota)
          </label>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="aiReasoningEnabled" defaultChecked={discovery.aiReasoningEnabled} />
            AI opportunity reasoning &amp; research report (evidence-gated)
          </label>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="discoverFromGitHub" defaultChecked={discovery.discoverFromGitHub} />
            Discover projects from GitHub repository search
          </label>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="discoverFromCoinPaprika" defaultChecked={discovery.discoverFromCoinPaprika} />
            Discover new projects from CoinPaprika
          </label>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="discoverFromGitcoin" defaultChecked={discovery.discoverFromGitcoin} />
            Discover grant-funded projects from Gitcoin feed (when configured)
          </label>
        </div>
        <div className="space-y-3 rounded-md border border-border/60 p-3">
          <div className="text-xs font-semibold">Automation &amp; monitoring</div>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="autoDiscoveryEnabled" defaultChecked={discovery.autoDiscoveryEnabled} />
            Automatic discovery runs (scheduler / cron / job runner)
          </label>
          <div>
            <label className={labelClass}>Discovery frequency</label>
            <select name="autoDiscoveryFrequencyHours" defaultValue={String(discovery.autoDiscoveryFrequencyHours)} className={`${selectClass} mt-1 h-8 text-xs`}>
              <option value="12">Every 12 hours</option>
              <option value="24">Every 24 hours</option>
              <option value="48">Every 48 hours</option>
              <option value="72">Every 72 hours</option>
              <option value="168">Weekly</option>
            </select>
          </div>
          <label className="flex items-center gap-2 text-[11px]">
            <input type="checkbox" name="monitorEnabled" defaultChecked={discovery.monitorEnabled} />
            Monitor researched projects for new developments
          </label>
          <div>
            <label className={labelClass}>Monitoring frequency</label>
            <select name="monitorFrequencyHours" defaultValue={String(discovery.monitorFrequencyHours)} className={`${selectClass} mt-1 h-8 text-xs`}>
              <option value="6">Every 6 hours</option>
              <option value="12">Every 12 hours</option>
              <option value="24">Every 24 hours</option>
              <option value="48">Every 48 hours</option>
              <option value="168">Weekly</option>
            </select>
          </div>
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Scheduled runs are processed by <code>npm run scheduler</code>, <code>npm run jobs:run</code>, or the
            <code> /api/cron/hunter</code> endpoint. Manual runs always work without automation enabled.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel="Saving…">
          <Save className="h-3.5 w-3.5" />
          Save discovery &amp; automation settings
        </SubmitButton>
        <StateMessage state={state} />
      </div>
    </form>
  );
}
