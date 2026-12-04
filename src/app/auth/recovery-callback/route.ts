import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (!code) return NextResponse.redirect(new URL("/forgot-password", request.url));

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    console.error("RUSKAYA password recovery callback failed", error);
    return NextResponse.redirect(new URL("/forgot-password", request.url));
  }

  return NextResponse.redirect(new URL("/reset-password", request.url));
}
