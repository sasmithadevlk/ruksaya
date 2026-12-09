import Link from "next/link";
import { PasswordResetRequestForm } from "@/components/password-reset-forms";

export default function ForgotPasswordPage() {
  return (
    <main className="grid min-h-dvh place-items-center px-5 py-12">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[var(--surface-elevated)] p-7 shadow-2xl md:p-9">
        <Link href="/" className="text-xs font-bold tracking-[0.24em] text-[var(--accent)]">RUSKAYA</Link>
        <h1 className="mt-5 text-3xl font-semibold">Reset your password</h1>
        <p className="mt-2 text-sm leading-6 text-white/55">Enter the email address on your account. We’ll send you a secure reset link if it’s registered.</p>
        <PasswordResetRequestForm />
        <Link href="/login" className="mt-6 inline-block text-sm font-semibold text-[var(--accent)]">Back to sign in</Link>
      </section>
    </main>
  );
}
