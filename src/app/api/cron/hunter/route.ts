import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { enqueueJob, maybeEnqueueScheduledJobs, runDueJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

function isAuthorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const actualBuf = Buffer.from(header);
  const expectedBuf = Buffer.from(`Bearer ${secret}`);
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET is not configured on the server." }, { status: 503 });
  }
  if (!isAuthorized(req, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = new URL(req.url);
  const kind = url.searchParams.get("kind");
  try {
    const forced: string[] = [];
    if (kind === "discover" || kind === "monitor") {
      const job = await enqueueJob(kind === "discover" ? "HUNTER_DISCOVERY" : "HUNTER_MONITOR", { app: "HUNTER" });
      forced.push(job.kind);
    }
    const scheduled = await maybeEnqueueScheduledJobs();
    const run = await runDueJobs(4);
    return NextResponse.json({ ok: true, forced, scheduled: scheduled.enqueued, run });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
