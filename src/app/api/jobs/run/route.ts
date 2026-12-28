import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { maybeEnqueueScheduledJobs, runDueJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

async function authorize(req: NextRequest): Promise<{ ok: boolean; trigger: "MANUAL" | "CRON" }> {
  const session = await auth();
  if (session?.user) return { ok: true, trigger: "MANUAL" };
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization");
  if (secret && header === `Bearer ${secret}`) return { ok: true, trigger: "CRON" };
  return { ok: false, trigger: "MANUAL" };
}

export async function POST(req: NextRequest) {
  const authz = await authorize(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    let body: { enqueueScheduled?: boolean; limit?: number } = {};
    try {
      body = (await req.json()) as typeof body;
    } catch {
      // empty body
    }
    const scheduled = body.enqueueScheduled === false ? { enqueued: [] } : await maybeEnqueueScheduledJobs();
    const run = await runDueJobs(typeof body.limit === "number" ? Math.max(1, Math.min(10, body.limit)) : 5);
    return NextResponse.json({ ok: true, enqueued: scheduled.enqueued, run });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const authz = await authorize(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const jobs = await prisma.backgroundJob.findMany({ orderBy: { createdAt: "desc" }, take: 25 });
  return NextResponse.json({ jobs });
}
