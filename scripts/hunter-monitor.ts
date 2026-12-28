import { prisma } from "../src/lib/prisma";
import { runHunterMonitoring } from "../src/lib/hunter/monitoring";

try {
  process.loadEnvFile();
} catch {
  // env vars may already be set
}

async function main() {
  const args = process.argv.slice(2);
  const limitArg = args.find((a) => a.startsWith("--limit="));
  const limit = limitArg ? Number(limitArg.split("=")[1]) : undefined;
  console.log("[hunter] running monitoring…");
  const result = await runHunterMonitoring({ trigger: "MANUAL", triggeredBy: "cli", limit });
  console.log(`[hunter] ${result.status} · run ${result.runId}`);
  console.log(result.summary);
  if (result.errors.length) console.log("Notes:", result.errors.slice(0, 15));
}

main()
  .catch((err) => {
    console.error("[hunter] monitoring failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
