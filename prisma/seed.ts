import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_SETTINGS } from "../src/lib/settings";
import { DEFAULT_HUNTER_SETTINGS, DEFAULT_PLATFORM_SETTINGS } from "../src/lib/hunter/settings";

try {
  process.loadEnvFile();
} catch {
  // .env is optional when variables are provided by the environment
}

const prisma = new PrismaClient();

async function main() {
  const email = (process.env.ADMIN_EMAIL ?? "admin@hotcoin.local").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "change-me-now";
  const passwordHash = await bcrypt.hash(password, 10);

  const admin = await prisma.user.upsert({
    where: { email },
    create: { email, name: "Admin", passwordHash, role: "ADMIN" },
    update: { passwordHash },
  });

  const existingSettings = await prisma.appSetting.findUnique({ where: { key: "app" } });
  if (!existingSettings) {
    await prisma.appSetting.create({
      data: { key: "app", value: DEFAULT_SETTINGS as unknown as object },
    });
  }

  const [hunterSetting, platformSetting] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: "hunter" } }),
    prisma.appSetting.findUnique({ where: { key: "platform" } }),
  ]);
  if (!hunterSetting) {
    await prisma.appSetting.create({
      data: { key: "hunter", value: DEFAULT_HUNTER_SETTINGS as unknown as object },
    });
  }
  if (!platformSetting) {
    await prisma.appSetting.create({
      data: { key: "platform", value: DEFAULT_PLATFORM_SETTINGS as unknown as object },
    });
  }

  const blacklist = [
    { name: "Pocket Network", ticker: "POKT", reason: "Permanently excluded by user instruction." },
    { name: "Nosana", ticker: "NOS", reason: "Permanently excluded by user instruction." },
  ];
  for (const entry of blacklist) {
    const existing = await prisma.blacklistEntry.findFirst({ where: { name: entry.name } });
    if (!existing) {
      await prisma.blacklistEntry.create({
        data: { ...entry, source: "SEED" },
      });
    }
  }

  console.log(`Seed complete. Admin user: ${admin.email}`);
  console.log(
    existingSettings
      ? "App settings already present; left unchanged."
      : "Default scoring, scan settings and exclusions created.",
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
