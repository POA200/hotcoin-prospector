import type {
  BlacklistEntry,
  Contact,
  ExchangeListing,
  OpportunityAlert,
  Project,
} from "@prisma/client";
import { DEFAULT_WEIGHTS, type ScoringWeights } from "@/lib/settings";
import { normalizeHotcoinStatus } from "@/lib/hotcoin";

export interface ScoreItem {
  key: keyof ScoringWeights;
  label: string;
  earned: number;
  max: number;
  reasons: string[];
}

export interface ScoreResult {
  total: number;
  grade: string;
  gradeLabel: string;
  classification: string;
  classificationReason: string;
  qualified: boolean;
  exclusionReason: string | null;
  mandatoryFailures: string[];
  breakdown: ScoreItem[];
}

interface Signals {
  cexVerified?: boolean;
  audits?: number | string | null;
  [key: string]: unknown;
}

function clamp(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function normalizeName(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function matchesBlacklist(
  project: Pick<Project, "name" | "ticker" | "contractAddress" | "chain">,
  entries: Pick<BlacklistEntry, "name" | "ticker" | "contractAddress" | "chain">[],
): boolean {
  const name = normalizeName(project.name);
  const ticker = (project.ticker ?? "").toLowerCase();
  const contract = (project.contractAddress ?? "").toLowerCase();
  return entries.some((entry) => {
    if (entry.contractAddress && contract && entry.contractAddress.toLowerCase() === contract) {
      if (!entry.chain || !project.chain || entry.chain === project.chain) return true;
    }
    if (entry.ticker && ticker && entry.ticker.toLowerCase() === ticker) {
      // A ticker match alone is only used when the blacklisted name is not specified,
      // or when names are similar, to avoid excluding unrelated projects with reused tickers.
      if (!entry.name) return true;
      const bn = normalizeName(entry.name);
      if (name.includes(bn) || bn.includes(name)) return true;
    }
    if (entry.name) {
      const bn = normalizeName(entry.name);
      if (bn && (name === bn || name.includes(bn))) return true;
    }
    return false;
  });
}

export interface ScoreInput {
  project: Project;
  contacts: Contact[];
  listings: ExchangeListing[];
  alerts: OpportunityAlert[];
  blacklisted: boolean;
  weights?: ScoringWeights;
}

export function scoreProject(input: ScoreInput): ScoreResult {
  const { project, contacts, listings, alerts, blacklisted } = input;
  const weights = input.weights ?? DEFAULT_WEIGHTS;
  const signals = (project.legitimacySignals ?? {}) as Signals;
  const breakdown: ScoreItem[] = [];

  const cexListings = listings.filter((l) => l.type === "CEX" && !l.isHotcoin);
  const dexListings = listings.filter((l) => l.type === "DEX");
  const cexExchanges = new Set(cexListings.map((l) => l.exchangeKey || l.exchange.toLowerCase()));
  const cexCount = cexExchanges.size;
  const hotcoinStatus = normalizeHotcoinStatus(project.hotcoinStatus);
  const hotcoinListed = hotcoinStatus === "CURRENTLY_LISTED";
  const hotcoinUnverified = hotcoinStatus === "UNVERIFIED";
  const hotcoinPreviouslyListed = hotcoinStatus === "PREVIOUSLY_LISTED_DELISTED";
  const cexVerified = signals.cexVerified === true;
  const tokenPresent =
    project.tokenStatus === "TOKEN" || Boolean(project.ticker) || Boolean(project.contractAddress);
  const hasDeal = ["INTERESTED", "NEGOTIATING", "DEAL_CLOSED"].includes(project.pipelineStatus);

  // 1. Hotcoin listing eligibility (mandatory qualification gate is enforced below)
  {
    const reasons: string[] = [];
    let f = 0;
    if (hotcoinListed) {
      reasons.push("Currently listed on Hotcoin (automatic disqualification from fresh listing prospecting)");
    } else if (hotcoinPreviouslyListed) {
      reasons.push("Previously listed and delisted on Hotcoin — a relisting opportunity, not a fresh listing prospect");
    } else if (hotcoinUnverified) {
      reasons.push("Hotcoin listing status is unverified (mandatory eligibility gate failed)");
    } else if (blacklisted) {
      reasons.push("Matches a blacklist entry (automatic exclusion)");
    } else if (!project.isActive) {
      reasons.push("Marked inactive");
    } else {
      f += tokenPresent ? 0.4 : 0;
      if (tokenPresent) reasons.push("Has a verifiable token contract or ticker");
      if (project.website || project.xAccount) {
        f += 0.2;
        reasons.push("Has an official web or social presence");
      }
      if (project.contractAddress || cexVerified || listings.length > 0) {
        f += 0.2;
        reasons.push("On-chain or exchange data available");
      } else {
        reasons.push("No contract or exchange listing data yet");
      }
      if ((project.riskFlags ?? []).length === 0) {
        f += 0.2;
        reasons.push("No risk flags recorded");
      } else {
        reasons.push(`Risk flags: ${project.riskFlags.join(", ")}`);
      }
      reasons.push("Verified not currently listed on Hotcoin from official announcements and spot markets");
    }
    const fraction = clamp(f);
    breakdown.push({
      key: "hotcoinEligibility",
      label: "Hotcoin listing eligibility",
      earned: fraction * weights.hotcoinEligibility,
      max: weights.hotcoinEligibility,
      reasons,
    });
  }

  // 2. Existing CEX listing opportunity
  {
    const reasons: string[] = [];
    let f = 0;
    if (hotcoinListed) {
      reasons.push("Already listed on Hotcoin");
    } else if (cexVerified) {
      if (cexCount >= 1 && cexCount <= 5) {
        f = 1;
        reasons.push(`${cexCount} existing CEX listing${cexCount === 1 ? "" : "s"} — ideal range for a new CEX conversation`);
      } else if (cexCount >= 6 && cexCount <= 10) {
        f = 0.65;
        reasons.push(`${cexCount} CEX listings — still room for further expansion`);
      } else if (cexCount === 0) {
        f = 0.45;
        reasons.push("No CEX listings found yet; token is DEX-only");
      } else if (cexCount <= 20) {
        f = 0.3;
        reasons.push(`${cexCount} CEX listings — broad existing exchange coverage`);
      } else {
        f = 0.15;
        reasons.push(`${cexCount} CEX listings — likely already well covered`);
      }
      const majors = ["binance", "okx", "bybit", "kucoin", "gate", "mexc", "bitget", "bingx", "weex"];
      const majorHits = cexListings.filter((l) =>
        majors.some((m) => l.exchangeKey.includes(m) || l.exchange.toLowerCase().includes(m)),
      );
      if (majorHits.length === 0 && cexCount > 0) {
        f = Math.min(1, f + 0.1);
        reasons.push("No major tier-1 CEX presence detected in listings data");
      } else if (majorHits.length > 0) {
        reasons.push(`Listed on ${majorHits.length} major exchange${majorHits.length === 1 ? "" : "s"}`);
      }
    } else {
      f = 0.45;
      reasons.push("CEX listing count has not been verified yet (no CoinGecko ticker enrichment)");
      if (dexListings.length > 0 || project.dexCount > 0) {
        f += 0.1;
        reasons.push("Active DEX trading data available");
      }
    }
    const fraction = clamp(f);
    breakdown.push({
      key: "cexOpportunity",
      label: "Existing CEX listing opportunity",
      earned: fraction * weights.cexOpportunity,
      max: weights.cexOpportunity,
      reasons,
    });
  }

  // 3. Legitimacy and credibility
  {
    const reasons: string[] = [];
    let f = 0;
    if (project.website) {
      f += 0.2;
      reasons.push("Official website available");
    }
    if (project.xAccount) {
      f += 0.15;
      reasons.push("Official X account available");
    }
    if (project.description && project.description.length > 40) {
      f += 0.1;
      reasons.push("Project description available");
    }
    if (project.contractAddress) {
      f += 0.15;
      reasons.push("Contract address available");
    }
    if (project.githubUrl || project.docsUrl) {
      f += 0.1;
      reasons.push("GitHub or documentation presence");
    }
    if (cexVerified) {
      f += 0.15;
      reasons.push("Exchange listings cross-referenced via CoinGecko");
    } else if (listings.length > 0) {
      f += 0.08;
      reasons.push("DEX pair data available");
    }
    const auditCount = Number(signals.audits ?? 0);
    if (auditCount > 0) {
      f += 0.1;
      reasons.push(`${auditCount} audit${auditCount === 1 ? "" : "s"} reported by DefiLlama`);
    }
    if (project.tvl && project.tvl > 0) {
      f += 0.05;
      reasons.push("TVL tracked by DefiLlama");
    }
    if (!project.website && !project.xAccount) {
      f = Math.min(f, 0.25);
      reasons.push("No official website or X account discovered");
    }
    if ((project.riskFlags ?? []).length > 0) {
      f -= 0.1 * (project.riskFlags ?? []).length;
      reasons.push(`Risk flags present: ${(project.riskFlags ?? []).join(", ")}`);
    }
    const fraction = clamp(f);
    breakdown.push({
      key: "legitimacy",
      label: "Project legitimacy and credibility",
      earned: fraction * weights.legitimacy,
      max: weights.legitimacy,
      reasons,
    });
  }

  // 4. Trading activity and liquidity
  {
    const reasons: string[] = [];
    let f = 0;
    const vol = project.volume24h ?? 0;
    if (vol >= 250_000) {
      f += 0.4;
      reasons.push(`24h volume ${Math.round(vol).toLocaleString("en-US")} USD`);
    } else if (vol >= 50_000) {
      f += 0.28;
      reasons.push(`24h volume ${Math.round(vol).toLocaleString("en-US")} USD`);
    } else if (vol >= 10_000) {
      f += 0.16;
      reasons.push("Modest 24h trading volume");
    } else if (vol > 0) {
      f += 0.05;
      reasons.push("Very low 24h trading volume");
    } else {
      reasons.push("No 24h volume data yet");
    }
    const liq = project.liquidity ?? 0;
    if (liq >= 250_000) {
      f += 0.35;
      reasons.push(`Healthy DEX liquidity (${Math.round(liq).toLocaleString("en-US")} USD)`);
    } else if (liq >= 100_000) {
      f += 0.25;
      reasons.push("Moderate DEX liquidity");
    } else if (liq >= 25_000) {
      f += 0.15;
      reasons.push("Thin but workable DEX liquidity");
    } else if (liq > 0) {
      f += 0.05;
      reasons.push("Low DEX liquidity");
    } else {
      reasons.push("No liquidity data yet");
    }
    if (project.marketCap && project.marketCap > 0 && vol > 0) {
      const ratio = vol / project.marketCap;
      if (ratio >= 0.005 && ratio <= 2) {
        f += 0.25;
        reasons.push("Healthy volume-to-market-cap ratio");
      } else if (ratio > 2) {
        reasons.push("Unusually high volume relative to market cap (verify)");
      } else {
        reasons.push("Low turnover relative to market cap");
      }
    }
    const fraction = clamp(f);
    breakdown.push({
      key: "tradingActivity",
      label: "Trading activity and liquidity",
      earned: fraction * weights.tradingActivity,
      max: weights.tradingActivity,
      reasons,
    });
  }

  // 5. Community and ecosystem activity
  {
    const reasons: string[] = [];
    let f = 0;
    if (project.xAccount) {
      f += 0.3;
      reasons.push("Official X account");
    }
    if (project.telegram || project.discord) {
      f += 0.2;
      reasons.push("Community chat channel available");
    }
    if (project.activityScore >= 60) {
      f += 0.3;
      reasons.push("Strong current market/on-chain activity");
    } else if (project.activityScore >= 30) {
      f += 0.15;
      reasons.push("Moderate activity signal");
    }
    const recentAlerts = alerts.filter(
      (a) => Date.now() - new Date(a.createdAt).getTime() < 60 * 86_400_000,
    );
    if (recentAlerts.length > 0) {
      f += 0.2;
      reasons.push(`${recentAlerts.length} recent monitored event${recentAlerts.length === 1 ? "" : "s"}`);
    }
    if (f === 0) reasons.push("No community or activity signals yet");
    const fraction = clamp(f);
    breakdown.push({
      key: "community",
      label: "Community and ecosystem activity",
      earned: fraction * weights.community,
      max: weights.community,
      reasons,
    });
  }

  // 6. Identifiable decision makers
  {
    const reasons: string[] = [];
    const dms = contacts.filter((c) => c.isDecisionMaker);
    let f = 0;
    if (dms.length >= 2) {
      f = 1;
      reasons.push(`${dms.length} identifiable decision-makers`);
    } else if (dms.length === 1) {
      f = 0.75;
      reasons.push(`Identified decision-maker: ${dms[0].name}`);
    } else if (contacts.length > 0) {
      f = 0.35;
      reasons.push(`${contacts.length} contact${contacts.length === 1 ? "" : "s"} recorded, none marked as decision-maker`);
    } else if (project.contactPerson) {
      f = 0.45;
      reasons.push(`Manual contact person: ${project.contactPerson}`);
    } else {
      reasons.push("No founder, executive or BD contact identified yet");
    }
    const fraction = clamp(f);
    breakdown.push({
      key: "decisionMakers",
      label: "Identifiable decision-makers",
      earned: fraction * weights.decisionMakers,
      max: weights.decisionMakers,
      reasons,
    });
  }

  // 7. Open and accessible contact channels
  {
    const reasons: string[] = [];
    const openDms = contacts.filter((c) => c.dmStatus === "OPEN");
    let f = 0;
    if (openDms.length > 0) {
      f = 1;
      reasons.push(`Verified open DM: ${openDms.map((c) => c.name).join(", ")}`);
    } else {
      const emails = contacts.filter((c) => c.email);
      const forms = contacts.filter((c) => c.contactFormUrl);
      const verified = contacts.filter((c) => c.verificationStatus === "VERIFIED");
      if (emails.length > 0) {
        f = 0.8;
        reasons.push("Public business email available");
      } else if (forms.length > 0) {
        f = 0.65;
        reasons.push("Contact form available");
      } else if (verified.length > 0 || project.verifiedContacts > 0) {
        f = 0.5;
        reasons.push("Verified contact channel");
      } else if (project.bestContactUrl || project.xAccount || project.telegram || project.discord) {
        f = 0.4;
        reasons.push("Public community channel available (not a verified decision-maker DM)");
      } else {
        reasons.push("No accessible contact channel identified yet");
      }
    }
    const fraction = clamp(f);
    breakdown.push({
      key: "contactAccess",
      label: "Open and accessible contact channels",
      earned: fraction * weights.contactAccess,
      max: weights.contactAccess,
      reasons,
    });
  }

  // 8. Recent listing-related opportunities
  {
    const reasons: string[] = [];
    let f = 0;
    const recentAlerts = alerts
      .filter((a) => Date.now() - new Date(a.createdAt).getTime() < 60 * 86_400_000)
      .sort((a, b) => {
        const rank = { HIGH: 3, MEDIUM: 2, LOW: 1 } as Record<string, number>;
        return (rank[b.importance] ?? 0) - (rank[a.importance] ?? 0);
      });
    if (recentAlerts.length > 0) {
      const top = recentAlerts[0];
      f += top.importance === "HIGH" ? 0.6 : top.importance === "MEDIUM" ? 0.45 : 0.25;
      reasons.push(`Recent signal: ${top.title}`);
      if (recentAlerts.length > 1) {
        f += Math.min(0.2, (recentAlerts.length - 1) * 0.1);
        reasons.push(`${recentAlerts.length - 1} additional recent signal${recentAlerts.length - 1 === 1 ? "" : "s"}`);
      }
    }
    if (project.lastFundingAt && Date.now() - new Date(project.lastFundingAt).getTime() < 180 * 86_400_000) {
      f += 0.3;
      reasons.push("Funding round in the last 180 days");
    } else if (project.fundingTotal && project.fundingTotal > 0) {
      f += 0.15;
      reasons.push("Funding history available");
    }
    if (project.tgeStatus === "UPCOMING") {
      f += 0.4;
      reasons.push("Upcoming TGE");
    }
    if (project.followUpAt && new Date(project.followUpAt).getTime() <= Date.now()) {
      f += 0.15;
      reasons.push("Follow-up is due");
    }
    if (hasDeal) {
      f += 0.1;
      reasons.push("Active deal conversation");
    }
    if (f === 0) reasons.push("No recent listing-related catalysts identified");
    const fraction = clamp(f);
    breakdown.push({
      key: "recentOpportunity",
      label: "Recent listing-related opportunities",
      earned: fraction * weights.recentOpportunity,
      max: weights.recentOpportunity,
      reasons,
    });
  }

  const weightTotal = Object.values(weights).reduce((a, b) => a + b, 0) || 100;
  const rawEarned = breakdown.reduce((a, b) => a + b.earned, 0);
  const rawTotal = Math.max(0, Math.min(100, Math.round((rawEarned / weightTotal) * 100)));

  // Mandatory qualification gate. Hotcoin listing eligibility is not merely a weighted
  // category: a project failing a gate condition can never be HIGH_PRIORITY / STRONG_PROSPECT.
  const mandatoryFailures: string[] = [];
  let hardExclusion: string | null = null;
  if (hotcoinStatus === "CURRENTLY_LISTED") {
    hardExclusion = "Currently listed on Hotcoin";
    mandatoryFailures.push(hardExclusion);
  } else if (blacklisted) {
    hardExclusion = "Matches a blacklist entry";
    mandatoryFailures.push(hardExclusion);
  } else if (!project.isActive) {
    hardExclusion = "Project marked inactive";
    mandatoryFailures.push(hardExclusion);
  } else if (hotcoinStatus === "UNVERIFIED") {
    mandatoryFailures.push("Hotcoin listing status could not be verified");
  } else if (hotcoinStatus === "PREVIOUSLY_LISTED_DELISTED") {
    mandatoryFailures.push("Previously listed and delisted on Hotcoin — relisting opportunity only");
  }

  const gradeFor = (value: number): { grade: string; gradeLabel: string } => {
    if (value >= 85) return { grade: "EXCELLENT", gradeLabel: "Excellent prospect" };
    if (value >= 70) return { grade: "STRONG", gradeLabel: "Strong prospect" };
    if (value >= 55) return { grade: "POTENTIAL", gradeLabel: "Potential prospect" };
    if (value >= 40) return { grade: "WEAK", gradeLabel: "Weak prospect" };
    return { grade: "NOT_RECOMMENDED", gradeLabel: "Not recommended" };
  };

  let total = rawTotal;
  if (hardExclusion) total = Math.min(total, 39);
  else if (hotcoinStatus === "UNVERIFIED") total = Math.min(total, 54);
  else if (hotcoinStatus === "PREVIOUSLY_LISTED_DELISTED") total = Math.min(total, 69);
  total = Math.max(0, Math.round(total));

  const { grade, gradeLabel } = gradeFor(total);

  const exclusionReason = hardExclusion;
  let classification = "DISQUALIFIED";
  let qualified = false;
  if (hardExclusion) {
    classification = "DISQUALIFIED";
    qualified = false;
  } else if (hotcoinStatus === "PREVIOUSLY_LISTED_DELISTED") {
    classification = "RELISTING_OPPORTUNITY";
    qualified = false;
  } else if (hotcoinStatus === "UNVERIFIED") {
    classification = "WATCHLIST";
    qualified = false;
  } else if (!tokenPresent) {
    classification = "WATCHLIST";
    qualified = false;
  } else if (project.tgeStatus === "UPCOMING" && total < 70) {
    classification = "WATCHLIST";
    qualified = false;
  } else if (grade === "EXCELLENT" || grade === "STRONG") {
    classification = "HIGH_PRIORITY";
    qualified = true;
  } else if (grade === "POTENTIAL") {
    classification = "MEDIUM_PRIORITY";
    qualified = true;
  } else if (grade === "WEAK") {
    classification = "LOW_PRIORITY";
    qualified = false;
  } else {
    classification = "DISQUALIFIED";
    qualified = false;
  }

  const reasonsParts: string[] = [];
  if (exclusionReason) {
    reasonsParts.push(`Excluded: ${exclusionReason}.`);
  } else {
    if (hotcoinStatus === "PREVIOUSLY_LISTED_DELISTED") {
      reasonsParts.push(
        "Historical Hotcoin listing found but token is not currently trading — routed to relisting opportunities rather than fresh listing prospecting.",
      );
    }
    if (hotcoinStatus === "UNVERIFIED") {
      reasonsParts.push("Hotcoin listing status is unverified — cannot be qualified as a confirmed prospect.");
    }
    const sorted = [...breakdown].sort(
      (a, b) => b.earned / (b.max || 1) - a.earned / (a.max || 1),
    );
    const strongest = sorted.slice(0, 2).filter((s) => s.earned > 0);
    const weakest = [...sorted].reverse().slice(0, 2);
    if (strongest.length > 0) reasonsParts.push(`Strengths: ${strongest.map((s) => s.label.toLowerCase()).join(", ")}.`);
    if (weakest.length > 0) reasonsParts.push(`Gaps: ${weakest.map((s) => s.label.toLowerCase()).join(", ")}.`);
    if (classification === "WATCHLIST") reasonsParts.push("Watchlist candidate — not ready for outreach yet.");
    if (classification === "RELISTING_OPPORTUNITY") reasonsParts.push("Separate relisting opportunities category.");
  }

  return {
    total,
    grade,
    gradeLabel,
    classification,
    classificationReason: reasonsParts.join(" ") || gradeLabel,
    qualified,
    exclusionReason,
    mandatoryFailures,
    breakdown,
  };
}
