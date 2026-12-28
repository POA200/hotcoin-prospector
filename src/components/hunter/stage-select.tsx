"use client";

import { useRef, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { selectClass } from "@/components/ui";
import { HUNTER_PIPELINE_LABELS, HUNTER_PIPELINE_STAGES } from "@/lib/hunter/constants";
import { saveHunterDealAction } from "@/app/(app)/hunter/actions";

export function HunterStageSelect({
  projectId,
  stage,
  compact,
}: {
  projectId: string;
  stage: string;
  compact?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      ref={formRef}
      action={saveHunterDealAction}
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => {
          void saveHunterDealAction(formData);
        });
      }}
      className="flex items-center gap-1.5"
    >
      <input type="hidden" name="projectId" value={projectId} />
      <select
        name="stage"
        defaultValue={stage}
        onChange={() => formRef.current?.requestSubmit()}
        disabled={pending}
        className={`${selectClass} ${compact ? "h-7 text-[11px]" : "h-8 text-xs"} pr-7`}
        aria-label="Pipeline stage"
      >
        {HUNTER_PIPELINE_STAGES.map((s) => (
          <option key={s} value={s}>
            {HUNTER_PIPELINE_LABELS[s]}
          </option>
        ))}
      </select>
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> : null}
    </form>
  );
}
