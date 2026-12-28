import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  getProviderKey,
  isOpenCodeBaseUrl,
  isOpenRouterBaseUrl,
  openRouterBaseUrl,
  recordProviderResult,
} from "@/lib/integrations";
import { formatUsd, formatNumber, formatDate } from "@/lib/utils";

export interface OpenRouterConfig {
  key: string | null;
  model: string;
}

export async function getOpenRouterConfig(): Promise<OpenRouterConfig> {
  const key = await getProviderKey("openrouter");
  const model = process.env.OPENROUTER_MODEL?.trim() || "openai/gpt-4o-mini";
  return { key, model };
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export async function openRouterChat(
  messages: ChatMessage[],
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {},
): Promise<{ content: string; model: string; finishReason?: string }> {
  const { key, model } = await getOpenRouterConfig();
  if (!key) {
    throw new Error("OpenRouter API key is not configured. Add it under Settings → Integrations.");
  }
  const started = Date.now();
  const baseUrl = openRouterBaseUrl();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
  if (isOpenRouterBaseUrl(baseUrl)) {
    headers["X-Title"] = "Hotcoin Prospector";
    if (process.env.AUTH_URL) headers["HTTP-Referer"] = process.env.AUTH_URL;
  } else if (isOpenCodeBaseUrl(baseUrl)) {
    headers["User-Agent"] = "HotcoinProspector/1.0";
    headers["x-opencode-session"] = `hotcoin-prospector-${randomUUID()}`;
  }

  const postOnce = async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 90_000);
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          messages,
          temperature: opts.temperature ?? 0.2,
          max_tokens: opts.maxTokens ?? 1800,
        }),
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timeout);
      const text = await res.text();
      await recordProviderResult("openrouter", {
        ok: res.ok,
        status: res.status,
        error: res.ok ? undefined : `HTTP ${res.status}: ${text.slice(0, 160)}`,
        latencyMs: Date.now() - started,
      });
      if (!res.ok) {
        throw new Error(`OpenRouter request failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
      }
      let json: {
        choices?: {
          finish_reason?: string;
          message?: { content?: string | null; reasoning_content?: string | null };
        }[];
        model?: string;
      };
      try {
        json = JSON.parse(text) as typeof json;
      } catch {
        throw new Error("OpenRouter returned an invalid JSON response");
      }
      const choice = json.choices?.[0];
      const content = choice?.message?.content;
      if (!content) {
        if (choice?.finish_reason === "length") {
          throw new Error(
            "AI model exhausted its token budget on reasoning before answering. Raise max tokens or use a non-reasoning model.",
          );
        }
        throw new Error("OpenRouter returned an empty response");
      }
      return { content, model: json.model ?? model, finishReason: choice?.finish_reason };
    } catch (err) {
      clearTimeout(timeout);
      throw err;
    }
  };

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await postOnce();
    } catch (err) {
      const e = err as Error & { cause?: { code?: string; message?: string } };
      const base = e.name === "AbortError" ? "OpenRouter request timed out" : e.message;
      const causeDetail = e.cause?.code || e.cause?.message;
      const message = causeDetail ? `${base} (${causeDetail})` : base;
      const transientNetworkError =
        e.name !== "AbortError" && (e.message === "fetch failed" || Boolean(causeDetail));
      if (transientNetworkError && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 900));
        continue;
      }
      if (!message.startsWith("OpenRouter request failed")) {
        await recordProviderResult("openrouter", { ok: false, status: 0, error: message, latencyMs: Date.now() - started });
      }
      throw new Error(message);
    }
  }
  throw new Error("OpenRouter request failed after retry");
}

export function extractJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(candidate);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };
  const whole = tryParse(cleaned);
  if (whole) return whole;

  // Scan for balanced top-level JSON objects, respecting strings and escapes,
  // so explanatory text around the JSON (or reasoning braces) does not break parsing.
  const candidates: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        candidates.push(cleaned.slice(start, i + 1));
        start = -1;
      }
    }
  }
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const parsed = tryParse(candidates[i]);
    if (parsed) return parsed;
  }

  const fallbackStart = cleaned.indexOf("{");
  const fallbackEnd = cleaned.lastIndexOf("}");
  if (fallbackStart === -1 || fallbackEnd <= fallbackStart) return null;
  const fallbackSlice = cleaned.slice(fallbackStart, fallbackEnd + 1);
  return tryParse(fallbackSlice) ?? tryParse(fallbackSlice.replace(/,\s*([}\]])/g, "$1"));
}

function truncateJson(value: unknown, maxLength = 6000): string {
  const s = JSON.stringify(value);
  return s.length > maxLength ? `${s.slice(0, maxLength)}…` : s;
}

export interface ProjectDossier {
  name: string;
  ticker: string | null;
  chain: string | null;
  chains: string[];
  category: string | null;
  contractAddress: string | null;
  website: string | null;
  xAccount: string | null;
  telegram: string | null;
  discord: string | null;
  githubUrl: string | null;
  docsUrl: string | null;
  description: string | null;
  launchDate: string | null;
  tgeStatus: string;
  tokenStatus: string;
  marketCap: number | null;
  fdv: number | null;
  volume24h: number | null;
  liquidity: number | null;
  price: number | null;
  priceChange24h: number | null;
  tvl: number | null;
  cexCount: number;
  dexCount: number;
  cexVerified: boolean;
  hotcoinStatus: string;
  hotcoinTradingStatus: string;
  hotcoinEvidence: string | null;
  hotcoinAnnouncementUrl: string | null;
  hotcoinAnnouncementDate: string | null;
  hotcoinDelistingUrl: string | null;
  hotcoinDelistingDate: string | null;
  hotcoinContractMatched: string | null;
  hotcoinNetworkMatched: string | null;
  hotcoinVerifiedAt: string | null;
  fundingTotal: number | null;
  lastFundingAt: string | null;
  leadScore: number;
  classification: string;
  classificationReason: string | null;
  listings: { exchange: string; type: string; pair: string | null; url: string | null; verifiedAt: string }[];
  contacts: {
    name: string;
    position: string | null;
    roleCategory: string | null;
    isDecisionMaker: boolean;
    xUsername: string | null;
    dmStatus: string;
    dmEvidenceUrl: string | null;
    telegram: string | null;
    email: string | null;
    contactFormUrl: string | null;
    linkedinUrl: string | null;
    verificationStatus: string;
    sourceUrl: string | null;
  }[];
  channels: { type: string; handle: string | null; url: string; verificationStatus: string }[];
  alerts: { type: string; title: string; description: string | null; whyOpportunity: string; importance: string; sourceUrl: string | null; publishedAt: string | null }[];
  dataSources: { field: string; value: string | null; sourceName: string; sourceUrl: string | null; verifiedAt: string }[];
  knownGaps: string[];
}

export async function buildProjectDossier(projectId: string): Promise<ProjectDossier | null> {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      listings: { orderBy: { exchange: "asc" } },
      contacts: { orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }] },
      channels: true,
      alerts: { orderBy: { createdAt: "desc" }, take: 30 },
      dataSources: { orderBy: { verifiedAt: "desc" }, take: 60 },
    },
  });
  if (!project) return null;
  const gaps: string[] = [];
  if (!project.website) gaps.push("Official website not found");
  if (!project.xAccount) gaps.push("Official X account not found");
  if (!project.contacts.some((c) => c.isDecisionMaker)) gaps.push("No named decision-maker identified");
  if (!project.contacts.some((c) => c.dmStatus === "OPEN")) gaps.push("No verified open DM");
  if (!project.description) gaps.push("Project description is thin or missing");
  if (!((project.legitimacySignals as Record<string, unknown> | null)?.cexVerified)) {
    gaps.push("CEX listing count has not been cross-referenced with CoinGecko tickers");
  }
  return {
    name: project.name,
    ticker: project.ticker,
    chain: project.chain,
    chains: project.chains,
    category: project.category,
    contractAddress: project.contractAddress,
    website: project.website,
    xAccount: project.xAccount,
    telegram: project.telegram,
    discord: project.discord,
    githubUrl: project.githubUrl,
    docsUrl: project.docsUrl,
    description: project.description,
    launchDate: project.launchDate ? project.launchDate.toISOString() : null,
    tgeStatus: project.tgeStatus,
    tokenStatus: project.tokenStatus,
    marketCap: project.marketCap,
    fdv: project.fdv,
    volume24h: project.volume24h,
    liquidity: project.liquidity,
    price: project.price,
    priceChange24h: project.priceChange24h,
    tvl: project.tvl,
    cexCount: project.cexCount,
    dexCount: project.dexCount,
    cexVerified: Boolean((project.legitimacySignals as Record<string, unknown> | null)?.cexVerified),
    hotcoinStatus: project.hotcoinStatus,
    hotcoinTradingStatus: project.hotcoinTradingStatus,
    hotcoinEvidence: project.hotcoinEvidence,
    hotcoinAnnouncementUrl: project.hotcoinAnnouncementUrl,
    hotcoinAnnouncementDate: project.hotcoinAnnouncementDate ? project.hotcoinAnnouncementDate.toISOString() : null,
    hotcoinDelistingUrl: project.hotcoinDelistingUrl,
    hotcoinDelistingDate: project.hotcoinDelistingDate ? project.hotcoinDelistingDate.toISOString() : null,
    hotcoinContractMatched: project.hotcoinContractMatched,
    hotcoinNetworkMatched: project.hotcoinNetworkMatched,
    hotcoinVerifiedAt: project.hotcoinVerifiedAt ? project.hotcoinVerifiedAt.toISOString() : null,
    fundingTotal: project.fundingTotal,
    lastFundingAt: project.lastFundingAt ? project.lastFundingAt.toISOString() : null,
    leadScore: project.leadScore,
    classification: project.classification,
    classificationReason: project.classificationReason,
    listings: project.listings.map((l) => ({
      exchange: l.exchange,
      type: l.type,
      pair: l.pair,
      url: l.url,
      verifiedAt: l.verifiedAt.toISOString(),
    })),
    contacts: project.contacts.map((c) => ({
      name: c.name,
      position: c.position,
      roleCategory: c.roleCategory,
      isDecisionMaker: c.isDecisionMaker,
      xUsername: c.xUsername,
      dmStatus: c.dmStatus,
      dmEvidenceUrl: c.dmEvidenceUrl,
      telegram: c.telegramUsername,
      email: c.email,
      contactFormUrl: c.contactFormUrl,
      linkedinUrl: c.linkedinUrl,
      verificationStatus: c.verificationStatus,
      sourceUrl: c.sourceUrl,
    })),
    channels: project.channels.map((c) => ({
      type: c.type,
      handle: c.handle,
      url: c.url,
      verificationStatus: c.verificationStatus,
    })),
    alerts: project.alerts.map((a) => ({
      type: a.type,
      title: a.title,
      description: a.description,
      whyOpportunity: a.whyOpportunity,
      importance: a.importance,
      sourceUrl: a.sourceUrl,
      publishedAt: a.publishedAt ? a.publishedAt.toISOString() : null,
    })),
    dataSources: project.dataSources.map((d) => ({
      field: d.field,
      value: d.value,
      sourceName: d.sourceName,
      sourceUrl: d.sourceUrl,
      verifiedAt: d.verifiedAt.toISOString(),
    })),
    knownGaps: gaps,
  };
}

const ANALYSIS_SYSTEM_PROMPT = `You are a Web3 exchange-listing research analyst producing decision-grade research for an independent Hotcoin listing partner.
Rules:
- If the dossier shows the project is currently listed on Hotcoin, say it is already listed and not a fresh listing prospect. If it is previously listed and delisted, frame it only as a relisting opportunity.
- Use ONLY the facts in the provided dossier. Never invent projects, founders, exchange listings, funding rounds, partnerships, metrics or announcements.
- Clearly separate verified facts (from sourced data), reasonable inferences, and unknowns.
- If data is insufficient, say so in unknowns and recommend more research.
- Be concise, specific and commercially useful. Do not hype.
Return ONLY valid JSON with exactly these keys:
{
  "whatItDoes": string,
  "problemSolved": string,
  "tokenUtility": string,
  "maturity": string,
  "communityActivity": string,
  "developmentActivity": string,
  "exchangeSituation": string,
  "cexExpansionSignals": string,
  "listingOpportunitySignals": string[],
  "decisionMakers": string,
  "recommendedContactChannel": string,
  "whyHotcoinRelevant": string,
  "potentialObjections": string[],
  "shouldApproachNow": string,
  "recommendedStrategy": string,
  "verifiedFacts": string[],
  "inferences": string[],
  "unknowns": string[],
  "confidence": "LOW" | "MEDIUM" | "HIGH"
}`;

export async function analyzeProjectWithAi(projectId: string): Promise<{ analysis: Record<string, unknown>; model: string }> {
  const dossier = await buildProjectDossier(projectId);
  if (!dossier) throw new Error("Project not found");
  const userPrompt = `Project dossier (JSON, verified from connected data sources):\n${truncateJson(
    {
      ...dossier,
      marketCap: formatUsd(dossier.marketCap),
      fdv: formatUsd(dossier.fdv),
      volume24h: formatUsd(dossier.volume24h),
      liquidity: formatUsd(dossier.liquidity),
      price: formatUsd(dossier.price, { decimals: 6 }),
      tvl: formatUsd(dossier.tvl),
      launchDate: formatDate(dossier.launchDate),
      dataSources: dossier.dataSources.slice(0, 30),
    },
    9000,
  )}\n\nAnalyse this project for a Hotcoin CEX listing opportunity. Respect the known gaps and do not fabricate facts.`;

  const { content, model } = await openRouterChat(
    [
      { role: "system", content: ANALYSIS_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ],
    { temperature: 0.15, maxTokens: 8000 },
  );
  const parsed = extractJsonObject(content);
  const analysis: Record<string, unknown> = parsed ?? { raw: content };
  const recommendedChannel =
    typeof analysis.recommendedContactChannel === "string" ? analysis.recommendedContactChannel : null;
  const strategy = typeof analysis.recommendedStrategy === "string" ? analysis.recommendedStrategy : null;
  await prisma.project.update({
    where: { id: projectId },
    data: {
      aiAnalysis: analysis as object,
      aiAnalysisAt: new Date(),
      aiRecommendedChannel: recommendedChannel,
      aiOutreachStrategy: strategy,
    },
  });
  return { analysis, model };
}

const OUTREACH_SYSTEM_PROMPT = `You write short, natural, respectful outreach messages for an independent Hotcoin listing partner.
Rules:
- Sound like a real, informed person — not a mass-marketing blast, not a generic AI template.
- Introduce yourself as an independent Hotcoin listing partner where natural.
- Reference concrete, verified facts from the dossier (what the project does, recent activity, listing situation) without inventing anything.
- Focus on the project's potential interest in expanding centralised exchange availability.
- Never promise or imply a guaranteed listing, fee waiver or approval.
- Never claim to officially represent Hotcoin beyond being an independent listing partner.
- Do not misrepresent your relationship with Hotcoin.
- Keep X DMs under 480 characters, short and conversational; emails may be slightly longer.
- Ask one simple, low-pressure question.
Return ONLY valid JSON: { "subject": string, "message": string }.
For X DMs set "subject" to "".`;

export async function generateOutreachWithAi(
  projectId: string,
  opts: { channel?: string; contactId?: string } = {},
): Promise<{ subject: string; message: string; model: string }> {
  const dossier = await buildProjectDossier(projectId);
  if (!dossier) throw new Error("Project not found");
  const selectedContact = opts.contactId
    ? (
        await prisma.contact.findUnique({ where: { id: opts.contactId } })
      )
    : null;
  const channel = opts.channel ?? (selectedContact?.xUsername ? "X_DM" : selectedContact?.email ? "EMAIL" : "X_DM");
  const userPrompt = `Channel: ${channel}
Contact: ${
    selectedContact
      ? `${selectedContact.name}${selectedContact.position ? ` (${selectedContact.position})` : ""}${
          selectedContact.xUsername ? `, X @${selectedContact.xUsername}` : ""
        }`
      : "No specific person selected — project official account"
  }
Project dossier:
${truncateJson(
    {
      name: dossier.name,
      ticker: dossier.ticker,
      chain: dossier.chain,
      category: dossier.category,
      description: dossier.description,
      website: dossier.website,
      listings: dossier.listings.map((l) => `${l.exchange} (${l.type})`),
      cexCount: dossier.cexCount,
      cexVerified: dossier.cexVerified,
      hotcoinStatus: dossier.hotcoinStatus,
      hotcoinTradingStatus: dossier.hotcoinTradingStatus,
      hotcoinAnnouncementUrl: dossier.hotcoinAnnouncementUrl,
      hotcoinDelistingUrl: dossier.hotcoinDelistingUrl,
      marketCap: formatUsd(dossier.marketCap),
      volume24h: formatUsd(dossier.volume24h),
      liquidity: formatUsd(dossier.liquidity),
      recentAlerts: dossier.alerts.slice(0, 5).map((a) => a.title),
      gaps: dossier.knownGaps,
    },
    3500,
  )}
Write the outreach message now.`;

  const { content, model } = await openRouterChat(
    [
      { role: "system", content: OUTREACH_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ],
    { temperature: 0.6, maxTokens: 1500 },
  );
  const parsed = extractJsonObject(content);
  let subject = "";
  let message = content.trim();
  if (parsed && typeof parsed.message === "string") {
    subject = typeof parsed.subject === "string" ? parsed.subject : "";
    message = parsed.message;
  }
  return { subject, message, model };
}

export async function getAiStatus(): Promise<{ configured: boolean; model: string }> {
  const cfg = await getOpenRouterConfig();
  return { configured: Boolean(cfg.key), model: cfg.model };
}

export function summarizeDossierForUi(dossier: ProjectDossier): string {
  return `${dossier.name} (${dossier.ticker ?? "—"}) · ${formatNumber(dossier.leadScore)}/100`;
}
