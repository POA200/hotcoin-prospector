"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import {
  PROVIDERS,
  setProviderKey,
  testProvider,
  type ProviderId,
} from "@/lib/integrations";
import { recalculateAllScores } from "@/lib/score-service";
import { DEFAULT_SCAN_SETTINGS, DEFAULT_WEIGHTS, SCORING_CATEGORIES, saveSettings, type ScanSettings } from "@/lib/settings";
import { getPlatformSettings, savePlatformSettings } from "@/lib/hunter/settings";
import { CHAIN_LABELS } from "@/lib/utils";
import type { SettingsActionState } from "@/components/settings/types";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function validProvider(id: string): id is ProviderId {
  return PROVIDERS.some((p) => p.id === id);
}

function revalidateAll() {
  revalidatePath("/settings");
  revalidatePath("/integrations");
  revalidatePath("/");
  revalidatePath("/projects");
  revalidatePath("/pipeline");
  revalidatePath("/alerts");
  revalidatePath("/hunter");
  revalidatePath("/hunter/settings");
}

export async function saveProviderKeyAction(
  _prev: SettingsActionState | undefined,
  formData: FormData,
): Promise<SettingsActionState> {
  try {
    await requireUser();
    const providerId = str(formData, "providerId");
    if (!validProvider(providerId)) return { error: "Unknown integration" };
    const apiKey = str(formData, "apiKey");
    await setProviderKey(providerId, apiKey ? apiKey : null);
    revalidateAll();
    return {
      ok: true,
      message: apiKey ? "API key saved (encrypted at rest)." : "Stored API key removed.",
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function testProviderAction(
  _prev: SettingsActionState | undefined,
  formData: FormData,
): Promise<SettingsActionState> {
  try {
    await requireUser();
    const providerId = str(formData, "providerId");
    if (!validProvider(providerId)) return { error: "Unknown integration" };
    const result = await testProvider(providerId);
    revalidateAll();
    return {
      ok: result.ok,
      message: result.message,
      error: result.ok ? undefined : result.message,
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function removeProviderKeyAction(formData: FormData) {
  await requireUser();
  const providerId = str(formData, "providerId");
  if (!validProvider(providerId)) return;
  await setProviderKey(providerId, null);
  revalidateAll();
}

export async function saveWeightsAction(
  _prev: SettingsActionState | undefined,
  formData: FormData,
): Promise<SettingsActionState> {
  try {
    await requireUser();
    const weights = { ...DEFAULT_WEIGHTS };
    for (const cat of SCORING_CATEGORIES) {
      const raw = str(formData, cat.key);
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        return { error: `Weight for ${cat.label} must be between 0 and 100.` };
      }
      weights[cat.key] = Math.round(n * 10) / 10;
    }
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    if (total <= 0) return { error: "At least one scoring weight must be greater than zero." };
    await saveSettings({ scoring: weights });
    await recalculateAllScores();
    revalidateAll();
    return {
      ok: true,
      message:
        total === 100
          ? "Weights saved and all project scores recalculated."
          : `Weights saved and all scores recalculated (normalised to 100 from total ${total}).`,
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function saveScanSettingsAction(
  _prev: SettingsActionState | undefined,
  formData: FormData,
): Promise<SettingsActionState> {
  try {
    await requireUser();
    const num = (key: keyof ScanSettings, fallback: number, min: number, max: number): number => {
      const n = Number(str(formData, key));
      if (!Number.isFinite(n)) return fallback;
      return Math.max(min, Math.min(max, n));
    };
    const validChains = new Set(Object.keys(CHAIN_LABELS));
    const chains = formData
      .getAll("chains")
      .map(String)
      .filter((c) => validChains.has(c));
    const scan: ScanSettings = {
      frequencyHours: num("frequencyHours", DEFAULT_SCAN_SETTINGS.frequencyHours, 1, 168),
      discoveryLimit: Math.floor(num("discoveryLimit", DEFAULT_SCAN_SETTINGS.discoveryLimit, 1, 200)),
      candidatePool: Math.floor(num("candidatePool", DEFAULT_SCAN_SETTINGS.candidatePool, 10, 2000)),
      minLiquidityUsd: num("minLiquidityUsd", DEFAULT_SCAN_SETTINGS.minLiquidityUsd, 0, 1e12),
      minVolumeUsd: num("minVolumeUsd", DEFAULT_SCAN_SETTINGS.minVolumeUsd, 0, 1e12),
      minMarketCapUsd: num("minMarketCapUsd", DEFAULT_SCAN_SETTINGS.minMarketCapUsd, 0, 1e12),
      maxMarketCapUsd: num("maxMarketCapUsd", DEFAULT_SCAN_SETTINGS.maxMarketCapUsd, 0, 1e12),
      minTokenAgeDays: Math.floor(num("minTokenAgeDays", DEFAULT_SCAN_SETTINGS.minTokenAgeDays, 0, 3650)),
      maxTokenAgeDays: Math.floor(num("maxTokenAgeDays", DEFAULT_SCAN_SETTINGS.maxTokenAgeDays, 1, 3650)),
      chains,
      enableGeckoTerminal: formData.get("enableGeckoTerminal") === "on",
      enableDexScreener: formData.get("enableDexScreener") === "on",
      enableCoinGecko: formData.get("enableCoinGecko") === "on",
      enableDefiLlama: formData.get("enableDefiLlama") === "on",
      enrichFromWebsites: formData.get("enrichFromWebsites") === "on",
      autoAiAnalysis: formData.get("autoAiAnalysis") === "on",
      autoAiLimit: Math.floor(num("autoAiLimit", DEFAULT_SCAN_SETTINGS.autoAiLimit, 1, 25)),
    };
    if (scan.minMarketCapUsd > scan.maxMarketCapUsd) {
      return { error: "Minimum market cap cannot be greater than maximum market cap." };
    }
    await saveSettings({ scan });
    revalidateAll();
    return { ok: true, message: "Scan settings saved." };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function savePlatformSettingsAction(
  _prev: SettingsActionState | undefined,
  formData: FormData,
): Promise<SettingsActionState> {
  try {
    await requireUser();
    const current = await getPlatformSettings();
    const platformName = str(formData, "platformName").slice(0, 80) || current.platformName;
    const platformTagline = str(formData, "platformTagline").slice(0, 200) || current.platformTagline;
    const cryptoListingFeedUrl = str(formData, "cryptoListingFeedUrl").slice(0, 300) || current.cryptoListingFeedUrl;
    const gitcoinFeedUrl = str(formData, "gitcoinFeedUrl").slice(0, 300);
    for (const url of [cryptoListingFeedUrl, gitcoinFeedUrl]) {
      if (url && !/^https?:\/\//i.test(url)) {
        return { error: "Feed URLs must start with http:// or https://" };
      }
    }
    await savePlatformSettings({
      platformName,
      platformTagline,
      cryptoListingFeedUrl: cryptoListingFeedUrl || current.cryptoListingFeedUrl,
      gitcoinFeedUrl,
    });
    revalidateAll();
    revalidatePath("/integrations");
    return { ok: true, message: "Platform settings saved." };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function addBlacklistAction(formData: FormData) {
  await requireUser();
  const name = str(formData, "name");
  const ticker = str(formData, "ticker").replace(/^\$/, "").toUpperCase();
  const contractAddress = str(formData, "contractAddress");
  const chain = str(formData, "chain").toLowerCase();
  if (!name && !ticker && !contractAddress) return;
  await prisma.blacklistEntry.create({
    data: {
      name: name || ticker || contractAddress.slice(0, 12),
      ticker: ticker || null,
      contractAddress: contractAddress || null,
      chain: chain || null,
      reason: str(formData, "reason") || null,
      source: "MANUAL",
    },
  });
  await recalculateAllScores();
  revalidateAll();
}

export async function deleteBlacklistAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "id");
  if (!id) return;
  await prisma.blacklistEntry.deleteMany({ where: { id } });
  await recalculateAllScores();
  revalidateAll();
}
