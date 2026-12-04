"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormActionState } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const emailSchema = z.email().max(254);
const passwordSchema = z.object({
  password: z.string().min(8).max(128),
  confirmPassword: z.string().min(8).max(128),
}).refine((value) => value.password === value.confirmPassword, {
  path: ["confirmPassword"],
  message: "Passwords do not match.",
});

export async function requestPasswordResetAction(
  _previousState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const parsedEmail = emailSchema.safeParse(formData.get("email"));
  if (!parsedEmail.success) return { error: "Enter a valid email address." };

  const origin =
    process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? undefined;
  if (!origin) return { error: "The site URL is not configured. Contact the site administrator." };

  const callbackUrl = new URL("/auth/recovery-callback", origin).toString();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsedEmail.data, {
    redirectTo: callbackUrl,
  });

  if (error) {
    console.error("RUSKAYA password reset email request failed", error);
    return { error: "Could not send the reset email. Please try again later." };
  }

  return { message: "If an account exists for that email, a password reset link will be sent." };
}

export async function updatePasswordAction(
  _previousState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const parsedPassword = passwordSchema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsedPassword.success) {
    return { error: parsedPassword.error.issues[0]?.message ?? "Enter matching passwords of at least 8 characters." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (!userData.user) return { error: "This password reset link is invalid or expired. Request a new one." };
  if (userError) return { error: `Could not verify the reset session: ${userError.message}` };

  const { error } = await supabase.auth.updateUser({ password: parsedPassword.data.password });
  if (error) return { error: error.message };

  redirect("/");
}
