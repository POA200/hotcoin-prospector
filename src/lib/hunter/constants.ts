export type ServiceTier = "PRIMARY" | "SECONDARY";

export interface ServiceDef {
  key: string;
  label: string;
  tier: ServiceTier;
  description: string;
  defaultDeliverables: string[];
}

export const SERVICE_CATALOG: ServiceDef[] = [
  {
    key: "GRAPHIC_DESIGN_BRANDING",
    label: "Graphic Design & Branding",
    tier: "PRIMARY",
    description: "Brand identity, logo systems, visual guidelines and marketing asset design.",
    defaultDeliverables: ["Brand identity", "Logo refresh", "Visual guidelines", "Marketing banners", "Pitch deck design"],
  },
  {
    key: "UI_UX_DESIGN",
    label: "UI/UX Design",
    tier: "PRIMARY",
    description: "Product interface, dashboard, onboarding and design-system improvements in Figma.",
    defaultDeliverables: ["UI redesign", "UX audit", "Figma prototype", "Design system", "Mobile interface design"],
  },
  {
    key: "FRONTEND_DEVELOPMENT",
    label: "Frontend Development",
    tier: "PRIMARY",
    description: "React / Next.js / TypeScript implementation, performance and responsiveness fixes.",
    defaultDeliverables: ["Frontend implementation", "Performance optimisation", "Responsive fixes", "Accessibility improvements"],
  },
  {
    key: "WEBSITE_LANDING_DEVELOPMENT",
    label: "Website & Landing Page Development",
    tier: "PRIMARY",
    description: "Marketing sites, landing pages, WordPress sites and conversion-focused pages.",
    defaultDeliverables: ["Landing page redesign", "Website redesign", "WordPress development", "Responsive implementation"],
  },
  {
    key: "MARKETING_CREATIVE_DESIGN",
    label: "Marketing & Creative Design",
    tier: "SECONDARY",
    description: "Campaign creatives, launch assets, content design and brand positioning support.",
    defaultDeliverables: ["Launch campaign creatives", "Social media graphics", "Content design", "Brand positioning support"],
  },
  {
    key: "SOCIAL_MEDIA_MANAGEMENT",
    label: "Social Media Management",
    tier: "SECONDARY",
    description: "Social content planning, announcement cadence and creative production.",
    defaultDeliverables: ["Content calendar", "Announcement templates", "Social media creative production"],
  },
  {
    key: "COMMUNITY_MANAGEMENT",
    label: "Community Management",
    tier: "SECONDARY",
    description: "Telegram/Discord moderation, onboarding flows and community communications.",
    defaultDeliverables: ["Community onboarding", "Moderation support", "Announcement management", "Community engagement"],
  },
  {
    key: "BUSINESS_DEVELOPMENT_PARTNERSHIPS",
    label: "Business Development & Partnerships",
    tier: "SECONDARY",
    description: "Partnership outreach, exchange listing support and growth collaborations.",
    defaultDeliverables: ["Partnership outreach", "Exchange listing support", "Ecosystem collaboration", "Growth partnerships"],
  },
  {
    key: "WEB3_GROWTH_OUTREACH",
    label: "Web3 Growth & Ecosystem Outreach",
    tier: "SECONDARY",
    description: "Ecosystem expansion outreach, KOL/community collaborations and launch growth support.",
    defaultDeliverables: ["Ecosystem outreach", "Growth campaign support", "Community collaboration"],
  },
];

export const SERVICE_KEYS = SERVICE_CATALOG.map((s) => s.key);

export function serviceDef(key: string | null | undefined): ServiceDef | undefined {
  return SERVICE_CATALOG.find((s) => s.key === key);
}

export function serviceLabel(key: string | null | undefined): string {
  if (!key) return "—";
  return serviceDef(key)?.label ?? key;
}

export const HUNTER_CLASSIFICATIONS = ["EXCELLENT", "STRONG", "POTENTIAL", "WEAK", "NOT_RECOMMENDED"] as const;
export type HunterClassification = (typeof HUNTER_CLASSIFICATIONS)[number] | "NOT_ASSESSED";

export const HUNTER_CLASSIFICATION_LABELS: Record<string, string> = {
  EXCELLENT: "Excellent Opportunity",
  STRONG: "Strong Opportunity",
  POTENTIAL: "Potential Opportunity",
  WEAK: "Weak Opportunity",
  NOT_RECOMMENDED: "Not Recommended",
  NOT_ASSESSED: "Not Assessed",
};

export const HUNTER_PIPELINE_STAGES = [
  "DISCOVERED",
  "RESEARCHING",
  "QUALIFIED",
  "READY_TO_CONTACT",
  "CONTACTED",
  "REPLIED",
  "INTERESTED",
  "DISCUSSING_SCOPE",
  "PROPOSAL_SENT",
  "NEGOTIATING",
  "CLIENT_WON",
  "REJECTED",
  "FOLLOW_UP_LATER",
] as const;

export type HunterPipelineStage = (typeof HUNTER_PIPELINE_STAGES)[number];

export const HUNTER_PIPELINE_LABELS: Record<string, string> = {
  DISCOVERED: "Discovered",
  RESEARCHING: "Researching",
  QUALIFIED: "Qualified",
  READY_TO_CONTACT: "Ready to Contact",
  CONTACTED: "Contacted",
  REPLIED: "Replied",
  INTERESTED: "Interested",
  DISCUSSING_SCOPE: "Discussing Scope",
  PROPOSAL_SENT: "Proposal Sent",
  NEGOTIATING: "Negotiating",
  CLIENT_WON: "Client Won",
  REJECTED: "Rejected",
  FOLLOW_UP_LATER: "Follow Up Later",
};

export const HUNTER_CONTACTED_STAGES: string[] = [
  "CONTACTED",
  "REPLIED",
  "INTERESTED",
  "DISCUSSING_SCOPE",
  "PROPOSAL_SENT",
  "NEGOTIATING",
  "CLIENT_WON",
];

export const HUNTER_CLOSED_STAGES: string[] = ["CLIENT_WON", "REJECTED"];

export const VERIFICATION_LABELS: Record<string, string> = {
  VERIFIED: "Verified",
  STRONG_INFERENCE: "Strong inference",
  WEAK_HYPOTHESIS: "Weak hypothesis",
  UNKNOWN: "Unknown",
};

export const CONFIDENCE_LABELS: Record<string, string> = {
  HIGH: "High confidence",
  MEDIUM: "Medium confidence",
  LOW: "Low confidence",
};

export const NEED_STATUS_LABELS: Record<string, string> = {
  SUGGESTED: "Suggested",
  CONFIRMED: "Confirmed",
  REJECTED: "Rejected",
  MODIFIED: "Modified",
};

export const HUNTER_CHANNELS = ["X_DM", "TELEGRAM", "EMAIL", "LINKEDIN", "OTHER"] as const;
export const HUNTER_CHANNEL_LABELS: Record<string, string> = {
  X_DM: "X DM",
  TELEGRAM: "Telegram",
  EMAIL: "Email",
  LINKEDIN: "LinkedIn",
  OTHER: "Other",
};

export const PITCH_TONES = ["CASUAL", "PROFESSIONAL", "DIRECT", "FRIENDLY", "TECHNICAL"] as const;
export const PITCH_TONE_LABELS: Record<string, string> = {
  CASUAL: "Casual",
  PROFESSIONAL: "Professional",
  DIRECT: "Direct",
  FRIENDLY: "Friendly",
  TECHNICAL: "Technical",
};

export const HUNTER_SIGNAL_TYPES: Record<string, string> = {
  FUNDING: "Funding",
  PRODUCT_LAUNCH: "Product launch",
  HIRING: "Hiring",
  NEW_WEBSITE: "Website change",
  ECOSYSTEM_EXPANSION: "Ecosystem expansion",
  CONTRIBUTOR_CALL: "Contributor call",
  TOKEN_LAUNCH: "Token launch",
  COMMUNITY_GROWTH: "Community growth",
  PARTNERSHIP: "Partnership",
  GITHUB_ACTIVITY: "GitHub activity",
  RELEASE: "Release",
  EXCHANGE_LISTING: "Exchange listing",
  EXCHANGE_CAUTION: "Exchange caution",
  EXCHANGE_DELISTING: "Exchange delisting",
  BLOG_POST: "Blog post",
  ANNOUNCEMENT: "Announcement",
  WEBSITE_CHANGE: "Website change",
  MONITORING: "Monitoring",
};

export const HUNTER_ECOSYSTEMS: Record<string, string> = {
  ethereum: "Ethereum",
  solana: "Solana",
  bsc: "BNB Chain",
  base: "Base",
  arbitrum: "Arbitrum",
  optimism: "Optimism",
  polygon: "Polygon",
  avalanche: "Avalanche",
  sui: "Sui",
  aptos: "Aptos",
  ton: "TON",
  stacks: "Stacks",
  sonic: "Sonic",
  berachain: "Berachain",
  hyperevm: "HyperEVM",
  linea: "Linea",
  scroll: "Scroll",
  blast: "Blast",
  mantle: "Mantle",
  zksync: "zkSync",
  near: "NEAR",
  cosmos: "Cosmos",
  celo: "Celo",
  cronos: "Cronos",
  fantom: "Fantom",
};

export const HUNTER_CATEGORIES = [
  "DeFi",
  "AI",
  "Infrastructure",
  "GameFi",
  "RWA",
  "DePIN",
  "NFT",
  "SocialFi",
  "Payments",
  "Privacy",
  "Layer 1",
  "Layer 2",
  "Web3 Tooling",
  "Other",
];

export const DISCOVERY_PERIODS: { key: string; label: string; days: number | null }[] = [
  { key: "24h", label: "Last 24 hours", days: 1 },
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "all", label: "All discovered projects", days: null },
];
