"use client";

import { Camera, Pencil, X } from "lucide-react";
import { useActionState, useState, useTransition, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { updateArtistAvatarAction, updateArtistProfileAction } from "@/app/artist-studio/actions";
import type { FormActionState } from "@/app/auth/actions";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

const avatarTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
const AVATAR_LIMIT = 5 * 1024 * 1024;

export function ArtistProfileEditor({
  artistId,
  displayName,
  biography,
  avatarPath,
  avatarUrl,
}: {
  artistId: string;
  displayName: string;
  biography: string | null;
  avatarPath: string | null;
  avatarUrl: string | null;
}) {
  const router = useRouter();
  const [isEditing, setIsEditing] = useState(false);
  const [state, formAction, pending] = useActionState<FormActionState, FormData>(updateArtistProfileAction, {});
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarActionPending, startAvatarAction] = useTransition();
  const [avatarError, setAvatarError] = useState("");
  const [avatarMessage, setAvatarMessage] = useState("");

  async function changeAvatar(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setAvatarError("");
    setAvatarMessage("");
    const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
    const contentType = avatarTypes[extension];
    if (!contentType || (file.type && file.type !== contentType)) {
      setAvatarError("Choose a JPG, PNG, or WebP profile photo.");
      input.value = "";
      return;
    }
    if (file.size === 0 || file.size > AVATAR_LIMIT) {
      setAvatarError("Profile photos must be smaller than 5 MB.");
      input.value = "";
      return;
    }

    setAvatarBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const nextAvatarPath = `${artistId}/profile/${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("track-artwork")
        .upload(nextAvatarPath, file, { contentType, upsert: false });
      if (uploadError) throw new Error(`Photo upload failed: ${uploadError.message}`);

      const result = await new Promise<FormActionState>((resolve, reject) => {
        startAvatarAction(async () => {
          try {
            resolve(await updateArtistAvatarAction(artistId, nextAvatarPath));
          } catch (reason) {
            reject(reason);
          }
        });
      });
      if (result.error) {
        const { error: cleanupError } = await supabase.storage.from("track-artwork").remove([nextAvatarPath]);
        const cleanupNote = cleanupError ? ` Photo cleanup also failed: ${cleanupError.message}` : "";
        throw new Error(`${result.error}${cleanupNote}`);
      }

      setAvatarMessage(result.message ?? "Profile photo updated.");
      if (avatarPath && avatarPath !== nextAvatarPath) {
        const { error: cleanupError } = await supabase.storage.from("track-artwork").remove([avatarPath]);
        if (cleanupError) {
          setAvatarMessage(`Profile photo updated. Previous photo cleanup failed: ${cleanupError.message}`);
        }
      }
      router.refresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setAvatarError(message);
      console.error("RUSKAYA artist photo update failed", reason);
    } finally {
      setAvatarBusy(false);
      input.value = "";
    }
  }

  return (
    <section className="mb-8">
      <button
        type="button"
        onClick={() => setIsEditing((current) => !current)}
        aria-expanded={isEditing}
        aria-controls="artist-profile-editor"
        className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-medium text-white/75 hover:bg-white/[0.05] hover:text-white"
      >
        {isEditing ? <X size={16} /> : <Pencil size={16} />}
        {isEditing ? "Close editor" : "Edit profile"}
      </button>

      {isEditing ? (
        <form
          id="artist-profile-editor"
          action={formAction}
          className="mt-4 max-w-2xl space-y-4 rounded-2xl border border-white/10 bg-[var(--surface-elevated)]/70 p-5 md:p-6"
        >
          <input type="hidden" name="artistId" value={artistId} />
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-white/[0.08] bg-[var(--background)]/60 p-4">
            <div
              role="img"
              aria-label={`${displayName} profile photo`}
              className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-full border border-white/15 bg-[var(--accent)] bg-cover bg-center text-xl font-semibold text-white/75"
              style={avatarUrl ? { backgroundImage: `url("${avatarUrl}")` } : undefined}
            >
              {!avatarUrl ? displayName.slice(0, 2).toUpperCase() : null}
            </div>
            <div className="min-w-[220px] flex-1">
              <p className="text-sm font-semibold">Profile photo</p>
              <p className="mt-1 text-xs text-white/45">JPG, PNG, or WebP · up to 5 MB</p>
              <label className="mt-3 inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-3 text-xs font-medium text-white/75 hover:bg-white/[0.05]">
                <Camera size={15} />
                {avatarBusy || avatarActionPending ? "Uploading…" : avatarUrl ? "Change photo" : "Upload photo"}
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  disabled={avatarBusy || avatarActionPending}
                  onChange={(event) => void changeAvatar(event)}
                  className="sr-only"
                  aria-label="Upload or change artist profile photo"
                />
              </label>
            </div>
            {avatarError ? <p role="alert" className="w-full text-sm text-[var(--accent)]">{avatarError}</p> : null}
            {avatarMessage ? <p role="status" className="w-full text-sm text-[var(--accent)]">{avatarMessage}</p> : null}
          </div>
          <label className="block space-y-2 text-sm text-white/75">
            Artist or professional name
            <input
              name="displayName"
              defaultValue={displayName}
              required
              minLength={2}
              maxLength={80}
              className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white"
            />
          </label>
          <label className="block space-y-2 text-sm text-white/75">
            Artist bio
            <textarea
              name="biography"
              defaultValue={biography ?? ""}
              maxLength={1000}
              rows={5}
              className="w-full resize-y rounded-xl border border-white/10 bg-[var(--background)] px-3 py-2.5 text-white"
              placeholder="Share a little about your music and story."
            />
            <span className="block text-xs text-white/40">Up to 1000 characters. Leave blank to remove your bio.</span>
          </label>
          {state.error ? <p role="alert" className="text-sm text-[var(--accent)]">{state.error}</p> : null}
          {state.message ? <p role="status" className="text-sm text-[var(--accent)]">{state.message}</p> : null}
          <button
            type="submit"
            disabled={pending}
            className="h-11 rounded-xl bg-[var(--accent)] px-5 font-semibold text-[var(--button-text)] hover:bg-[var(--accent)] disabled:opacity-50"
          >
            {pending ? "Saving…" : "Save profile"}
          </button>
        </form>
      ) : null}
    </section>
  );
}
