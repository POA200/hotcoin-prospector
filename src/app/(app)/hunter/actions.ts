"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { runHunterDiscovery, type HunterDiscoveryFilters } from "@/lib/hunter/discovery";
import { runHunterMonitoring } from "@/lib/hunter/monitoring";
import { researchHunterProject } from "@/lib/hunter/research";
import { recalculateHunterScore } from "@/lib/hunter/score-project";
import { getHunterSettings } from "@/lib/hunter/settings";
import { generateHunterPitchWithAi, type HunterPitchRequest } from "@/lib/hunter/ai";
import {
  HUNTER_CHANNELS,
  HUNTER_PIPELINE_STAGES,
  PITCH_TONES,
  SERVICE_KEYS,
  serviceDef,
  serviceLabel,
} from "@/lib/hunter/constants";
import { classifyRoleCategory, isDecisionMakerPosition } from "@/lib/hunter/contacts";
import { xProfileUrl } from "@/lib/utils";
import type { PitchActionState } from "./action-types";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function num(fd: FormData, key: string): number | null {
  const raw = str(fd, key).replace(/[$,\s]/g, "");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function dateOrNull(fd: FormData, key: string): Date | null {
  const raw = str(fd, key);
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function cleanHandle(value: string): string | null {
  const v = value
    .trim()
    .replace(/^@/, "")
    .replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "")
    .split(/[/?#]/)[0];
  return v ? v : null;
}

function revalidateHunter(projectId?: string) {
  revalidatePath("/");
  revalidatePath("/hunter");
  revalidatePath("/hunter/discovery");
  revalidatePath("/hunter/opportunities");
  revalidatePath("/hunter/pipeline");
  revalidatePath("/hunter/signals");
  revalidatePath("/hunter/settings");
  revalidatePath("/contacts");
  revalidatePath("/projects");
  revalidatePath("/notifications");
  if (projectId) revalidatePath(`/hunter/opportunities/${projectId}`);
}

export async function startHunterDiscoveryAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const filters: HunterDiscoveryFilters = {
    ecosystems: formData.getAll("ecosystems").map(String).filter(Boolean),
    categories: formData.getAll("categories").map(String).filter(Boolean),
    period: (str(formData, "period") || "90d") as HunterDiscoveryFilters["period"],
    includeTokens: formData.get("includeTokens") === "on",
    includeNonToken: formData.get("includeNonToken") === "on",
    requireWebsite: formData.get("requireWebsite") === "on",
    withoutWebsite: formData.get("withoutWebsite") === "on",
    requireGithub: formData.get("requireGithub") === "on",
    requireFounder: formData.get("requireFounder") === "on",
    requireContactChannel: formData.get("requireContactChannel") === "on",
  };
  const maxResearchRaw = num(formData, "maxResearch");
  let runId = "";
  try {
    const result = await runHunterDiscovery({
      trigger: "MANUAL",
      triggeredBy: user.user?.email ?? "manual",
      filters,
      maxResearch: maxResearchRaw ?? undefined,
      forceResearch: formData.get("forceResearch") === "on",
    });
    runId = result.runId;
  } catch (err) {
    runId = `error-${encodeURIComponent((err as Error).message.slice(0, 120))}`;
  }
  revalidateHunter();
  redirect(`/hunter/discovery?run=${encodeURIComponent(runId)}`);
}

export async function researchHunterProjectAction(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = str(formData, "projectId");
  if (!projectId) return;
  const returnTo = str(formData, "returnTo");
  const force = formData.get("force") !== "false";
  try {
    await researchHunterProject(projectId, {
      force,
      trigger: "MANUAL",
      runPageSpeed: formData.get("pageSpeed") === "on",
    });
  } catch {
    // outcome recorded on profile; UI shows researchError
  }
  revalidateHunter(projectId);
  if (returnTo && returnTo.startsWith("/hunter")) {
    redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}researched=${Date.now()}`);
  }
  redirect(`/hunter/opportunities/${projectId}?researched=${Date.now()}`);
}

export async function runHunterMonitoringAction(): Promise<void> {
  await requireUser();
  let runId = "";
  try {
    const result = await runHunterMonitoring({ trigger: "MANUAL", triggeredBy: "manual" });
    runId = result.runId;
  } catch {
    runId = "";
  }
  revalidateHunter();
  redirect(`/hunter/signals${runId ? `?run=${runId}` : ""}`);
}

export async function updateNeedStatusAction(formData: FormData): Promise<void> {
  await requireUser();
  const needId = str(formData, "needId");
  const projectId = str(formData, "projectId");
  const statusRaw = str(formData, "status");
  const status = ["SUGGESTED", "CONFIRMED", "REJECTED", "MODIFIED"].includes(statusRaw) ? statusRaw : null;
  if (!needId || !projectId || !status) return;
  const existing = await prisma.hunterServiceNeed.findUnique({ where: { id: needId } });
  if (!existing || existing.projectId !== projectId) return;

  const data: Prisma.HunterServiceNeedUpdateInput = {
    status,
    statusNote: str(formData, "statusNote") || null,
    reviewedAt: status === "SUGGESTED" ? null : new Date(),
  };
  if (status === "MODIFIED") {
    const problem = str(formData, "problem");
    const solution = str(formData, "recommendedSolution");
    const deliverablesRaw = str(formData, "recommendedDeliverables");
    if (problem) data.problem = problem.slice(0, 1000);
    if (solution) data.recommendedSolution = solution.slice(0, 1200);
    if (deliverablesRaw) {
      data.recommendedDeliverables = deliverablesRaw
        .split(",")
        .map((d) => d.trim())
        .filter(Boolean)
        .slice(0, 12);
    }
    data.sourceOrigin = existing.sourceOrigin;
  }
  await prisma.hunterServiceNeed.update({ where: { id: needId }, data });
  await recalculateHunterScore(projectId);
  revalidateHunter(projectId);
  redirect(`/hunter/opportunities/${projectId}?tab=needs`);
}

export async function addHunterContactAction(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = str(formData, "projectId");
  const name = str(formData, "name");
  if (!projectId || !name) return;
  const position = str(formData, "position") || null;
  const xUsername = cleanHandle(str(formData, "xUsername"));
  const telegram = str(formData, "telegramUsername").replace(/^@/, "") || null;
  const email = str(formData, "email") || null;
  const contactFormUrl = str(formData, "contactFormUrl") || null;
  const linkedinUrl = str(formData, "linkedinUrl") || null;
  const sourceUrl = str(formData, "sourceUrl") || null;
  const dmStatusRaw = str(formData, "dmStatus");
  const dmStatus = ["OPEN", "CONDITIONAL", "CLOSED", "UNKNOWN"].includes(dmStatusRaw) ? dmStatusRaw : "UNKNOWN";
  const isDm = formData.get("isDecisionMaker") === "on";
  await prisma.contact.create({
    data: {
      projectId,
      name: name.slice(0, 150),
      position: position?.slice(0, 150) ?? null,
      roleCategory: str(formData, "roleCategory") || classifyRoleCategory(position),
      isDecisionMaker: isDm || isDecisionMakerPosition(position),
      xUsername,
      xProfileUrl: xUsername ? xProfileUrl(xUsername) : null,
      telegramUsername: telegram,
      telegramUrl: telegram ? `https://t.me/${telegram}` : null,
      linkedinUrl,
      email,
      contactFormUrl,
      dmStatus,
      dmVerifiedAt: dmStatus === "OPEN" ? new Date() : null,
      sourceUrl,
      sourceName: str(formData, "sourceName") || "Manual research",
      verificationStatus: formData.get("verified") === "on" ? "VERIFIED" : "UNVERIFIED",
      verifiedAt: formData.get("verified") === "on" ? new Date() : null,
      notes: str(formData, "notes") || null,
      lastCheckedAt: new Date(),
    },
  });
  await recalculateHunterScore(projectId);
  revalidateHunter(projectId);
  redirect(`/hunter/opportunities/${projectId}?tab=contacts`);
}

export async function updateHunterContactAction(formData: FormData): Promise<void> {
  await requireUser();
  const contactId = str(formData, "contactId");
  const projectId = str(formData, "projectId");
  if (!contactId || !projectId) return;
  const existing = await prisma.contact.findUnique({ where: { id: contactId } });
  if (!existing || existing.projectId !== projectId) return;
  const dmStatusRaw = str(formData, "dmStatus");
  const dmStatus = ["OPEN", "CONDITIONAL", "CLOSED", "UNKNOWN"].includes(dmStatusRaw) ? dmStatusRaw : existing.dmStatus;
  const verified = formData.get("verified") === "on";
  const position = str(formData, "position") || existing.position;
  const xUsername = cleanHandle(str(formData, "xUsername")) ?? existing.xUsername;
  await prisma.contact.update({
    where: { id: contactId },
    data: {
      position,
      roleCategory: str(formData, "roleCategory") || existing.roleCategory || classifyRoleCategory(position),
      isDecisionMaker: formData.get("isDecisionMaker") === "on" || isDecisionMakerPosition(position),
      xUsername,
      xProfileUrl: xUsername ? existing.xProfileUrl ?? xProfileUrl(xUsername) : existing.xProfileUrl,
      email: str(formData, "email") || existing.email,
      dmStatus,
      dmVerifiedAt: dmStatus === "OPEN" && existing.dmStatus !== "OPEN" ? new Date() : existing.dmVerifiedAt,
      dmEvidenceUrl: str(formData, "dmEvidenceUrl") || existing.dmEvidenceUrl,
      verificationStatus: verified ? "VERIFIED" : "UNVERIFIED",
      verifiedAt: verified ? existing.verifiedAt ?? new Date() : null,
      sourceUrl: str(formData, "sourceUrl") || existing.sourceUrl,
      notes: str(formData, "notes") || existing.notes,
      lastCheckedAt: new Date(),
    },
  });
  await recalculateHunterScore(projectId);
  revalidateHunter(projectId);
  redirect(`/hunter/opportunities/${projectId}?tab=contacts`);
}

export async function deleteHunterContactAction(formData: FormData): Promise<void> {
  await requireUser();
  const contactId = str(formData, "contactId");
  const projectId = str(formData, "projectId");
  if (!contactId || !projectId) return;
  await prisma.contact.deleteMany({ where: { id: contactId, projectId } });
  await recalculateHunterScore(projectId);
  revalidateHunter(projectId);
  redirect(`/hunter/opportunities/${projectId}?tab=contacts`);
}

export async function saveHunterDealAction(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = str(formData, "projectId");
  const stageRaw = str(formData, "stage");
  const stage = (HUNTER_PIPELINE_STAGES as readonly string[]).includes(stageRaw) ? stageRaw : null;
  if (!projectId || !stage) return;
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true } });
  if (!project) return;
  const existing = await prisma.hunterDeal.findUnique({ where: { projectId } });
  const now = new Date();
  const data: Prisma.HunterDealUncheckedUpdateInput = { stage };
  const contactedStages = ["CONTACTED", "REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING", "CLIENT_WON"];
  const contactIdInput = str(formData, "contactId");
  if (formData.has("contactId")) {
    if (contactIdInput) {
      const contact = await prisma.contact.findFirst({
        where: { id: contactIdInput, projectId },
        select: { id: true },
      });
      data.contactId = contact ? contact.id : null;
    } else {
      data.contactId = null;
    }
  }
  if (formData.has("contactChannel")) data.contactChannel = str(formData, "contactChannel") || null;
  if (formData.has("recommendedService")) data.recommendedService = str(formData, "recommendedService") || null;
  if (formData.has("nextFollowUpAt")) data.nextFollowUpAt = dateOrNull(formData, "nextFollowUpAt");
  if (formData.has("expectedBudget")) data.expectedBudget = num(formData, "expectedBudget");
  if (formData.has("quotedAmount")) data.quotedAmount = num(formData, "quotedAmount");
  if (formData.has("projectScope")) data.projectScope = str(formData, "projectScope") || null;
  if (formData.has("outcome")) data.outcome = str(formData, "outcome") || null;
  if (formData.has("lostReason")) data.lostReason = str(formData, "lostReason") || null;
  if (formData.has("notes")) {
    const newNote = str(formData, "notes");
    if (newNote) {
      const stamp = now.toISOString().slice(0, 10);
      data.notes = existing?.notes ? `${existing.notes}\n[${stamp}] ${newNote}` : `[${stamp}] ${newNote}`;
    }
  }

  if (stage === "CLIENT_WON" || stage === "REJECTED") {
    data.closedAt = existing?.closedAt ?? now;
  } else if (existing?.closedAt) {
    data.closedAt = null;
  }

  if (existing) {
    if (contactedStages.includes(stage)) {
      if (!existing.firstContactAt) data.firstContactAt = now;
      if (existing.stage !== stage) data.lastContactAt = now;
    }
    await prisma.hunterDeal.update({ where: { id: existing.id }, data });
  } else {
    await prisma.hunterDeal.create({
      data: {
        projectId,
        stage,
        contactId: typeof data.contactId === "string" ? data.contactId : null,
        contactChannel: typeof data.contactChannel === "string" ? data.contactChannel : null,
        recommendedService: typeof data.recommendedService === "string" ? data.recommendedService : null,
        nextFollowUpAt: (data.nextFollowUpAt as Date | null | undefined) ?? null,
        expectedBudget: (data.expectedBudget as number | null | undefined) ?? null,
        quotedAmount: (data.quotedAmount as number | null | undefined) ?? null,
        projectScope: typeof data.projectScope === "string" ? data.projectScope : null,
        notes: typeof data.notes === "string" ? data.notes : null,
        firstContactAt: ["CONTACTED", "REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING", "CLIENT_WON"].includes(stage)
          ? now
          : null,
        lastContactAt: ["CONTACTED", "REPLIED", "INTERESTED", "DISCUSSING_SCOPE", "PROPOSAL_SENT", "NEGOTIATING", "CLIENT_WON"].includes(stage)
          ? now
          : null,
        closedAt: stage === "CLIENT_WON" || stage === "REJECTED" ? now : null,
      },
    });
  }
  revalidateHunter(projectId);
  revalidatePath("/hunter/pipeline");
}

export async function generateHunterPitchAction(
  _prev: PitchActionState | undefined,
  formData: FormData,
): Promise<PitchActionState> {
  try {
    await requireUser();
    const projectId = str(formData, "projectId");
    const serviceCategory = str(formData, "serviceCategory");
    const pitchType = str(formData, "pitchType") === "WARM" ? "WARM" : "COLD";
    const channel = str(formData, "channel");
    const tone = str(formData, "tone");
    const contactId = str(formData, "contactId");
    const relationshipContext = str(formData, "relationshipContext").slice(0, 1500);
    if (!projectId) return { error: "Project is required" };
    if (!SERVICE_KEYS.includes(serviceCategory)) return { error: "Choose a valid service to pitch" };
    if (!(HUNTER_CHANNELS as readonly string[]).includes(channel)) return { error: "Choose a valid channel" };
    if (!(PITCH_TONES as readonly string[]).includes(tone)) return { error: "Choose a valid tone" };

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      include: {
        hunterProfile: true,
        hunterNeeds: { where: { serviceCategory, status: { not: "REJECTED" } }, orderBy: { createdAt: "desc" } },
        contacts: true,
      },
    });
    if (!project) return { error: "Project not found" };
    const settings = await getHunterSettings();
    const contact = contactId ? project.contacts.find((c) => c.id === contactId) ?? null : null;

    const needs = [...project.hunterNeeds].sort((a, b) => {
      const statusRank = (s: string) => (s === "CONFIRMED" ? 3 : s === "MODIFIED" ? 2 : 1);
      if (statusRank(b.status) !== statusRank(a.status)) return statusRank(b.status) - statusRank(a.status);
      const verRank = (v: string) => (v === "VERIFIED" ? 3 : v === "STRONG_INFERENCE" ? 2 : 1);
      return verRank(b.verification) - verRank(a.verification);
    });
    const need = needs[0] ?? null;
    const evidenceNotes: string[] = [];
    if (need && Array.isArray(need.evidence)) {
      for (const e of need.evidence.slice(0, 4)) {
        if (e && typeof e === "object" && typeof (e as { observation?: string }).observation === "string") {
          evidenceNotes.push((e as { observation: string }).observation);
        }
      }
    }
    const signals = await prisma.hunterSignal.findMany({
      where: { projectId },
      orderBy: { detectedAt: "desc" },
      take: 5,
    });
    const historyRows =
      pitchType === "WARM"
        ? await prisma.hunterOutreach.findMany({
            where: {
              projectId,
              status: { in: ["SENT", "REPLIED", "CLOSED", "NO_RESPONSE"] },
              ...(contactId ? { contactId } : {}),
            },
            orderBy: { createdAt: "desc" },
            take: 8,
          })
        : [];
    const request: HunterPitchRequest = {
      project: {
        name: project.name,
        ticker: project.ticker,
        category: project.category,
        chain: project.chain,
        website: project.website,
        description: project.description?.slice(0, 600) ?? null,
        maturity: project.hunterProfile?.maturity ?? null,
        hasToken: project.tokenStatus === "TOKEN" || Boolean(project.ticker || project.contractAddress),
      },
      recentSignals: signals.map((s) => ({
        type: s.type,
        title: s.title,
        publishedAt: s.publishedAt ? s.publishedAt.toISOString() : null,
      })),
      serviceCategory,
      serviceProblem: need?.problem ?? null,
      serviceEvidence: evidenceNotes,
      serviceVerification: need?.verification ?? null,
      contact: contact
        ? {
            name: contact.name,
            position: contact.position,
            roleCategory: contact.roleCategory,
            xUsername: contact.xUsername,
          }
        : null,
      pitchType,
      channel: channel as HunterPitchRequest["channel"],
      tone: tone as HunterPitchRequest["tone"],
      relationshipContext,
      conversationHistory: historyRows
        .reverse()
        .map((o) => ({
          direction: o.direction,
          message: o.message.slice(0, 800),
          sentAt: o.sentAt ? o.sentAt.toISOString() : null,
        })),
      profile: settings.profile,
    };
    const result = await generateHunterPitchWithAi(request);
    if (!result.ok || !result.message) {
      return { error: result.error ?? "Pitch generation failed" };
    }
    const deal = await prisma.hunterDeal.findUnique({ where: { projectId } });
    const draft = await prisma.hunterOutreach.create({
      data: {
        projectId,
        dealId: deal?.id ?? null,
        contactId: contact?.id ?? null,
        channel,
        direction: "OUTBOUND",
        status: "DRAFT",
        pitchType,
        tone,
        serviceCategory,
        subject: result.subject ?? null,
        message: result.message,
        aiGenerated: true,
        model: result.model ?? null,
      },
    });
    revalidateHunter(projectId);
    return {
      ok: true,
      pitch: {
        outreachId: draft.id,
        subject: result.subject ?? "",
        message: result.message,
        pitchType,
        tone,
        channel,
        serviceCategory,
        model: result.model ?? null,
        trimmed: result.trimmed ?? false,
      },
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function markHunterOutreachSentAction(formData: FormData): Promise<void> {
  await requireUser();
  const outreachId = str(formData, "outreachId");
  const projectId = str(formData, "projectId");
  if (!outreachId || !projectId) return;
  const outreach = await prisma.hunterOutreach.findUnique({ where: { id: outreachId } });
  if (!outreach || outreach.projectId !== projectId) return;
  const now = new Date();
  await prisma.hunterOutreach.update({
    where: { id: outreachId },
    data: { status: "SENT", sentAt: outreach.sentAt ?? now },
  });
  const deal = await prisma.hunterDeal.findUnique({ where: { projectId } });
  if (deal) {
    const data: Prisma.HunterDealUncheckedUpdateInput = {
      lastContactAt: now,
      firstContactAt: deal.firstContactAt ?? now,
    };
    if (["DISCOVERED", "RESEARCHING", "QUALIFIED", "READY_TO_CONTACT"].includes(deal.stage)) data.stage = "CONTACTED";
    if (!deal.contactId && outreach.contactId) data.contactId = outreach.contactId;
    if (!deal.contactChannel) data.contactChannel = outreach.channel;
    await prisma.hunterDeal.update({ where: { id: deal.id }, data });
  } else {
    await prisma.hunterDeal.create({
      data: {
        projectId,
        stage: "CONTACTED",
        contactId: outreach.contactId,
        contactChannel: outreach.channel,
        firstContactAt: now,
        lastContactAt: now,
      },
    });
  }
  revalidateHunter(projectId);
}

export async function updateHunterOutreachStatusAction(formData: FormData): Promise<void> {
  await requireUser();
  const outreachId = str(formData, "outreachId");
  const projectId = str(formData, "projectId");
  const statusRaw = str(formData, "status");
  const status = ["DRAFT", "SENT", "REPLIED", "NO_RESPONSE", "CLOSED"].includes(statusRaw) ? statusRaw : null;
  if (!outreachId || !projectId || !status) return;
  const outreach = await prisma.hunterOutreach.findUnique({ where: { id: outreachId } });
  if (!outreach || outreach.projectId !== projectId) return;
  const now = new Date();
  await prisma.hunterOutreach.update({
    where: { id: outreachId },
    data: {
      status,
      sentAt: status === "SENT" || status === "NO_RESPONSE" || status === "CLOSED" ? outreach.sentAt ?? now : outreach.sentAt,
      repliedAt: status === "REPLIED" ? outreach.repliedAt ?? now : outreach.repliedAt,
    },
  });
  if (status === "REPLIED" || status === "NO_RESPONSE" || status === "CLOSED") {
    const deal = await prisma.hunterDeal.findUnique({ where: { projectId } });
    if (deal) {
      const data: Prisma.HunterDealUncheckedUpdateInput = { lastContactAt: now };
      if (status === "REPLIED" && ["CONTACTED", "READY_TO_CONTACT", "QUALIFIED"].includes(deal.stage)) data.stage = "REPLIED";
      await prisma.hunterDeal.update({ where: { id: deal.id }, data });
    }
  }
  revalidateHunter(projectId);
}

export async function deleteHunterOutreachAction(formData: FormData): Promise<void> {
  await requireUser();
  const outreachId = str(formData, "outreachId");
  const projectId = str(formData, "projectId");
  if (!outreachId || !projectId) return;
  await prisma.hunterOutreach.deleteMany({ where: { id: outreachId, projectId } });
  revalidateHunter(projectId);
}

export async function logHunterOutreachAction(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = str(formData, "projectId");
  const channel = str(formData, "channel");
  const direction = str(formData, "direction") === "INBOUND" ? "INBOUND" : "OUTBOUND";
  const message = str(formData, "message");
  const contactIdRaw = str(formData, "contactId");
  let contactId: string | null = null;
  if (contactIdRaw) {
    const contact = await prisma.contact.findFirst({
      where: { id: contactIdRaw, projectId },
      select: { id: true },
    });
    contactId = contact?.id ?? null;
  }
  if (!projectId || !message || !(HUNTER_CHANNELS as readonly string[]).includes(channel)) return;
  const now = new Date();
  const deal = await prisma.hunterDeal.findUnique({ where: { projectId } });
  await prisma.hunterOutreach.create({
    data: {
      projectId,
      dealId: deal?.id ?? null,
      contactId,
      channel,
      direction,
      status: direction === "INBOUND" ? "REPLIED" : "SENT",
      subject: str(formData, "subject") || null,
      message: message.slice(0, 6000),
      sentAt: now,
      repliedAt: direction === "INBOUND" ? now : null,
      notes: str(formData, "notes") || null,
    },
  });
  if (deal) {
    const data: Prisma.HunterDealUncheckedUpdateInput = { lastContactAt: now };
    if (!deal.firstContactAt) data.firstContactAt = now;
    if (!deal.contactId && contactId) data.contactId = contactId;
    if (!deal.contactChannel) data.contactChannel = channel;
    if (direction === "INBOUND" && ["DISCOVERED", "RESEARCHING", "QUALIFIED", "READY_TO_CONTACT", "CONTACTED"].includes(deal.stage)) {
      data.stage = deal.stage === "CONTACTED" ? "REPLIED" : "CONTACTED";
    }
    if (["DISCOVERED", "RESEARCHING", "QUALIFIED", "READY_TO_CONTACT"].includes(deal.stage) && direction === "OUTBOUND") {
      data.stage = "CONTACTED";
    }
    await prisma.hunterDeal.update({ where: { id: deal.id }, data });
  } else {
    await prisma.hunterDeal.create({
      data: {
        projectId,
        stage: direction === "INBOUND" ? "REPLIED" : "CONTACTED",
        contactId,
        contactChannel: channel,
        firstContactAt: now,
        lastContactAt: now,
      },
    });
  }
  revalidateHunter(projectId);
}

export async function saveHunterFilterAction(formData: FormData): Promise<void> {
  await requireUser();
  const name = str(formData, "name").slice(0, 80);
  const query = str(formData, "query").slice(0, 2000);
  if (!name) return;
  await prisma.savedFilter.upsert({
    where: { name: `HUNTER · ${name}` },
    create: { name: `HUNTER · ${name}`, app: "HUNTER", filters: { query } },
    update: { filters: { query }, app: "HUNTER" },
  });
  revalidatePath("/hunter/opportunities");
}

export async function deleteHunterFilterAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = str(formData, "id");
  if (!id) return;
  await prisma.savedFilter.deleteMany({ where: { id, app: "HUNTER" } });
  revalidatePath("/hunter/opportunities");
}

export async function addManualHunterNeedAction(formData: FormData): Promise<void> {
  await requireUser();
  const projectId = str(formData, "projectId");
  const serviceCategory = str(formData, "serviceCategory");
  const problem = str(formData, "problem");
  const sourceUrl = str(formData, "sourceUrl");
  if (!projectId || !SERVICE_KEYS.includes(serviceCategory) || !problem || !/^https?:\/\//i.test(sourceUrl)) return;
  const def = serviceDef(serviceCategory);
  await prisma.hunterServiceNeed.create({
    data: {
      projectId,
      serviceCategory,
      serviceLabel: serviceLabel(serviceCategory),
      problem: problem.slice(0, 1000),
      evidence: [
        {
          observation: `Manually recorded observation: ${problem.slice(0, 400)}`,
          sourceUrl,
          sourceType: "PROJECT_DATA",
          observedAt: new Date().toISOString(),
        },
      ] as unknown as Prisma.InputJsonValue,
      sourceUrls: [sourceUrl],
      whyItMatters: str(formData, "whyItMatters") || "Manually verified by the user from the linked source.",
      recommendedSolution: str(formData, "recommendedSolution") || def?.description || "Custom engagement scoped after review.",
      recommendedDeliverables: (str(formData, "recommendedDeliverables") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 10),
      commercialRelevance: str(formData, "commercialRelevance") || null,
      confidence: "HIGH",
      verification: "VERIFIED",
      commercialPriority: ["HIGH", "MEDIUM", "LOW"].includes(str(formData, "commercialPriority"))
        ? str(formData, "commercialPriority")
        : "MEDIUM",
      sourceOrigin: "MANUAL",
      status: "CONFIRMED",
      reviewedAt: new Date(),
      statusNote: "Manually added by user.",
      evidenceAt: new Date(),
    },
  });
  await recalculateHunterScore(projectId);
  revalidateHunter(projectId);
  redirect(`/hunter/opportunities/${projectId}?tab=needs`);
}
