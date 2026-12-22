"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { buttonClass } from "@/components/ui";
import { cn } from "@/lib/utils";

export function ScanButtons({ compact = false }: { compact?: boolean }) {
  const [busy, setBusy] = useState<"discover" | "refresh" | null>(null);
  const router = useRouter();

  async function run(kind: "discover" | "refresh") {
    if (busy) return;
    setBusy(kind);
    const toastId = toast.loading(
      kind === "discover"
        ? "Discovering projects from DexScreener, GeckoTerminal, CoinGecko and DefiLlama…"
        : "Refreshing market data, exchange listings and Hotcoin status…",
    );
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      });
      const data = (await res.json().catch(() => ({}))) as { summary?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? `Scan failed (HTTP ${res.status})`);
      const warnings = (data as { stats?: { errors?: string[] } }).stats?.errors?.length ?? 0;
      toast.success(data.summary ?? "Scan complete", {
        id: toastId,
        description: warnings ? `${warnings} integration note${warnings === 1 ? "" : "s"} — see scan details` : undefined,
        duration: 6000,
      });
      router.refresh();
    } catch (err) {
      toast.error((err as Error).message, { id: toastId, duration: 8000 });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => run("discover")}
        disabled={busy !== null}
        className={buttonClass({ variant: "primary", size: compact ? "sm" : "md" })}
      >
        {busy === "discover" ? (
          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Sparkles className="h-3.5 w-3.5" />
        )}
        {busy === "discover" ? "Discovering…" : "Discover New Projects"}
      </button>
      <button
        type="button"
        onClick={() => run("refresh")}
        disabled={busy !== null}
        className={buttonClass({ variant: "outline", size: compact ? "sm" : "md" })}
      >
        <RefreshCw className={cn("h-3.5 w-3.5", busy === "refresh" && "animate-spin")} />
        {busy === "refresh" ? "Refreshing…" : "Refresh Lead Data"}
      </button>
    </div>
  );
}
