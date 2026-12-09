"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordResetAction, updatePasswordAction } from "@/app/auth/password-actions";
import type { FormActionState } from "@/app/auth/actions";

export function PasswordResetRequestForm() {
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(requestPasswordResetAction, {});

  return (
    <form action={formAction} className="mt-7 space-y-4">
      <label className="block space-y-2 text-sm text-white/75">
        Email
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          maxLength={254}
          className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white"
        />
      </label>
      {state.error ? <p role="alert" className="text-sm text-[var(--accent)]">{state.error}</p> : null}
      {state.message ? <p role="status" className="text-sm leading-5 text-[var(--accent)]">{state.message}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="h-11 w-full rounded-xl bg-[var(--accent)] font-semibold text-[var(--button-text)] hover:bg-[var(--accent)] disabled:opacity-50"
      >
        {pending ? "Sending…" : "Send reset link"}
      </button>
    </form>
  );
}

export function UpdatePasswordForm() {
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(updatePasswordAction, {});

  return (
    <form action={formAction} className="mt-7 space-y-4">
      <label className="block space-y-2 text-sm text-white/75">
        New password
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white"
        />
      </label>
      <label className="block space-y-2 text-sm text-white/75">
        Confirm new password
        <input
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white"
        />
      </label>
      {state.error ? (
        <>
          <p role="alert" className="text-sm text-[var(--accent)]">{state.error}</p>
          {state.error.includes("invalid or expired") ? <Link href="/forgot-password" className="block text-sm font-semibold text-[var(--accent)]">Request another reset link</Link> : null}
        </>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="h-11 w-full rounded-xl bg-[var(--accent)] font-semibold text-[var(--button-text)] hover:bg-[var(--accent)] disabled:opacity-50"
      >
        {pending ? "Updating…" : "Update password"}
      </button>
    </form>
  );
}
