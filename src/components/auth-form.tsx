"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useState } from "react";
import { signInAction, signUpAction } from "@/app/auth/actions";
import type { FormActionState } from "@/app/auth/actions";

export function AuthForm({
  mode,
  next,
  adminOnly = false,
}: {
  mode: "login" | "signup";
  next?: "/admin" | "/listener-dashboard";
  adminOnly?: boolean;
}) {
  const action = mode === "login" ? signInAction : signUpAction;
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(action, {});
  const isSignup = mode === "signup";
  const [accountType, setAccountType] = useState<"artist" | "listener" | "">("");

  return (
    <main className="grid min-h-dvh place-items-center px-5 py-12">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#1c2541] p-7 shadow-2xl md:p-9">
        <Link href="/" className="text-xs font-bold tracking-[0.24em] text-[#6fffe9]">RUSKAYA</Link>
        <h1 className="mt-5 text-3xl font-semibold">
          {adminOnly ? "Admin sign in" : isSignup ? "Create your account" : "Welcome back"}
        </h1>
        <p className="mt-2 text-sm text-white/55">
          {adminOnly
            ? "Sign in with an authorized administrator account."
            : isSignup
              ? "Join the community behind the music."
              : "Access your listener library or artist studio."}
        </p>

        <form action={formAction} className="mt-7 space-y-4">
          {mode === "login" && next ? <input type="hidden" name="next" value={next} /> : null}
          <label className="block space-y-2 text-sm text-white/75">
            Email
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              maxLength={254}
              className="h-11 w-full rounded-xl border border-white/10 bg-[#0b132b] px-3 text-white"
            />
          </label>
          {isSignup ? (
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm text-white/75">I’m joining as</legend>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-[#0b132b] p-3 text-sm text-white/80">
                <input type="radio" name="accountType" value="listener" required checked={accountType === "listener"} onChange={() => setAccountType("listener")} className="mt-1 accent-[#5bc0be]" />
                <span>
                  <span className="block font-semibold">Listener</span>
                  <span className="mt-1 block text-xs text-white/45">Discover releases and save tracks to your library.</span>
                </span>
              </label>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-[#0b132b] p-3 text-sm text-white/80">
                <input type="radio" name="accountType" value="artist" required checked={accountType === "artist"} onChange={() => setAccountType("artist")} className="mt-1 accent-[#5bc0be]" />
                <span>
                  <span className="block font-semibold">Artist</span>
                  <span className="mt-1 block text-xs text-white/45">Create an artist profile and manage your releases.</span>
                </span>
              </label>
            </fieldset>
          ) : null}
          <label className="block space-y-2 text-sm text-white/75">
            Password
            <input
              type="password"
              name="password"
              autoComplete={isSignup ? "new-password" : "current-password"}
              required
              minLength={8}
              maxLength={128}
              className="h-11 w-full rounded-xl border border-white/10 bg-[#0b132b] px-3 text-white"
            />
          </label>
          {state.error ? <p role="alert" className="text-sm text-[#6fffe9]">{state.error}</p> : null}
          {state.message ? <p role="status" className="text-sm text-[#6fffe9]">{state.message}</p> : null}
          <button
            type="submit"
            disabled={pending}
            className="h-11 w-full rounded-xl bg-[#5bc0be] font-semibold text-[#0b132b] hover:bg-[#6fffe9] disabled:opacity-50"
          >
            {pending ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
          </button>
        </form>

        {!isSignup ? (
          <Link href="/forgot-password" className="mt-4 inline-block text-sm font-semibold text-[#6fffe9]">
            Forgot password?
          </Link>
        ) : null}

        {!adminOnly ? (
          <p className="mt-6 text-sm text-white/55">
            {isSignup ? "Already registered? " : "New to RUSKAYA? "}
            <Link href={isSignup ? "/login" : "/signup"} className="font-semibold text-[#6fffe9]">
              {isSignup ? "Sign in" : "Create an account"}
            </Link>
          </p>
        ) : null}
        {isSignup ? (
          <p className="mt-3 text-xs leading-5 text-white/40">
            Email confirmation must be enabled in Supabase Auth. Add your local and production callback URLs to its redirect allow list.
          </p>
        ) : null}
      </section>
    </main>
  );
}
