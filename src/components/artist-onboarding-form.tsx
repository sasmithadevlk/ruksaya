"use client";

import { useActionState } from "react";
import { createArtistAction } from "@/app/artist-studio/actions";
import type { FormActionState } from "@/app/auth/actions";

export function ArtistOnboardingForm() {
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(createArtistAction, {});

  return (
    <form action={formAction} className="mt-6 max-w-lg space-y-4">
      <label className="block space-y-2 text-sm text-white/70">
        Artist or professional name
        <input
          name="displayName"
          required
          minLength={2}
          maxLength={80}
          className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white"
        />
      </label>
      {state.error ? <p role="alert" className="text-sm text-[var(--accent)]">{state.error}</p> : null}
      <button disabled={pending} className="h-11 rounded-xl bg-[var(--accent)] px-5 font-semibold text-[var(--button-text)] disabled:opacity-50">
        {pending ? "Creating…" : "Create artist profile"}
      </button>
    </form>
  );
}
