import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { runScan, type ScanKind } from "@/lib/discovery";

export const maxDuration = 180;

async function authorize(req: NextRequest): Promise<{ ok: boolean; email?: string; trigger: "MANUAL" | "CRON" }> {
  const session = await auth();
  if (session?.user) {
    return { ok: true, email: session.user.email ?? undefined, trigger: "MANUAL" };
  }
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization");
  if (secret && header === `Bearer ${secret}`) {
    return { ok: true, trigger: "CRON" };
  }
  return { ok: false, trigger: "MANUAL" };
}

export async function POST(req: NextRequest) {
  const authz = await authorize(req);
  if (!authz.ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: { kind?: string } = {};
  try {
    body = (await req.json()) as { kind?: string };
  } catch {
    // default to discover
  }
  const kind: ScanKind = body.kind === "refresh" ? "refresh" : "discover";
  try {
    const result = await runScan({
      kind,
      trigger: authz.trigger,
      triggeredBy: authz.email ?? "cron",
    });
    return NextResponse.json(result, { status: result.status === "FAILED" ? 500 : 200 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const authz = await authorize(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const runs = await prisma.scanRun.findMany({ orderBy: { startedAt: "desc" }, take: 10 });
  const lastSuccess = await prisma.scanRun.findFirst({
    where: { status: "COMPLETED" },
    orderBy: { finishedAt: "desc" },
  });
  return NextResponse.json({ runs, lastSuccess });
}
