"use client";

import { useActionState, useEffect, useState } from "react";
import { Check, Copy, Loader2, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { buttonClass, inputClass, selectClass } from "@/components/ui";
import { generateDraftAction, runAiAnalysisAction } from "@/app/(app)/projects/[id]/actions";
import type { ActionState } from "@/app/(app)/projects/[id]/action-types";

export function CopyButton({
  text,
  label = "Copy",
  className,
}: {
  text: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }
  return (
    <button type="button" onClick={copy} className={buttonClass({ variant: "outline", size: "sm", className })}>
      {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function AiAnalyzeButton({
  projectId,
  configured,
  hasAnalysis,
}: {
  projectId: string;
  configured: boolean;
  hasAnalysis: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState | undefined, FormData>(
    runAiAnalysisAction,
    undefined,
  );
  useEffect(() => {
    if (state?.ok) toast.success("AI research report updated");
    if (state?.error) toast.error(state.error);
  }, [state]);

  return (
    <div className="space-y-2">
      <form action={formAction}>
        <input type="hidden" name="projectId" value={projectId} />
        <button type="submit" disabled={pending} className={buttonClass({ size: "sm" })}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {pending ? "Analysing project…" : hasAnalysis ? "Re-run AI Research" : "Run AI Research"}
        </button>
      </form>
      {!configured ? (
        <p className="text-[11px] text-muted-foreground">
          OpenRouter API key is not configured. Add it in Settings → Integrations to enable AI research.
        </p>
      ) : null}
      {state?.error ? (
        <p className="rounded-md border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">
          {state.error}
        </p>
      ) : null}
    </div>
  );
}

export function GenerateDraftForm({
  projectId,
  contacts,
  configured,
}: {
  projectId: string;
  contacts: { id: string; name: string; position: string | null; xUsername: string | null; email: string | null }[];
  configured: boolean;
}) {
  const [state, formAction, pending] = useActionState<ActionState | undefined, FormData>(
    generateDraftAction,
    undefined,
  );
  useEffect(() => {
    if (state?.ok) toast.success("Draft generated and saved below");
    if (state?.error) toast.error(state.error);
  }, [state]);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="projectId" value={projectId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">Channel</label>
          <select name="channel" defaultValue="X_DM" className={selectClass}>
            <option value="X_DM">X DM</option>
            <option value="EMAIL">Email</option>
            <option value="TELEGRAM">Telegram</option>
            <option value="LINKEDIN">LinkedIn</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] uppercase tracking-wide text-muted-foreground">Contact</label>
          <select name="contactId" defaultValue="" className={selectClass}>
            <option value="">Project official account / no specific person</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.position ? ` — ${c.position}` : ""}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className={buttonClass({ size: "sm" })}>
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
          {pending ? "Generating draft…" : "Generate AI DM Draft"}
        </button>
        <span className="text-[11px] text-muted-foreground">
          Drafts are saved for your review — nothing is ever sent automatically.
        </span>
      </div>
      {!configured ? (
        <p className="text-[11px] text-muted-foreground">
          OpenRouter API key not configured — add it in Settings, or write a manual outreach note below.
        </p>
      ) : null}
      {state?.error ? (
        <p className="rounded-md border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

export function CopyTextArea({ message }: { message: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative">
      <textarea readOnly value={message} rows={Math.min(8, Math.max(3, message.split("\n").length + 1))} className={`${inputClass} h-auto py-2 pr-10 font-mono text-[11px] leading-relaxed`} />
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(message);
          setCopied(true);
          toast.success("Message copied");
          setTimeout(() => setCopied(false), 1600);
        }}
        className="absolute right-2 top-2 rounded-md border border-border bg-card p-1.5 text-muted-foreground hover:text-foreground"
        aria-label="Copy message"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
