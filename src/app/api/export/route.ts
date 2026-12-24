import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { buildProjectOrderBy, buildProjectWhere, parseProjectFilters } from "@/lib/project-filters";

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const filters = parseProjectFilters(url.searchParams);
  const projects = await prisma.project.findMany({
    where: buildProjectWhere(filters),
    orderBy: buildProjectOrderBy(filters),
    take: 5000,
    include: {
      contacts: { orderBy: [{ isDecisionMaker: "desc" }, { name: "asc" }] },
    },
  });

  const headers = [
    "Name",
    "Ticker",
    "Chain",
    "Chains",
    "Category",
    "Contract Address",
    "Website",
    "X Account",
    "Telegram",
    "Discord",
    "GitHub",
    "Lead Score",
    "Prospect Grade",
    "Classification",
    "Qualified",
    "Pipeline Status",
    "Hotcoin Status",
    "Hotcoin Trading Status",
    "Hotcoin Announcement URL",
    "Hotcoin Announcement Date",
    "Hotcoin Delisting URL",
    "Hotcoin Delisting Date",
    "Hotcoin Contract Matched",
    "Hotcoin Network Matched",
    "Hotcoin Verified At",
    "CEX Count",
    "DEX Count",
    "Market Cap USD",
    "FDV USD",
    "Volume 24h USD",
    "Liquidity USD",
    "Price USD",
    "TVL USD",
    "Launch Date",
    "TGE Status",
    "Token Status",
    "Activity Status",
    "Contact Accessibility",
    "Best Contact Channel",
    "Best Contact URL",
    "Decision-Maker",
    "Decision-Maker Position",
    "Decision-Maker X",
    "DM Status",
    "Contact Person (manual)",
    "Risk Flags",
    "Classification Reason",
    "Exclusion Reason",
    "Tags",
    "Notes",
    "AI Analysis At",
    "Last Verified At",
    "Discovered At",
  ];

  const rows = projects.map((p) => {
    const dm = p.contacts.find((c) => c.isDecisionMaker) ?? p.contacts[0];
    return [
      p.name,
      p.ticker,
      p.chain,
      p.chains.join("; "),
      p.category,
      p.contractAddress,
      p.website,
      p.xAccount ? `@${p.xAccount}` : "",
      p.telegram,
      p.discord,
      p.githubUrl,
      p.leadScore,
      p.prospectGrade,
      p.classification,
      p.qualified ? "yes" : "no",
      p.pipelineStatus,
      p.hotcoinStatus,
      p.hotcoinTradingStatus,
      p.hotcoinAnnouncementUrl,
      p.hotcoinAnnouncementDate?.toISOString() ?? "",
      p.hotcoinDelistingUrl,
      p.hotcoinDelistingDate?.toISOString() ?? "",
      p.hotcoinContractMatched,
      p.hotcoinNetworkMatched,
      p.hotcoinVerifiedAt?.toISOString() ?? "",
      p.cexCount,
      p.dexCount,
      p.marketCap,
      p.fdv,
      p.volume24h,
      p.liquidity,
      p.price,
      p.tvl,
      p.launchDate?.toISOString() ?? "",
      p.tgeStatus,
      p.tokenStatus,
      p.activityStatus,
      p.contactAccessibility,
      p.bestContactChannel,
      p.bestContactUrl,
      dm?.name ?? p.contactPerson,
      dm?.position,
      dm?.xUsername ? `@${dm.xUsername}` : "",
      dm?.dmStatus,
      p.contactPerson,
      p.riskFlags.join("; "),
      p.classificationReason,
      p.exclusionReason,
      p.tags.join("; "),
      p.notes,
      p.aiAnalysisAt?.toISOString() ?? "",
      p.lastVerifiedAt?.toISOString() ?? "",
      p.discoveredAt.toISOString(),
    ]
      .map(csvEscape)
      .join(",");
  });

  const csv = `\uFEFF${headers.join(",")}\n${rows.join("\n")}\n`;
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="hotcoin-prospects-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
