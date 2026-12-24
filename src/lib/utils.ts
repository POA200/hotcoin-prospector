import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatUsd(value: number | null | undefined, opts?: { compact?: boolean; decimals?: number }): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const abs = Math.abs(value);
  if (opts?.compact !== false && abs >= 1_000_000) {
    if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
    return `$${(value / 1_000_000).toFixed(abs >= 100_000_000 ? 1 : 2)}M`;
  }
  if (abs >= 1000) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (abs >= 1) return `$${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  if (abs === 0) return "$0";
  const decimals = opts?.decimals ?? (abs < 0.0001 ? 8 : abs < 0.01 ? 6 : 4);
  return `$${value.toFixed(decimals)}`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
}

export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function timeAgo(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  const diff = Date.now() - d.getTime();
  if (Number.isNaN(diff)) return "—";
  if (diff < 0) {
    const future = Math.abs(diff);
    const days = Math.floor(future / 86_400_000);
    if (days > 0) return `in ${days}d`;
    const hours = Math.floor(future / 3_600_000);
    if (hours > 0) return `in ${hours}h`;
    return `in ${Math.max(1, Math.floor(future / 60_000))}m`;
  }
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

export function truncateAddress(addr: string | null | undefined, start = 6, end = 4): string {
  if (!addr) return "—";
  if (addr.length <= start + end + 3) return addr;
  return `${addr.slice(0, start)}…${addr.slice(-end)}`;
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function safeJsonParse<T>(input: string, fallback: T): T {
  try {
    return JSON.parse(input) as T;
  } catch {
    return fallback;
  }
}

export const CHAIN_LABELS: Record<string, string> = {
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
  celo: "Celo",
  cronos: "Cronos",
  fantom: "Fantom",
  near: "NEAR",
  cosmos: "Cosmos",
  other: "Other",
};

export function chainLabel(chain: string | null | undefined): string {
  if (!chain) return "Unknown";
  const known = CHAIN_LABELS[chain.toLowerCase()];
  if (known) return known;
  return chain
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const CATEGORIES = [
  "DeFi",
  "AI",
  "GameFi",
  "Infrastructure",
  "RWA",
  "DePIN",
  "Layer 1",
  "Layer 2",
  "Gaming",
  "SocialFi",
  "Payments",
  "Privacy",
  "NFT",
  "Web3 Tooling",
  "Memecoins",
  "Other",
] as const;

export const PIPELINE_STATUSES = [
  "DISCOVERED",
  "RESEARCHING",
  "QUALIFIED",
  "READY_TO_CONTACT",
  "CONTACTED",
  "REPLIED",
  "INTERESTED",
  "NEGOTIATING",
  "DEAL_CLOSED",
  "REJECTED",
  "FOLLOW_UP_LATER",
] as const;

export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

export const PIPELINE_LABELS: Record<string, string> = {
  DISCOVERED: "Discovered",
  RESEARCHING: "Researching",
  QUALIFIED: "Qualified",
  READY_TO_CONTACT: "Ready to Contact",
  CONTACTED: "Contacted",
  REPLIED: "Replied",
  INTERESTED: "Interested",
  NEGOTIATING: "Negotiating",
  DEAL_CLOSED: "Deal Closed",
  REJECTED: "Rejected",
  FOLLOW_UP_LATER: "Follow Up Later",
};

export const CLASSIFICATION_LABELS: Record<string, string> = {
  HIGH_PRIORITY: "High Priority",
  MEDIUM_PRIORITY: "Medium Priority",
  LOW_PRIORITY: "Low Priority",
  RELISTING_OPPORTUNITY: "Relisting Opportunity",
  WATCHLIST: "Watchlist",
  DISQUALIFIED: "Disqualified",
};

export const DM_LABELS: Record<string, string> = {
  OPEN: "Open DM",
  CONDITIONAL: "Conditional DM",
  CLOSED: "Closed DM",
  UNKNOWN: "Unknown",
};

export const ACCESS_LABELS: Record<string, string> = {
  DIRECT_CONTACT: "Direct contact available",
  EMAIL: "Email available",
  CONTACT_FORM: "Contact form available",
  COMMUNITY_CONTACT: "Community contact available",
  NOT_VERIFIED: "Not verified",
  UNKNOWN: "Unknown",
};

export const GRADE_LABELS: Record<string, string> = {
  EXCELLENT: "Excellent prospect",
  STRONG: "Strong prospect",
  POTENTIAL: "Potential prospect",
  WEAK: "Weak prospect",
  NOT_RECOMMENDED: "Not recommended",
};

export function isHotcoinExchange(key: string): boolean {
  return key.toLowerCase().includes("hotcoin");
}

export function normalizeExchangeKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/io$/, "io");
}

export function xProfileUrl(username: string): string {
  const clean = username.replace(/^@/, "").replace(/^https?:\/\/(x|twitter)\.com\//, "");
  return `https://x.com/${clean}`;
}
