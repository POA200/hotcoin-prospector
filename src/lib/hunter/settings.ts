import { prisma } from "@/lib/prisma";
import { SERVICE_CATALOG, type ServiceTier } from "@/lib/hunter/constants";

export interface ProfileService {
  key: string;
  label: string;
  tier: ServiceTier;
  enabled: boolean;
  priority: number;
  description?: string;
}

export interface ServiceProfile {
  displayName: string;
  headline: string;
  summary: string;
  services: ProfileService[];
  skills: {
    design: string[];
    development: string[];
  };
  tools: string[];
  roles: string[];
  employmentInterests: string[];
  experienceLevel: "JUNIOR" | "MID" | "SENIOR" | "LEAD" | "PRINCIPAL";
  experienceSummary: string;
  portfolioUrl: string;
  preferredIndustries: string[];
  preferredEcosystems: string[];
  preferredMaturity: string[];
  preferredCompensation: string;
  remotePreference: "REMOTE_ONLY" | "REMOTE_FRIENDLY" | "ANY";
  freelancePreference: boolean;
  fullTimePreference: boolean;
  partTimePreference: boolean;
  preferredContactChannels: string[];
}

export const DEFAULT_SERVICE_PROFILE: ServiceProfile = {
  displayName: "Independent Web3 design & frontend partner",
  headline: "Design and frontend development partner for Web3 products",
  summary:
    "Experienced in Web3 branding, social media design, startup landing pages, product interfaces and frontend development, working remotely with teams on project, retainer and contract engagements.",
  services: SERVICE_CATALOG.map((s, i) => ({
    key: s.key,
    label: s.label,
    tier: s.tier,
    enabled: true,
    priority: i + 1,
    description: s.description,
  })),
  skills: {
    design: ["Branding", "Logo design", "Visual identity", "Social media graphics", "UI design", "Figma"],
    development: ["HTML", "CSS", "JavaScript", "TypeScript", "React", "Next.js", "Tailwind CSS", "Node.js", "WordPress"],
  },
  tools: ["Figma", "Canva", "CorelDRAW", "Affinity", "Photoshop", "Illustrator"],
  roles: [
    "Freelance projects",
    "Remote contracts",
    "Paid collaborations",
    "Part-time opportunities",
    "Full-time remote positions",
    "Project-based design and development work",
    "Retainer opportunities",
  ],
  employmentInterests: [
    "Freelance",
    "Remote contract",
    "Paid collaboration",
    "Part-time",
    "Full-time remote",
    "Project-based",
    "Retainer",
  ],
  experienceLevel: "SENIOR",
  experienceSummary:
    "Web3 branding, social media design, startup landing pages, product interfaces, frontend development and remote collaboration.",
  portfolioUrl: "",
  preferredIndustries: ["Web3", "DeFi", "AI", "Infrastructure", "Gaming"],
  preferredEcosystems: [],
  preferredMaturity: ["EARLY_STAGE", "GROWTH", "ESTABLISHED"],
  preferredCompensation: "Open to project, retainer and remote contract arrangements",
  remotePreference: "REMOTE_ONLY",
  freelancePreference: true,
  fullTimePreference: true,
  partTimePreference: true,
  preferredContactChannels: ["X_DM", "EMAIL", "TELEGRAM", "LINKEDIN"],
};

export interface HunterWeights {
  alignment: number;
  serviceNeeds: number;
  legitimacy: number;
  commercialPotential: number;
  activityGrowth: number;
  decisionMakers: number;
  contactAccessibility: number;
}

export const DEFAULT_HUNTER_WEIGHTS: HunterWeights = {
  alignment: 25,
  serviceNeeds: 20,
  legitimacy: 15,
  commercialPotential: 15,
  activityGrowth: 10,
  decisionMakers: 10,
  contactAccessibility: 5,
};

export const HUNTER_WEIGHT_CATEGORIES: {
  key: keyof HunterWeights;
  label: string;
  description: string;
}[] = [
  {
    key: "alignment",
    label: "Alignment with my professional skills",
    description: "How closely the evidenced needs match your enabled primary and secondary services.",
  },
  {
    key: "serviceNeeds",
    label: "Evidence of actual service needs",
    description: "Strength and number of verified or strongly supported service gaps — not speculation.",
  },
  {
    key: "legitimacy",
    label: "Project legitimacy and credibility",
    description: "Reachable product, official presence, code/docs and absence of risk flags.",
  },
  {
    key: "commercialPotential",
    label: "Commercial potential and budget signals",
    description: "Funding, token market activity and product signals. No confirmed budget signal is capped.",
  },
  {
    key: "activityGrowth",
    label: "Project activity and growth",
    description: "Recent announcements, releases, development activity and market traction.",
  },
  {
    key: "decisionMakers",
    label: "Identifiable decision-makers",
    description: "Named founders/executives/leads with source evidence.",
  },
  {
    key: "contactAccessibility",
    label: "Contact accessibility",
    description: "Verified reachable channel (open DM, email, form, official channel).",
  },
];

export interface HunterDiscoveryDefaults {
  ecosystems: string[];
  categories: string[];
  period: "24h" | "7d" | "30d" | "90d" | "all";
  includeTokens: boolean;
  includeNonToken: boolean;
  requireWebsite: boolean;
  withoutWebsite: boolean;
  requireGithub: boolean;
  requireFounder: boolean;
  requireContactChannel: boolean;
  candidatePool: number;
  maxResearchPerRun: number;
  maxResults: number;
  researchFreshnessDays: number;
  reuseCachedResearch: boolean;
  autoDiscoveryEnabled: boolean;
  autoDiscoveryFrequencyHours: number;
  monitorEnabled: boolean;
  monitorFrequencyHours: number;
  pagespeedEnabled: boolean;
  pagespeedDesktop: boolean;
  aiReasoningEnabled: boolean;
  discoverFromGitHub: boolean;
  discoverFromCoinPaprika: boolean;
  discoverFromGitcoin: boolean;
}

export const DEFAULT_HUNTER_DISCOVERY: HunterDiscoveryDefaults = {
  ecosystems: [],
  categories: [],
  period: "90d",
  includeTokens: true,
  includeNonToken: true,
  requireWebsite: false,
  withoutWebsite: false,
  requireGithub: false,
  requireFounder: false,
  requireContactChannel: false,
  candidatePool: 250,
  maxResearchPerRun: 8,
  maxResults: 30,
  researchFreshnessDays: 7,
  reuseCachedResearch: true,
  autoDiscoveryEnabled: false,
  autoDiscoveryFrequencyHours: 24,
  monitorEnabled: false,
  monitorFrequencyHours: 12,
  pagespeedEnabled: true,
  pagespeedDesktop: false,
  aiReasoningEnabled: true,
  discoverFromGitHub: true,
  discoverFromCoinPaprika: true,
  discoverFromGitcoin: false,
};

export interface HunterSettings {
  profile: ServiceProfile;
  weights: HunterWeights;
  discovery: HunterDiscoveryDefaults;
}

export const DEFAULT_HUNTER_SETTINGS: HunterSettings = {
  profile: DEFAULT_SERVICE_PROFILE,
  weights: DEFAULT_HUNTER_WEIGHTS,
  discovery: DEFAULT_HUNTER_DISCOVERY,
};

export interface PlatformSettings {
  platformName: string;
  platformTagline: string;
  cryptoListingFeedUrl: string;
  gitcoinFeedUrl: string;
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  platformName: "ORBIT Intelligence",
  platformTagline: "Unified Web3 intelligence for listing prospecting and client opportunities",
  cryptoListingFeedUrl: "https://cryptolisting.ws/data/recent-announcements.json",
  gitcoinFeedUrl: "",
};

const HUNTER_KEY = "hunter";
const PLATFORM_KEY = "platform";

function mergeProfile(stored: Partial<ServiceProfile> | undefined): ServiceProfile {
  if (!stored) return cloneDefault(DEFAULT_SERVICE_PROFILE);
  const storedServices = Array.isArray(stored.services) ? stored.services : [];
  const services: ProfileService[] = SERVICE_CATALOG.map((catalog, index) => {
    const saved = storedServices.find((s) => s?.key === catalog.key);
    return {
      key: catalog.key,
      label: saved?.label?.trim() || catalog.label,
      tier: saved?.tier === "SECONDARY" || catalog.tier === "SECONDARY" ? "SECONDARY" : "PRIMARY",
      enabled: saved ? saved.enabled !== false : true,
      priority: typeof saved?.priority === "number" ? saved.priority : index + 1,
      description: catalog.description,
    };
  });
  const order = (tier: ServiceTier) =>
    services
      .filter((s) => s.tier === tier)
      .sort((a, b) => a.priority - b.priority)
      .map((s) => s.key);
  void order;
  return {
    ...cloneDefault(DEFAULT_SERVICE_PROFILE),
    ...stored,
    services,
    skills: {
      design: Array.isArray(stored.skills?.design) ? stored.skills?.design ?? [] : DEFAULT_SERVICE_PROFILE.skills.design,
      development: Array.isArray(stored.skills?.development)
        ? stored.skills?.development ?? []
        : DEFAULT_SERVICE_PROFILE.skills.development,
    },
    tools: Array.isArray(stored.tools) ? stored.tools : DEFAULT_SERVICE_PROFILE.tools,
    roles: Array.isArray(stored.roles) ? stored.roles : DEFAULT_SERVICE_PROFILE.roles,
    employmentInterests: Array.isArray(stored.employmentInterests)
      ? stored.employmentInterests
      : DEFAULT_SERVICE_PROFILE.employmentInterests,
    preferredIndustries: Array.isArray(stored.preferredIndustries)
      ? stored.preferredIndustries
      : DEFAULT_SERVICE_PROFILE.preferredIndustries,
    preferredEcosystems: Array.isArray(stored.preferredEcosystems) ? stored.preferredEcosystems : [],
    preferredMaturity: Array.isArray(stored.preferredMaturity)
      ? stored.preferredMaturity
      : DEFAULT_SERVICE_PROFILE.preferredMaturity,
    preferredContactChannels: Array.isArray(stored.preferredContactChannels)
      ? stored.preferredContactChannels
      : DEFAULT_SERVICE_PROFILE.preferredContactChannels,
  };
}

function cloneDefault<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export async function getHunterSettings(): Promise<HunterSettings> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: HUNTER_KEY } });
    const stored = (row?.value ?? {}) as Partial<HunterSettings>;
    return {
      profile: mergeProfile(stored.profile),
      weights: { ...DEFAULT_HUNTER_WEIGHTS, ...(stored.weights ?? {}) },
      discovery: { ...DEFAULT_HUNTER_DISCOVERY, ...(stored.discovery ?? {}) },
    };
  } catch {
    return cloneDefault(DEFAULT_HUNTER_SETTINGS);
  }
}

export async function saveHunterSettings(patch: Partial<HunterSettings>): Promise<HunterSettings> {
  const current = await getHunterSettings();
  const merged: HunterSettings = {
    profile: patch.profile ? mergeProfile({ ...current.profile, ...patch.profile }) : current.profile,
    weights: { ...current.weights, ...(patch.weights ?? {}) },
    discovery: { ...current.discovery, ...(patch.discovery ?? {}) },
  };
  await prisma.appSetting.upsert({
    where: { key: HUNTER_KEY },
    create: { key: HUNTER_KEY, value: merged as unknown as object },
    update: { value: merged as unknown as object },
  });
  return merged;
}

export async function getPlatformSettings(): Promise<PlatformSettings> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: PLATFORM_KEY } });
    const stored = (row?.value ?? {}) as Partial<PlatformSettings>;
    return { ...DEFAULT_PLATFORM_SETTINGS, ...stored };
  } catch {
    return { ...DEFAULT_PLATFORM_SETTINGS };
  }
}

export async function savePlatformSettings(patch: Partial<PlatformSettings>): Promise<PlatformSettings> {
  const current = await getPlatformSettings();
  const merged = { ...current, ...patch };
  await prisma.appSetting.upsert({
    where: { key: PLATFORM_KEY },
    create: { key: PLATFORM_KEY, value: merged as unknown as object },
    update: { value: merged as unknown as object },
  });
  return merged;
}

export function hunterWeightTotal(w: HunterWeights): number {
  return Object.values(w).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
}

export function enabledServices(profile: ServiceProfile, tier?: ServiceTier): ProfileService[] {
  return profile.services
    .filter((s) => s.enabled && (!tier || s.tier === tier))
    .sort((a, b) => a.priority - b.priority);
}
