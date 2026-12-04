"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type FormActionState = {
  error?: string;
  message?: string;
};

const credentialsSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(8).max(128),
});
const signUpSchema = credentialsSchema.extend({
  accountType: z.enum(["artist", "listener"]),
});

function readCredentials(formData: FormData) {
  return credentialsSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
}

export async function signInAction(
  _previousState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const credentials = readCredentials(formData);
  if (!credentials.success) {
    return { error: "Enter a valid email address and a password of at least 8 characters." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword(credentials.data);
  if (error) return { error: error.message };

  const next = formData.get("next");
  if (next === "/admin" || next === "/listener-dashboard") redirect(next);
  redirect(data.user.user_metadata.account_type === "listener" ? "/listener-dashboard" : "/artist-studio");
}

export async function signUpAction(
  _previousState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const credentials = signUpSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    accountType: formData.get("accountType"),
  });
  if (!credentials.success) {
    return { error: "Enter valid account details and choose whether you are joining as an artist or listener." };
  }

  const { accountType, ...authCredentials } = credentials.data;
  const origin =
    process.env.NEXT_PUBLIC_SITE_URL ?? (await headers()).get("origin") ?? undefined;
  if (!origin) return { error: "The site URL is not configured. Contact the site administrator." };

  const destination = accountType === "listener" ? "/listener-dashboard" : "/artist-studio";
  const callbackUrl = new URL("/auth/callback", origin).toString();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signUp({
    ...authCredentials,
    options: {
      emailRedirectTo: callbackUrl,
      data: { account_type: accountType },
    },
  });

  if (error) return { error: error.message };
  if (data.session) redirect(destination);

  return { message: "Account created. Check your email to confirm before signing in." };
}

export async function signOutAction() {
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signOut();
  if (error) throw new Error(`Could not sign out: ${error.message}`);

  redirect("/login");
}
