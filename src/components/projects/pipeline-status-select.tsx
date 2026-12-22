"use client";

import { updateStatusQuickAction } from "@/app/(app)/projects/[id]/actions";
import { PIPELINE_LABELS, PIPELINE_STATUSES } from "@/lib/utils";

export function PipelineStatusSelect({
  projectId,
  current,
}: {
  projectId: string;
  current: string;
}) {
  return (
    <form action={updateStatusQuickAction}>
      <input type="hidden" name="projectId" value={projectId} />
      <select
        name="pipelineStatus"
        defaultValue={current}
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
        className="h-7 w-full rounded-md border border-input bg-background/70 px-2 text-[11px] text-foreground outline-none focus:border-ring"
        aria-label="Move pipeline stage"
      >
        {PIPELINE_STATUSES.map((s) => (
          <option key={s} value={s}>
            {PIPELINE_LABELS[s] ?? s}
          </option>
        ))}
      </select>
    </form>
  );
}
