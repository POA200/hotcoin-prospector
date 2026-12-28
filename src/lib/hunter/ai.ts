import { getOpenRouterConfig, openRouterChat, extractJsonObject, type ChatMessage } from "@/lib/ai";
import { isAllowedEvidenceUrl } from "@/lib/hunter/gaps";
import { researchReportResponseSchema, serviceNeedsResponseSchema, pitchResponseSchema } from "@/lib/hunter/schemas";
import type { ServiceProfile } from "@/lib/hunter/settings";
import { enabledServices } from "@/lib/hunter/settings";
import { serviceLabel } from "@/lib/hunter/constants";

function truncateJson(value: unknown, maxLength: number): string {
  const s = JSON.stringify(value);
  return s.length > maxLength ? `${s.slice(0, maxLength)}…` : s;
}

export interface HunterAiContext {
  project: {
    name: string;
    ticker: string | null;
    chain: string | null;
    chains: string[];
    category: string | null;
    tokenStatus: string;
    website: string | null;
    xAccount: string | null;
    telegram: string | null;
    discord: string | null;
    githubUrl: string | null;
    docsUrl: string | null;
    description: string | null;
    launchDate: string | null;
    marketCap: number | null;
    fdv: number | null;
    volume24h: number | null;
    liquidity: number | null;
    tvl: number | null;
    fundingTotal: number | null;
    lastFundingAt: string | null;
    cexCount: number;
    dexCount: number;
  };
  audit: {
    websiteStatus: string;
    reachable: boolean;
    statusCode?: number;
    httpsEnabled?: boolean;
    responseTimeMs?: number;
    title?: string;
    metaDescription?: string;
    h1Count?: number;
    viewportMeta?: boolean;
    detectedStack?: string[];
    issues: { code: string; severity: string; message: string; evidenceUrl: string }[];
    pagespeedMobile?: { performance: number | null; accessibility: number | null; seo: number | null; bestPractices: number | null; lcp?: string; cls?: string; tbt?: string; sourceUrl: string } | null;
    evidence: { fact: string; sourceUrl: string; sourceType: string; observedAt: string }[];
  } | null;
  github: {
    identifier: string | null;
    repoUrl: string | null;
    description: string | null;
    stars: number | null;
    primaryLanguage: string | null;
    commitsLast30d: number | null;
    commitsLast90d: number | null;
    contributorsCount: number | null;
    activityLevel: string;
    recentReleases: { tag?: string; name?: string; url?: string; publishedAt?: string }[];
    frontendRepos: { name: string; url: string; language?: string | null; pushedAt?: string | null; description?: string | null }[];
    topContributors?: { login: string; url?: string; contributions?: number }[];
    error?: string;
  } | null;
  contract: { verified: boolean; contractName?: string; sourceUrl: string } | null;
  signals: { type: string; title: string; publishedAt: string | null; sourceUrl: string | null; importance: string }[];
  deterministicNeeds: { serviceCategory: string; problem: string; verification: string; confidence: string }[];
  contacts: {
    name: string;
    position: string | null;
    roleCategory: string | null;
    isDecisionMaker: boolean;
    xUsername: string | null;
    sourceUrl: string | null;
    verificationStatus: string;
  }[];
  allowedEvidenceUrls: string[];
  serviceProfile: ServiceProfile;
}

export interface HunterAiAnalysisResult {
  ok: boolean;
  notConfigured?: boolean;
  error?: string;
  model?: string;
  report?: {
    overview: string;
    businessModel: string;
    productMaturity: string;
    currentGrowthSignals: string[];
    fundingAndBudgetIndicators: string;
    identifiedWeaknesses: string[];
    potentialServiceOpportunities: string[];
    potentialObjections: string[];
    commercialAssessment: string;
    recommendedApproach: string;
    verifiedFacts: string[];
    inferences: string[];
    unknowns: string[];
    confidence: "LOW" | "MEDIUM" | "HIGH";
  };
  needs?: {
    serviceCategory: string;
    problem: string;
    evidence: { observation: string; sourceUrl: string; sourceType: string; observedAt?: string }[];
    whyItMatters: string;
    recommendedSolution: string;
    recommendedDeliverables: string[];
    commercialRelevance: string;
    confidence: "HIGH" | "MEDIUM" | "LOW";
    verification: "VERIFIED" | "STRONG_INFERENCE" | "WEAK_HYPOTHESIS";
    commercialPriority: "HIGH" | "MEDIUM" | "LOW";
  }[];
  recommendedContact?: { role: string; reason: string } | null;
  droppedNeeds?: number;
  warnings?: string[];
}

const REPORT_SYSTEM_PROMPT = `You are a senior Web3 services opportunity analyst producing evidence-based project research for an independent design, branding and frontend development partner.
Hard rules:
- Use ONLY the facts in the provided context. Never invent website defects, missing features, funding, team members, hiring plans, private community activity or private interfaces.
- researchReport must clearly separate verifiedFacts (directly observed in the context), inferences (reasoned interpretations) and unknowns (evidence gaps).
- Do not inflate budget assumptions: without funding, hiring or market evidence, describe budget as unknown.
- Be concise: each text field 1-2 sentences; each list at most 5 short strings (<=25 words each). The entire JSON response must stay compact.
- Return ONLY valid JSON matching:
{
  "researchReport": {
    "overview": string,
    "businessModel": string,
    "productMaturity": string,
    "currentGrowthSignals": string[],
    "fundingAndBudgetIndicators": string,
    "identifiedWeaknesses": string[],
    "potentialServiceOpportunities": string[],
    "potentialObjections": string[],
    "commercialAssessment": string,
    "recommendedApproach": string,
    "verifiedFacts": string[],
    "inferences": string[],
    "unknowns": string[],
    "confidence": "LOW" | "MEDIUM" | "HIGH"
  }
}`;

const NEEDS_SYSTEM_PROMPT = `You are a senior Web3 services opportunity analyst identifying evidence-backed service needs for an independent design, branding and frontend development partner.
Hard rules:
- Use ONLY the facts in the provided context. Never invent website defects, missing features, funding, team members, hiring plans, private community activity or private interfaces.
- Every serviceNeed MUST cite at least one sourceUrl copied exactly from ALLOWED_EVIDENCE_URLS. If you cannot cite an allowed URL, omit the need.
- verification must be "VERIFIED" only when every cited source is a direct observation (WEBSITE, PAGESPEED, LINK_CHECK, GITHUB, PROJECT_DATA from the context); otherwise use "STRONG_INFERENCE" or "WEAK_HYPOTHESIS".
- Do not recommend every service to every project. Include only needs supported by observations or clearly labelled reasonable inferences. Prefer fewer, higher-quality needs.
- Never claim to have inspected private Telegram/Discord/X conversations or logged-in dashboards.
- Respect the user's service catalog: serviceCategory must be one of the provided enabled service keys. At most one need per service and at most 4 needs total.
- Keep problem, whyItMatters, recommendedSolution and commercialRelevance concise (<=30 words each); at most 3 deliverables per need.
- recommendedContact must reference a role grounded in the provided contacts/project context, or be null. Do not invent names.
- Return ONLY valid JSON matching:
{
  "serviceNeeds": [
    {
      "serviceCategory": string (one of enabled service keys),
      "problem": string,
      "evidence": [{ "observation": string, "sourceUrl": string, "sourceType": "WEBSITE"|"PAGESPEED"|"LINK_CHECK"|"GITHUB"|"PROJECT_DATA"|"FUNDING"|"ANNOUNCEMENT"|"SOCIAL"|"DIRECTORY", "observedAt"?: string }],
      "whyItMatters": string,
      "recommendedSolution": string,
      "recommendedDeliverables": string[],
      "commercialRelevance": string,
      "confidence": "HIGH" | "MEDIUM" | "LOW",
      "verification": "VERIFIED" | "STRONG_INFERENCE" | "WEAK_HYPOTHESIS",
      "commercialPriority": "HIGH" | "MEDIUM" | "LOW"
    }
  ],
  "recommendedContact": { "role": string, "reason": string } | null
}`;

async function runHunterAiJsonCall(
  system: string,
  user: string,
): Promise<{ ok: boolean; content?: string; model?: string; finishReason?: string; error?: string }> {
  try {
    const res = await openRouterChat(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      { temperature: 0.15, maxTokens: 8000, timeoutMs: 120_000 },
    );
    return { ok: true, content: res.content, model: res.model, finishReason: res.finishReason };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

function parseFailureError(label: string, content: string, finishReason?: string): string {
  return finishReason === "length"
    ? `${label} was truncated before valid JSON (token budget exhausted).`
    : `${label} was not valid JSON (${content.length} chars, finish reason: ${finishReason ?? "unknown"}).`;
}

export async function analyzeHunterProjectWithAi(ctx: HunterAiContext): Promise<HunterAiAnalysisResult> {
  const cfg = await getOpenRouterConfig();
  if (!cfg.key) {
    return {
      ok: false,
      notConfigured: true,
      error: "OpenRouter API key is not configured. Add it under Settings → Integrations to enable AI reasoning.",
    };
  }
  if (!ctx.serviceProfile) {
    return { ok: false, error: "Service profile is missing" };
  }
  const enabled = enabledServices(ctx.serviceProfile);
  if (enabled.length === 0) {
    return { ok: false, error: "No services are enabled in the professional profile." };
  }
  const services = enabled.map((s) => ({ key: s.key, label: s.label, tier: s.tier }));

  const contextBlock = `SERVICE CATALOG (use these keys only):
${JSON.stringify(services)}

PROFESSIONAL CONTEXT (what the user offers; do not claim skills beyond this):
${truncateJson(
    {
      headline: ctx.serviceProfile.headline,
      summary: ctx.serviceProfile.summary,
      roles: ctx.serviceProfile.roles,
      portfolioUrl: ctx.serviceProfile.portfolioUrl || undefined,
      skills: ctx.serviceProfile.skills,
      employmentInterests: ctx.serviceProfile.employmentInterests,
    },
    1200,
  )}

ALLOWED_EVIDENCE_URLS (cite only exact URLs from this list):
${truncateJson(ctx.allowedEvidenceUrls.slice(0, 60), 2500)}

PROJECT CONTEXT (verified collected data, JSON):
${truncateJson(
    {
      project: ctx.project,
      websiteAudit: ctx.audit,
      github: ctx.github,
      contract: ctx.contract,
      signals: ctx.signals.slice(0, 12),
      deterministicAuditFindings: ctx.deterministicNeeds,
      knownContacts: ctx.contacts.slice(0, 10),
    },
    8000,
  )}`;

  // Two focused calls keep reasoning models within their output budget while
  // producing the same structured report, service needs and contact recommendation.
  const reportCall = await runHunterAiJsonCall(
    REPORT_SYSTEM_PROMPT,
    `${contextBlock}

Produce the concise researchReport for this project. Return JSON only.`,
  );
  if (!reportCall.ok || !reportCall.content) {
    return { ok: false, error: reportCall.error ?? "AI research report failed" };
  }
  const parsedReport = extractJsonObject(reportCall.content);
  if (!parsedReport) {
    return {
      ok: false,
      model: reportCall.model,
      error: parseFailureError("AI research report", reportCall.content, reportCall.finishReason),
    };
  }
  const validatedReport = researchReportResponseSchema.safeParse(parsedReport);
  if (!validatedReport.success) {
    const issue = validatedReport.error.issues[0];
    return {
      ok: false,
      model: reportCall.model,
      error: `AI research report failed validation: ${issue ? `${issue.path.join(".")} — ${issue.message}` : "invalid structure"}`,
    };
  }

  const warnings: string[] = [];
  let droppedNeeds = 0;
  const gatedNeeds: NonNullable<HunterAiAnalysisResult["needs"]> = [];
  let recommendedContact: { role: string; reason: string } | null = null;

  const needsCall = await runHunterAiJsonCall(
    NEEDS_SYSTEM_PROMPT,
    `${contextBlock}

Identify the most commercially relevant evidence-backed service needs and recommended contact for this project. Return JSON only.`,
  );
  if (!needsCall.ok || !needsCall.content) {
    warnings.push(`AI service-need reasoning failed: ${needsCall.error ?? "unknown error"}`);
  } else {
    const parsedNeeds = extractJsonObject(needsCall.content);
    if (!parsedNeeds) {
      warnings.push(
        `AI service-need reasoning failed: ${parseFailureError("AI service-need response", needsCall.content, needsCall.finishReason)}`,
      );
    } else {
      const validatedNeeds = serviceNeedsResponseSchema.safeParse(parsedNeeds);
      if (!validatedNeeds.success) {
        const issue = validatedNeeds.error.issues[0];
        warnings.push(
          `AI service-need response failed validation: ${issue ? `${issue.path.join(".")} — ${issue.message}` : "invalid structure"}`,
        );
      } else {
        recommendedContact = validatedNeeds.data.recommendedContact ?? null;
        const seenCategories = new Set<string>();
        for (const need of validatedNeeds.data.serviceNeeds) {
          const allowedEvidence = need.evidence.filter((e) => isAllowedEvidenceUrl(e.sourceUrl, ctx.allowedEvidenceUrls));
          if (allowedEvidence.length === 0) {
            droppedNeeds += 1;
            continue;
          }
          if (seenCategories.has(need.serviceCategory)) {
            continue;
          }
          let verification = need.verification;
          if (verification === "VERIFIED") {
            const direct = allowedEvidence.some((e) =>
              ["WEBSITE", "PAGESPEED", "LINK_CHECK", "GITHUB", "PROJECT_DATA"].includes(e.sourceType),
            );
            if (!direct) verification = "STRONG_INFERENCE";
          }
          seenCategories.add(need.serviceCategory);
          gatedNeeds.push({
            ...need,
            evidence: allowedEvidence,
            verification,
            commercialRelevance: need.commercialRelevance,
          });
        }
      }
    }
  }

  return {
    ok: true,
    model: reportCall.model,
    report: validatedReport.data.researchReport,
    needs: gatedNeeds.slice(0, 4),
    recommendedContact,
    droppedNeeds,
    warnings: warnings.length ? warnings : undefined,
  };
}

export interface HunterPitchRequest {
  project: {
    name: string;
    ticker: string | null;
    category: string | null;
    chain: string | null;
    website: string | null;
    description: string | null;
    maturity: string | null;
    hasToken: boolean;
  };
  recentSignals: { type: string; title: string; publishedAt: string | null }[];
  serviceCategory: string;
  serviceProblem: string | null;
  serviceEvidence: string[];
  serviceVerification: string | null;
  contact: { name: string; position: string | null; roleCategory: string | null; xUsername: string | null } | null;
  pitchType: "COLD" | "WARM";
  channel: "X_DM" | "TELEGRAM" | "EMAIL" | "LINKEDIN";
  tone: "CASUAL" | "PROFESSIONAL" | "DIRECT" | "FRIENDLY" | "TECHNICAL";
  relationshipContext: string;
  conversationHistory: { direction: string; message: string; sentAt: string | null }[];
  profile: ServiceProfile;
}

export interface HunterPitchResult {
  ok: boolean;
  error?: string;
  notConfigured?: boolean;
  subject?: string;
  message?: string;
  model?: string;
  trimmed?: boolean;
}

const CHANNEL_LIMITS: Record<string, number> = {
  X_DM: 480,
  TELEGRAM: 900,
  LINKEDIN: 1200,
  EMAIL: 3000,
};

function clampToChannel(message: string, channel: string): { message: string; trimmed: boolean } {
  const limit = CHANNEL_LIMITS[channel] ?? 1500;
  if (message.length <= limit) return { message, trimmed: false };
  const slice = message.slice(0, limit);
  const boundary = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "), slice.lastIndexOf("\n"));
  const cut = boundary > limit * 0.6 ? slice.slice(0, boundary + 1) : slice.replace(/\s+\S*$/, "");
  return { message: cut.trim(), trimmed: true };
}

const PITCH_SYSTEM_PROMPT = `You write outreach messages for an independent Web3 design, branding and frontend development professional.
Rules:
- Sound like a real, informed person — never like a mass blast or generic AI template.
- No invented familiarity, no fake "loved your recent post", no fabricated facts, metrics, budgets or prior conversations.
- Reference only concrete facts in the provided context (project, recent signals, evidenced service problem).
- Focus on the ONE selected service. Do not mention other services.
- Cold pitch: short, natural, professional, personalised, specific to the project, one relevant opportunity, one low-pressure question.
- Warm pitch: conversational, context-aware, less formal, directly introduces the opportunity, builds only on the relationship context / conversation history provided. If no history is provided, do not pretend there is one.
- Channel rules: X DM under 480 characters, Telegram under 900, LinkedIn under 1200, email can be slightly longer with a subject line (X DM/Telegram/LinkedIn: subject empty).
- Tone must match the requested tone. Never pressure, never promise results or guaranteed listings, never misrepresent the sender.
- Return ONLY valid JSON: { "subject": string, "message": string }`;

export async function generateHunterPitchWithAi(req: HunterPitchRequest): Promise<HunterPitchResult> {
  const cfg = await getOpenRouterConfig();
  if (!cfg.key) {
    return {
      ok: false,
      notConfigured: true,
      error: "OpenRouter API key is not configured. Add it under Settings → Integrations to enable AI pitch generation.",
    };
  }
  const messages: ChatMessage[] = [
    { role: "system", content: PITCH_SYSTEM_PROMPT },
    {
      role: "user",
      content: `Write a ${req.pitchType.toLowerCase()} pitch for the selected service.

Channel: ${req.channel}
Tone: ${req.tone}
Pitch type: ${req.pitchType}
Selected service: ${serviceLabel(req.serviceCategory)} (${req.serviceCategory})
${req.serviceProblem ? `Evidenced problem to reference (do not exaggerate): ${req.serviceProblem}` : "No specific evidenced problem — focus on the service fit without inventing a defect."}
${req.serviceEvidence.length ? `Supporting observations: ${req.serviceEvidence.join(" | ")}` : ""}
${req.serviceVerification ? `Verification level: ${req.serviceVerification}` : ""}

Recipient: ${
        req.contact
          ? `${req.contact.name}${req.contact.position ? ` — ${req.contact.position}` : ""}${req.contact.roleCategory ? ` (${req.contact.roleCategory})` : ""}`
          : "No specific person selected — address the project's team generally"
      }

Project: ${truncateJson(req.project, 1200)}
Recent signals (verified): ${truncateJson(req.recentSignals.slice(0, 5), 900)}
Service problem observed: ${req.serviceProblem ?? "none provided"}
Evidence notes: ${truncateJson(req.serviceEvidence.slice(0, 4), 900)}

Sender profile (use only these facts):
${truncateJson(
        {
          displayName: req.profile.displayName,
          headline: req.profile.headline,
          summary: req.profile.summary,
          portfolioUrl: req.profile.portfolioUrl || undefined,
          relevantSkills:
            req.serviceCategory === "UI_UX_DESIGN" || req.serviceCategory === "GRAPHIC_DESIGN_BRANDING"
              ? req.profile.skills.design
              : req.profile.skills.development,
          roles: req.profile.roles,
        },
        1500,
      )}

${req.pitchType === "WARM" ? `Relationship context (user-provided, may be empty): ${req.relationshipContext || "(none provided — do not invent prior conversations; keep the warmth general and honest)"}` : "Cold outreach — the sender has never spoken to this person. Do not reference any prior conversation."}
${req.pitchType === "WARM" && req.conversationHistory.length ? `Conversation history (only these messages happened): ${truncateJson(req.conversationHistory.slice(-6), 2000)}` : ""}

Return JSON only.`,
    },
  ];

  let content: string;
  let model: string;
  let finishReason: string | undefined;
  try {
    const res = await openRouterChat(messages, { temperature: 0.55, maxTokens: 3000, timeoutMs: 90_000 });
    content = res.content;
    model = res.model;
    finishReason = res.finishReason;
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
  const parsed = extractJsonObject(content);
  if (!parsed) {
    return {
      ok: false,
      error:
        finishReason === "length"
          ? "AI pitch response was truncated before valid JSON (token budget exhausted)."
          : "AI pitch response was not valid JSON",
      model,
    };
  }
  const validated = pitchResponseSchema.safeParse(parsed);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    return { ok: false, error: `AI pitch failed validation: ${issue?.message ?? "invalid structure"}`, model };
  }
  if (req.pitchType === "COLD" && /\b(as (we|i) discussed|great speaking|following up (with you|on our)|as promised|good talking)\b/i.test(validated.data.message)) {
    return {
      ok: false,
      model,
      error: "AI generated familiarity that is not appropriate for a cold pitch. Please retry.",
    };
  }
  if (req.channel !== "EMAIL" && req.pitchType === "COLD" && validated.data.subject) {
    validated.data.subject = "";
  }
  const clamped = clampToChannel(validated.data.message, req.channel);
  return {
    ok: true,
    model,
    subject: req.channel === "EMAIL" ? validated.data.subject : "",
    message: clamped.message,
    trimmed: clamped.trimmed,
  };
}
