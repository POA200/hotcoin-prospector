import { prisma } from "../src/lib/prisma";
import { maybeEnqueueScheduledJobs, runDueJobs } from "../src/lib/jobs";

try {
  process.loadEnvFile();
} catch {
  // env vars may already be set
}

async function main() {
  const args = process.argv.slice(2);
  const loop = args.includes("--loop");
  const runOnce = async () => {
    const enqueued = await maybeEnqueueScheduledJobs();
    const summary = await runDueJobs(5);
    console.log(
      `[jobs] enqueued: ${enqueued.enqueued.length ? enqueued.enqueued.join(", ") : "none"} · processed: ${summary.processed} · completed: ${summary.completed} · failed: ${summary.failed}`,
    );
    for (const job of summary.jobs) {
      console.log(`  ${job.status === "COMPLETED" ? "✓" : "✗"} ${job.kind} ${job.id}${job.error ? ` — ${job.error}` : ""}`);
    }
  };
  await runOnce();
  if (loop) {
    console.log("[jobs] loop mode: checking every 60s (Ctrl+C to stop)");
    setInterval(() => {
      runOnce().catch((err) => console.error("[jobs] tick failed:", err));
    }, 60_000);
  }
}

main()
  .catch((err) => {
    console.error("[jobs] failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (!process.argv.includes("--loop")) await prisma.$disconnect();
  });
