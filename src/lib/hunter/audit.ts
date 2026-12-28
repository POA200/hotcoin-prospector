import { prisma } from "@/lib/prisma";
import { fetchWithStatus } from "@/lib/http";
import { isProviderConfigured, getProviderKey } from "@/lib/integrations";
import { runPageSpeedInsights, type PageSpeedResult } from "@/lib/sources/pagespeed";
import { discoverFeedUrl } from "@/lib/sources/feeds";

export interface WebsiteAuditIssue {
  code: string;
  area: "ACCESSIBILITY" | "PERFORMANCE" | "SEO" | "MOBILE" | "TECHNICAL" | "CONTENT" | "LINKING" | "AVAILABILITY";
  severity: "HIGH" | "MEDIUM" | "LOW";
  message: string;
  evidenceUrl: string;
}

export interface WebsiteAuditEvidence {
  fact: string;
  sourceUrl: string;
  observedAt: string;
  sourceType: "WEBSITE" | "PAGESPEED" | "LINK_CHECK";
}

export interface WebsiteAuditResult {
  auditId: string | null;
  url: string;
  finalUrl?: string;
  reachable: boolean;
  statusCode?: number;
  httpsEnabled?: boolean;
  responseTimeMs?: number;
  pageSizeBytes?: number;
  title?: string;
  metaDescription?: string;
  h1Count?: number;
  viewportMeta?: boolean;
  hasOpenGraph?: boolean;
  hasTwitterCard?: boolean;
  hasFavicon?: boolean;
  hasAnalytics?: boolean;
  hasStructuredData?: boolean;
  brokenLinks: { url: string; status: number; error?: string }[];
  externalLinkCount: number;
  socialLinks: { type: string; url: string }[];
  detectedStack: string[];
  feedUrl?: string;
  pagespeedMobile?: PageSpeedResult;
  pagespeedDesktop?: PageSpeedResult;
  issues: WebsiteAuditIssue[];
  evidence: WebsiteAuditEvidence[];
  websiteStatus: "NO_WEBSITE" | "UNREACHABLE" | "NEEDS_ATTENTION" | "HEALTHY" | "UNKNOWN";
  error?: string;
}

function normalizeUrl(raw: string): string | null {
  try {
    const withProto = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    const u = new URL(withProto);
    if (!["http:", "https:"].includes(u.protocol)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function detectStack(html: string): string[] {
  const stack = new Set<string>();
  const lower = html.toLowerCase();
  if (lower.includes("__next_data__") || lower.includes("/_next/")) stack.add("Next.js");
  if (lower.includes("data-reactroot") || lower.includes("__react")) stack.add("React");
  if (lower.includes("wp-content") || lower.includes("wp-includes")) stack.add("WordPress");
  if (lower.includes("cdn.tailwindcss.com") || /class="[^"]*\b(?:flex|grid)\b[^"]*\b(?:p|m|text|bg)-/.test(html)) stack.add("Tailwind CSS");
  if (lower.includes("webflow") || lower.includes("w-embed")) stack.add("Webflow");
  if (lower.includes("wix.com") || lower.includes("wixstatic")) stack.add("Wix");
  if (lower.includes("squarespace")) stack.add("Squarespace");
  if (lower.includes("cdn.shopify.com")) stack.add("Shopify");
  if (lower.includes("framerusercontent") || lower.includes("framer.com")) stack.add("Framer");
  if (lower.includes("gatsby")) stack.add("Gatsby");
  if (lower.includes("nuxt")) stack.add("Nuxt");
  if (lower.includes("jquery")) stack.add("jQuery");
  return Array.from(stack).slice(0, 12);
}

function extractSocialLinks(html: string, baseUrl: string): { type: string; url: string }[] {
  const found = new Map<string, { type: string; url: string }>();
  const hrefs = Array.from(html.matchAll(/href=["']([^"']+)["']/gi)).map((m) => decodeHtmlEntities(m[1]));
  for (const href of hrefs) {
    let abs: string;
    try {
      abs = new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
    const host = new URL(abs).hostname.replace(/^www\./, "").toLowerCase();
    let type: string | undefined;
    if (host === "x.com" || host === "twitter.com") type = "X";
    else if (host === "t.me" || host === "telegram.me") type = "Telegram";
    else if (host === "discord.gg" || host === "discord.com") type = "Discord";
    else if (host === "github.com") type = "GitHub";
    else if (host === "linkedin.com" || host.endsWith(".linkedin.com")) type = "LinkedIn";
    else if (host === "medium.com" || host.endsWith(".medium.com")) type = "Medium";
    else if (host === "youtube.com" || host === "youtu.be") type = "YouTube";
    if (type && !found.has(`${type}:${abs}`)) {
      const clean = type === "X" || type === "GitHub" ? abs.split(/[?#]/)[0] : abs.split(/[?#]/)[0];
      found.set(`${type}:${abs}`, { type, url: clean });
    }
  }
  return Array.from(found.values()).slice(0, 12);
}

function extractInternalLinks(html: string, baseUrl: string): string[] {
  const base = new URL(baseUrl);
  const links = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi)) {
    const href = decodeHtmlEntities(match[1]);
    if (!href || href.startsWith("#") || /^(mailto:|tel:|javascript:)/i.test(href)) continue;
    try {
      const u = new URL(href, baseUrl);
      if (u.origin !== base.origin) continue;
      u.hash = "";
      const path = u.pathname.replace(/\/+$/, "") || "/";
      if (path === "/" || /\.(png|jpg|jpeg|svg|webp|gif|pdf|zip|ico|css|js)$/i.test(path)) continue;
      links.add(u.toString());
    } catch {
      // ignore malformed links
    }
  }
  return Array.from(links).slice(0, 8);
}

export interface AuditOptions {
  runPageSpeed?: boolean;
  runDesktopPageSpeed?: boolean;
  checkLinks?: boolean;
}

export async function auditProjectWebsite(
  projectId: string,
  website: string | null | undefined,
  opts: AuditOptions = {},
): Promise<WebsiteAuditResult> {
  const observedAt = new Date().toISOString();
  const baseResult: WebsiteAuditResult = {
    auditId: null,
    url: website ?? "",
    reachable: false,
    brokenLinks: [],
    externalLinkCount: 0,
    socialLinks: [],
    detectedStack: [],
    issues: [],
    evidence: [],
    websiteStatus: website ? "UNKNOWN" : "NO_WEBSITE",
    error: website ? undefined : "Project has no official website recorded",
  };
  if (!website) return baseResult;

  const url = normalizeUrl(website);
  if (!url) {
    baseResult.error = "Website URL is invalid";
    baseResult.websiteStatus = "UNREACHABLE";
    return baseResult;
  }
  baseResult.url = url;

  const res = await fetchWithStatus<string>(url, {
    timeoutMs: 20_000,
    ttlMs: 15 * 60_000,
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    retries: 1,
  });
  const issues: WebsiteAuditIssue[] = [];
  const evidence: WebsiteAuditEvidence[] = [];
  const pageUrl = url;

  if (!res.ok || typeof res.data !== "string") {
    baseResult.reachable = false;
    baseResult.statusCode = res.status || undefined;
    baseResult.error = res.error ?? "Website request failed";
    baseResult.responseTimeMs = res.latencyMs;
    issues.push({
      code: "UNREACHABLE",
      area: "AVAILABILITY",
      severity: "HIGH",
      message: `Website did not return a usable HTML response (${res.error ?? `HTTP ${res.status}`}).`,
      evidenceUrl: url,
    });
    evidence.push({
      fact: `Website unreachable: ${res.error ?? `HTTP ${res.status}`}`,
      sourceUrl: url,
      observedAt,
      sourceType: "WEBSITE",
    });
    baseResult.issues = issues;
    baseResult.evidence = evidence;
    baseResult.websiteStatus = "UNREACHABLE";
    baseResult.auditId = await persistAudit(projectId, baseResult);
    return baseResult;
  }

  const html = res.data;
  const statusCode = res.status;
  const responseTimeMs = res.latencyMs;
  const pageSizeBytes = Buffer.byteLength(html, "utf8");
  const httpsEnabled = new URL(url).protocol === "https:";

  const title = decodeHtmlEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").slice(0, 200) || undefined;
  const metaDescription = decodeHtmlEntities(
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i)?.[1] ??
      html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i)?.[1] ??
      "",
  ).slice(0, 400) || undefined;
  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  const viewportMeta = /<meta[^>]+name=["']viewport["']/i.test(html);
  const hasOpenGraph = /<meta[^>]+property=["']og:/i.test(html);
  const hasTwitterCard = /<meta[^>]+name=["']twitter:card["']/i.test(html);
  const hasFavicon = /<link[^>]+rel=["'](?:shortcut )?icon["']/i.test(html);
  const hasAnalytics = /(googletagmanager|gtag\(|google-analytics|plausible\.io|posthog|mixpanel|matomo|segment\.(?:com|io))/i.test(html);
  const hasStructuredData = /<script[^>]+type=["']application\/ld\+json["']/i.test(html);
  const feedUrl = discoverFeedUrl(pageUrl, html);

  const imgTags = html.match(/<img\b[^>]*>/gi) ?? [];
  const imgsWithoutAlt = imgTags.filter((tag) => !/\balt=/.test(tag)).length;
  const altCoverage = imgTags.length > 0 ? Math.round(((imgTags.length - imgsWithoutAlt) / imgTags.length) * 100) : null;

  const socialLinks = extractSocialLinks(html, pageUrl);
  const allHrefs = Array.from(html.matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)).map((m) => m[1]);
  const baseHost = new URL(pageUrl).hostname.replace(/^www\./, "");
  const externalLinkCount = new Set(
    allHrefs.filter((h) => {
      try {
        return new URL(h).hostname.replace(/^www\./, "") !== baseHost;
      } catch {
        return false;
      }
    }),
  ).size;
  const detectedStack = detectStack(html);

  // Broken internal page check (bounded, same-origin only)
  const brokenLinks: { url: string; status: number; error?: string }[] = [];
  if (opts.checkLinks !== false) {
    const links = extractInternalLinks(html, pageUrl);
    for (const link of links) {
      const check = await fetchWithStatus<string>(link, {
        timeoutMs: 8_000,
        ttlMs: 10 * 60_000,
        accept: "text/html,application/xhtml+xml,*/*",
        retries: 0,
      });
      if (!check.ok && (check.status === 404 || check.status === 410 || check.status === 500 || check.status === 0)) {
        brokenLinks.push({ url: link, status: check.status, error: check.error });
      }
    }
    if (brokenLinks.length > 0) {
      issues.push({
        code: "BROKEN_LINKS",
        area: "LINKING",
        severity: brokenLinks.some((b) => b.status === 404) ? "HIGH" : "MEDIUM",
        message: `${brokenLinks.length} internal link${brokenLinks.length === 1 ? "" : "s"} returned errors (${brokenLinks
          .map((b) => `HTTP ${b.status || "timeout"}`)
          .join(", ")}).`,
        evidenceUrl: brokenLinks[0].url,
      });
      evidence.push({
        fact: `Broken internal link${brokenLinks.length === 1 ? "" : "s"}: ${brokenLinks.map((b) => b.url).join(", ")}`,
        sourceUrl: brokenLinks[0].url,
        observedAt,
        sourceType: "LINK_CHECK",
      });
    }
  }

  if (!httpsEnabled) {
    issues.push({
      code: "NO_HTTPS",
      area: "TECHNICAL",
      severity: "HIGH",
      message: "Website is served over plain HTTP instead of HTTPS.",
      evidenceUrl: url,
    });
  }
  if (!viewportMeta) {
    issues.push({
      code: "NO_VIEWPORT",
      area: "MOBILE",
      severity: "HIGH",
      message: "No responsive viewport meta tag found — the site is likely not mobile-optimised.",
      evidenceUrl: url,
    });
    evidence.push({
      fact: "No <meta name=\"viewport\"> tag found in the served HTML.",
      sourceUrl: url,
      observedAt,
      sourceType: "WEBSITE",
    });
  }
  if (!title) {
    issues.push({
      code: "MISSING_TITLE",
      area: "SEO",
      severity: "MEDIUM",
      message: "Page has no HTML <title>.",
      evidenceUrl: url,
    });
  }
  if (!metaDescription) {
    issues.push({
      code: "MISSING_META_DESCRIPTION",
      area: "SEO",
      severity: "LOW",
      message: "Page has no meta description.",
      evidenceUrl: url,
    });
  }
  if (h1Count === 0) {
    issues.push({
      code: "NO_H1",
      area: "CONTENT",
      severity: "LOW",
      message: "Page has no H1 heading, which weakens visual hierarchy and SEO structure.",
      evidenceUrl: url,
    });
  }
  if (!hasOpenGraph && !hasTwitterCard) {
    issues.push({
      code: "NO_SOCIAL_PREVIEW",
      area: "CONTENT",
      severity: "LOW",
      message: "No Open Graph or Twitter card metadata found for link previews.",
      evidenceUrl: url,
    });
  }
  if (!hasFavicon) {
    issues.push({
      code: "MISSING_FAVICON",
      area: "CONTENT",
      severity: "LOW",
      message: "No favicon link tag found.",
      evidenceUrl: url,
    });
  }
  if (responseTimeMs > 3_000) {
    issues.push({
      code: "SLOW_RESPONSE",
      area: "PERFORMANCE",
      severity: responseTimeMs > 6_000 ? "HIGH" : "MEDIUM",
      message: `Initial HTML response took ${responseTimeMs} ms.`,
      evidenceUrl: url,
    });
  }
  if (pageSizeBytes > 2_000_000) {
    issues.push({
      code: "LARGE_HTML",
      area: "PERFORMANCE",
      severity: "MEDIUM",
      message: `HTML document is ${(pageSizeBytes / 1024).toFixed(0)} KB.`,
      evidenceUrl: url,
    });
  }
  if (altCoverage !== null && altCoverage < 70 && imgTags.length >= 5) {
    issues.push({
      code: "IMAGES_MISSING_ALT",
      area: "ACCESSIBILITY",
      severity: "MEDIUM",
      message: `${imgsWithoutAlt} of ${imgTags.length} images (${100 - altCoverage}%) lack alt text.`,
      evidenceUrl: url,
    });
    evidence.push({
      fact: `Image alt-text coverage ${altCoverage}% across ${imgTags.length} images.`,
      sourceUrl: url,
      observedAt,
      sourceType: "WEBSITE",
    });
  }

  evidence.push({
    fact: `Website responded HTTP ${statusCode} in ${responseTimeMs} ms (${Math.round((pageSizeBytes ?? 0) / 1024)} KB HTML) over ${httpsEnabled ? "HTTPS" : "HTTP"}.`,
    sourceUrl: url,
    observedAt,
    sourceType: "WEBSITE",
  });
  if (title) {
    evidence.push({ fact: `Page title: "${title}"`, sourceUrl: url, observedAt, sourceType: "WEBSITE" });
  }
  if (viewportMeta) {
    evidence.push({ fact: "Responsive viewport meta tag present.", sourceUrl: url, observedAt, sourceType: "WEBSITE" });
  }
  if (detectedStack.length > 0) {
    evidence.push({ fact: `Detected technology hints: ${detectedStack.join(", ")}`, sourceUrl: url, observedAt, sourceType: "WEBSITE" });
  }

  // PageSpeed Insights (optional provider)
  let pagespeedMobile: PageSpeedResult | undefined;
  let pagespeedDesktop: PageSpeedResult | undefined;
  const pagespeedKey = await getProviderKey("pagespeed");
  if (opts.runPageSpeed && isProviderConfigured("pagespeed", pagespeedKey)) {
    const mobile = await runPageSpeedInsights(pageUrl, "mobile");
    if (mobile.ok && mobile.result) pagespeedMobile = mobile.result;
    else if (mobile.error && !mobile.notConfigured) {
      evidence.push({ fact: `PageSpeed mobile failed: ${mobile.error}`, sourceUrl: url, observedAt, sourceType: "PAGESPEED" });
    }
    if (opts.runDesktopPageSpeed) {
      const desktop = await runPageSpeedInsights(pageUrl, "desktop");
      if (desktop.ok && desktop.result) pagespeedDesktop = desktop.result;
    }
    const ps = pagespeedMobile;
    if (ps) {
      if (ps.performance !== null && ps.performance < 50) {
        issues.push({
          code: "LOW_MOBILE_PERFORMANCE",
          area: "PERFORMANCE",
          severity: "HIGH",
          message: `PageSpeed mobile performance score is ${ps.performance}/100.`,
          evidenceUrl: ps.sourceUrl,
        });
      } else if (ps.performance !== null && ps.performance < 70) {
        issues.push({
          code: "MEDIUM_MOBILE_PERFORMANCE",
          area: "PERFORMANCE",
          severity: "MEDIUM",
          message: `PageSpeed mobile performance score is ${ps.performance}/100.`,
          evidenceUrl: ps.sourceUrl,
        });
      }
      if (ps.accessibility !== null && ps.accessibility < 70) {
        issues.push({
          code: "LOW_ACCESSIBILITY",
          area: "ACCESSIBILITY",
          severity: "MEDIUM",
          message: `PageSpeed accessibility score is ${ps.accessibility}/100.`,
          evidenceUrl: ps.sourceUrl,
        });
      }
      if (ps.seo !== null && ps.seo < 70) {
        issues.push({
          code: "LOW_SEO",
          area: "SEO",
          severity: "MEDIUM",
          message: `PageSpeed SEO score is ${ps.seo}/100.`,
          evidenceUrl: ps.sourceUrl,
        });
      }
      evidence.push({
        fact: `PageSpeed mobile: performance ${ps.performance ?? "—"}, accessibility ${ps.accessibility ?? "—"}, SEO ${ps.seo ?? "—"}, best practices ${ps.bestPractices ?? "—"}${ps.metrics.lcp ? `; LCP ${ps.metrics.lcp}` : ""}${ps.metrics.cls ? `; CLS ${ps.metrics.cls}` : ""}.`,
        sourceUrl: ps.sourceUrl,
        observedAt: ps.fetchedAt,
        sourceType: "PAGESPEED",
      });
    }
  }
  if (pagespeedDesktop) {
    const ps = pagespeedDesktop;
    if (ps.performance !== null && ps.performance < 50) {
      issues.push({
        code: "LOW_DESKTOP_PERFORMANCE",
        area: "PERFORMANCE",
        severity: "MEDIUM",
        message: `PageSpeed desktop performance score is ${ps.performance}/100.`,
        evidenceUrl: ps.sourceUrl,
      });
    }
    evidence.push({
      fact: `PageSpeed desktop: performance ${ps.performance ?? "—"}, accessibility ${ps.accessibility ?? "—"}, SEO ${ps.seo ?? "—"}.`,
      sourceUrl: ps.sourceUrl,
      observedAt: ps.fetchedAt,
      sourceType: "PAGESPEED",
    });
  }

  const highIssues = issues.filter((i) => i.severity === "HIGH").length;
  const mediumIssues = issues.filter((i) => i.severity === "MEDIUM").length;
  const websiteStatus: WebsiteAuditResult["websiteStatus"] =
    highIssues > 0 || mediumIssues >= 2 ? "NEEDS_ATTENTION" : "HEALTHY";

  const result: WebsiteAuditResult = {
    ...baseResult,
    reachable: true,
    statusCode,
    httpsEnabled,
    responseTimeMs,
    pageSizeBytes,
    title,
    metaDescription,
    h1Count,
    viewportMeta,
    hasOpenGraph,
    hasTwitterCard,
    hasFavicon,
    hasAnalytics,
    hasStructuredData,
    brokenLinks,
    externalLinkCount,
    socialLinks,
    detectedStack,
    feedUrl,
    pagespeedMobile,
    pagespeedDesktop,
    issues,
    evidence,
    websiteStatus,
  };
  result.auditId = await persistAudit(projectId, result);
  return result;
}

async function persistAudit(projectId: string, result: WebsiteAuditResult): Promise<string | null> {
  try {
    const row = await prisma.hunterWebsiteAudit.create({
      data: {
        projectId,
        url: result.url,
        finalUrl: result.finalUrl,
        reachable: result.reachable,
        statusCode: result.statusCode,
        httpsEnabled: result.httpsEnabled,
        responseTimeMs: result.responseTimeMs,
        pageSizeBytes: result.pageSizeBytes,
        title: result.title,
        metaDescription: result.metaDescription,
        h1Count: result.h1Count,
        viewportMeta: result.viewportMeta,
        hasOpenGraph: result.hasOpenGraph,
        hasTwitterCard: result.hasTwitterCard,
        hasFavicon: result.hasFavicon,
        hasAnalytics: result.hasAnalytics,
        hasStructuredData: result.hasStructuredData,
        brokenLinks: result.brokenLinks as unknown as object,
        externalLinkCount: result.externalLinkCount,
        socialLinks: result.socialLinks as unknown as object,
        detectedStack: result.detectedStack as unknown as object,
        feedUrl: result.feedUrl,
        pagespeedMobile: (result.pagespeedMobile ?? undefined) as unknown as object | undefined,
        pagespeedDesktop: (result.pagespeedDesktop ?? undefined) as unknown as object | undefined,
        mobilePerformance: result.pagespeedMobile?.performance ?? undefined,
        mobileAccessibility: result.pagespeedMobile?.accessibility ?? undefined,
        mobileSeo: result.pagespeedMobile?.seo ?? undefined,
        mobileBestPractices: result.pagespeedMobile?.bestPractices ?? undefined,
        desktopPerformance: result.pagespeedDesktop?.performance ?? undefined,
        desktopAccessibility: result.pagespeedDesktop?.accessibility ?? undefined,
        desktopSeo: result.pagespeedDesktop?.seo ?? undefined,
        desktopBestPractices: result.pagespeedDesktop?.bestPractices ?? undefined,
        issues: result.issues as unknown as object,
        evidence: result.evidence as unknown as object,
        error: result.error ?? null,
        sourceUrl: result.url,
      },
      select: { id: true },
    });
    return row.id;
  } catch {
    return null;
  }
}
