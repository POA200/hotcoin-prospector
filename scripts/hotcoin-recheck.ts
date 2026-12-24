import { prisma } from "../src/lib/prisma";
import { recheckHotcoinVerifications } from "../src/lib/hotcoin-sync";

try {
  process.loadEnvFile();
} catch {
  // environment variables may already be set
}

async function main() {
  const args = process.argv.slice(2);
  const projectIds = args.filter((arg) => !arg.startsWith("--"));
  const recalculate = !args.includes("--no-recalculate");
  console.log(`[hotcoin] rechecking ${projectIds.length ? projectIds.length : "all"} project(s)…`);
  const summary = await recheckHotcoinVerifications({
    projectIds: projectIds.length ? projectIds : undefined,
    recalculate,
  });
  console.log(
    `[hotcoin] checked=${summary.checked} updated=${summary.updated} recalculated=${summary.recalculated}`,
  );
  console.log(`[hotcoin] statuses: ${JSON.stringify(summary.statusCounts)}`);
  for (const result of summary.results) {
    console.log(`  ${result.status.padEnd(28)} ${result.name}`);
  }
  if (summary.errors.length > 0) {
    console.log(`[hotcoin] ${summary.errors.length} error(s):`);
    for (const err of summary.errors) console.log(`  - ${err}`);
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error("[hotcoin] fatal error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
