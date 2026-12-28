"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/guard";
import { prisma } from "@/lib/prisma";

export async function markGlobalNotificationReadAction(formData: FormData): Promise<void> {
  await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await prisma.notification.updateMany({ where: { id }, data: { isRead: true } });
  revalidatePath("/notifications");
  revalidatePath("/alerts");
  revalidatePath("/");
  revalidatePath("/hunter");
}

export async function markAllGlobalNotificationsReadAction(formData: FormData): Promise<void> {
  await requireUser();
  const app = String(formData.get("app") ?? "");
  await prisma.notification.updateMany({
    where: { isRead: false, ...(app ? { app } : {}) },
    data: { isRead: true },
  });
  revalidatePath("/notifications");
  revalidatePath("/alerts");
  revalidatePath("/");
  revalidatePath("/hunter");
}
