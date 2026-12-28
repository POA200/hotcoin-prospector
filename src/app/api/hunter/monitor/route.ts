import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/auth";
import { runHunterMonitoring } from "@/lib/hunter/monitoring";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

async function authorize(req: NextRequest): Promise<{ ok: boolean; trigger: "MANUAL" | "CRON"; triggeredBy: string }> {
  const session = await auth();
  if (session?.user) return { ok: true, trigger: "MANUAL", triggeredBy: session.user.email ?? "api" };
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") === `Bearer ${secret}`) {
    return { ok: true, trigger: "CRON", triggeredBy: "cron" };
  }
  return { ok: false, trigger: "MANUAL", triggeredBy: "" };
}

export async function POST(req: NextRequest) {
  const authz = await authorize(req);
  if (!authz.ok) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let body: { limit?: number } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // defaults
  }
  try {
    const result = await runHunterMonitoring({
      trigger: authz.trigger,
      triggeredBy: authz.triggeredBy,
      limit: body.limit,
    });
    return NextResponse.json(result, { status: result.status === "FAILED" ? 500 : 200 });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
