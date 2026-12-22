"use client";

import { useActionState, useEffect, useState } from "react";
import { Loader2, PlugZap, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { buttonClass, inputClass, labelClass, selectClass } from "@/components/ui";
import type { SettingsActionState } from "./types";
import {
  removeProviderKeyAction,
  saveProviderKeyAction,
  saveScanSettingsAction,
  saveWeightsAction,
  testProviderAction,
} from "@/app/(app)/settings/actions";

function StateMessage({ state }: { state: SettingsActionState | undefined }) {
  if (!state) return null;
  if (state.error) {
    return (
      <p className="rounded-md border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">
        {state.error}
      </p>
    );
  }
  if (state.message) {
    return (
      <p className="rounded-md border border-success/35 bg-success/10 px-2.5 py-1.5 text-[11px] text-success">
        {state.message}
      </p>
    );
  }
  return null;
}

export function ProviderKeyControls({
  providerId,
  label,
  configured,
  hasStoredKey,
}: {
  providerId: string;
  label: string;
  configured: boolean;
  hasStoredKey: boolean;
}) {
  const [saveState, saveAction, savePending] = useActionState<SettingsActionState | undefined, FormData>(
    saveProviderKeyAction,
    undefined,
  );
  const [testState, testAction, testPending] = useActionState<SettingsActionState | undefined, FormData>(
    testProviderAction,
    undefined,
  );
  useEffect(() => {
    if (saveState?.ok) toast.success(saveState.message ?? "Saved");
    if (testState?.ok) toast.success(`${label}: ${testState.message}`);
    if (testState?.error) toast.error(`${label}: ${testState.error}`);
  }, [saveState, testState, label]);

  return (
    <div className="space-y-2">
      <form action={saveAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="providerId" value={providerId} />
        <input
          type="password"
          name="apiKey"
          autoComplete="off"
          className={`${inputClass} h-8 max-w-xs text-xs`}
          placeholder={configured ? "Enter a new key to replace…" : "Paste API key (optional for some providers)"}
        />
        <button type="submit" disabled={savePending} className={buttonClass({ size: "sm" })}>
          {savePending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save key
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <form action={testAction}>
          <input type="hidden" name="providerId" value={providerId} />
          <button type="submit" disabled={testPending} className={buttonClass({ variant: "outline", size: "sm" })}>
            {testPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
            {testPending ? "Testing…" : "Test connection"}
          </button>
        </form>
        {hasStoredKey ? (
          <form action={removeProviderKeyAction}>
            <input type="hidden" name="providerId" value={providerId} />
            <button type="submit" className={buttonClass({ variant: "ghost", size: "sm", className: "text-danger" })}>
              <Trash2 className="h-3.5 w-3.5" />
              Remove stored key
            </button>
          </form>
        ) : null}
      </div>
      <StateMessage state={saveState} />
      <StateMessage state={testState} />
    </div>
  );
}

interface WeightValues {
  hotcoinEligibility: number;
  cexOpportunity: number;
  legitimacy: number;
  tradingActivity: number;
  community: number;
  decisionMakers: number;
  contactAccess: number;
  recentOpportunity: number;
}

export function WeightsForm({
  weights,
  defaults,
  categories,
}: {
  weights: WeightValues;
  defaults: WeightValues;
  categories: { key: keyof WeightValues; label: string; description: string }[];
}) {
  const [values, setValues] = useState<WeightValues>(weights);
  const [state, formAction, pending] = useActionState<SettingsActionState | undefined, FormData>(
    saveWeightsAction,
    undefined,
  );
  const total = Object.values(values).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  useEffect(() => {
    if (state?.ok && state.message) toast.success(state.message);
    if (state?.error) toast.error(state.error);
  }, [state]);

  return (
    <form action={formAction} className="space-y-4 p-4">
      <div className="grid gap-3 md:grid-cols-2">
        {categories.map((cat) => (
          <div key={cat.key} className="rounded-lg border border-border/70 bg-background/30 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <label htmlFor={`weight-${cat.key}`} className="text-xs font-medium text-foreground">
                  {cat.label}
                </label>
                <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{cat.description}</p>
              </div>
              <input
                id={`weight-${cat.key}`}
                name={cat.key}
                type="number"
                step="0.5"
                min={0}
                max={100}
                value={values[cat.key]}
                onChange={(e) =>
                  setValues((prev) => ({
                    ...prev,
                    [cat.key]: Number(e.target.value),
                  }))
                }
                className={`${inputClass} h-8 w-20 shrink-0 text-right tabular-nums`}
              />
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted-foreground">
          Weight total:{" "}
          <span className={total === 100 ? "font-semibold text-success" : "font-semibold text-warning"}>
            {total}
          </span>{" "}
          / 100
          {total !== 100 ? " — scores are normalised to 100 when the total differs." : ""}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setValues(defaults)}
            className={buttonClass({ variant: "ghost", size: "sm" })}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to defaults
          </button>
          <button type="submit" disabled={pending} className={buttonClass({ size: "sm" })}>
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {pending ? "Saving & recalculating…" : "Save weights & recalculate scores"}
          </button>
        </div>
      </div>
      <StateMessage state={state} />
    </form>
  );
}

interface ScanValues {
  frequencyHours: number;
  discoveryLimit: number;
  candidatePool: number;
  minLiquidityUsd: number;
  minVolumeUsd: number;
  minMarketCapUsd: number;
  maxMarketCapUsd: number;
  minTokenAgeDays: number;
  maxTokenAgeDays: number;
  chains: string[];
  enableGeckoTerminal: boolean;
  enableDexScreener: boolean;
  enableCoinGecko: boolean;
  enableDefiLlama: boolean;
  enrichFromWebsites: boolean;
  autoAiAnalysis: boolean;
  autoAiLimit: number;
}

export function ScanSettingsForm({
  scan,
  chains,
}: {
  scan: ScanValues;
  chains: { value: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState<SettingsActionState | undefined, FormData>(
    saveScanSettingsAction,
    undefined,
  );
  useEffect(() => {
    if (state?.ok && state.message) toast.success(state.message);
    if (state?.error) toast.error(state.error);
  }, [state]);
  return (
    <form action={formAction} className="space-y-4 p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className={labelClass}>Scan frequency (hours)</label>
          <select name="frequencyHours" defaultValue={scan.frequencyHours} className={`${selectClass} mt-1`}>
            <option value={6}>Every 6 hours</option>
            <option value={12}>Every 12 hours</option>
            <option value={24}>Every 24 hours</option>
          </select>
        </div>
        <div>
          <label className={labelClass}>New projects per scan</label>
          <input name="discoveryLimit" type="number" min={1} max={200} defaultValue={scan.discoveryLimit} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Raw candidate pool cap</label>
          <input name="candidatePool" type="number" min={10} max={2000} defaultValue={scan.candidatePool} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Auto-AI analyses per scan</label>
          <input name="autoAiLimit" type="number" min={1} max={25} defaultValue={scan.autoAiLimit} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Min liquidity (USD)</label>
          <input name="minLiquidityUsd" type="number" min={0} defaultValue={scan.minLiquidityUsd} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Min 24h volume (USD)</label>
          <input name="minVolumeUsd" type="number" min={0} defaultValue={scan.minVolumeUsd} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Min market cap (USD)</label>
          <input name="minMarketCapUsd" type="number" min={0} defaultValue={scan.minMarketCapUsd} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Max market cap (USD)</label>
          <input name="maxMarketCapUsd" type="number" min={0} defaultValue={scan.maxMarketCapUsd} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Min token age (days)</label>
          <input name="minTokenAgeDays" type="number" min={0} defaultValue={scan.minTokenAgeDays} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Max token age (days)</label>
          <input name="maxTokenAgeDays" type="number" min={1} defaultValue={scan.maxTokenAgeDays} className={`${inputClass} mt-1`} />
        </div>
      </div>

      <div>
        <div className={labelClass}>Chains (leave all unchecked for every chain)</div>
        <div className="mt-2 grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto rounded-md border border-border/70 bg-background/30 p-2 sm:grid-cols-3 lg:grid-cols-5">
          {chains.map((c) => (
            <label key={c.value} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                name="chains"
                value={c.value}
                defaultChecked={scan.chains.includes(c.value)}
                className="h-3.5 w-3.5 accent-primary"
              />
              {c.label}
            </label>
          ))}
        </div>
      </div>

      <div className="grid gap-2 md:grid-cols-2">
        {[
          ["enableDexScreener", "DexScreener discovery & metrics", scan.enableDexScreener],
          ["enableGeckoTerminal", "GeckoTerminal trending pools", scan.enableGeckoTerminal],
          ["enableCoinGecko", "CoinGecko trending + CEX ticker enrichment", scan.enableCoinGecko],
          ["enableDefiLlama", "DefiLlama tracked protocols & TVL", scan.enableDefiLlama],
          ["enrichFromWebsites", "Check official websites for social links", scan.enrichFromWebsites],
          ["autoAiAnalysis", "Auto-run AI research after scans (uses OpenRouter credits)", scan.autoAiAnalysis],
        ].map(([name, label, checked]) => (
          <label
            key={String(name)}
            className="flex items-center gap-2 rounded-md border border-border/60 bg-background/30 px-2.5 py-2 text-xs text-muted-foreground"
          >
            <input
              type="checkbox"
              name={String(name)}
              defaultChecked={Boolean(checked)}
              className="h-3.5 w-3.5 accent-primary"
            />
            {String(label)}
          </label>
        ))}
      </div>

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button type="submit" disabled={pending} className={buttonClass({ size: "sm" })}>
            {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save scan settings
          </button>
          <span className="text-[11px] text-muted-foreground">
            The optional scheduler process (`npm run scheduler`) uses the frequency.
          </span>
        </div>
      </div>
      <StateMessage state={state} />
    </form>
  );
}
