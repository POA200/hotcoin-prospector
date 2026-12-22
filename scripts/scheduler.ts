import { prisma } from "../src/lib/prisma";
import { runScan } from "../src/lib/discovery";
import { getSettings } from "../src/lib/settings";

try {
  process.loadEnvFile();
} catch {
  // environment variables may already be set
}

let stopping = false;
let running = false;

async function tick(once = false) {
  if (running) return;
  running = true;
  try {
    const settings = await getSettings();
    const last = await prisma.scanRun.findFirst({
      where: { status: "COMPLETED", kind: "DISCOVER" },
      orderBy: { finishedAt: "desc" },
      select: { finishedAt: true },
    });
    const intervalMs = Math.max(1, settings.scan.frequencyHours) * 60 * 60_000;
    const due = !last?.finishedAt || Date.now() - last.finishedAt.getTime() >= intervalMs;
    if (due || once) {
      console.log(`[scheduler] running discovery (frequency ${settings.scan.frequencyHours}h)…`);
      const discover = await runScan({ kind: "discover", trigger: "SCHEDULED", triggeredBy: "scheduler" });
      console.log(`[scheduler] discover ${discover.status}: ${discover.summary}`);
      const refresh = await runScan({ kind: "refresh", trigger: "SCHEDULED", triggeredBy: "scheduler" });
      console.log(`[scheduler] refresh ${refresh.status}: ${refresh.summary}`);
    }
  } catch (err) {
    console.error("[scheduler] tick failed:", err);
  } finally {
    running = false;
  }
}

async function main() {
  const once = process.argv.includes("--once");
  console.log(`[scheduler] started${once ? " (once)" : ""}`);
  if (once) {
    await tick(true);
    return;
  }
  await tick();
  const timer = setInterval(() => {
    if (stopping) return;
    void tick();
  }, 60_000);
  const shutdown = () => {
    stopping = true;
    clearInterval(timer);
    console.log("[scheduler] shutting down");
    void prisma.$disconnect().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main()
  .catch((err) => {
    console.error("[scheduler] fatal error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (process.argv.includes("--once")) await prisma.$disconnect();
  });
