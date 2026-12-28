"use client";

import { useActionState } from "react";
import { KeyRound, PlugZap, Trash2 } from "lucide-react";
import { inputClass, buttonClass } from "@/components/ui";
import { SubmitButton } from "@/components/forms/submit-button";
import {
  saveDataSourceKeyAction,
  testDataSourceAction,
  removeDataSourceKeyAction,
} from "@/app/(app)/integrations/actions";
import type { SimpleActionState } from "@/app/(app)/hunter/action-types";

export function DataSourceControls({
  providerId,
  label,
  requiresKey,
  configured,
  hasStoredKey,
  enabled,
}: {
  providerId: string;
  label: string;
  requiresKey: boolean;
  configured: boolean;
  hasStoredKey: boolean;
  enabled: boolean;
}) {
  const [saveState, saveAction] = useActionState<SimpleActionState | undefined, FormData>(
    saveDataSourceKeyAction,
    undefined,
  );
  const [testState, testAction] = useActionState<SimpleActionState | undefined, FormData>(
    testDataSourceAction,
    undefined,
  );

  return (
    <div className="space-y-2">
      {requiresKey ? (
        <form action={saveAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="providerId" value={providerId} />
          <input
            type="password"
            name="apiKey"
            autoComplete="off"
            required
            placeholder={configured ? "Enter a new key to replace the current one" : "Paste API key"}
            className={`${inputClass} h-8 min-w-[200px] flex-1 text-xs`}
            aria-label={`API key for ${label}`}
          />
          <SubmitButton variant="outline" pendingLabel="Saving…">
            <KeyRound className="h-3.5 w-3.5" />
            Save key
          </SubmitButton>
          {hasStoredKey ? (
            <button
              type="submit"
              formAction={removeDataSourceKeyAction}
              formNoValidate
              className={buttonClass({ variant: "ghost", size: "sm" })}
              title="Remove stored key"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          ) : null}
        </form>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <form action={testAction}>
          <input type="hidden" name="providerId" value={providerId} />
          <SubmitButton variant="outline" pendingLabel="Testing…" disabled={!enabled}>
            <PlugZap className="h-3.5 w-3.5" />
            Test connection
          </SubmitButton>
        </form>
        <span className="text-[11px] text-muted-foreground">
          {!enabled ? "Enable this source before testing." : requiresKey && !configured ? "Add a key to test." : "No request is sent until you test or run discovery."}
        </span>
      </div>

      {saveState?.error ? <div className="text-[11px] text-danger">{saveState.error}</div> : null}
      {saveState?.ok && saveState.message ? <div className="text-[11px] text-success">{saveState.message}</div> : null}
      {testState?.error ? <div className="text-[11px] text-danger">{testState.error}</div> : null}
      {testState?.ok && testState.message ? <div className="text-[11px] text-success">{testState.message}</div> : null}
    </div>
  );
}
