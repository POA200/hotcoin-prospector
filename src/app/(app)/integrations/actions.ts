"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/guard";
import {
  PROVIDERS,
  setProviderEnabled,
  setProviderKey,
  testProvider,
  type ProviderId,
} from "@/lib/integrations";
import type { SimpleActionState } from "../hunter/action-types";

function str(fd: FormData, key: string): string {
  return String(fd.get(key) ?? "").trim();
}

function validProvider(id: string): id is ProviderId {
  return PROVIDERS.some((p) => p.id === id);
}

function revalidateIntegrations() {
  revalidatePath("/integrations");
  revalidatePath("/settings");
  revalidatePath("/hunter/settings");
  revalidatePath("/hunter");
  revalidatePath("/");
}

export async function saveDataSourceKeyAction(
  _prev: SimpleActionState | undefined,
  formData: FormData,
): Promise<SimpleActionState> {
  try {
    await requireUser();
    const providerId = str(formData, "providerId");
    if (!validProvider(providerId)) return { error: "Unknown data source" };
    const apiKey = str(formData, "apiKey");
    await setProviderKey(providerId, apiKey || null);
    revalidateIntegrations();
    return {
      ok: true,
      message: apiKey ? "API key saved encrypted at rest." : "Stored API key removed.",
    };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function testDataSourceAction(
  _prev: SimpleActionState | undefined,
  formData: FormData,
): Promise<SimpleActionState> {
  try {
    await requireUser();
    const providerId = str(formData, "providerId");
    if (!validProvider(providerId)) return { error: "Unknown data source" };
    const result = await testProvider(providerId);
    revalidateIntegrations();
    return { ok: result.ok, message: result.message, error: result.ok ? undefined : result.message };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

export async function toggleDataSourceAction(formData: FormData): Promise<void> {
  await requireUser();
  const providerId = str(formData, "providerId");
  if (!validProvider(providerId)) return;
  const enabled = str(formData, "enabled") === "true";
  await setProviderEnabled(providerId, enabled);
  revalidateIntegrations();
}

export async function removeDataSourceKeyAction(formData: FormData): Promise<void> {
  await requireUser();
  const providerId = str(formData, "providerId");
  if (!validProvider(providerId)) return;
  await setProviderKey(providerId, null);
  revalidateIntegrations();
}
