import type { Contact, Project } from "@prisma/client";
import type { HunterWeights, ServiceProfile } from "@/lib/hunter/settings";
import { DEFAULT_HUNTER_WEIGHTS, enabledServices } from "@/lib/hunter/settings";
import { HUNTER_CLASSIFICATION_LABELS, serviceLabel } from "@/lib/hunter/constants";

export interface ScoreNeedInput {
  serviceCategory: string;
  verification: string;
  confidence: string;
  commercialPriority: string;
  status: string;
  createdAt?: Date;
}

export interface ScoreSignalInput {
  type: string;
  importance: string;
  detectedAt: Date;
}

export interface HunterScoreBreakdownItem {
  key: keyof HunterWeights;
  label: string;
  earned: number;
  max: number;
  fraction: number;
  reasons: string[];
}

export interface HunterScoreResult {
  total: number;
  classification: string;
  classificationLabel: string;
  classificationReason: string;
  qualified: boolean;
  breakdown: HunterScoreBreakdownItem[];
  alignmentServices: string[];
  recommendedServices: string[];
  primaryService: string | null;
  activeNeedCount: number;
  verifiedNeedCount: number;
  hasDecisionMaker: boolean;
  decisionMakerCount: number;
  contactAccessibility: string;
  bestContactChannel: string | null;
  bestContactUrl: string | null;
  recommendedContactId: string | null;
  recommendedContactReason: string | null;
  activityStatus: string;
  fundingStatus: string;
  riskFlags: string[];
}

export interface HunterScoreInput {
  project: Project;
  contacts: Contact[];
  needs: ScoreNeedInput[];
  signals: ScoreSignalInput[];
  weights?: HunterWeights;
  serviceProfile: ServiceProfile;
  contractVerified?: boolean | null;
  githubActivity?: string | null;
  webAudit?: {
    websiteStatus: string;
    reachable: boolean;
    issueCodes: string[];
    pagespeedMobile?: number | null;
  } | null;
  now?: Date;
}

const WEIGHT_LABELS: Record<keyof HunterWeights, string> = {
  alignment: "Alignment with professional skills",
  serviceNeeds: "Evidence of actual service needs",
  legitimacy: "Project legitimacy and credibility",
  commercialPotential: "Commercial potential and budget signals",
  activityGrowth: "Project activity and growth",
  decisionMakers: "Identifiable decision-makers",
  contactAccessibility: "Contact accessibility",
};

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

function needWeight(need: ScoreNeedInput): number {
  let base = 0;
  switch (need.verification) {
    case "VERIFIED":
      base = need.confidence === "HIGH" ? 1 : need.confidence === "MEDIUM" ? 0.75 : 0.5;
      break;
    case "STRONG_INFERENCE":
      base = need.confidence === "HIGH" ? 0.65 : need.confidence === "LOW" ? 0.3 : 0.45;
      break;
    case "WEAK_HYPOTHESIS":
      base = 0.2;
      break;
    default:
      base = 0.1;
  }
  const priority = need.commercialPriority === "HIGH" ? 1 : need.commercialPriority === "LOW" ? 0.65 : 0.85;
  return base * priority;
}

function contactAccess(contacts: Contact[], project: Project): {
  fraction: number;
  reasons: string[];
  accessibility: string;
  bestChannel: string | null;
  bestUrl: string | null;
} {
  const reasons: string[] = [];
  const openDm = contacts.find((c) => c.dmStatus === "OPEN" && (c.xUsername || c.xProfileUrl));
  if (openDm) {
    reasons.push(`Verified open DM: ${openDm.name}${openDm.xUsername ? ` (@${openDm.xUsername})` : ""}`);
    return {
      fraction: 1,
      reasons,
      accessibility: "DIRECT_CONTACT",
      bestChannel: "X DM (verified open)",
      bestUrl: openDm.xProfileUrl ?? (openDm.xUsername ? `https://x.com/${openDm.xUsername}` : null),
    };
  }
  const emailContact = contacts.find((c) => c.email);
  if (emailContact) {
    reasons.push(`Public business email available${emailContact.name ? ` (${emailContact.name})` : ""}`);
    return {
      fraction: 0.85,
      reasons,
      accessibility: "EMAIL",
      bestChannel: "Email",
      bestUrl: `mailto:${emailContact.email}`,
    };
  }
  const formContact = contacts.find((c) => c.contactFormUrl);
  if (formContact) {
    reasons.push("Contact form available");
    return {
      fraction: 0.7,
      reasons,
      accessibility: "CONTACT_FORM",
      bestChannel: "Contact form",
      bestUrl: formContact.contactFormUrl,
    };
  }
  const profileContact = contacts.find((c) => c.xProfileUrl || c.xUsername || c.telegramUrl || c.linkedinUrl);
  if (profileContact) {
    const url = profileContact.xProfileUrl ?? (profileContact.xUsername ? `https://x.com/${profileContact.xUsername}` : profileContact.telegramUrl ?? profileContact.linkedinUrl);
    const channel = profileContact.xUsername || profileContact.xProfileUrl ? "X profile" : profileContact.telegramUrl ? "Telegram" : "LinkedIn";
    reasons.push(`Public ${channel.toLowerCase()} profile available (DM status not verified)`);
    return { fraction: 0.55, reasons, accessibility: "COMMUNITY_CONTACT", bestChannel: channel, bestUrl: url ?? null };
  }
  if (project.xAccount || project.telegram || project.discord) {
    const url = project.xAccount
      ? project.xAccount.startsWith("http")
        ? project.xAccount
        : `https://x.com/${project.xAccount.replace(/^@/, "")}`
      : project.telegram
        ? project.telegram.startsWith("http")
          ? project.telegram
          : `https://t.me/${project.telegram.replace(/^@/, "")}`
        : project.discord?.startsWith("http")
          ? project.discord
          : null;
    reasons.push("Official public community channel available (no named decision-maker contact yet)");
    return {
      fraction: 0.45,
      reasons,
      accessibility: "COMMUNITY_CONTACT",
      bestChannel: project.xAccount ? "Official X account" : project.telegram ? "Telegram" : "Discord",
      bestUrl: url,
    };
  }
  if (project.website) {
    reasons.push("Only the official website is available as a contact route");
    return { fraction: 0.3, reasons, accessibility: "NOT_VERIFIED", bestChannel: "Website", bestUrl: project.website };
  }
  reasons.push("No accessible contact channel identified");
  return { fraction: 0, reasons, accessibility: "UNKNOWN", bestChannel: null, bestUrl: null };
}

export function scoreHunterOpportunity(input: HunterScoreInput): HunterScoreResult {
  const { project, contacts, needs, signals, serviceProfile } = input;
  const weights = input.weights ?? DEFAULT_HUNTER_WEIGHTS;
  const now = input.now ?? new Date();
  const breakdown: HunterScoreBreakdownItem[] = [];

  const enabledByKey = new Map(enabledServices(serviceProfile).map((s) => [s.key, s]));
  const activeNeeds = needs.filter((n) => n.status !== "REJECTED");
  const verifiedNeeds = activeNeeds.filter((n) => n.verification === "VERIFIED");
  const riskFlags: string[] = [];

  // 1. Alignment
  const alignedNeeds = activeNeeds.filter((n) => enabledByKey.has(n.serviceCategory));
  const alignedPrimary = alignedNeeds.filter((n) => enabledByKey.get(n.serviceCategory)?.tier === "PRIMARY");
  const alignedSecondary = alignedNeeds.filter((n) => enabledByKey.get(n.serviceCategory)?.tier === "SECONDARY");
  {
    const reasons: string[] = [];
    let f = 0;
    if (alignedPrimary.length > 0) {
      const verifiedPrimary = alignedPrimary.some((n) => n.verification === "VERIFIED" || n.verification === "STRONG_INFERENCE");
      f = verifiedPrimary ? 1 : 0.6;
      reasons.push(
        `Evidenced need in primary service${alignedPrimary.length === 1 ? "" : "s"}: ${Array.from(new Set(alignedPrimary.map((n) => serviceLabel(n.serviceCategory)))).join(", ")}`,
      );
    } else if (alignedSecondary.length > 0) {
      const verifiedSecondary = alignedSecondary.some(
        (n) => n.verification === "VERIFIED" || n.verification === "STRONG_INFERENCE",
      );
      f = verifiedSecondary ? 0.7 : 0.45;
      reasons.push(
        `Evidence only for secondary service${alignedSecondary.length === 1 ? "" : "s"}: ${Array.from(new Set(alignedSecondary.map((n) => serviceLabel(n.serviceCategory)))).join(", ")}`,
      );
    } else if (alignedNeeds.length === 0 && activeNeeds.length > 0) {
      f = 0.1;
      reasons.push("Observed needs are in services disabled in your profile");
    } else {
      f = 0.05;
      reasons.push("No evidenced need matching your enabled services yet");
    }
    if (enabledByKey.size === 0) reasons.push("No services are enabled in your professional profile");
    breakdown.push({
      key: "alignment",
      label: WEIGHT_LABELS.alignment,
      earned: clamp01(f) * weights.alignment,
      max: weights.alignment,
      fraction: clamp01(f),
      reasons,
    });
  }

  // 2. Service needs evidence strength
  {
    const reasons: string[] = [];
    const score = activeNeeds.reduce((sum, n) => sum + needWeight(n), 0);
    const f = clamp01(score / 2.2);
    if (activeNeeds.length === 0) {
      reasons.push("No service gaps identified from evidence yet");
    } else {
      reasons.push(
        `${activeNeeds.length} active service need${activeNeeds.length === 1 ? "" : "s"} (${verifiedNeeds.length} directly verified)`,
      );
      const strong = activeNeeds.filter((n) => n.verification === "VERIFIED" && (n.confidence === "HIGH" || n.confidence === "MEDIUM"));
      if (strong.length > 0) {
        reasons.push(
          `Strongest evidence: ${Array.from(new Set(strong.map((n) => serviceLabel(n.serviceCategory)))).join(", ")}`,
        );
      }
      if (activeNeeds.some((n) => n.verification === "WEAK_HYPOTHESIS")) {
        reasons.push("Some findings are weak hypotheses and carry little weight");
      }
    }
    breakdown.push({
      key: "serviceNeeds",
      label: WEIGHT_LABELS.serviceNeeds,
      earned: f * weights.serviceNeeds,
      max: weights.serviceNeeds,
      fraction: f,
      reasons,
    });
  }

  // 3. Legitimacy
  {
    const reasons: string[] = [];
    let f = 0;
    const web = input.webAudit;
    const hasReachableWebsite = web ? web.reachable : Boolean(project.website);
    if (project.website && hasReachableWebsite) {
      f += 0.2;
      reasons.push("Official website is reachable");
    } else if (project.website && web && !web.reachable) {
      riskFlags.push("Website unreachable");
      reasons.push("Website exists but is unreachable");
    }
    if (input.webAudit?.websiteStatus === "HEALTHY") {
      f += 0.05;
    }
    if (project.xAccount) {
      f += 0.12;
      reasons.push("Official X account recorded");
    }
    if (project.githubUrl) {
      f += 0.1;
      reasons.push("GitHub repository linked");
    }
    if (project.telegram || project.discord) {
      f += 0.05;
      reasons.push("Community channel recorded");
    }
    if (project.description && project.description.length > 40) {
      f += 0.05;
      reasons.push("Project description available");
    }
    if (project.docsUrl) {
      f += 0.05;
      reasons.push("Documentation linked");
    }
    if (input.contractVerified === true) {
      f += 0.15;
      reasons.push("Token contract source verified on block explorer");
    } else if (input.contractVerified === false) {
      f += 0.02;
      riskFlags.push("Unverified token contract");
      reasons.push("Token contract source is not verified on the explorer");
    } else if (project.contractAddress) {
      f += 0.08;
      reasons.push("Token contract address recorded (contract verification unavailable)");
    }
    if (input.githubActivity === "HIGH" || input.githubActivity === "MEDIUM") {
      f += 0.12;
      reasons.push(`GitHub development activity: ${input.githubActivity.toLowerCase()}`);
    } else if (input.githubActivity === "INACTIVE") {
      reasons.push("GitHub repository appears inactive");
    }
    if (signals.some((s) => now.getTime() - s.detectedAt.getTime() < 90 * 86_400_000)) {
      f += 0.08;
      reasons.push("Recent verifiable activity signal");
    }
    const flags = [...(project.riskFlags ?? []), ...riskFlags];
    if (flags.length > 0) {
      f -= 0.1 * Math.min(3, flags.length);
      reasons.push(`Risk flags: ${flags.join(", ")}`);
    }
    if (!project.website && !project.xAccount && !project.githubUrl && !project.telegram) {
      f = Math.min(f, 0.2);
      reasons.push("No official web, social or developer presence recorded");
    }
    const fraction = clamp01(f);
    breakdown.push({
      key: "legitimacy",
      label: WEIGHT_LABELS.legitimacy,
      earned: fraction * weights.legitimacy,
      max: weights.legitimacy,
      fraction,
      reasons,
    });
  }

  // 4. Commercial potential
  {
    const reasons: string[] = [];
    let f = 0;
    const hasFunding = Boolean(
      (project.fundingTotal && project.fundingTotal > 0) ||
        project.lastFundingAt ||
        (Array.isArray(project.fundingRounds) && project.fundingRounds.length > 0) ||
        signals.some((s) => s.type === "FUNDING"),
    );
    if (project.lastFundingAt && now.getTime() - project.lastFundingAt.getTime() < 365 * 86_400_000) {
      f += 0.45;
      reasons.push("Funding round recorded in the last 12 months");
    } else if (project.fundingTotal && project.fundingTotal > 0) {
      f += 0.3;
      reasons.push("Funding history recorded");
    }
    if (signals.some((s) => s.type === "FUNDING")) {
      f += 0.15;
      reasons.push("Recent funding announcement signal");
    }
    if (project.marketCap && project.marketCap >= 1_000_000) {
      f += 0.2;
      reasons.push(`Market capitalisation above $1M (${Math.round(project.marketCap).toLocaleString("en-US")} USD)`);
    } else if (project.marketCap && project.marketCap > 0) {
      f += 0.08;
      reasons.push("Small but measurable market capitalisation");
    }
    if ((project.volume24h ?? 0) >= 50_000) {
      f += 0.12;
      reasons.push("Active trading volume above $50k/24h");
    }
    if ((project.tvl ?? 0) >= 250_000) {
      f += 0.15;
      reasons.push("TVL indicates a live product with capital at stake");
    }
    if (signals.some((s) => s.type === "HIRING")) {
      f += 0.15;
      reasons.push("Public hiring signal suggests active budget");
    }
    if (signals.some((s) => s.type === "PARTNERSHIP" || s.type === "ECOSYSTEM_EXPANSION")) {
      f += 0.08;
      reasons.push("Ecosystem/partnership activity signal");
    }
    const hasBudgetSignal =
      hasFunding ||
      signals.some((s) => s.type === "HIRING") ||
      (project.marketCap ?? 0) >= 1_000_000 ||
      (project.tvl ?? 0) >= 250_000;
    if (!hasBudgetSignal) {
      f = Math.min(f, 0.35);
      reasons.push("No confirmed budget or funding signal — commercial potential is capped until stronger evidence emerges");
    } else if (!hasFunding) {
      f = Math.min(f, 0.65);
    }
    const fraction = clamp01(f);
    breakdown.push({
      key: "commercialPotential",
      label: WEIGHT_LABELS.commercialPotential,
      earned: fraction * weights.commercialPotential,
      max: weights.commercialPotential,
      fraction,
      reasons,
    });
  }

  // 5. Activity & growth
  {
    const reasons: string[] = [];
    let f = 0;
    const recentSignals = signals.filter((s) => now.getTime() - s.detectedAt.getTime() < 120 * 86_400_000);
    if (recentSignals.length > 0) {
      const top = recentSignals[0];
      f += top.importance === "HIGH" ? 0.35 : top.importance === "MEDIUM" ? 0.25 : 0.1;
      reasons.push(`Recent signal: ${top.type.replace(/_/g, " ").toLowerCase()}`);
      if (recentSignals.length > 1) {
        f += Math.min(0.15, (recentSignals.length - 1) * 0.07);
        reasons.push(`${recentSignals.length - 1} additional recent signal${recentSignals.length - 1 === 1 ? "" : "s"}`);
      }
    }
    if (input.githubActivity === "HIGH") {
      f += 0.35;
      reasons.push("High GitHub development activity");
    } else if (input.githubActivity === "MEDIUM") {
      f += 0.2;
      reasons.push("Moderate GitHub development activity");
    } else if (input.githubActivity === "LOW") {
      f += 0.08;
    }
    if ((project.volume24h ?? 0) >= 50_000) {
      f += 0.15;
      reasons.push("Active trading volume");
    }
    if (project.launchDate && now.getTime() - project.launchDate.getTime() < 120 * 86_400_000) {
      f += 0.12;
      reasons.push("Launched within the last 120 days");
    }
    if (input.webAudit?.websiteStatus === "NEEDS_ATTENTION") {
      f += 0.05;
    }
    if (f === 0) reasons.push("No recent monitored activity or growth signals");
    const fraction = clamp01(f);
    breakdown.push({
      key: "activityGrowth",
      label: WEIGHT_LABELS.activityGrowth,
      earned: fraction * weights.activityGrowth,
      max: weights.activityGrowth,
      fraction,
      reasons,
    });
  }

  // 6. Decision-makers
  const dmContacts = contacts.filter((c) => c.isDecisionMaker);
  {
    const reasons: string[] = [];
    let f = 0;
    if (dmContacts.length >= 2) {
      f = 1;
      reasons.push(`${dmContacts.length} identifiable decision-makers: ${dmContacts.slice(0, 4).map((c) => c.name).join(", ")}`);
    } else if (dmContacts.length === 1) {
      f = 0.75;
      reasons.push(`Identified decision-maker: ${dmContacts[0].name}${dmContacts[0].position ? ` (${dmContacts[0].position})` : ""}`);
    } else if (contacts.length > 0) {
      f = 0.3;
      reasons.push(`${contacts.length} contact${contacts.length === 1 ? "" : "s"} recorded, none verified as a decision-maker`);
    } else {
      reasons.push("No founder, executive or department lead identified yet");
    }
    const fraction = clamp01(f);
    breakdown.push({
      key: "decisionMakers",
      label: WEIGHT_LABELS.decisionMakers,
      earned: fraction * weights.decisionMakers,
      max: weights.decisionMakers,
      fraction,
      reasons,
    });
  }

  // 7. Contact accessibility
  const access = contactAccess(contacts, project);
  {
    breakdown.push({
      key: "contactAccessibility",
      label: WEIGHT_LABELS.contactAccessibility,
      earned: access.fraction * weights.contactAccessibility,
      max: weights.contactAccessibility,
      fraction: access.fraction,
      reasons: access.reasons,
    });
  }

  const weightTotal = (Object.values(weights) as number[]).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0) || 100;
  const earned = breakdown.reduce((sum, item) => sum + item.earned, 0);
  let total = Math.max(0, Math.min(100, Math.round((earned / weightTotal) * 100)));

  const classificationFor = (value: number): string => {
    if (value >= 85) return "EXCELLENT";
    if (value >= 70) return "STRONG";
    if (value >= 55) return "POTENTIAL";
    if (value >= 40) return "WEAK";
    return "NOT_RECOMMENDED";
  };

  let classification = classificationFor(total);
  const legitimacyFraction = breakdown.find((b) => b.key === "legitimacy")?.fraction ?? 0;
  const qualified = total >= 55 && activeNeeds.length > 0 && legitimacyFraction >= 0.35;
  if (!qualified && total >= 55) {
    total = Math.min(total, 54);
    classification = classificationFor(total);
  }

  const recommendedServices: string[] = [];
  const serviceScores = new Map<string, number>();
  for (const need of alignedNeeds.length > 0 ? alignedNeeds : activeNeeds) {
    const weight = needWeight(need) + (enabledByKey.get(need.serviceCategory)?.tier === "PRIMARY" ? 0.3 : 0);
    serviceScores.set(need.serviceCategory, (serviceScores.get(need.serviceCategory) ?? 0) + weight);
  }
  const ranked = Array.from(serviceScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key]) => key);
  recommendedServices.push(...ranked);
  const primaryService = ranked[0] ?? null;

  const bestDm = [...dmContacts].sort((a, b) => {
    const aOpen = a.dmStatus === "OPEN" ? 1 : 0;
    const bOpen = b.dmStatus === "OPEN" ? 1 : 0;
    if (aOpen !== bOpen) return bOpen - aOpen;
    const aChannel = a.email || a.contactFormUrl || a.xUsername ? 1 : 0;
    const bChannel = b.email || b.contactFormUrl || b.xUsername ? 1 : 0;
    return bChannel - aChannel;
  })[0];
  const recommendedContactId = bestDm?.id ?? null;
  const recommendedContactReason = bestDm
    ? `${bestDm.name}${bestDm.position ? ` (${bestDm.position})` : ""} is flagged as a decision-maker${bestDm.xUsername ? ` with public X @${bestDm.xUsername}` : bestDm.email ? " with a public email" : ""}.${primaryService ? ` Most relevant to the evidenced ${serviceLabel(primaryService)} need.` : ""}`
    : null;

  const activityFraction = breakdown.find((b) => b.key === "activityGrowth")?.fraction ?? 0;
  const activityStatus = activityFraction >= 0.45 ? "ACTIVE" : activityFraction >= 0.15 ? "LOW_ACTIVITY" : "UNKNOWN";
  const fundingStatus = project.fundingTotal || project.lastFundingAt ? "FUNDED" : "UNKNOWN";

  const reasons: string[] = [];
  if (activeNeeds.length === 0) reasons.push("No service gap has been evidenced yet.");
  if (activeNeeds.length > 0 && alignedNeeds.length === 0) reasons.push("Observed needs do not match enabled services.");
  if (legitimacyFraction < 0.35) reasons.push("Project legitimacy evidence is too thin to qualify.");
  if (verifiedNeeds.length > 0) {
    reasons.push(`${verifiedNeeds.length} verified service gap${verifiedNeeds.length === 1 ? "" : "s"}.`);
  }
  const sorted = [...breakdown].sort((a, b) => b.fraction - a.fraction);
  const strongest = sorted.slice(0, 2).filter((s) => s.fraction > 0);
  if (strongest.length > 0) reasons.push(`Strongest factors: ${strongest.map((s) => s.label.toLowerCase()).join(", ")}.`);
  const weakest = [...sorted].reverse().slice(0, 2);
  reasons.push(`Weakest factors: ${weakest.map((s) => s.label.toLowerCase()).join(", ")}.`);

  return {
    total,
    classification,
    classificationLabel: HUNTER_CLASSIFICATION_LABELS[classification] ?? classification,
    classificationReason: reasons.join(" "),
    qualified,
    breakdown,
    alignmentServices: Array.from(new Set(alignedNeeds.map((n) => n.serviceCategory))),
    recommendedServices,
    primaryService,
    activeNeedCount: activeNeeds.length,
    verifiedNeedCount: verifiedNeeds.length,
    hasDecisionMaker: dmContacts.length > 0 || contacts.some((c) => c.isDecisionMaker),
    decisionMakerCount: dmContacts.length,
    contactAccessibility: access.accessibility,
    bestContactChannel: access.bestChannel,
    bestContactUrl: access.bestUrl,
    recommendedContactId,
    recommendedContactReason,
    activityStatus,
    fundingStatus,
    riskFlags,
  };
}
