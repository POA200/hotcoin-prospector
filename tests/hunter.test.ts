import assert from "node:assert/strict";
import test from "node:test";
import type { Contact, Project } from "@prisma/client";
import { scoreHunterOpportunity, type ScoreNeedInput } from "@/lib/hunter/scoring";
import { detectDeterministicNeeds, isAllowedEvidenceUrl, type GapContext } from "@/lib/hunter/gaps";
import { withinDiscoveryPeriod } from "@/lib/hunter/discovery";
import { classifyFeedEntry } from "@/lib/sources/feeds";
import { mapGivethProject } from "@/lib/sources/giveth";
import { extractJsonObject } from "@/lib/ai";
import type { WebsiteAuditResult } from "@/lib/hunter/audit";
import {
  DEFAULT_HUNTER_SETTINGS,
  DEFAULT_HUNTER_WEIGHTS,
  type ServiceProfile,
} from "@/lib/hunter/settings";

const NOW = new Date("2026-06-01T12:00:00.000Z");
const profile: ServiceProfile = DEFAULT_HUNTER_SETTINGS.profile;

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "project_1",
    slug: "test-project",
    name: "Test Project",
    ticker: null,
    contractAddress: null,
    chain: null,
    chains: [],
    category: "DeFi",
    website: "https://example.test",
    xAccount: "testproject",
    telegram: null,
    discord: null,
    githubUrl: "https://github.com/example/project",
    docsUrl: "https://docs.example.test",
    description: "A sufficiently long project description used for scoring verification in tests.",
    logoUrl: null,
    launchDate: new Date(NOW.getTime() - 30 * 86_400_000),
    tgeStatus: "UNKNOWN",
    tokenStatus: "NO_TOKEN",
    marketCap: null,
    fdv: null,
    volume24h: null,
    liquidity: null,
    price: null,
    priceChange24h: null,
    tvl: null,
    cexCount: 0,
    dexCount: 0,
    tradingPairs: null,
    hotcoinStatus: "UNVERIFIED",
    hotcoinTradingStatus: "UNKNOWN",
    hotcoinVerifiedAt: null,
    hotcoinEvidence: null,
    hotcoinSymbolUsed: null,
    hotcoinAnnouncementUrl: null,
    hotcoinAnnouncementDate: null,
    hotcoinDelistingUrl: null,
    hotcoinDelistingDate: null,
    hotcoinContractMatched: null,
    hotcoinNetworkMatched: null,
    activityStatus: "UNKNOWN",
    activityScore: 0,
    fundingStatus: "UNKNOWN",
    fundingTotal: null,
    lastFundingAt: null,
    fundingRounds: null,
    hasDecisionMaker: false,
    contactAccessibility: "UNKNOWN",
    bestContactChannel: null,
    bestContactUrl: null,
    dmOpenCount: 0,
    verifiedContacts: 0,
    leadScore: 0,
    prospectGrade: "NOT_RECOMMENDED",
    classification: "WATCHLIST",
    classificationReason: null,
    scoreBreakdown: null,
    qualified: false,
    exclusionReason: null,
    riskFlags: [],
    opportunitySignals: null,
    legitimacySignals: null,
    isActive: true,
    isManuallyAdded: false,
    pipelineStatus: "DISCOVERED",
    tags: [],
    notes: null,
    contactPerson: null,
    contactChannel: null,
    qualifiedAt: null,
    firstContactedAt: null,
    lastContactAt: null,
    followUpAt: null,
    dealStatus: null,
    expectedListingPackage: null,
    estimatedListingFee: null,
    finalOutcome: null,
    aiAnalysis: null,
    aiAnalysisAt: null,
    aiRecommendedChannel: null,
    aiOutreachStrategy: null,
    source: "test",
    lastVerifiedAt: null,
    dexscreenerUrl: "https://dexscreener.com/ethereum/0xproject",
    geckoterminalUrl: null,
    coingeckoId: null,
    coingeckoUrl: null,
    coinmarketcapId: null,
    coinmarketcapUrl: null,
    discoveredAt: new Date(NOW.getTime() - 10 * 86_400_000),
    createdAt: new Date(NOW.getTime() - 10 * 86_400_000),
    updatedAt: NOW,
    ...overrides,
  } as Project;
}

function makeContact(overrides: Partial<Contact> = {}): Contact {
  return {
    id: "contact_1",
    projectId: "project_1",
    name: "Alex Founder",
    position: "CEO",
    roleCategory: "Founder",
    isDecisionMaker: true,
    xUsername: "alex",
    xProfileUrl: "https://x.com/alex",
    xUserId: null,
    dmStatus: "OPEN",
    dmVerifiedAt: NOW,
    dmEvidenceUrl: "https://example.test/dm-evidence",
    dmVerificationMethod: "manual",
    dmNotes: null,
    telegramUsername: null,
    telegramUrl: null,
    discordHandle: null,
    linkedinUrl: null,
    email: null,
    contactFormUrl: null,
    otherContact: null,
    accessClassification: "DIRECT",
    verificationStatus: "VERIFIED",
    verifiedAt: NOW,
    isOfficial: true,
    sourceUrl: "https://example.test/team",
    sourceName: "Official website",
    lastCheckedAt: NOW,
    notes: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  } as Contact;
}

const verifiedPrimaryNeed: ScoreNeedInput = {
  serviceCategory: "FRONTEND_DEVELOPMENT",
  verification: "VERIFIED",
  confidence: "HIGH",
  commercialPriority: "HIGH",
  status: "SUGGESTED",
};

const bandNeeds: ScoreNeedInput[] = [
  verifiedPrimaryNeed,
  {
    serviceCategory: "WEBSITE_LANDING_DEVELOPMENT",
    verification: "VERIFIED",
    confidence: "HIGH",
    commercialPriority: "HIGH",
    status: "CONFIRMED",
  },
];

test("mandatory gate: no evidenced service needs never qualifies, even with strong presence", () => {
  const project = makeProject({
    ticker: "TOK",
    contractAddress: "0xabc",
    chain: "ethereum",
    chains: ["ethereum"],
    tokenStatus: "TOKEN",
    marketCap: 25_000_000,
    volume24h: 1_500_000,
    tvl: 5_000_000,
    fundingTotal: 4_000_000,
    lastFundingAt: new Date(NOW.getTime() - 15 * 86_400_000),
    launchDate: new Date(NOW.getTime() - 20 * 86_400_000),
  });
  const contacts = [makeContact()];
  const result = scoreHunterOpportunity({
    project,
    contacts,
    needs: [],
    signals: [{ type: "FUNDING", importance: "HIGH", detectedAt: new Date(NOW.getTime() - 2 * 86_400_000) }],
    weights: DEFAULT_HUNTER_WEIGHTS,
    serviceProfile: profile,
    contractVerified: true,
    githubActivity: "HIGH",
    now: NOW,
  });
  assert.equal(result.qualified, false);
  assert.ok(result.total <= 54);
  assert.match(result.classificationReason, /No service gap has been evidenced/i);
});

test("project with verified primary need, funding, open DM and development activity ranks excellent", () => {
  const project = makeProject({
    ticker: "TOK",
    contractAddress: "0xabc",
    chain: "ethereum",
    chains: ["ethereum"],
    tokenStatus: "TOKEN",
    marketCap: 25_000_000,
    volume24h: 1_500_000,
    tvl: 5_000_000,
    fundingTotal: 4_000_000,
    lastFundingAt: new Date(NOW.getTime() - 15 * 86_400_000),
    launchDate: new Date(NOW.getTime() - 20 * 86_400_000),
    telegram: "testproject",
  });
  const contacts = [makeContact(), makeContact({ id: "contact_2", name: "Jordan Growth", position: "Head of Growth" })];
  const result = scoreHunterOpportunity({
    project,
    contacts,
    needs: bandNeeds,
    signals: [
      { type: "FUNDING", importance: "HIGH", detectedAt: new Date(NOW.getTime() - 2 * 86_400_000) },
      { type: "HIRING", importance: "HIGH", detectedAt: new Date(NOW.getTime() - 4 * 86_400_000) },
      { type: "PARTNERSHIP", importance: "MEDIUM", detectedAt: new Date(NOW.getTime() - 6 * 86_400_000) },
    ],
    weights: DEFAULT_HUNTER_WEIGHTS,
    serviceProfile: profile,
    contractVerified: true,
    githubActivity: "HIGH",
    webAudit: {
      websiteStatus: "NEEDS_ATTENTION",
      reachable: true,
      issueCodes: ["LOW_MOBILE_PERFORMANCE"],
      pagespeedMobile: 42,
    },
    now: NOW,
  });
  assert.equal(result.qualified, true);
  assert.equal(result.classification, "EXCELLENT");
  assert.ok(result.total >= 85, `expected score >= 85, got ${result.total}`);
  assert.equal(result.primaryService, "FRONTEND_DEVELOPMENT");
  assert.equal(result.contactAccessibility, "DIRECT_CONTACT");
  assert.equal(result.recommendedContactId, "contact_1");
});

test("weak hypotheses and unvalidated commercial signals do not qualify a project", () => {
  const project = makeProject({
    website: null,
    xAccount: null,
    githubUrl: null,
    docsUrl: null,
    description: null,
  });
  const result = scoreHunterOpportunity({
    project,
    contacts: [],
    needs: [
      {
        serviceCategory: "UI_UX_DESIGN",
        verification: "WEAK_HYPOTHESIS",
        confidence: "LOW",
        commercialPriority: "LOW",
        status: "SUGGESTED",
      },
    ],
    signals: [],
    weights: DEFAULT_HUNTER_WEIGHTS,
    serviceProfile: profile,
    contractVerified: null,
    githubActivity: null,
    webAudit: null,
    now: NOW,
  });
  assert.equal(result.qualified, false);
  const commercial = result.breakdown.find((b) => b.key === "commercialPotential");
  assert.ok((commercial?.fraction ?? 0) <= 0.35, "commercial potential must be capped without budget evidence");
});

test("scoring weights are configurable and normalised", () => {
  const project = makeProject();
  const alignmentOnly = scoreHunterOpportunity({
    project,
    contacts: [],
    needs: [verifiedPrimaryNeed],
    signals: [],
    weights: {
      alignment: 100,
      serviceNeeds: 0,
      legitimacy: 0,
      commercialPotential: 0,
      activityGrowth: 0,
      decisionMakers: 0,
      contactAccessibility: 0,
    },
    serviceProfile: profile,
    now: NOW,
  });
  assert.equal(alignmentOnly.total, 100);
  const needsOnly = scoreHunterOpportunity({
    project,
    contacts: [],
    needs: [verifiedPrimaryNeed],
    signals: [],
    weights: {
      alignment: 0,
      serviceNeeds: 100,
      legitimacy: 0,
      commercialPotential: 0,
      activityGrowth: 0,
      decisionMakers: 0,
      contactAccessibility: 0,
    },
    serviceProfile: profile,
    now: NOW,
  });
  assert.ok(needsOnly.total > 0 && needsOnly.total < 100);
});

test("deterministic gap detector ties website findings to source evidence", () => {
  const project = makeProject({ ticker: "XYZ", website: null, xAccount: null, githubUrl: null, docsUrl: null });
  const ctx: GapContext = {
    project,
    audit: null,
    github: null,
    contract: null,
    observedAt: NOW.toISOString(),
  };
  const needs = detectDeterministicNeeds(ctx);
  const missingWebsite = needs.find((n) => n.ruleKey === "no-official-website");
  assert.ok(missingWebsite, "missing official website should be detected");
  assert.equal(missingWebsite.serviceCategory, "WEBSITE_LANDING_DEVELOPMENT");
  assert.equal(missingWebsite.verification, "VERIFIED");
  assert.equal(missingWebsite.evidence[0].sourceUrl, project.dexscreenerUrl);
});

test("unreachable website and PageSpeed issues produce evidence-backed needs", () => {
  const website = "https://example.test";
  const project = makeProject({ website });
  const unreachableAudit = {
    url: website,
    reachable: false,
    statusCode: 404,
    error: "HTTP 404",
    issues: [],
  } as unknown as WebsiteAuditResult;
  const downNeeds = detectDeterministicNeeds({
    project,
    audit: unreachableAudit,
    github: null,
    contract: null,
    observedAt: NOW.toISOString(),
  });
  assert.equal(downNeeds[0]?.ruleKey, "website-unreachable");
  assert.equal(downNeeds[0]?.commercialPriority, "HIGH");
  assert.equal(downNeeds[0]?.verification, "VERIFIED");

  const networkFailureAudit = {
    url: website,
    reachable: false,
    error: "fetch failed",
    issues: [],
  } as unknown as WebsiteAuditResult;
  const networkNeeds = detectDeterministicNeeds({
    project,
    audit: networkFailureAudit,
    github: null,
    contract: null,
    observedAt: NOW.toISOString(),
  });
  assert.equal(networkNeeds[0]?.ruleKey, "website-unreachable");
  assert.equal(networkNeeds[0]?.verification, "STRONG_INFERENCE");
  assert.equal(networkNeeds[0]?.confidence, "LOW");
  assert.match(networkNeeds[0]?.problem ?? "", /could not be fetched/i);

  const slowAudit = {
    url: website,
    reachable: true,
    issues: [
      {
        code: "LOW_MOBILE_PERFORMANCE",
        area: "PERFORMANCE",
        severity: "HIGH",
        message: "PageSpeed mobile performance score is 35/100.",
        evidenceUrl: "https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fexample.test",
      },
    ],
    pagespeedMobile: {
      strategy: "mobile",
      url: website,
      performance: 35,
      accessibility: 90,
      seo: 90,
      bestPractices: 90,
      metrics: { lcp: "4.2 s" },
      opportunities: [],
      fetchedAt: NOW.toISOString(),
      sourceUrl: "https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fexample.test",
    },
  } as unknown as WebsiteAuditResult;
  const slowNeeds = detectDeterministicNeeds({
    project,
    audit: slowAudit,
    github: null,
    contract: null,
    observedAt: NOW.toISOString(),
  });
  const perf = slowNeeds.find((n) => n.ruleKey === "mobile-performance-critical");
  assert.ok(perf, "critical mobile performance need should be detected");
  assert.equal(perf.verification, "VERIFIED");
  assert.equal(perf.confidence, "HIGH");
  assert.equal(perf.sourceUrls[0], slowAudit.pagespeedMobile?.sourceUrl);
});

test("healthy website with no observed issues produces no deterministic needs", () => {
  const website = "https://example.test";
  const audit = {
    url: website,
    reachable: true,
    issues: [],
    pagespeedMobile: null,
    brokenLinks: [],
    socialLinks: [],
    feedUrl: null,
  } as unknown as WebsiteAuditResult;
  const needs = detectDeterministicNeeds({
    project: makeProject({ website }),
    audit,
    github: null,
    contract: null,
    observedAt: NOW.toISOString(),
  });
  assert.equal(needs.length, 0);
});

test("AI evidence URL allow-list rejects external or malformed citations", () => {
  const allowed = [
    "https://example.test",
    "https://pagespeed.web.dev/analysis?url=https%3A%2F%2Fexample.test",
    "https://github.com/example/project",
  ];
  assert.equal(isAllowedEvidenceUrl("https://example.test/about", allowed), true);
  assert.equal(isAllowedEvidenceUrl("https://example.test/", allowed), true);
  assert.equal(isAllowedEvidenceUrl("https://evil.example/analysis", allowed), false);
  assert.equal(isAllowedEvidenceUrl("javascript:alert(1)", allowed), false);
  assert.equal(isAllowedEvidenceUrl("not-a-url", allowed), false);
});

test("feed classification detects buying-intent signal types", () => {
  assert.deepEqual(
    classifyFeedEntry({ title: "Acme raises $8M Series A to expand ecosystem", summary: "Funding round led by Example Ventures." }),
    { type: "FUNDING", importance: "HIGH" },
  );
  assert.equal(
    classifyFeedEntry({ title: "We are hiring a senior frontend designer", summary: "Join our remote team." }).type,
    "HIRING",
  );
  assert.equal(
    classifyFeedEntry({ title: "Introducing our new product dashboard", summary: "Now live for all users." }).type,
    "PRODUCT_LAUNCH",
  );
  assert.equal(
    classifyFeedEntry({ title: "Acme partners with Arbitrum on ecosystem expansion", summary: "Collaboration details." }).type,
    "PARTNERSHIP",
  );
  assert.equal(
    classifyFeedEntry({ title: "Developer bounty program for contributors", summary: "Open source contributors wanted." }).type,
    "CONTRIBUTOR_CALL",
  );
  assert.deepEqual(classifyFeedEntry({ title: "Weekly project update", summary: "General notes." }), {
    type: "ANNOUNCEMENT",
    importance: "LOW",
  });
});

test("AI JSON extraction tolerates surrounding prose, reasoning braces and trailing commas", () => {
  assert.deepEqual(extractJsonObject('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJsonObject('Reasoning {not json} then answer:\n{"report":{"ok":true},"items":[1,2]}'), {
    report: { ok: true },
    items: [1, 2],
  });
  assert.deepEqual(extractJsonObject('{"a":1,"b":[2,3,],}'), { a: 1, b: [2, 3] });
  assert.equal(extractJsonObject("no json here"), null);
});

test("discovery period keeps recent projects and recent-activity older projects", () => {
  const cutoff = new Date(NOW.getTime() - 24 * 60 * 60 * 1000);
  const oldDate = new Date(NOW.getTime() - 40 * 86_400_000);
  const recent = makeProject({ discoveredAt: NOW });
  const stale = makeProject({ discoveredAt: oldDate });

  assert.equal(withinDiscoveryPeriod(recent, { discoveredAt: NOW, researchedAt: null, lastSignalAt: null }, cutoff), true);
  assert.equal(withinDiscoveryPeriod(stale, { discoveredAt: oldDate, researchedAt: null, lastSignalAt: null }, cutoff), false);
  assert.equal(
    withinDiscoveryPeriod(stale, { discoveredAt: oldDate, researchedAt: NOW, lastSignalAt: null }, cutoff),
    true,
  );
  assert.equal(
    withinDiscoveryPeriod(stale, { discoveredAt: oldDate, researchedAt: null, lastSignalAt: NOW }, cutoff),
    true,
  );
  assert.equal(
    withinDiscoveryPeriod(stale, { discoveredAt: oldDate, researchedAt: null, lastSignalAt: null }, cutoff, [NOW]),
    true,
  );
  assert.equal(withinDiscoveryPeriod(stale, { discoveredAt: oldDate, researchedAt: null, lastSignalAt: null }, null), true);
});

test("Giveth project mapping extracts links, funding evidence and descriptions", () => {
  const candidate = mapGivethProject({
    id: "3558",
    title: "GainForest",
    slug: "gainforest",
    descriptionSummary: "Nature finance & research",
    description: "<p>Full description</p>",
    website: null,
    projectUrl: null,
    creationDate: "2026-04-07T09:21:18.298Z",
    updatedAt: "2026-10-17T16:00:42.181Z",
    totalDonations: 9322.303,
    totalRaised: 0,
    verified: true,
    listed: true,
    socialMedia: [
      { type: "WEBSITE", link: "gainforest.example" },
      { type: "GITHUB", link: "https://github.com/gainforest" },
      { type: "X", link: "https://x.com/gainforest" },
      { type: "TELEGRAM", link: "https://t.me/gainforest" },
      { type: "DISCORD", link: "https://discord.gg/example" },
      { type: "INSTAGRAM", link: "https://instagram.com/gainforest" },
    ],
  });

  assert.ok(candidate);
  assert.equal(candidate.name, "GainForest");
  assert.equal(candidate.website, "https://gainforest.example/");
  assert.equal(candidate.githubUrl, "https://github.com/gainforest");
  assert.equal(candidate.xAccount, "gainforest");
  assert.equal(candidate.telegram, "gainforest");
  assert.equal(candidate.discord, "https://discord.gg/example");
  assert.equal(candidate.description, "Nature finance & research");
  assert.equal(candidate.tokenStatus, "NO_TOKEN");
  assert.deepEqual(candidate.signals, ["giveth_grant"]);
  assert.deepEqual(candidate.sources, ["Giveth"]);
  const funding = candidate.dataSources.find((source) => source.field === "funding");
  assert.ok(funding);
  assert.match(funding.value, /Verified Giveth project/);
  assert.match(funding.value, /\$9,322\.3/);
  assert.equal(funding.sourceUrl, "https://giveth.io/project/gainforest");
});

test("Giveth mapping falls back to stripped HTML, creator Twitter and skips unsupported titles", () => {
  const candidate = mapGivethProject({
    id: "2",
    title: "Open Dev",
    slug: "open-dev",
    descriptionSummary: null,
    description: "<h2>Build</h2><p>Tools &amp; docs</p>",
    creationDate: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
    totalDonations: 0,
    totalRaised: 0,
    verified: false,
    socialMedia: [
      { type: "INSTAGRAM", link: "https://instagram.com/opendev" },
      { type: "WEBSITE", link: "https://dev.example" },
    ],
    adminUser: { name: "Alice", twitterName: "@alice" },
  });

  assert.ok(candidate);
  assert.equal(candidate.description, "Build Tools & docs");
  assert.equal(candidate.website, "https://dev.example/");
  assert.equal(candidate.xAccount, "alice");
  assert.equal(mapGivethProject({ title: "   " }), null);
  assert.equal(mapGivethProject(null), null);
});
