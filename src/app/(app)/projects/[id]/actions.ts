"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { recalculateProjectScore } from "@/lib/score-service";
import { analyzeProjectWithAi, generateOutreachWithAi } from "@/lib/ai";
import type { ActionState } from "./action-types";
import {
  ACCESS_LABELS,
  PIPELINE_STATUSES,
  isHotcoinExchange,
  normalizeExchangeKey,
  xProfileUrl,
} from "@/lib/utils";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function nullable(fd: FormData, key: string): string | null {
  const v = str(fd, key);
  return v ? v : null;
}

function optionalNumber(fd: FormData, key: string): number | null {
  const v = str(fd, key).replace(/[$,\s]/g, "");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function optionalDate(fd: FormData, key: string): Date | null {
  const v = str(fd, key);
  if (!v) return null;
  const d = new Date(v);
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

function revalidateProject(id: string) {
  revalidatePath(`/projects/${id}`);
  revalidatePath("/projects");
  revalidatePath("/");
  revalidatePath("/pipeline");
  revalidatePath("/alerts");
  revalidatePath("/settings");
}

export async function updateProjectAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "projectId");
  if (!id) return;
  const tags = str(formData, "tags")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const tgeStatus = str(formData, "tgeStatus") || "UNKNOWN";
  const tokenStatus = str(formData, "tokenStatus") || "UNKNOWN";
  const category = nullable(formData, "category");
  await prisma.project.update({
    where: { id },
    data: {
      category,
      description: nullable(formData, "description"),
      website: nullable(formData, "website"),
      xAccount: cleanHandle(str(formData, "xAccount")),
      telegram: nullable(formData, "telegram"),
      discord: nullable(formData, "discord"),
      githubUrl: nullable(formData, "githubUrl"),
      docsUrl: nullable(formData, "docsUrl"),
      tgeStatus: ["UNKNOWN", "UPCOMING", "COMPLETED", "ANNOUNCED"].includes(tgeStatus) ? tgeStatus : "UNKNOWN",
      tokenStatus: ["UNKNOWN", "TOKEN", "UPCOMING", "NO_TOKEN"].includes(tokenStatus) ? tokenStatus : "UNKNOWN",
      notes: nullable(formData, "notes"),
      tags: Array.from(new Set(tags)),
    },
  });
  await recalculateProjectScore(id);
  revalidateProject(id);
}

const STAGE_ORDER = [
  "DISCOVERED",
  "RESEARCHING",
  "QUALIFIED",
  "READY_TO_CONTACT",
  "CONTACTED",
  "REPLIED",
  "INTERESTED",
  "NEGOTIATING",
  "DEAL_CLOSED",
  "FOLLOW_UP_LATER",
  "REJECTED",
];

export async function updatePipelineAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "projectId");
  const stage = str(formData, "pipelineStatus");
  if (!id || !(PIPELINE_STATUSES as readonly string[]).includes(stage)) return;
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return;
  const now = new Date();
  const contactedStages = ["CONTACTED", "REPLIED", "INTERESTED", "NEGOTIATING", "DEAL_CLOSED"];
  const data: Prisma.ProjectUpdateInput = {
    pipelineStatus: stage,
    contactPerson: nullable(formData, "contactPerson"),
    contactChannel: nullable(formData, "contactChannel"),
    dealStatus: nullable(formData, "dealStatus"),
    expectedListingPackage: nullable(formData, "expectedListingPackage"),
    estimatedListingFee: optionalNumber(formData, "estimatedListingFee"),
    finalOutcome: nullable(formData, "finalOutcome"),
  };
  const followUpAt = optionalDate(formData, "followUpAt");
  data.followUpAt = followUpAt;
  if ((stage === "QUALIFIED" || contactedStages.includes(stage)) && !existing.qualifiedAt) {
    data.qualifiedAt = now;
  }
  if (contactedStages.includes(stage) && !existing.firstContactedAt && stage !== "QUALIFIED") {
    data.firstContactedAt = now;
    data.lastContactAt = now;
  } else if (stage === "CONTACTED" || stage === "REPLIED") {
    data.lastContactAt = now;
  }
  await prisma.project.update({ where: { id }, data });
  await recalculateProjectScore(id);
  revalidateProject(id);
}

export async function updateStatusQuickAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "projectId");
  const stage = str(formData, "pipelineStatus");
  if (!id || !(PIPELINE_STATUSES as readonly string[]).includes(stage)) return;
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) return;
  const now = new Date();
  const touched = ["CONTACTED", "REPLIED", "INTERESTED", "NEGOTIATING", "DEAL_CLOSED"];
  const data: Prisma.ProjectUpdateInput = { pipelineStatus: stage };
  if ((stage === "QUALIFIED" || touched.includes(stage)) && !existing.qualifiedAt) data.qualifiedAt = now;
  if (touched.includes(stage) && !existing.firstContactedAt) {
    data.firstContactedAt = now;
    data.lastContactAt = now;
  }
  await prisma.project.update({ where: { id }, data });
  await recalculateProjectScore(id);
  revalidateProject(id);
}

export async function addContactAction(formData: FormData) {
  await requireUser();
  const projectId = str(formData, "projectId");
  const name = str(formData, "name");
  if (!projectId || !name) return;
  const xUsername = cleanHandle(str(formData, "xUsername"));
  const telegram = nullable(formData, "telegramUsername");
  await prisma.contact.create({
    data: {
      projectId,
      name,
      position: nullable(formData, "position"),
      roleCategory: nullable(formData, "roleCategory"),
      isDecisionMaker: formData.get("isDecisionMaker") === "on",
      xUsername,
      xProfileUrl: xUsername ? xProfileUrl(xUsername) : null,
      telegramUsername: telegram,
      telegramUrl: telegram ? `https://t.me/${telegram.replace(/^@/, "")}` : null,
      discordHandle: nullable(formData, "discordHandle"),
      linkedinUrl: nullable(formData, "linkedinUrl"),
      email: nullable(formData, "email"),
      contactFormUrl: nullable(formData, "contactFormUrl"),
      otherContact: nullable(formData, "otherContact"),
      sourceUrl: nullable(formData, "sourceUrl"),
      sourceName: nullable(formData, "sourceName") ?? "Manual research",
      notes: nullable(formData, "notes"),
      verificationStatus: "UNVERIFIED",
      dmStatus: "UNKNOWN",
      accessClassification: null,
    },
  });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function updateContactAction(formData: FormData) {
  await requireUser();
  const contactId = str(formData, "contactId");
  const projectId = str(formData, "projectId");
  if (!contactId || !projectId) return;
  const existing = await prisma.contact.findUnique({ where: { id: contactId } });
  if (!existing) return;
  const dmStatusRaw = str(formData, "dmStatus");
  const dmStatus = ["OPEN", "CONDITIONAL", "CLOSED", "UNKNOWN"].includes(dmStatusRaw) ? dmStatusRaw : "UNKNOWN";
  const verificationRaw = str(formData, "verificationStatus");
  const verificationStatus = ["VERIFIED", "UNVERIFIED", "OUTDATED"].includes(verificationRaw) ? verificationRaw : "UNVERIFIED";
  const dmEvidenceUrl = nullable(formData, "dmEvidenceUrl");
  const dmVerificationMethod = nullable(formData, "dmVerificationMethod");
  const xUsername = cleanHandle(str(formData, "xUsername"));
  const changedDm = dmStatus !== existing.dmStatus;
  await prisma.contact.update({
    where: { id: contactId },
    data: {
      name: str(formData, "name") || existing.name,
      position: nullable(formData, "position"),
      roleCategory: nullable(formData, "roleCategory"),
      isDecisionMaker: formData.get("isDecisionMaker") === "on",
      xUsername,
      xProfileUrl: xUsername ? xProfileUrl(xUsername) : null,
      telegramUsername: nullable(formData, "telegramUsername"),
      telegramUrl: nullable(formData, "telegramUsername")
        ? `https://t.me/${(nullable(formData, "telegramUsername") ?? "").replace(/^@/, "")}`
        : null,
      discordHandle: nullable(formData, "discordHandle"),
      linkedinUrl: nullable(formData, "linkedinUrl"),
      email: nullable(formData, "email"),
      contactFormUrl: nullable(formData, "contactFormUrl"),
      otherContact: nullable(formData, "otherContact"),
      sourceUrl: nullable(formData, "sourceUrl"),
      notes: nullable(formData, "notes"),
      dmStatus,
      dmEvidenceUrl,
      dmVerificationMethod,
      dmVerifiedAt: dmStatus === "UNKNOWN" ? null : dmVerifiedAtUpdate(dmEvidenceUrl, dmVerificationMethod, existing.dmVerifiedAt, changedDm),
      verificationStatus,
      lastCheckedAt: new Date(),
    },
  });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

function dmVerifiedAtUpdate(
  evidence: string | null,
  method: string | null,
  existing: Date | null,
  changed: boolean,
): Date | null {
  if (evidence || method) return new Date();
  if (changed) return null;
  return existing;
}

export async function deleteContactAction(formData: FormData) {
  await requireUser();
  const contactId = str(formData, "contactId");
  const projectId = str(formData, "projectId");
  if (!contactId || !projectId) return;
  await prisma.contact.deleteMany({ where: { id: contactId } });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function addChannelAction(formData: FormData) {
  await requireUser();
  const projectId = str(formData, "projectId");
  const type = str(formData, "type") || "Other";
  let url = nullable(formData, "url");
  const handle = nullable(formData, "handle");
  if (!url && handle) {
    if (type === "Telegram" || type === "Telegram Group") url = `https://t.me/${handle.replace(/^@/, "")}`;
    else if (type === "X") url = xProfileUrl(handle);
  }
  if (!projectId || !url) return;
  const access = str(formData, "accessClassification");
  await prisma.projectChannel.create({
    data: {
      projectId,
      type,
      label: nullable(formData, "label"),
      handle,
      url,
      accessClassification: access in ACCESS_LABELS ? access : null,
      verificationStatus: str(formData, "verificationStatus") === "VERIFIED" ? "VERIFIED" : "UNVERIFIED",
      sourceUrl: nullable(formData, "sourceUrl"),
      sourceName: nullable(formData, "sourceName") ?? "Manual research",
      lastCheckedAt: new Date(),
    },
  });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function deleteChannelAction(formData: FormData) {
  await requireUser();
  const channelId = str(formData, "channelId");
  const projectId = str(formData, "projectId");
  if (!channelId || !projectId) return;
  await prisma.projectChannel.deleteMany({ where: { id: channelId } });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function addExchangeListingAction(formData: FormData) {
  await requireUser();
  const projectId = str(formData, "projectId");
  const exchange = str(formData, "exchange");
  const type = str(formData, "type") === "DEX" ? "DEX" : "CEX";
  if (!projectId || !exchange) return;
  const exchangeKey = normalizeExchangeKey(exchange);
  const isHotcoin = isHotcoinExchange(exchange);
  await prisma.exchangeListing.upsert({
    where: { projectId_exchangeKey_type: { projectId, exchangeKey, type } },
    create: {
      projectId,
      exchange,
      exchangeKey,
      type,
      pair: nullable(formData, "pair"),
      url: nullable(formData, "url"),
      source: "MANUAL",
      sourceUrl: nullable(formData, "sourceUrl"),
      isHotcoin,
    },
    update: {
      exchange,
      pair: nullable(formData, "pair"),
      url: nullable(formData, "url"),
      source: "MANUAL",
      sourceUrl: nullable(formData, "sourceUrl"),
      isHotcoin,
      verifiedAt: new Date(),
    },
  });
  const listings = await prisma.exchangeListing.findMany({ where: { projectId } });
  const cexKeys = new Set(listings.filter((l) => l.type === "CEX").map((l) => l.exchangeKey));
  const dexKeys = new Set(listings.filter((l) => l.type === "DEX").map((l) => l.exchangeKey));
  const hotcoinStatus = ["NEVER_LISTED", "CURRENTLY_LISTED", "PREVIOUSLY_LISTED_DELISTED", "UNVERIFIED"].includes(
    str(formData, "hotcoinStatus"),
  )
    ? str(formData, "hotcoinStatus")
    : undefined;
  if (isHotcoin) {
    await prisma.project.update({
      where: { id: projectId },
      data: {
        cexCount: cexKeys.size,
        dexCount: dexKeys.size,
        hotcoinStatus: hotcoinStatus ?? "CURRENTLY_LISTED",
        hotcoinTradingStatus: "ACTIVE",
        hotcoinVerifiedAt: new Date(),
        hotcoinEvidence: "Manually recorded by user.",
        hotcoinAnnouncementUrl: nullable(formData, "announcementUrl") ?? undefined,
      },
    });
  } else {
    await prisma.project.update({
      where: { id: projectId },
      data: { cexCount: cexKeys.size, dexCount: dexKeys.size },
    });
  }
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function deleteExchangeListingAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "listingId");
  const projectId = str(formData, "projectId");
  if (!id || !projectId) return;
  const listing = await prisma.exchangeListing.findUnique({ where: { id } });
  await prisma.exchangeListing.deleteMany({ where: { id } });
  const listings = await prisma.exchangeListing.findMany({ where: { projectId } });
  const cexKeys = new Set(listings.filter((l) => l.type === "CEX").map((l) => l.exchangeKey));
  const dexKeys = new Set(listings.filter((l) => l.type === "DEX").map((l) => l.exchangeKey));
  const update: Prisma.ProjectUpdateInput = { cexCount: cexKeys.size, dexCount: dexKeys.size };
  if (listing?.isHotcoin) {
    update.hotcoinStatus = "UNVERIFIED";
    update.hotcoinTradingStatus = "UNKNOWN";
    update.hotcoinEvidence = "Manual Hotcoin listing was removed; status needs re-verification.";
  }
  await prisma.project.update({ where: { id: projectId }, data: update });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function addAlertAction(formData: FormData) {
  await requireUser();
  const projectId = str(formData, "projectId");
  const title = str(formData, "title");
  if (!projectId || !title) return;
  const importance = str(formData, "importance");
  await prisma.opportunityAlert.create({
    data: {
      projectId,
      type: "MANUAL_NOTE",
      title,
      description: nullable(formData, "description"),
      whyOpportunity: str(formData, "whyOpportunity") || "Manually logged opportunity signal.",
      sourceUrl: nullable(formData, "sourceUrl"),
      importance: ["HIGH", "MEDIUM", "LOW"].includes(importance) ? importance : "MEDIUM",
      publishedAt: new Date(),
    },
  });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function deleteAlertAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "alertId");
  const projectId = str(formData, "projectId");
  if (!id || !projectId) return;
  await prisma.opportunityAlert.deleteMany({ where: { id, type: "MANUAL_NOTE" } });
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function runAiAnalysisAction(_prev: ActionState | undefined, formData: FormData): Promise<ActionState> {
  try {
    await requireUser();
    const projectId = str(formData, "projectId");
    if (!projectId) return { error: "Missing project" };
    await analyzeProjectWithAi(projectId);
    revalidateProject(projectId);
    return { ok: true };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function generateDraftAction(_prev: ActionState | undefined, formData: FormData): Promise<ActionState> {
  try {
    await requireUser();
    const projectId = str(formData, "projectId");
    const contactId = nullable(formData, "contactId");
    const channel = str(formData, "channel") || "X_DM";
    if (!projectId) return { error: "Missing project" };
    const draft = await generateOutreachWithAi(projectId, {
      channel,
      contactId: contactId ?? undefined,
    });
    const validContact = contactId
      ? await prisma.contact.findFirst({ where: { id: contactId, projectId } })
      : null;
    await prisma.outreach.create({
      data: {
        projectId,
        contactId: validContact?.id ?? null,
        channel,
        subject: draft.subject || null,
        message: draft.message,
        status: "DRAFT",
        aiGenerated: true,
        model: draft.model,
      },
    });
    revalidateProject(projectId);
    return { ok: true };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function createOutreachAction(formData: FormData) {
  await requireUser();
  const projectId = str(formData, "projectId");
  const channel = str(formData, "channel") || "X_DM";
  const message = str(formData, "message");
  if (!projectId || !message) return;
  const contactId = nullable(formData, "contactId");
  const validContact = contactId
    ? await prisma.contact.findFirst({ where: { id: contactId, projectId } })
    : null;
  const statusRaw = str(formData, "status");
  const status = ["DRAFT", "SENT", "REPLIED", "NO_RESPONSE", "CLOSED"].includes(statusRaw) ? statusRaw : "DRAFT";
  const subject = nullable(formData, "subject");
  await prisma.outreach.create({
    data: {
      projectId,
      contactId: validContact?.id ?? null,
      channel,
      subject,
      message,
      status,
      aiGenerated: false,
      notes: nullable(formData, "notes"),
      sentAt: status === "SENT" || status === "REPLIED" || status === "NO_RESPONSE" || status === "CLOSED" ? new Date() : null,
    },
  });
  if (status !== "DRAFT") {
    await markProjectContacted(projectId, status === "REPLIED", validContact?.name ?? null, channel);
  }
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

async function markProjectContacted(
  projectId: string,
  replied: boolean,
  contactName: string | null,
  channel: string,
) {
  const existing = await prisma.project.findUnique({ where: { id: projectId } });
  if (!existing) return;
  const now = new Date();
  const data: Prisma.ProjectUpdateInput = {
    firstContactedAt: existing.firstContactedAt ?? now,
    lastContactAt: now,
  };
  if (contactName) data.contactPerson = contactName;
  data.contactChannel = channel;
  const currentIdx = STAGE_ORDER.indexOf(existing.pipelineStatus);
  const targetStage = replied ? "REPLIED" : "CONTACTED";
  const targetIdx = STAGE_ORDER.indexOf(targetStage);
  const terminal = ["DEAL_CLOSED", "REJECTED"].includes(existing.pipelineStatus);
  if (!terminal && (existing.pipelineStatus === "DISCOVERED" || existing.pipelineStatus === "RESEARCHING" || existing.pipelineStatus === "QUALIFIED" || existing.pipelineStatus === "READY_TO_CONTACT" || existing.pipelineStatus === "FOLLOW_UP_LATER")) {
    data.pipelineStatus = targetStage;
  } else if (replied && currentIdx < targetIdx && !terminal) {
    data.pipelineStatus = targetStage;
  }
  await prisma.project.update({ where: { id: projectId }, data });
}

export async function updateOutreachStatusAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "outreachId");
  const projectId = str(formData, "projectId");
  const status = str(formData, "status");
  if (!id || !projectId || !["DRAFT", "SENT", "REPLIED", "NO_RESPONSE", "CLOSED"].includes(status)) return;
  const existing = await prisma.outreach.findUnique({ where: { id } });
  if (!existing) return;
  await prisma.outreach.update({
    where: { id },
    data: {
      status,
      sentAt: status === "DRAFT" ? existing.sentAt : existing.sentAt ?? new Date(),
      notes: nullable(formData, "notes") ?? existing.notes,
    },
  });
  if (status !== "DRAFT") {
    const contact = existing.contactId
      ? await prisma.contact.findUnique({ where: { id: existing.contactId } })
      : null;
    await markProjectContacted(projectId, status === "REPLIED", contact?.name ?? null, existing.channel);
  }
  await recalculateProjectScore(projectId);
  revalidateProject(projectId);
}

export async function deleteOutreachAction(formData: FormData) {
  await requireUser();
  const id = str(formData, "outreachId");
  const projectId = str(formData, "projectId");
  if (!id || !projectId) return;
  await prisma.outreach.deleteMany({ where: { id } });
  revalidateProject(projectId);
}

export async function updateProjectFromPipelineAction(formData: FormData) {
  // Alias used by pipeline page quick actions
  return updateStatusQuickAction(formData);
}
