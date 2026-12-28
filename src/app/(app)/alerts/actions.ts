"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/guard";
import { prisma } from "@/lib/prisma";

export async function markNotificationReadAction(formData: FormData) {
  await requireUser();
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  await prisma.notification.updateMany({ where: { id }, data: { isRead: true } });
  revalidatePath("/alerts");
  revalidatePath("/");
}

export async function markAllNotificationsReadAction() {
  await requireUser();
  await prisma.notification.updateMany({
    where: { isRead: false, OR: [{ app: "HOTCOIN" }, { app: null }] },
    data: { isRead: true },
  });
  revalidatePath("/alerts");
  revalidatePath("/");
}
