import type { HunterProfile, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getHunterSettings } from "@/lib/hunter/settings";
import { scoreHunterOpportunity, type HunterScoreResult } from "@/lib/hunter/scoring";
import { HUNTER_CLASSIFICATION_LABELS, serviceLabel } from "@/lib/hunter/constants";

export interface ScoreOverrides {
  contractVerified?: boolean | null;
  githubActivity?: string | null;
  webAudit?: {
    websiteStatus: string;
    reachable: boolean;
    issueCodes: string[];
    pagespeedMobile?: number | null;
  } | null;
}

export interface RecalculationResult {
  score: HunterScoreResult;
  profile: HunterProfile;
}

async function maybeNotifyQualified(projectName: string, projectId: string, score: HunterScoreResult, wasQualified: boolean): Promise<void> {
  if (!score.qualified || wasQualified) return;
  if (!["EXCELLENT", "STRONG", "POTENTIAL"].includes(score.classification)) return;
  const title = `${projectName} is now a ${HUNTER_CLASSIFICATION_LABELS[score.classification] ?? score.classification}`;
  const existing = await prisma.notification.findFirst({
    where: { app: "HUNTER", projectId, type: "HUNTER_OPPORTUNITY", title },
  });
  if (existing) return;
  await prisma.notification.create({
    data: {
      app: "HUNTER",
      type: "HUNTER_OPPORTUNITY",
      importance: score.classification === "POTENTIAL" ? "MEDIUM" : "HIGH",
      projectId,
      title,
      body: `Opportunity score ${score.total}/100.${score.primaryService ? ` Primary recommended service: ${serviceLabel(score.primaryService)}.` : ""} ${score.classificationReason}`,
      link: `/hunter/opportunities/${projectId}`,
    },
  });
}

/**
 * Recomputes the Opportunity Hunter score from already-persisted evidence (no network or AI calls).
 * Shared by research, manual service-need review, CRM actions and monitoring.
 */
export async function recalculateHunterScore(
  projectId: string,
  overrides: ScoreOverrides = {},
): Promise<RecalculationResult | null> {
  const project = await prisma.project.findUnique({ where: { id: projectId } });
  if (!project) return null;
  const settings = await getHunterSettings();
  const profile =
    (await prisma.hunterProfile.findUnique({ where: { projectId } })) ??
    (await prisma.hunterProfile.create({ data: { projectId, discoveredAt: new Date() } }));
  const wasQualified = profile.qualified;

  const [contacts, needs, signals, latestAudit, latestGithub, contractRecord] = await Promise.all([
    prisma.contact.findMany({ where: { projectId } }),
    prisma.hunterServiceNeed.findMany({ where: { projectId } }),
    prisma.hunterSignal.findMany({ where: { projectId }, orderBy: { detectedAt: "desc" }, take: 30 }),
    prisma.hunterWebsiteAudit.findFirst({ where: { projectId }, orderBy: { auditedAt: "desc" } }),
    prisma.hunterGitHubSnapshot.findFirst({ where: { projectId }, orderBy: { fetchedAt: "desc" } }),
    prisma.dataSourceRecord.findFirst({
      where: { projectId, sourceName: "Etherscan", field: "contractVerification" },
      orderBy: { verifiedAt: "desc" },
      select: { value: true },
    }),
  ]);

  let persistedContractVerified: boolean | null = null;
  if (contractRecord?.value) {
    try {
      const parsed = JSON.parse(contractRecord.value) as { verified?: unknown };
      if (typeof parsed.verified === "boolean") persistedContractVerified = parsed.verified;
    } catch {
      persistedContractVerified = null;
    }
  }
  const contractVerified =
    overrides.contractVerified !== undefined ? overrides.contractVerified : persistedContractVerified;

  const webAudit =
    overrides.webAudit !== undefined
      ? overrides.webAudit
      : latestAudit
        ? {
            websiteStatus: latestAudit.reachable
              ? Array.isArray(latestAudit.issues) && latestAudit.issues.length > 0
                ? "NEEDS_ATTENTION"
                : "HEALTHY"
              : "UNREACHABLE",
            reachable: latestAudit.reachable,
            issueCodes: Array.isArray(latestAudit.issues)
              ? (latestAudit.issues as { code?: string }[]).map((i) => i.code ?? "").filter(Boolean)
              : [],
            pagespeedMobile: latestAudit.mobilePerformance,
          }
        : null;

  const score = scoreHunterOpportunity({
    project,
    contacts,
    needs: needs.map((n) => ({
      serviceCategory: n.serviceCategory,
      verification: n.verification,
      confidence: n.confidence,
      commercialPriority: n.commercialPriority,
      status: n.status,
    })),
    signals: signals.map((s) => ({ type: s.type, importance: s.importance, detectedAt: s.detectedAt })),
    weights: settings.weights,
    serviceProfile: settings.profile,
    contractVerified,
    githubActivity: overrides.githubActivity !== undefined ? overrides.githubActivity : latestGithub?.activityLevel ?? null,
    webAudit,
  });

  const activeNeeds = needs.filter((n) => n.status !== "REJECTED");
  const verifiedNeeds = activeNeeds.filter((n) => n.verification === "VERIFIED");
  const buyingSignals = signals.slice(0, 8).map((s) => ({
    type: s.type,
    title: s.title,
    importance: s.importance,
    detectedAt: s.detectedAt.toISOString(),
    sourceUrl: s.sourceUrl,
  }));

  const updated = await prisma.hunterProfile.update({
    where: { projectId },
    data: {
      opportunityScore: score.total,
      classification: score.classification,
      classificationReason: score.classificationReason,
      scoreBreakdown: score.breakdown as unknown as Prisma.InputJsonValue,
      qualified: score.qualified,
      primaryService: score.primaryService,
      recommendedServices: score.recommendedServices,
      serviceNeedCount: activeNeeds.length,
      verifiedNeedCount: verifiedNeeds.length,
      websiteStatus:
        overrides.webAudit?.websiteStatus ??
        (latestAudit ? (latestAudit.reachable ? (Array.isArray(latestAudit.issues) && latestAudit.issues.length > 0 ? "NEEDS_ATTENTION" : "HEALTHY") : "UNREACHABLE") : profile.websiteStatus),
      mobilePerformance: latestAudit?.mobilePerformance ?? profile.mobilePerformance,
      desktopPerformance: latestAudit?.desktopPerformance ?? profile.desktopPerformance,
      accessibilityScore: latestAudit?.mobileAccessibility ?? profile.accessibilityScore,
      seoScore: latestAudit?.mobileSeo ?? profile.seoScore,
      developmentActivity:
        overrides.githubActivity !== undefined
          ? overrides.githubActivity ?? "UNKNOWN"
          : latestGithub?.activityLevel ?? profile.developmentActivity,
      activityStatus: score.activityStatus,
      fundingStatus: score.fundingStatus,
      fundingTotal: project.fundingTotal,
      lastFundingAt: project.lastFundingAt,
      hasDecisionMaker: score.hasDecisionMaker,
      decisionMakerCount: score.decisionMakerCount,
      contactAccessibility: score.contactAccessibility,
      bestContactChannel: score.bestContactChannel,
      bestContactUrl: score.bestContactUrl,
      recommendedContactId: score.recommendedContactId,
      recommendedContactReason: score.recommendedContactReason,
      buyingIntentSignals: buyingSignals as unknown as Prisma.InputJsonValue,
      riskFlags: Array.from(new Set([...(project.riskFlags ?? []), ...score.riskFlags])),
      lastVerifiedAt: new Date(),
    },
  });

  const existingDeal = await prisma.hunterDeal.findUnique({ where: { projectId } });
  if (existingDeal) {
    const patch: Prisma.HunterDealUpdateInput = {};
    if (score.primaryService && !existingDeal.recommendedService) patch.recommendedService = score.primaryService;
    if (score.recommendedContactId && !existingDeal.contactId) {
      patch.contact = { connect: { id: score.recommendedContactId } };
      patch.contactRole = contacts.find((c) => c.id === score.recommendedContactId)?.position ?? null;
      patch.contactChannel = score.bestContactChannel ?? null;
    }
    if (!wasQualified && score.qualified && existingDeal.stage === "DISCOVERED") {
      patch.stage = "QUALIFIED";
    }
    if (Object.keys(patch).length > 0) {
      await prisma.hunterDeal.update({ where: { id: existingDeal.id }, data: patch });
    }
  } else if (score.qualified) {
    await prisma.hunterDeal.create({
      data: {
        projectId,
        stage: "QUALIFIED",
        recommendedService: score.primaryService,
        contactId: score.recommendedContactId,
        contactRole: contacts.find((c) => c.id === score.recommendedContactId)?.position ?? null,
        contactChannel: score.bestContactChannel ?? null,
      },
    });
  }

  await maybeNotifyQualified(project.name, projectId, score, wasQualified);
  return { score, profile: updated };
}

export async function recalculateAllHunterScores(): Promise<{ total: number; failed: number }> {
  const profiles = await prisma.hunterProfile.findMany({ select: { projectId: true } });
  let total = 0;
  let failed = 0;
  for (let i = 0; i < profiles.length; i += 2) {
    const batch = profiles.slice(i, i + 2);
    await Promise.all(
      batch.map(async (p) => {
        try {
          const res = await recalculateHunterScore(p.projectId);
          if (res) total += 1;
        } catch {
          failed += 1;
        }
      }),
    );
  }
  return { total, failed };
}
