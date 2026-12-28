import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type { Contact, ExchangeListing, OpportunityAlert, Project } from "@prisma/client";
import {
  HOTCOIN_SYMBOLS_URL,
  buildHotcoinSpotMarkets,
  canonicalNetwork,
  evaluateHotcoinVerification,
  normalizeContractAddress,
  normalizeHotcoinStatus,
  parseHotcoinAnnouncementPage,
  parseHotcoinSearchResponse,
  verifyHotcoinProject,
  type HotcoinAnnouncement,
  type HotcoinAnnouncementSearchHit,
  type HotcoinSearchResponse,
  type HotcoinSpotMarket,
  type HotcoinVerificationContext,
} from "@/lib/hotcoin";
import { scoreProject } from "@/lib/scoring";

const FIXTURES = path.join(process.cwd(), "tests", "fixtures");
const SKYAI_CONTRACT = "0x92aa03137385f18539301349dcfc9ebc923ffb10";
const SKYAI_LISTING_URL = "https://www.hotcoin.com/en_US/announcement/spot-skyai/";
const SKYAI_DELISTING_URL = "https://www.hotcoin.com/en_US/announcement/spot-delisting-20250917/";

function readFixture(name: string): string {
  return readFileSync(path.join(FIXTURES, name), "utf8");
}

const skyaiSearch = parseHotcoinSearchResponse(
  JSON.parse(readFixture("skyai-search.json")) as { code?: number; data?: unknown[] },
);
const skyaiListing = parseHotcoinAnnouncementPage(readFixture("skyai-listing-announcement.html"), {
  slug: "spot-skyai",
  publishedAt: new Date(1745205860000),
});
const skyaiDelisting = parseHotcoinAnnouncementPage(readFixture("skyai-delisting-announcement.html"), {
  slug: "spot-delisting-20250917",
  publishedAt: new Date(1758102109000),
});

const activeMarkets: HotcoinSpotMarket[] = buildHotcoinSpotMarkets(
  [
    { baseCurrency: "btc", quoteCurrency: "usdt", symbol: "btc_usdt", state: "enable", listTime: 1554274800000 },
    { baseCurrency: "pepe", quoteCurrency: "usdt", symbol: "pepe_usdt", state: "enable", listTime: 1700000000000 },
    { baseCurrency: "sky", quoteCurrency: "usdt", symbol: "sky_usdt", state: "enable", listTime: 1758097200000 },
  ],
  [
    { sellSymbol: "BTC", buySymbol: "USDT", sellCoinFullName: "Bitcoin", isOpen: "1", listingTime: 1554274800000 },
    { sellSymbol: "PEPE", buySymbol: "USDT", sellCoinFullName: "Pepe", isOpen: "1", listingTime: 1700000000000 },
    { sellSymbol: "SKY", buySymbol: "USDT", sellCoinFullName: "Sky", isOpen: "1", listingTime: 1758097200000 },
  ],
  [
    {
      shortName: "BTC",
      nameEn: "Bitcoin",
      networkName: "Bitcoin",
      contractAccount: "",
      web3ChainId: null,
      subCoinList: [],
    },
    {
      shortName: "PEPE",
      nameEn: "Pepe",
      networkName: "Ethereum (ERC20)",
      contractAccount: "0x6982508145454Ce325dDbE47a25d4ec3d2311933",
      web3ChainId: 1,
      subCoinList: [],
    },
    {
      shortName: "SKY",
      nameEn: "Sky",
      networkName: "Ethereum (ERC20)",
      contractAccount: "0x56072C95FAA701256059aa122697B133aDEd9279",
      web3ChainId: 1,
      subCoinList: [],
    },
  ],
);

function skyaiContext(): HotcoinVerificationContext {
  const hits = skyaiSearch.hits;
  return {
    markets: {
      ok: true,
      markets: activeMarkets,
      errors: [],
      fetchedAt: new Date(),
      sources: [HOTCOIN_SYMBOLS_URL],
    },
    search: async (query: string): Promise<HotcoinSearchResponse> => {
      if (/skyai|0x92aa/i.test(query)) return { ok: true, hits };
      return { ok: true, hits: [] };
    },
    fetchAnnouncement: async (hit: HotcoinAnnouncementSearchHit) => {
      if (hit.slug === "spot-skyai") return { ok: true, announcement: skyaiListing };
      if (hit.slug === "spot-delisting-20250917") return { ok: true, announcement: skyaiDelisting };
      return { ok: false, error: "not found" };
    },
  };
}

const skyaiIdentity = {
  name: "SKYAI",
  ticker: "SKYAI",
  contractAddress: SKYAI_CONTRACT,
  chain: "bsc",
  chains: ["bsc"],
};

function makeProject(overrides: Partial<Project> = {}): Project {
  const now = new Date();
  return {
    id: "project_1",
    slug: "test-project",
    name: "Test Project",
    ticker: "TEST",
    contractAddress: null,
    chain: null,
    chains: [],
    category: "DeFi",
    website: "https://example.test",
    xAccount: "testproject",
    telegram: "testproject",
    discord: "testproject",
    githubUrl: "https://github.com/example/project",
    docsUrl: "https://docs.example.test",
    description: "A sufficiently long project description used for scoring verification in tests.",
    logoUrl: null,
    launchDate: new Date(now.getTime() - 120 * 86_400_000),
    tgeStatus: "COMPLETED",
    tokenStatus: "TOKEN",
    marketCap: 25_000_000,
    fdv: 25_000_000,
    volume24h: 1_500_000,
    liquidity: 900_000,
    price: 0.25,
    priceChange24h: 4,
    tvl: 5_000_000,
    cexCount: 3,
    dexCount: 4,
    tradingPairs: [],
    hotcoinStatus: "NEVER_LISTED",
    hotcoinTradingStatus: "NOT_TRADING",
    hotcoinVerifiedAt: now,
    hotcoinEvidence: "Verified for test.",
    hotcoinSymbolUsed: null,
    hotcoinAnnouncementUrl: null,
    hotcoinAnnouncementDate: null,
    hotcoinDelistingUrl: null,
    hotcoinDelistingDate: null,
    hotcoinContractMatched: null,
    hotcoinNetworkMatched: null,
    activityStatus: "ACTIVE",
    activityScore: 85,
    fundingStatus: "FUNDED",
    fundingTotal: 4_000_000,
    lastFundingAt: new Date(now.getTime() - 30 * 86_400_000),
    fundingRounds: [],
    hasDecisionMaker: true,
    contactAccessibility: "DIRECT_CONTACT",
    bestContactChannel: "X",
    bestContactUrl: "https://x.com/founder",
    dmOpenCount: 1,
    verifiedContacts: 2,
    leadScore: 0,
    prospectGrade: "NOT_RECOMMENDED",
    classification: "WATCHLIST",
    classificationReason: null,
    scoreBreakdown: null,
    qualified: false,
    exclusionReason: null,
    riskFlags: [],
    opportunitySignals: [],
    legitimacySignals: { cexVerified: true, audits: 2 },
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
    lastVerifiedAt: now,
    dexscreenerUrl: null,
    geckoterminalUrl: null,
    coingeckoId: null,
    coingeckoUrl: null,
    coinmarketcapId: null,
    coinmarketcapUrl: null,
    discoveredAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as Project;
}

const strongContacts: Contact[] = [
  {
    id: "c1",
    projectId: "project_1",
    name: "Founder One",
    position: "CEO",
    roleCategory: "FOUNDER",
    isDecisionMaker: true,
    xUsername: "founder1",
    xProfileUrl: "https://x.com/founder1",
    xUserId: null,
    dmStatus: "OPEN",
    dmVerifiedAt: new Date(),
    dmEvidenceUrl: null,
    dmVerificationMethod: null,
    dmNotes: null,
    telegramUsername: null,
    telegramUrl: null,
    discordHandle: null,
    linkedinUrl: null,
    email: "founder@example.test",
    contactFormUrl: null,
    otherContact: null,
    accessClassification: "DIRECT",
    verificationStatus: "VERIFIED",
    verifiedAt: null,
    isOfficial: true,
    sourceUrl: null,
    sourceName: null,
    lastCheckedAt: new Date(),
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  {
    id: "c2",
    projectId: "project_1",
    name: "Growth Lead",
    position: "Head of BD",
    roleCategory: "BD",
    isDecisionMaker: true,
    xUsername: "founder2",
    xProfileUrl: "https://x.com/founder2",
    xUserId: null,
    dmStatus: "OPEN",
    dmVerifiedAt: new Date(),
    dmEvidenceUrl: null,
    dmVerificationMethod: null,
    dmNotes: null,
    telegramUsername: null,
    telegramUrl: null,
    discordHandle: null,
    linkedinUrl: null,
    email: "bd@example.test",
    contactFormUrl: null,
    otherContact: null,
    accessClassification: "DIRECT",
    verificationStatus: "VERIFIED",
    verifiedAt: null,
    isOfficial: true,
    sourceUrl: null,
    sourceName: null,
    lastCheckedAt: new Date(),
    notes: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
];

const listings: ExchangeListing[] = [
  {
    id: "l1",
    projectId: "project_1",
    exchange: "Gate",
    exchangeKey: "gate",
    type: "CEX",
    pair: "TEST/USDT",
    url: null,
    source: "test",
    sourceUrl: null,
    announcementUrl: null,
    isHotcoin: false,
    volume24hUsd: 600_000,
    verifiedAt: new Date(),
    createdAt: new Date(),
  },
  {
    id: "l2",
    projectId: "project_1",
    exchange: "MEXC",
    exchangeKey: "mexc",
    type: "CEX",
    pair: "TEST/USDT",
    url: null,
    source: "test",
    sourceUrl: null,
    announcementUrl: null,
    isHotcoin: false,
    volume24hUsd: 500_000,
    verifiedAt: new Date(),
    createdAt: new Date(),
  },
];

const alerts: OpportunityAlert[] = [];

test("SKYAI regression: official Hotcoin listing announcement is parsed with contract and network", () => {
  assert.equal(skyaiListing.kind, "SPOT_LISTING");
  assert.equal(skyaiListing.title, "Hotcoin Announcement on the Listing of SKYAI (SKYAI)");
  assert.equal(skyaiListing.url, SKYAI_LISTING_URL);
  assert.ok(skyaiListing.publishedAt);
  assert.equal(skyaiListing.publishedAt.toISOString().slice(0, 10), "2025-04-21");
  assert.ok(skyaiListing.contracts.includes(SKYAI_CONTRACT));
  assert.ok(skyaiListing.networks.includes("bsc"));
  assert.ok(skyaiListing.symbols.includes("SKYAI"));
  assert.match(skyaiListing.text, /April 21, 2025/);
  assert.match(skyaiListing.text, /BEP20/);
});

test("SKYAI regression: search response identifies the April 21, 2025 listing announcement", () => {
  assert.equal(skyaiSearch.ok, true);
  const listingHit = skyaiSearch.hits.find((h) => h.slug === "spot-skyai");
  const delistingHit = skyaiSearch.hits.find((h) => h.slug === "spot-delisting-20250917");
  assert.ok(listingHit);
  assert.equal(listingHit.kind, "SPOT_LISTING");
  assert.equal(listingHit.url, SKYAI_LISTING_URL);
  assert.equal(listingHit.publishedAt?.toISOString().slice(0, 10), "2025-04-21");
  assert.ok(delistingHit);
  assert.equal(delistingHit.kind, "SPOT_DELISTING");
  assert.equal(skyaiSearch.hits.some((h) => h.slug === "futures-20250514"), false);
});

test("SKYAI regression: exact contract is classified as previously listed and delisted, not a new prospect", async () => {
  const result = await verifyHotcoinProject(skyaiIdentity, skyaiContext());

  assert.equal(result.status, "PREVIOUSLY_LISTED_DELISTED");
  assert.equal(result.tradingStatus, "NOT_TRADING");
  assert.equal(result.announcementUrl, SKYAI_LISTING_URL);
  assert.equal(result.announcementDate?.toISOString().slice(0, 10), "2025-04-21");
  assert.equal(result.contractMatched, SKYAI_CONTRACT);
  assert.equal(result.networkMatched, "bsc");
  assert.equal(result.delistingUrl, SKYAI_DELISTING_URL);
  assert.equal(result.delistingDate?.toISOString().slice(0, 10), "2025-09-17");
  assert.match(result.evidence, /Official listing announcement/);
  assert.match(result.evidence, /Official delisting announcement/);
  assert.match(result.evidence, /0x92aa03137385f18539301349dcfc9ebc923ffb10/);

  const scored = scoreProject({
    project: makeProject({
      name: "SKYAI",
      ticker: "SKYAI",
      contractAddress: SKYAI_CONTRACT,
      chain: "bsc",
      chains: ["bsc"],
      hotcoinStatus: result.status,
      hotcoinTradingStatus: result.tradingStatus,
      hotcoinAnnouncementUrl: result.announcementUrl,
      hotcoinAnnouncementDate: result.announcementDate,
      hotcoinContractMatched: result.contractMatched,
      hotcoinNetworkMatched: result.networkMatched,
    }),
    contacts: strongContacts,
    listings,
    alerts,
    blacklisted: false,
  });

  assert.equal(scored.classification, "RELISTING_OPPORTUNITY");
  assert.equal(scored.qualified, false);
  assert.notEqual(scored.grade, "STRONG");
  assert.notEqual(scored.grade, "EXCELLENT");
  assert.ok(scored.total < 70);
  assert.ok(scored.mandatoryFailures.length > 0);
});

test("mandatory gate: a currently listed project cannot be qualified regardless of score", () => {
  const scored = scoreProject({
    project: makeProject({ hotcoinStatus: "CURRENTLY_LISTED", hotcoinTradingStatus: "ACTIVE" }),
    contacts: strongContacts,
    listings,
    alerts,
    blacklisted: false,
  });

  assert.equal(scored.classification, "DISQUALIFIED");
  assert.equal(scored.qualified, false);
  assert.equal(scored.exclusionReason, "Currently listed on Hotcoin");
  assert.ok(scored.total <= 39);
  assert.ok(scored.mandatoryFailures.includes("Currently listed on Hotcoin"));
});

test("mandatory gate: an unverified Hotcoin project cannot be a confirmed qualified prospect", () => {
  const scored = scoreProject({
    project: makeProject({ hotcoinStatus: "UNVERIFIED", hotcoinTradingStatus: "UNKNOWN" }),
    contacts: strongContacts,
    listings,
    alerts,
    blacklisted: false,
  });

  assert.equal(scored.classification, "WATCHLIST");
  assert.equal(scored.qualified, false);
  assert.ok(scored.total <= 54);
  assert.ok(scored.mandatoryFailures.some((f) => f.includes("could not be verified")));
});

test("verified never-listed project can still qualify as a fresh prospect", () => {
  const scored = scoreProject({
    project: makeProject({ hotcoinStatus: "NEVER_LISTED", hotcoinTradingStatus: "NOT_TRADING" }),
    contacts: strongContacts,
    listings,
    alerts,
    blacklisted: false,
  });

  assert.equal(scored.qualified, true);
  assert.ok(["HIGH_PRIORITY", "MEDIUM_PRIORITY"].includes(scored.classification));
});

test("current spot market with verified contract is classified as currently listed", async () => {
  const context: HotcoinVerificationContext = {
    markets: {
      ok: true,
      markets: activeMarkets,
      errors: [],
      fetchedAt: new Date(),
      sources: [HOTCOIN_SYMBOLS_URL],
    },
    search: async () => ({ ok: true, hits: [] }),
    fetchAnnouncement: async () => ({ ok: false, error: "not found" }),
  };
  const result = await verifyHotcoinProject(
    {
      name: "Pepe",
      ticker: "PEPE",
      contractAddress: "0x6982508145454ce325ddbe47a25d4ec3d2311933",
      chain: "ethereum",
      chains: ["ethereum"],
    },
    context,
  );

  assert.equal(result.status, "CURRENTLY_LISTED");
  assert.equal(result.tradingStatus, "ACTIVE");
  assert.equal(result.contractMatched, "0x6982508145454ce325ddbe47a25d4ec3d2311933");
  assert.equal(result.networkMatched, "ethereum");
  assert.equal(result.pair, "PEPE/USDT");
});

test("contract address discrimination prevents a ticker collision from being treated as listed", async () => {
  const result = await verifyHotcoinProject(
    {
      name: "Peanut the Squirrel",
      ticker: "PNUT",
      contractAddress: "0xa25b2ab5e74227445177479216626ccffc42019a",
      chain: "robinhood",
      chains: ["robinhood"],
    },
    {
      markets: {
        ok: true,
        markets: activeMarkets,
        errors: [],
        fetchedAt: new Date(),
        sources: [HOTCOIN_SYMBOLS_URL],
      },
      search: async () => ({
        ok: true,
        hits: [
          {
            slug: "hotcoin-announcement-on-peanut-the-squirrelpnut-trading-opening",
            url: "https://www.hotcoin.com/en_US/announcement/hotcoin-announcement-on-peanut-the-squirrelpnut-trading-opening/",
            title: "Hotcoin Announcement on Peanut the Squirrel (PNUT) Trading Opening",
            content: "PNUT/USDT",
            catalogTitles: ["New Spot Trading Pairs"],
            publishedAt: new Date("2024-11-07T01:55:34.000Z"),
            kind: "SPOT_LISTING",
          },
          {
            slug: "HotcoinWillDelistPNUTUSDTTradingPair",
            url: "https://www.hotcoin.com/en_US/announcement/HotcoinWillDelistPNUTUSDTTradingPair/",
            title: "Hotcoin Will Delist PNUT/USDT Trading Pair",
            content: "PNUT/USDT",
            catalogTitles: [],
            publishedAt: new Date("2026-12-16T07:19:07.000Z"),
            kind: "SPOT_DELISTING",
          },
        ],
      }),
      fetchAnnouncement: async (hit) => {
        const isListing = hit.slug.startsWith("hotcoin-announcement");
        return {
          ok: true,
          announcement: {
            slug: hit.slug,
            url: hit.url,
            title: hit.title,
            publishedAt: hit.publishedAt,
            kind: hit.kind,
            text: isListing
              ? "Hotcoin will open PNUT/USDT trading. Token Type: Solana Contract Address: 2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump"
              : "Hotcoin will delist the PNUT/USDT trading pair.",
            contracts: isListing ? ["2qEHjDLDLbuBgRYvsxhc5D6uDWAivNFZGan56P1tpump"] : [],
            networks: isListing ? ["solana"] : [],
            symbols: ["PNUT"],
            source: "test",
          } satisfies HotcoinAnnouncement,
        };
      },
    },
  );

  assert.equal(result.status, "NEVER_LISTED");
  assert.equal(result.contractMatched, null);
});

test("unreachable verification sources never produce a confirmed qualification status", () => {
  const result = evaluateHotcoinVerification({
    project: { ...skyaiIdentity, contractAddress: null, chain: null, chains: [] },
    markets: [],
    marketsOk: false,
    listingAnnouncements: [],
    delistingAnnouncements: [],
    announcementsOk: false,
    marketErrors: ["symbols unavailable"],
    announcementErrors: ["search unavailable"],
  });

  assert.equal(result.status, "UNVERIFIED");
  assert.equal(result.tradingStatus, "UNKNOWN");
  assert.match(result.evidence, /could not be verified/i);
});

test("legacy Hotcoin statuses normalize to the new status taxonomy", () => {
  assert.equal(normalizeHotcoinStatus("NOT_LISTED"), "NEVER_LISTED");
  assert.equal(normalizeHotcoinStatus("LISTED"), "CURRENTLY_LISTED");
  assert.equal(normalizeHotcoinStatus("UNKNOWN"), "UNVERIFIED");
  assert.equal(normalizeHotcoinStatus(null), "UNVERIFIED");
});

test("contract and network normalization handles chain aliases and case", () => {
  assert.equal(normalizeContractAddress("0x92AA03137385F18539301349DCFC9EBC923FFB10"), SKYAI_CONTRACT);
  assert.equal(canonicalNetwork("BNB Smart Chain (BEP20)"), "bsc");
  assert.equal(canonicalNetwork("Ethereum (ERC20)"), "ethereum");
  assert.equal(canonicalNetwork("Solana"), "solana");
});
