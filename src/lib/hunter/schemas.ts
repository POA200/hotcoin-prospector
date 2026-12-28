import { z } from "zod";
import { SERVICE_KEYS } from "@/lib/hunter/constants";

export const evidenceItemSchema = z.object({
  observation: z.string().min(5).max(600),
  sourceUrl: z.string().url(),
  sourceType: z.enum([
    "WEBSITE",
    "PAGESPEED",
    "LINK_CHECK",
    "GITHUB",
    "PROJECT_DATA",
    "FUNDING",
    "ANNOUNCEMENT",
    "SOCIAL",
    "DIRECTORY",
  ]),
  observedAt: z.string().optional(),
});

export const aiServiceNeedSchema = z.object({
  serviceCategory: z.enum([...SERVICE_KEYS] as [string, ...string[]]),
  problem: z.string().min(8).max(500),
  evidence: z.array(evidenceItemSchema).min(1).max(4),
  whyItMatters: z.string().min(8).max(500),
  recommendedSolution: z.string().min(8).max(600),
  recommendedDeliverables: z.array(z.string().min(1).max(120)).min(1).max(8),
  commercialRelevance: z.string().min(5).max(500),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
  verification: z.enum(["VERIFIED", "STRONG_INFERENCE", "WEAK_HYPOTHESIS"]),
  commercialPriority: z.enum(["HIGH", "MEDIUM", "LOW"]),
});

export const researchReportSchema = z.object({
  overview: z.string().min(10).max(1200),
  businessModel: z.string().min(5).max(1000),
  productMaturity: z.string().min(5).max(800),
  currentGrowthSignals: z.array(z.string().max(400)).max(10),
  fundingAndBudgetIndicators: z.string().min(5).max(900),
  identifiedWeaknesses: z.array(z.string().max(400)).max(10),
  potentialServiceOpportunities: z.array(z.string().max(400)).max(10),
  potentialObjections: z.array(z.string().max(400)).max(8),
  commercialAssessment: z.string().min(5).max(900),
  recommendedApproach: z.string().min(5).max(900),
  verifiedFacts: z.array(z.string().max(400)).max(12),
  inferences: z.array(z.string().max(400)).max(12),
  unknowns: z.array(z.string().max(400)).max(12),
  confidence: z.enum(["LOW", "MEDIUM", "HIGH"]),
});

export const recommendationSchema = z.object({ role: z.string().max(120), reason: z.string().max(500) });

export const researchReportResponseSchema = z.object({
  researchReport: researchReportSchema,
});

export const serviceNeedsResponseSchema = z.object({
  serviceNeeds: z.array(aiServiceNeedSchema).max(4),
  recommendedContact: recommendationSchema.nullable().optional(),
});

export const hunterAnalysisResponseSchema = z.object({
  researchReport: researchReportSchema,
  serviceNeeds: z.array(aiServiceNeedSchema).max(6),
  recommendedContact: recommendationSchema.nullable().optional(),
});

export type HunterAnalysisResponse = z.infer<typeof hunterAnalysisResponseSchema>;

export const pitchResponseSchema = z.object({
  subject: z.string().max(200),
  message: z.string().min(20).max(4000),
});

export type PitchResponse = z.infer<typeof pitchResponseSchema>;
