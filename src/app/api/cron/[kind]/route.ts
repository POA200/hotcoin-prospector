import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runScan, type ScanKind } from "@/lib/discovery";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 180;

function isAuthorized(req: NextRequest, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const actualBuf = Buffer.from(header);
  const expectedBuf = Buffer.from(expected);
  return actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf);
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ kind: string }> },
) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured on the server." },
      { status: 503 },
    );
  }
  if (!isAuthorized(req, secret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { kind } = await context.params;
  if (kind !== "discover" && kind !== "refresh") {
    return NextResponse.json(
      { error: "Unsupported scan kind. Use /api/cron/discover or /api/cron/refresh." },
      { status: 404 },
    );
  }

  try {
    const result = await runScan({
      kind: kind as ScanKind,
      trigger: "CRON",
      triggeredBy: "vercel-cron",
    });
    return NextResponse.json(result, {
      status: result.status === "FAILED" ? 500 : 200,
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
