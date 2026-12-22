import { prisma } from "@/lib/prisma";

export interface ScoringWeights {
  hotcoinEligibility: number;
  cexOpportunity: number;
  legitimacy: number;
  tradingActivity: number;
  community: number;
  decisionMakers: number;
  contactAccess: number;
  recentOpportunity: number;
}

export const DEFAULT_WEIGHTS: ScoringWeights = {
  hotcoinEligibility: 20,
  cexOpportunity: 15,
  legitimacy: 15,
  tradingActivity: 10,
  community: 10,
  decisionMakers: 10,
  contactAccess: 10,
  recentOpportunity: 10,
};

export const SCORING_CATEGORIES: { key: keyof ScoringWeights; label: string; description: string }[] = [
  {
    key: "hotcoinEligibility",
    label: "Hotcoin listing eligibility",
    description: "Legitimate token, not listed on Hotcoin, credible project with a real use case and accessible decision-maker.",
  },
  {
    key: "cexOpportunity",
    label: "Existing CEX listing opportunity",
    description: "Few existing CEX listings (1–5 ideal), no major-tier listings, and signs the project is expanding exchange availability.",
  },
  {
    key: "legitimacy",
    label: "Project legitimacy and credibility",
    description: "Official website, verified contract, established community, GitHub/docs presence, and absence of risk flags.",
  },
  {
    key: "tradingActivity",
    label: "Trading activity and liquidity",
    description: "Healthy 24h volume and DEX liquidity relative to market cap, with recent trading activity.",
  },
  {
    key: "community",
    label: "Community and ecosystem activity",
    description: "Active social channels, developer activity, recent announcements and milestones.",
  },
  {
    key: "decisionMakers",
    label: "Identifiable decision-makers",
    description: "Named founder, CEO, CTO, BD or listing manager tied to the project.",
  },
  {
    key: "contactAccess",
    label: "Open and accessible contact channels",
    description: "Verified open DM, direct contact, business email, contact form or accessible community channel.",
  },
  {
    key: "recentOpportunity",
    label: "Recent listing-related opportunities",
    description: "Upcoming/recent TGE, funding, new exchange listings, partnerships or volume spikes that create timing.",
  },
];

export interface ScanSettings {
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

export const DEFAULT_SCAN_SETTINGS: ScanSettings = {
  frequencyHours: 12,
  discoveryLimit: 40,
  candidatePool: 300,
  minLiquidityUsd: 25_000,
  minVolumeUsd: 10_000,
  minMarketCapUsd: 300_000,
  maxMarketCapUsd: 2_000_000_000,
  minTokenAgeDays: 7,
  maxTokenAgeDays: 1095,
  chains: [],
  enableGeckoTerminal: true,
  enableDexScreener: true,
  enableCoinGecko: true,
  enableDefiLlama: true,
  enrichFromWebsites: true,
  autoAiAnalysis: false,
  autoAiLimit: 5,
};

export interface AppSettings {
  scoring: ScoringWeights;
  scan: ScanSettings;
}

export const DEFAULT_SETTINGS: AppSettings = {
  scoring: DEFAULT_WEIGHTS,
  scan: DEFAULT_SCAN_SETTINGS,
};

const SETTINGS_KEY = "app";

export async function getSettings(): Promise<AppSettings> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } });
    if (!row) return DEFAULT_SETTINGS;
    const stored = row.value as Partial<AppSettings>;
    return {
      scoring: { ...DEFAULT_WEIGHTS, ...(stored.scoring ?? {}) },
      scan: { ...DEFAULT_SCAN_SETTINGS, ...(stored.scan ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const current = await getSettings();
  const merged: AppSettings = {
    scoring: { ...current.scoring, ...(patch.scoring ?? {}) },
    scan: { ...current.scan, ...(patch.scan ?? {}) },
  };
  await prisma.appSetting.upsert({
    where: { key: SETTINGS_KEY },
    create: { key: SETTINGS_KEY, value: merged as unknown as object },
    update: { value: merged as unknown as object },
  });
  return merged;
}

export function weightsTotal(w: ScoringWeights): number {
  return Object.values(w).reduce((a, b) => a + b, 0);
}

export function normalizeWeights(w: ScoringWeights): ScoringWeights {
  const total = weightsTotal(w);
  if (total === 0) return { ...DEFAULT_WEIGHTS };
  return w;
}
