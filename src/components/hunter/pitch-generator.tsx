"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, MessageSquareText, Send, Sparkles, Wand2 } from "lucide-react";
import { Badge, Card, CardHeader, buttonClass, labelClass, selectClass, textareaClass } from "@/components/ui";
import { SubmitButton } from "@/components/forms/submit-button";
import { CopyButton } from "@/components/copy-button";
import { HUNTER_CHANNEL_LABELS, PITCH_TONE_LABELS } from "@/lib/hunter/constants";
import { generateHunterPitchAction, markHunterOutreachSentAction } from "@/app/(app)/hunter/actions";
import type { PitchActionState } from "@/app/(app)/hunter/action-types";

export interface PitchContactOption {
  id: string;
  name: string;
  position: string | null;
  roleCategory: string | null;
  xUsername: string | null;
  isDecisionMaker: boolean;
}

export function PitchGenerator({
  projectId,
  contacts,
  serviceOptions,
  defaultService,
  defaultContactId,
  aiConfigured,
}: {
  projectId: string;
  contacts: PitchContactOption[];
  serviceOptions: { key: string; label: string; hasNeed: boolean }[];
  defaultService: string | null;
  defaultContactId: string | null;
  aiConfigured: boolean;
}) {
  const [state, formAction, pending] = useActionState<PitchActionState | undefined, FormData>(
    generateHunterPitchAction,
    undefined,
  );
  const [pitchType, setPitchType] = useState<"COLD" | "WARM">("COLD");
  const [channel, setChannel] = useState("X_DM");
  const [service, setService] = useState(defaultService && serviceOptions.some((s) => s.key === defaultService) ? defaultService : serviceOptions[0]?.key ?? "");

  return (
    <Card id="pitch">
      <CardHeader
        title={
          <span className="inline-flex items-center gap-1.5">
            <Wand2 className="h-3.5 w-3.5 text-purple-300" />
            AI pitch generator
          </span>
        }
        description="Generate a cold or warm outreach pitch for one selected service. Messages are saved as drafts — nothing is ever sent automatically."
      />
      {!aiConfigured ? (
        <div className="border-b border-border/60 px-4 py-2.5 text-[11px] text-warning">
          OpenRouter API key is not configured. Add it under Settings → Integrations to enable AI pitch generation.
        </div>
      ) : null}
      <form action={formAction} className="space-y-3 p-4">
        <input type="hidden" name="projectId" value={projectId} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className={labelClass}>Service to pitch</label>
            <select name="serviceCategory" value={service} onChange={(e) => setService(e.target.value)} className={`${selectClass} mt-1 text-xs`}>
              {serviceOptions.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                  {s.hasNeed ? " — evidenced need" : " — no specific evidence"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Pitch type</label>
            <select
              name="pitchType"
              value={pitchType}
              onChange={(e) => setPitchType(e.target.value === "WARM" ? "WARM" : "COLD")}
              className={`${selectClass} mt-1 text-xs`}
            >
              <option value="COLD">Cold — never spoken before</option>
              <option value="WARM">Warm — existing relationship</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>Channel</label>
            <select name="channel" value={channel} onChange={(e) => setChannel(e.target.value)} className={`${selectClass} mt-1 text-xs`}>
              <option value="X_DM">X DM (≤480 chars)</option>
              <option value="TELEGRAM">Telegram</option>
              <option value="EMAIL">Email</option>
              <option value="LINKEDIN">LinkedIn</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>Tone</label>
            <select name="tone" defaultValue="PROFESSIONAL" className={`${selectClass} mt-1 text-xs`}>
              {Object.entries(PITCH_TONE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Recipient (optional)</label>
            <select name="contactId" defaultValue={defaultContactId ?? ""} className={`${selectClass} mt-1 text-xs`}>
              <option value="">Project team (no specific person)</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.position ? ` — ${c.position}` : ""}
                  {c.isDecisionMaker ? " (decision-maker)" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="text-[11px] text-muted-foreground sm:col-span-2 lg:col-span-1 lg:pt-6">
            {pitchType === "COLD"
              ? "Cold pitches stay short, specific and never claim prior familiarity."
              : "Warm pitches only use the relationship context and conversation history you provide."}
          </div>
        </div>

        {pitchType === "WARM" ? (
          <div>
            <label className={labelClass}>Known relationship context (optional)</label>
            <textarea
              name="relationshipContext"
              rows={2}
              placeholder="e.g. Met at ETHDenver, spoke briefly about their new dashboard; previously discussed design support."
              className={`${textareaClass} mt-1 text-xs`}
            />
            <p className="mt-1 text-[10px] text-muted-foreground">
              Only enter context that is true. Existing Hunter outreach history for the selected contact is included
              automatically; Hotcoin conversations are never mixed in.
            </p>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={pending || !aiConfigured || !service}
            className={buttonClass({ variant: "primary", size: "sm" })}
          >
            {pending ? <Sparkles className="h-3.5 w-3.5 animate-pulse" /> : <Wand2 className="h-3.5 w-3.5" />}
            {pending ? "Generating pitch…" : "Generate pitch"}
          </button>
          <span className="text-[11px] text-muted-foreground">Grounds the pitch in the selected service&apos;s evidence only.</span>
        </div>
      </form>

      {state?.error ? (
        <div className="border-t border-border/60 px-4 py-3 text-xs text-danger">{state.error}</div>
      ) : null}

      {state?.pitch ? (
        <div className="space-y-3 border-t border-border/60 bg-background/30 p-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="purple">{state.pitch.pitchType}</Badge>
            <Badge tone="info">{HUNTER_CHANNEL_LABELS[state.pitch.channel] ?? state.pitch.channel}</Badge>
            <Badge tone="muted">{PITCH_TONE_LABELS[state.pitch.tone] ?? state.pitch.tone}</Badge>
            <Badge tone="muted">{state.pitch.pitchType}</Badge>
            <span className="inline-flex items-center gap-1 text-[11px] text-success">
              <CheckCircle2 className="h-3 w-3" />
              Saved as draft — not sent
            </span>
            {state.pitch.trimmed ? <Badge tone="warning">Trimmed to channel limit</Badge> : null}
          </div>
          {state.pitch.subject ? (
            <div className="rounded-md border border-border/70 bg-card p-3">
              <div className="mb-1 text-[10px] uppercase tracking-wide text-muted-foreground">Subject</div>
              <div className="text-xs font-medium">{state.pitch.subject}</div>
            </div>
          ) : null}
          <div className="rounded-md border border-border/70 bg-card p-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                <MessageSquareText className="h-3 w-3" />
                Message · {state.pitch.message.length} chars
              </span>
              <div className="flex gap-1.5">
                <CopyButton text={state.pitch.message} label="Copy message" />
                {state.pitch.subject ? (
                  <CopyButton
                    text={`Subject: ${state.pitch.subject}\n\n${state.pitch.message}`}
                    label="Copy email"
                  />
                ) : null}
              </div>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">{state.pitch.message}</pre>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <form action={markHunterOutreachSentAction}>
              <input type="hidden" name="outreachId" value={state.pitch.outreachId} />
              <input type="hidden" name="projectId" value={projectId} />
              <SubmitButton variant="outline" pendingLabel="Updating…">
                <Send className="h-3.5 w-3.5" />
                I sent this — mark as sent
              </SubmitButton>
            </form>
            <span className="text-[11px] text-muted-foreground">
              Copy the draft and send it from your own account. Only mark as sent after you actually send it.
            </span>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
