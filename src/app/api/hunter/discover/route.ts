import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { runHunterDiscovery, type HunterDiscoveryFilters } from "@/lib/hunter/discovery";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

async function authorize(req: NextRequest): Promise<{ ok: boolean; triggeredBy: string; trigger: "MANUAL" | "CRON" }> {
  const session = await auth();
  if (session?.user) return { ok: true, triggeredBy: session.user.email ?? "api", trigger: "MANUAL" };
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") === `Bearer ${secret}`) {
    return { ok: true, triggeredBy: "cron", trigger: "CRON" };
  }
  return { ok: false, triggeredBy: "", trigger: "MANUAL" };
}

export async function POST(req: NextRequest) {
  const authz = await authorize(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: {
    filters?: HunterDiscoveryFilters;
    maxResearch?: number;
    forceResearch?: boolean;
  } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // defaults
  }
  try {
    const result = await runHunterDiscovery({
      trigger: authz.trigger === "CRON" ? "CRON" : "API",
      triggeredBy: authz.triggeredBy,
      filters: body.filters,
      maxResearch: body.maxResearch,
      forceResearch: body.forceResearch === true,
    });
    return NextResponse.json(result, { status: result.status === "FAILED" ? 500 : 200 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const authz = await authorize(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const runs = await prisma.hunterDiscoveryRun.findMany({
    orderBy: { startedAt: "desc" },
    take: 10,
    select: { id: true, kind: true, status: true, summary: true, startedAt: true, finishedAt: true, shownCount: true, qualifiedCount: true },
  });
  return NextResponse.json({ runs });
}
