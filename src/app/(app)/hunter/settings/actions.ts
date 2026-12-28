"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/guard";
import {
  HUNTER_WEIGHT_CATEGORIES,
  saveHunterSettings,
  type HunterWeights,
  type ProfileService,
  type ServiceProfile,
} from "@/lib/hunter/settings";
import { recalculateAllHunterScores } from "@/lib/hunter/score-project";
import { SERVICE_CATALOG, type ServiceTier } from "@/lib/hunter/constants";
import { HUNTER_CATEGORIES, HUNTER_ECOSYSTEMS, DISCOVERY_PERIODS } from "@/lib/hunter/constants";
import type { SimpleActionState } from "../action-types";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function list(fd: FormData, key: string): string[] {
  return str(fd, key)
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 60);
}

function num(fd: FormData, key: string, fallback: number, min: number, max: number): number {
  const n = Number(str(fd, key));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function revalidateHunter() {
  revalidatePath("/");
  revalidatePath("/hunter");
  revalidatePath("/hunter/settings");
  revalidatePath("/hunter/opportunities");
  revalidatePath("/hunter/discovery");
  revalidatePath("/hunter/pipeline");
  revalidatePath("/hunter/signals");
  revalidatePath("/contacts");
}

export async function saveHunterProfileAction(
  _prev: SimpleActionState | undefined,
  formData: FormData,
): Promise<SimpleActionState> {
  try {
    await requireUser();
    const services: ProfileService[] = SERVICE_CATALOG.map((catalog, index) => {
      const tierRaw = str(formData, `service_${catalog.key}_tier`);
      const tier: ServiceTier = tierRaw === "SECONDARY" ? "SECONDARY" : "PRIMARY";
      const label = str(formData, `service_${catalog.key}_label`) || catalog.label;
      const priority = num(formData, `service_${catalog.key}_priority`, index + 1, 1, 99);
      return {
        key: catalog.key,
        label,
        tier,
        enabled: formData.get(`service_${catalog.key}_enabled`) === "on",
        priority,
        description: catalog.description,
      };
    });
    if (!services.some((s) => s.enabled)) {
      return { error: "Enable at least one service in your professional profile." };
    }
    const levelRaw = str(formData, "experienceLevel");
    const experienceLevel = ["JUNIOR", "MID", "SENIOR", "LEAD", "PRINCIPAL"].includes(levelRaw)
      ? (levelRaw as ServiceProfile["experienceLevel"])
      : "SENIOR";
    const remoteRaw = str(formData, "remotePreference");
    const remotePreference = ["REMOTE_ONLY", "REMOTE_FRIENDLY", "ANY"].includes(remoteRaw)
      ? (remoteRaw as ServiceProfile["remotePreference"])
      : "REMOTE_ONLY";
    const profile: ServiceProfile = {
      displayName: str(formData, "displayName").slice(0, 120),
      headline: str(formData, "headline").slice(0, 200),
      summary: str(formData, "summary").slice(0, 1500),
      services,
      skills: {
        design: list(formData, "designSkills"),
        development: list(formData, "developmentSkills"),
      },
      tools: list(formData, "tools"),
      roles: list(formData, "roles"),
      employmentInterests: list(formData, "employmentInterests"),
      experienceLevel,
      experienceSummary: str(formData, "experienceSummary").slice(0, 1500),
      portfolioUrl: str(formData, "portfolioUrl").slice(0, 300),
      preferredIndustries: list(formData, "preferredIndustries"),
      preferredEcosystems: formData.getAll("preferredEcosystems").map(String).filter((e) => e in HUNTER_ECOSYSTEMS),
      preferredMaturity: formData.getAll("preferredMaturity").map(String).filter(Boolean),
      preferredCompensation: str(formData, "preferredCompensation").slice(0, 300),
      remotePreference,
      freelancePreference: formData.get("freelancePreference") === "on",
      fullTimePreference: formData.get("fullTimePreference") === "on",
      partTimePreference: formData.get("partTimePreference") === "on",
      preferredContactChannels: formData.getAll("preferredContactChannels").map(String).filter(Boolean),
    };
    if (profile.portfolioUrl && !/^https?:\/\//i.test(profile.portfolioUrl)) {
      return { error: "Portfolio URL must start with http:// or https://" };
    }
    await saveHunterSettings({ profile });
    const recalc = await recalculateAllHunterScores();
    revalidateHunter();
    return {
      ok: true,
      message: `Professional profile saved. ${recalc.total} opportunity score${recalc.total === 1 ? "" : "s"} recalculated.`,
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function saveHunterWeightsAction(
  _prev: SimpleActionState | undefined,
  formData: FormData,
): Promise<SimpleActionState> {
  try {
    await requireUser();
    const weights = {} as HunterWeights;
    for (const cat of HUNTER_WEIGHT_CATEGORIES) {
      const raw = Number(str(formData, `weight_${cat.key}`));
      if (!Number.isFinite(raw) || raw < 0 || raw > 100) {
        return { error: `Weight for "${cat.label}" must be between 0 and 100.` };
      }
      weights[cat.key] = Math.round(raw * 10) / 10;
    }
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    if (total <= 0) return { error: "At least one scoring weight must be greater than zero." };
    await saveHunterSettings({ weights });
    const recalc = await recalculateAllHunterScores();
    revalidateHunter();
    return {
      ok: true,
      message: `Weights saved (total ${total}) and ${recalc.total} score${recalc.total === 1 ? "" : "s"} recalculated.`,
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function saveHunterDiscoverySettingsAction(
  _prev: SimpleActionState | undefined,
  formData: FormData,
): Promise<SimpleActionState> {
  try {
    await requireUser();
    const periodRaw = str(formData, "period");
    const period = DISCOVERY_PERIODS.some((p) => p.key === periodRaw) ? (periodRaw as "24h" | "7d" | "30d" | "90d" | "all") : "90d";
    const ecosystems = formData.getAll("ecosystems").map(String).filter((e) => e in HUNTER_ECOSYSTEMS);
    const categories = formData.getAll("categories").map(String).filter((c) => HUNTER_CATEGORIES.includes(c));
    await saveHunterSettings({
      discovery: {
        ecosystems,
        categories,
        period,
        includeTokens: formData.get("includeTokens") === "on",
        includeNonToken: formData.get("includeNonToken") === "on",
        requireWebsite: formData.get("requireWebsite") === "on",
        withoutWebsite: formData.get("withoutWebsite") === "on",
        requireGithub: formData.get("requireGithub") === "on",
        requireFounder: formData.get("requireFounder") === "on",
        requireContactChannel: formData.get("requireContactChannel") === "on",
        candidatePool: Math.floor(num(formData, "candidatePool", 250, 20, 2000)),
        maxResearchPerRun: Math.floor(num(formData, "maxResearchPerRun", 8, 1, 40)),
        maxResults: Math.floor(num(formData, "maxResults", 30, 5, 100)),
        researchFreshnessDays: Math.floor(num(formData, "researchFreshnessDays", 7, 1, 90)),
        reuseCachedResearch: formData.get("reuseCachedResearch") === "on",
        autoDiscoveryEnabled: formData.get("autoDiscoveryEnabled") === "on",
        autoDiscoveryFrequencyHours: Math.floor(num(formData, "autoDiscoveryFrequencyHours", 24, 1, 168)),
        monitorEnabled: formData.get("monitorEnabled") === "on",
        monitorFrequencyHours: Math.floor(num(formData, "monitorFrequencyHours", 12, 1, 168)),
        pagespeedEnabled: formData.get("pagespeedEnabled") === "on",
        pagespeedDesktop: formData.get("pagespeedDesktop") === "on",
        aiReasoningEnabled: formData.get("aiReasoningEnabled") === "on",
        discoverFromGitHub: formData.get("discoverFromGitHub") === "on",
        discoverFromCoinPaprika: formData.get("discoverFromCoinPaprika") === "on",
        discoverFromGitcoin: formData.get("discoverFromGitcoin") === "on",
      },
    });
    revalidateHunter();
    return { ok: true, message: "Discovery, research and automation settings saved." };
  } catch (err) {
    return { error: (err as Error).message };
  }
}
