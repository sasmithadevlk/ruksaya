"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { FormActionState } from "@/app/auth/actions";

const artistNameSchema = z.string().trim().min(2).max(80);
const artistProfileSchema = z.object({
  artistId: z.string().uuid(),
  displayName: artistNameSchema,
  biography: z.string().trim().max(1000),
});

export async function createArtistAction(
  _previousState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const nameResult = artistNameSchema.safeParse(formData.get("displayName"));
  if (!nameResult.success) return { error: "Artist name must be between 2 and 80 characters." };

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) return { error: `Could not verify your account: ${userError.message}` };
  if (!userData.user) return { error: "Sign in before creating an artist profile." };

  const slugBase = nameResult.data
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const slug = `${slugBase || "artist"}-${crypto.randomUUID().slice(0, 8)}`;
  const { error } = await supabase.from("artists").insert({
    display_name: nameResult.data,
    slug,
    owner_id: userData.user.id,
  });

  if (error) return { error: `Could not create artist profile: ${error.message}` };

  revalidatePath("/artist-studio");
  redirect("/artist-studio");
}

export async function updateArtistProfileAction(
  _previousState: FormActionState,
  formData: FormData,
): Promise<FormActionState> {
  const profileResult = artistProfileSchema.safeParse({
    artistId: formData.get("artistId"),
    displayName: formData.get("displayName"),
    biography: formData.get("biography"),
  });
  if (!profileResult.success) {
    return { error: "Enter an artist name between 2 and 80 characters and a bio of at most 1000 characters." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) return { error: `Could not verify your account: ${userError.message}` };
  if (!userData.user) return { error: "Sign in before editing your artist profile." };

  const { data: updatedArtist, error } = await supabase
    .from("artists")
    .update({
      display_name: profileResult.data.displayName,
      biography: profileResult.data.biography || null,
    })
    .eq("id", profileResult.data.artistId)
    .eq("owner_id", userData.user.id)
    .select("id")
    .maybeSingle();

  if (error) return { error: `Could not update artist profile: ${error.message}` };
  if (!updatedArtist) return { error: "Artist profile was not found or you are not authorized to edit it." };

  revalidatePath("/artist-studio");
  revalidatePath("/");
  return { message: "Artist profile updated." };
}

export async function updateArtistAvatarAction(
  artistId: string,
  avatarPath: string,
): Promise<FormActionState> {
  const parsed = z.object({
    artistId: z.string().uuid(),
    avatarPath: z.string().min(1).max(255),
  }).safeParse({ artistId, avatarPath });
  if (!parsed.success) return { error: "Choose a valid artist profile photo." };

  const fileName = parsed.data.avatarPath.slice(`${parsed.data.artistId}/profile/`.length);
  if (
    !parsed.data.avatarPath.startsWith(`${parsed.data.artistId}/profile/`)
    || !/^[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/i.test(fileName)
  ) {
    return { error: "The profile photo path is invalid." };
  }

  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) return { error: `Could not verify your account: ${userError.message}` };
  if (!userData.user) return { error: "Sign in before changing your artist profile photo." };

  const { data: updatedArtist, error } = await supabase
    .from("artists")
    .update({ avatar_path: parsed.data.avatarPath })
    .eq("id", parsed.data.artistId)
    .eq("owner_id", userData.user.id)
    .select("id")
    .maybeSingle();

  if (error) return { error: `Could not update artist photo: ${error.message}` };
  if (!updatedArtist) return { error: "Artist profile was not found or you are not authorized to edit it." };

  revalidatePath("/artist-studio");
  revalidatePath("/");
  return { message: "Profile photo updated." };
}
