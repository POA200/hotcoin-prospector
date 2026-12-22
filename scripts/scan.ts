import { prisma } from "../src/lib/prisma";
import { runScan, type ScanKind } from "../src/lib/discovery";

try {
  process.loadEnvFile();
} catch {
  // environment variables may already be set
}

async function main() {
  const arg = (process.argv[2] ?? "discover").toLowerCase();
  if (arg !== "discover" && arg !== "refresh") {
    console.error('Usage: tsx scripts/scan.ts <discover|refresh>');
    process.exitCode = 1;
    return;
  }
  const kind = arg as ScanKind;
  console.log(`[scan] starting ${kind} scan…`);
  const result = await runScan({ kind, trigger: "CLI", triggeredBy: "cli" });
  console.log(`[scan] ${result.status}: ${result.summary}`);
  console.log(
    `[scan] discovered=${result.stats.discovered} updated=${result.stats.updated} evaluated=${result.stats.evaluated} skipped=${result.stats.skipped} alerts=${result.stats.alertsCreated} notifications=${result.stats.notificationsCreated} duration=${result.stats.durationMs}ms`,
  );
  if (Object.keys(result.stats.integrations).length > 0) {
    console.log(`[scan] integrations: ${JSON.stringify(result.stats.integrations)}`);
  }
  if (result.stats.errors.length > 0) {
    console.log(`[scan] ${result.stats.errors.length} integration note(s):`);
    for (const err of result.stats.errors) console.log(`  - ${err}`);
  }
  if (result.status === "FAILED") process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error("[scan] fatal error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
