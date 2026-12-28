"use client";

import { useActionState } from "react";
import { Save } from "lucide-react";
import { inputClass, labelClass } from "@/components/ui";
import { SubmitButton } from "@/components/forms/submit-button";
import type { SettingsActionState } from "./types";
import { savePlatformSettingsAction } from "@/app/(app)/settings/actions";

export function PlatformSettingsForm({
  platform,
}: {
  platform: { platformName: string; platformTagline: string; cryptoListingFeedUrl: string; gitcoinFeedUrl: string };
}) {
  const [state, action] = useActionState<SettingsActionState | undefined, FormData>(savePlatformSettingsAction, undefined);
  return (
    <form action={action} className="space-y-3 p-4">
      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className={labelClass}>Platform name</label>
          <input name="platformName" defaultValue={platform.platformName} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>Platform tagline</label>
          <input name="platformTagline" defaultValue={platform.platformTagline} className={`${inputClass} mt-1`} />
        </div>
        <div>
          <label className={labelClass}>CryptoListing.ws public JSON feed URL</label>
          <input name="cryptoListingFeedUrl" defaultValue={platform.cryptoListingFeedUrl} className={`${inputClass} mt-1 text-xs`} />
          <p className="mt-1 text-[10px] text-muted-foreground">
            Default public recent-announcements snapshot from CryptoListing.ws (no API key required).
          </p>
        </div>
        <div>
          <label className={labelClass}>Public Gitcoin grants feed URL (optional)</label>
          <input name="gitcoinFeedUrl" defaultValue={platform.gitcoinFeedUrl} placeholder="https://… public JSON/RSS/Atom feed" className={`${inputClass} mt-1 text-xs`} />
          <p className="mt-1 text-[10px] text-muted-foreground">
            Gitcoin&apos;s public indexer endpoints are not reliably reachable. Configure a public grants feed URL here or
            via <code>GITCOIN_FEED_URL</code>, then enable Gitcoin under Data Sources.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton variant="primary" pendingLabel="Saving…">
          <Save className="h-3.5 w-3.5" />
          Save platform settings
        </SubmitButton>
        {state?.error ? <span className="text-[11px] text-danger">{state.error}</span> : null}
        {state?.ok && state.message ? <span className="text-[11px] text-success">{state.message}</span> : null}
      </div>
    </form>
  );
}
