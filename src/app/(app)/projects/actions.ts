"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/guard";
import { prisma } from "@/lib/prisma";

export async function saveFilterAction(formData: FormData) {
  await requireUser();
  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  const query = String(formData.get("query") ?? "").trim().slice(0, 2000);
  if (!name) return;
  await prisma.savedFilter.upsert({
    where: { name },
    create: { name, app: "HOTCOIN", filters: { query } },
    update: { filters: { query }, app: "HOTCOIN" },
  });
  revalidatePath("/hotcoin/projects");
  revalidatePath("/projects");
}

export async function deleteFilterAction(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await prisma.savedFilter.deleteMany({ where: { id } });
  revalidatePath("/hotcoin/projects");
  revalidatePath("/projects");
}
