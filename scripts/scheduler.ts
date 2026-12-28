import { prisma } from "../src/lib/prisma";
import { getSettings } from "../src/lib/settings";

try {
  process.loadEnvFile();
} catch {
  // environment variables may already be set
}

let stopping = false;
let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    const settings = await getSettings();
    const { maybeEnqueueScheduledJobs, runDueJobs } = await import("../src/lib/jobs");
    const enqueued = await maybeEnqueueScheduledJobs();
    if (enqueued.enqueued.length > 0) {
      console.log(`[scheduler] enqueued: ${enqueued.enqueued.join(", ")}`);
    }
    const summary = await runDueJobs(5);
    if (summary.processed > 0) {
      console.log(`[scheduler] jobs processed ${summary.processed}, completed ${summary.completed}, failed ${summary.failed}`);
      for (const job of summary.jobs) {
        console.log(`[scheduler] ${job.status === "COMPLETED" ? "✓" : "✗"} ${job.kind}${job.error ? ` — ${job.error}` : ""}`);
      }
    } else {
      console.log(`[scheduler] nothing due (Hotcoin frequency ${settings.scan.frequencyHours}h)`);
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
    await tick();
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
