import type { Project } from "@prisma/client";
import type { GitHubAnalysisResult } from "@/lib/sources/github";
import type { WebsiteAuditResult } from "@/lib/hunter/audit";
import type { ContractVerification } from "@/lib/sources/etherscan";
import { SERVICE_CATALOG, serviceDef } from "@/lib/hunter/constants";

export interface NeedEvidence {
  observation: string;
  sourceUrl: string;
  sourceType: string;
  observedAt?: string;
}

export interface DetectedNeed {
  ruleKey: string;
  serviceCategory: string;
  problem: string;
  evidence: NeedEvidence[];
  sourceUrls: string[];
  whyItMatters: string;
  recommendedSolution: string;
  recommendedDeliverables: string[];
  confidence: "HIGH" | "MEDIUM" | "LOW";
  verification: "VERIFIED" | "STRONG_INFERENCE" | "WEAK_HYPOTHESIS";
  commercialPriority: "HIGH" | "MEDIUM" | "LOW";
  commercialRelevance: string;
  sourceOrigin: "DETERMINISTIC_AUDIT";
}

function deliverablesFor(category: string, fallback: string[]): string[] {
  const def = serviceDef(category);
  return def ? [...def.defaultDeliverables] : fallback;
}

function projectReferenceUrl(project: Project): string | undefined {
  const candidates = [
    project.dexscreenerUrl,
    project.geckoterminalUrl,
    project.coingeckoUrl,
    project.coinmarketcapUrl,
    project.githubUrl,
  ];
  return candidates.find((u): u is string => Boolean(u && /^https?:\/\//i.test(u)));
}

export interface GapContext {
  project: Project;
  audit: WebsiteAuditResult | null;
  github: GitHubAnalysisResult | null;
  contract: ContractVerification | null;
  observedAt: string;
}

/**
 * Deterministic, evidence-backed service gap detectors. Every finding is tied to an
 * observed artifact URL and observation timestamp. Subjective opportunities (branding,
 * UX direction, community quality) are left to the evidence-gated AI reasoning layer.
 */
export function detectDeterministicNeeds(ctx: GapContext): DetectedNeed[] {
  const { project, audit, observedAt } = ctx;
  const needs: DetectedNeed[] = [];
  const websiteUrl = project.website ?? undefined;
  const hasPublicPresence = Boolean(
    project.ticker ||
      project.contractAddress ||
      project.githubUrl ||
      project.dexscreenerUrl ||
      project.geckoterminalUrl ||
      project.coingeckoUrl ||
      (project.volume24h ?? 0) > 0,
  );

  if (!project.website && hasPublicPresence) {
    const refUrl = projectReferenceUrl(project);
    if (refUrl) {
      needs.push({
        ruleKey: "no-official-website",
        serviceCategory: "WEBSITE_LANDING_DEVELOPMENT",
        problem:
          "No official website was found in the connected discovery sources, while the project has a public token/developer presence.",
        evidence: [
          {
            observation: `Project "${project.name}" has a public presence (${project.ticker ?? "token/contract"}${project.githubUrl ? ", GitHub repository" : ""}) but no official website link was recorded across connected sources.`,
            sourceUrl: refUrl,
            sourceType: "PROJECT_DATA",
            observedAt,
          },
        ],
        sourceUrls: [refUrl],
        whyItMatters:
          "A live website is the primary place investors, users and partners evaluate the product; a missing site limits credibility and conversion.",
        recommendedSolution:
          "Design and build a conversion-focused marketing site or landing page with clear narrative, product proof and call-to-action.",
        recommendedDeliverables: deliverablesFor("WEBSITE_LANDING_DEVELOPMENT", ["Landing page", "Marketing site"]),
        confidence: "MEDIUM",
        verification: "VERIFIED",
        commercialPriority: "MEDIUM",
        commercialRelevance:
          "Projects without a website usually need a complete design and implementation partner, creating a clear project-based engagement.",
        sourceOrigin: "DETERMINISTIC_AUDIT",
      });
    }
  }

  if (audit && project.website) {
    const url = audit.url || websiteUrl;
    if (!audit.reachable && url) {
      const httpStatus = typeof audit.statusCode === "number" && audit.statusCode > 0 ? audit.statusCode : null;
      const httpDefinitive = httpStatus !== null;
      needs.push({
        ruleKey: "website-unreachable",
        serviceCategory: "WEBSITE_LANDING_DEVELOPMENT",
        problem: httpDefinitive
          ? `The official website (${url}) returned HTTP ${httpStatus}.`
          : `The official website (${url}) could not be fetched by our automated check (${audit.error ?? "request failed"}).`,
        evidence: [
          {
            observation: httpDefinitive
              ? `Request to ${url} returned HTTP ${httpStatus}.`
              : `Automated fetch of ${url} failed (${audit.error ?? "request failed"}). This may be a transient network or DNS issue and should be verified manually before outreach.`,
            sourceUrl: url,
            sourceType: "WEBSITE",
            observedAt,
          },
        ],
        sourceUrls: [url],
        whyItMatters:
          "An unreachable or broken website blocks trust and product discovery for a public project and signals technical neglect.",
        recommendedSolution:
          "Audit the hosting/frontend stack and rebuild or repair the website with reliable hosting, monitoring and responsive UX.",
        recommendedDeliverables: deliverablesFor("WEBSITE_LANDING_DEVELOPMENT", ["Website rebuild", "Hosting fix"]),
        confidence: httpDefinitive ? "HIGH" : "LOW",
        verification: httpDefinitive ? "VERIFIED" : "STRONG_INFERENCE",
        commercialPriority: httpDefinitive ? "HIGH" : "MEDIUM",
        commercialRelevance:
          "A broken public website is urgent and easily demonstrated — a strong opening for a website rebuild conversation.",
        sourceOrigin: "DETERMINISTIC_AUDIT",
      });
      return needs;
    }

    if (audit.reachable && url) {
      const issues = audit.issues;
      const code = (name: string) => issues.find((i) => i.code === name);
      const psUrl = audit.pagespeedMobile?.sourceUrl ?? url;

      const noHttps = code("NO_HTTPS");
      if (noHttps) {
        needs.push({
          ruleKey: "no-https",
          serviceCategory: "FRONTEND_DEVELOPMENT",
          problem: "The website is served over plain HTTP instead of HTTPS.",
          evidence: [{ observation: noHttps.message, sourceUrl: url, sourceType: "WEBSITE", observedAt }],
          sourceUrls: [url],
          whyItMatters: "HTTP-only sites trigger browser security warnings and erode trust for Web3/Crypto visitors.",
          recommendedSolution: "Move hosting to HTTPS with valid TLS and enforce redirects.",
          recommendedDeliverables: deliverablesFor("FRONTEND_DEVELOPMENT", ["HTTPS migration", "Responsive fixes"]),
          confidence: "HIGH",
          verification: "VERIFIED",
          commercialPriority: "HIGH",
          commercialRelevance: "Quick, high-impact technical fix that naturally leads into broader frontend work.",
          sourceOrigin: "DETERMINISTIC_AUDIT",
        });
      }

      const noViewport = code("NO_VIEWPORT");
      if (noViewport) {
        needs.push({
          ruleKey: "mobile-viewport-missing",
          serviceCategory: "FRONTEND_DEVELOPMENT",
          problem: "The served HTML has no responsive viewport meta tag, so the site is not mobile-optimised.",
          evidence: [{ observation: noViewport.message, sourceUrl: url, sourceType: "WEBSITE", observedAt }],
          sourceUrls: [url],
          whyItMatters: "Most Web3 traffic is mobile; non-responsive layouts lose users and appear unprofessional.",
          recommendedSolution: "Implement responsive mobile-first layouts across landing and product pages.",
          recommendedDeliverables: ["Responsive design improvements", "Mobile layout implementation", "Cross-device QA"],
          confidence: "HIGH",
          verification: "VERIFIED",
          commercialPriority: "HIGH",
          commercialRelevance: "A concrete, demonstrable frontend engagement with immediate measurable impact.",
          sourceOrigin: "DETERMINISTIC_AUDIT",
        });
      }

      const perf = audit.pagespeedMobile;
      if (perf && perf.performance !== null) {
        if (perf.performance < 70) {
          const severe = perf.performance < 50;
          needs.push({
            ruleKey: severe ? "mobile-performance-critical" : "mobile-performance-weak",
            serviceCategory: "FRONTEND_DEVELOPMENT",
            problem: `PageSpeed gives the mobile homepage a performance score of ${perf.performance}/100${perf.metrics.lcp ? ` (LCP ${perf.metrics.lcp})` : ""}.`,
            evidence: [
              {
                observation: `Google PageSpeed Insights mobile performance score ${perf.performance}/100${perf.metrics.lcp ? `, LCP ${perf.metrics.lcp}` : ""}${perf.metrics.cls ? `, CLS ${perf.metrics.cls}` : ""}${perf.metrics.tbt ? `, TBT ${perf.metrics.tbt}` : ""}.`,
                sourceUrl: perf.sourceUrl,
                sourceType: "PAGESPEED",
                observedAt,
              },
            ],
            sourceUrls: [perf.sourceUrl],
            whyItMatters: "Slow mobile pages increase bounce rates, hurt conversion and undermine product credibility.",
            recommendedSolution:
              "Optimise frontend performance: image/font optimisation, script reduction, rendering strategy and caching.",
            recommendedDeliverables: ["Performance optimisation", "Core Web Vitals fixes", "Frontend implementation"],
            confidence: "HIGH",
            verification: "VERIFIED",
            commercialPriority: severe ? "HIGH" : "MEDIUM",
            commercialRelevance:
              "Performance issues come with third-party measurement evidence, making the outreach specific and credible.",
            sourceOrigin: "DETERMINISTIC_AUDIT",
          });
        }
      }

      const accessibilityLow = code("LOW_ACCESSIBILITY");
      if (accessibilityLow) {
        needs.push({
          ruleKey: "accessibility-issues",
          serviceCategory: "UI_UX_DESIGN",
          problem: `PageSpeed accessibility score is ${audit.pagespeedMobile?.accessibility ?? "low"}/100.`,
          evidence: [
            {
              observation: accessibilityLow.message,
              sourceUrl: psUrl,
              sourceType: "PAGESPEED",
              observedAt,
            },
          ],
          sourceUrls: [psUrl],
          whyItMatters: "Accessibility issues exclude users and signal unresolved interface design details.",
          recommendedSolution: "Audit and fix contrast, semantic structure, focus states and interaction design in Figma + code.",
          recommendedDeliverables: ["UX/accessibility audit", "Design system fixes", "Frontend accessibility implementation"],
          confidence: "MEDIUM",
          verification: "VERIFIED",
          commercialPriority: "MEDIUM",
          commercialRelevance: "Accessibility remediation pairs naturally with a UI/UX refresh.",
          sourceOrigin: "DETERMINISTIC_AUDIT",
        });
      }

      const missingAlt = code("IMAGES_MISSING_ALT");
      if (missingAlt && !accessibilityLow) {
        needs.push({
          ruleKey: "images-missing-alt",
          serviceCategory: "UI_UX_DESIGN",
          problem: missingAlt.message,
          evidence: [{ observation: missingAlt.message, sourceUrl: url, sourceType: "WEBSITE", observedAt }],
          sourceUrls: [url],
          whyItMatters: "Missing alt text hurts accessibility and can indicate incomplete content/design handoff.",
          recommendedSolution: "Add meaningful alt text and improve content/visual structure across templates.",
          recommendedDeliverables: ["Content and accessibility review", "Design system documentation"],
          confidence: "LOW",
          verification: "VERIFIED",
          commercialPriority: "LOW",
          commercialRelevance: "A lighter add-on to a broader UI/UX engagement.",
          sourceOrigin: "DETERMINISTIC_AUDIT",
        });
      }

      const seoIssues = issues.filter((i) =>
        ["MISSING_TITLE", "MISSING_META_DESCRIPTION", "LOW_SEO", "NO_H1"].includes(i.code),
      );
      if (seoIssues.length > 0) {
        needs.push({
          ruleKey: "seo-foundations",
          serviceCategory: "WEBSITE_LANDING_DEVELOPMENT",
          problem: `Basic SEO/on-page structure gaps were observed: ${seoIssues.map((i) => i.message).join(" ")}`,
          evidence: seoIssues.map((i) => ({
            observation: i.message,
            sourceUrl: i.code === "LOW_SEO" ? psUrl : url,
            sourceType: i.code === "LOW_SEO" ? "PAGESPEED" : "WEBSITE",
            observedAt,
          })),
          sourceUrls: Array.from(new Set(seoIssues.map((i) => (i.code === "LOW_SEO" ? psUrl : url)))),
          whyItMatters: "Weak on-page SEO reduces discoverability and makes the landing page work less hard for acquisition.",
          recommendedSolution: "Rework landing page structure, metadata and content hierarchy as part of a website/landing refresh.",
          recommendedDeliverables: ["Landing page redesign", "SEO foundations", "Content hierarchy improvements"],
          confidence: "MEDIUM",
          verification: "VERIFIED",
          commercialPriority: "LOW",
          commercialRelevance: "Supports a website/landing page refresh conversation, especially around launches.",
          sourceOrigin: "DETERMINISTIC_AUDIT",
        });
      }

      const broken = code("BROKEN_LINKS");
      if (broken) {
        needs.push({
          ruleKey: "broken-internal-links",
          serviceCategory: "FRONTEND_DEVELOPMENT",
          problem: broken.message,
          evidence: [{ observation: broken.message, sourceUrl: broken.evidenceUrl, sourceType: "LINK_CHECK", observedAt }],
          sourceUrls: [broken.evidenceUrl],
          whyItMatters: "Broken navigation paths block users from reaching product or documentation pages.",
          recommendedSolution: "Fix broken routes, implement link checks and clean up navigation.",
          recommendedDeliverables: ["Frontend bug fixes", "Navigation and IA cleanup"],
          confidence: "HIGH",
          verification: "VERIFIED",
          commercialPriority: "MEDIUM",
          commercialRelevance: "A concrete technical defect that opens a broader frontend maintenance discussion.",
          sourceOrigin: "DETERMINISTIC_AUDIT",
        });
      }

      const brandAssetsMissing = issues.some((i) => i.code === "MISSING_FAVICON") && issues.some((i) => i.code === "NO_SOCIAL_PREVIEW");
      if (brandAssetsMissing) {
        needs.push({
          ruleKey: "brand-assets-incomplete",
          serviceCategory: "GRAPHIC_DESIGN_BRANDING",
          problem: "Basic brand presentation assets are incomplete on the website (no favicon and no social link-preview metadata).",
          evidence: [
            {
              observation: "Served HTML lacks a favicon link tag and lacks Open Graph / Twitter card preview metadata.",
              sourceUrl: url,
              sourceType: "WEBSITE",
              observedAt,
            },
          ],
          sourceUrls: [url],
          whyItMatters: "Missing favicon and social previews make shared links look unfinished and weaken brand consistency.",
          recommendedSolution: "Create and apply a consistent visual identity kit (favicon, social preview, brand guidelines).",
          recommendedDeliverables: ["Brand identity kit", "Social preview templates", "Favicon and visual guidelines"],
          confidence: "LOW",
          verification: "VERIFIED",
          commercialPriority: "LOW",
          commercialRelevance: "A lightweight branding touchpoint that can expand into full brand/social design work.",
          sourceOrigin: "DETERMINISTIC_AUDIT",
        });
      }
    }
  }

  return needs;
}

export function suggestedPrimaryService(needs: { serviceCategory: string; status?: string; verification?: string }[]): string | null {
  const active = needs.filter((n) => n.status !== "REJECTED");
  for (const catalog of SERVICE_CATALOG) {
    const count = active.filter((n) => n.serviceCategory === catalog.key).length;
    if (count > 0) return catalog.key;
  }
  return null;
}

export function collectAllowedEvidenceUrls(input: {
  project: Project;
  audit: WebsiteAuditResult | null;
  github: GitHubAnalysisResult | null;
  contract: ContractVerification | null;
  extraUrls?: (string | null | undefined)[];
}): string[] {
  const urls = new Set<string>();
  const add = (value: string | null | undefined) => {
    if (!value) return;
    if (/^https?:\/\//i.test(value)) urls.add(value);
  };
  const { project, audit, github, contract } = input;
  add(project.website);
  add(project.docsUrl);
  add(project.githubUrl);
  add(project.dexscreenerUrl);
  add(project.geckoterminalUrl);
  add(project.coingeckoUrl);
  add(project.coinmarketcapUrl);
  if (project.xAccount) add(`https://x.com/${project.xAccount.replace(/^@/, "")}`);
  if (project.telegram) {
    const tg = project.telegram.startsWith("http") ? project.telegram : `https://t.me/${project.telegram.replace(/^@/, "")}`;
    add(tg);
  }
  if (project.discord) add(project.discord.startsWith("http") ? project.discord : undefined);
  if (audit) {
    add(audit.url);
    add(audit.finalUrl);
    add(audit.feedUrl);
    add(audit.pagespeedMobile?.sourceUrl);
    add(audit.pagespeedDesktop?.sourceUrl);
    for (const b of audit.brokenLinks) add(b.url);
    for (const s of audit.socialLinks) add(s.url);
  }
  if (github) {
    add(github.repoUrl);
    for (const r of github.frontendRepos) add(r.url);
    for (const c of github.topContributors) add(c.url);
    for (const r of github.recentReleases) add(r.url);
  }
  if (contract) add(contract.sourceUrl);
  for (const u of input.extraUrls ?? []) add(u);
  return Array.from(urls);
}

export function isAllowedEvidenceUrl(candidate: string, allowed: string[]): boolean {
  if (!/^https?:\/\//i.test(candidate)) return false;
  const normalize = (u: string) => {
    try {
      const parsed = new URL(u);
      return `${parsed.protocol}//${parsed.hostname.replace(/^www\./, "").toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}`;
    } catch {
      return u;
    }
  };
  const c = normalize(candidate);
  return allowed.some((a) => {
    const n = normalize(a);
    return n === c || c.startsWith(`${n}/`) || n.startsWith(`${c}/`);
  });
}
