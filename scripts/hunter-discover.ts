import { prisma } from "../src/lib/prisma";
import { runHunterDiscovery } from "../src/lib/hunter/discovery";

try {
  process.loadEnvFile();
} catch {
  // env vars may already be set
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const maxArg = args.find((a) => a.startsWith("--max-research="));
  const maxResearch = maxArg ? Number(maxArg.split("=")[1]) : undefined;
  const periodArg = args.find((a) => a.startsWith("--period="));
  const period = periodArg ? (periodArg.split("=")[1] as "24h" | "7d" | "30d" | "90d" | "all") : undefined;

  console.log("[hunter] running discovery…");
  const result = await runHunterDiscovery({
    trigger: "MANUAL",
    triggeredBy: "cli",
    filters: period ? { period } : undefined,
    maxResearch: Number.isFinite(maxResearch) ? maxResearch : undefined,
    forceResearch: force,
  });
  console.log(`[hunter] ${result.status} · run ${result.runId}`);
  console.log(result.summary);
  console.log(
    JSON.stringify(
      {
        candidates: result.candidateCount,
        unique: result.normalizedCount,
        eligible: result.evaluatedCount,
        researched: result.researchedCount,
        qualified: result.qualifiedCount,
        shown: result.shownCount,
        newProjects: result.newDiscovered,
        durationMs: result.durationMs,
        errors: result.errors.slice(0, 15),
      },
      null,
      2,
    ),
  );
  for (const outcome of result.researchOutcomes) {
    if (outcome.status === "FAILED") console.log(`  ✗ ${outcome.projectName}: ${outcome.reason ?? "failed"}`);
    else if (outcome.status !== "SKIPPED") {
      console.log(`  ✓ ${outcome.projectName}: ${outcome.score ?? 0}/100 (${outcome.classification ?? "?"}) · needs ${outcome.needsCount ?? 0} · AI ${outcome.aiUsed ? "yes" : "no"}`);
    }
  }
}

main()
  .catch((err) => {
    console.error("[hunter] discovery failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
