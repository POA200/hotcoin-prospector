"use client";

import { useActionState } from "react";
import { loginAction } from "./actions";
import { buttonClass, inputClass, labelClass } from "@/components/ui";

export function LoginForm() {
  const [state, formAction, pending] = useActionState(loginAction, undefined);
  return (
    <form action={formAction} className="space-y-4">
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="email">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue="admin@hotcoin.local"
          className={inputClass}
          placeholder="you@example.com"
        />
      </div>
      <div className="space-y-1.5">
        <label className={labelClass} htmlFor="password">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className={inputClass}
          placeholder="••••••••••"
        />
      </div>
      {state?.error ? (
        <div className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
          {state.error}
        </div>
      ) : null}
      <button type="submit" disabled={pending} className={buttonClass({ className: "w-full" })}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-center text-[11px] text-muted-foreground">
        Local admin credentials are defined by ADMIN_EMAIL and ADMIN_PASSWORD in your .env file.
      </p>
    </form>
  );
}
