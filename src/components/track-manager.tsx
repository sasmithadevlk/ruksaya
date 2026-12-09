"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { ArtistTrackDiscussion } from "@/components/artist-track-discussion";
import { CreditSubmissionForm } from "@/components/credit-submission-form";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export type ManagedTrack = {
  id: string;
  title: string;
  genre: string | null;
  release_date: string | null;
  is_explicit: boolean;
  status: "draft" | "pending" | "published" | "rejected";
  audio_path: string | null;
  cover_path: string | null;
  review_notes: string | null;
};

const metadataSchema = z.object({
  title: z.string().trim().min(1).max(120),
  genre: z.string().trim().max(80),
  releaseDate: z.string(),
});

const AUDIO_LIMIT = 100 * 1024 * 1024;
const COVER_LIMIT = 10 * 1024 * 1024;
const allowedAudio = new Set(["mp3", "wav", "flac"]);
const allowedImages = new Set(["jpg", "jpeg", "png", "webp"]);

function extension(file: File) {
  return file.name.split(".").pop()?.toLowerCase() ?? "";
}

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

export function TrackManager({
  artistId,
  tracks,
}: {
  artistId: string;
  tracks: ManagedTrack[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creditTrackId, setCreditTrackId] = useState<string | null>(null);
  const [discussionTrackId, setDiscussionTrackId] = useState<string | null>(null);

  async function createTrack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const metadata = metadataSchema.safeParse({
      title: data.get("title"),
      genre: data.get("genre") ?? "",
      releaseDate: data.get("releaseDate") ?? "",
    });
    const audio = data.get("audio");
    const cover = data.get("cover");

    if (!metadata.success) {
      setError(metadata.error.issues[0]?.message ?? "Enter valid track information.");
      return;
    }
    if (!(audio instanceof File) || audio.size === 0) {
      setError("Choose an MP3, WAV, or FLAC audio file.");
      return;
    }
    const audioExtension = extension(audio);
    if (!allowedAudio.has(audioExtension)) {
      setError("Audio must be an MP3, WAV, or FLAC file.");
      return;
    }
    if (audio.size > AUDIO_LIMIT) {
      setError("Audio files must be 100 MB or smaller.");
      return;
    }
    if (!(cover instanceof File) || cover.size === 0) {
      setError("Choose cover artwork in JPG, PNG, or WebP format.");
      return;
    }
    const coverExtension = extension(cover);
    if (!allowedImages.has(coverExtension)) {
      setError("Cover artwork must be a JPG, PNG, or WebP file.");
      return;
    }
    if (cover.size > COVER_LIMIT) {
      setError("Cover artwork must be 10 MB or smaller.");
      return;
    }

    setBusy(true);
    const trackId = crypto.randomUUID();
    const audioPath = `${artistId}/${trackId}.${audioExtension}`;
    const coverPath = `${artistId}/${trackId}.${coverExtension}`;

    try {
      const supabase = createSupabaseBrowserClient();
      const { error: audioError } = await supabase.storage
        .from("track-audio")
        .upload(audioPath, audio, { contentType: audio.type || undefined });
      if (audioError) throw new Error(`Audio upload failed: ${audioError.message}`);

      const { error: coverError } = await supabase.storage
        .from("track-artwork")
        .upload(coverPath, cover, { contentType: cover.type || undefined });
      if (coverError) {
        const { error: cleanupError } = await supabase.storage.from("track-audio").remove([audioPath]);
        const cleanupNote = cleanupError ? ` Audio cleanup also failed: ${cleanupError.message}` : "";
        throw new Error(`Artwork upload failed: ${coverError.message}.${cleanupNote}`);
      }

      const { error: insertError } = await supabase.from("tracks").insert({
        id: trackId,
        title: metadata.data.title,
        artist_id: artistId,
        genre: metadata.data.genre || null,
        release_date: metadata.data.releaseDate || null,
        is_explicit: data.get("isExplicit") === "on",
        audio_path: audioPath,
        cover_path: coverPath,
        status: "draft",
      });

      if (insertError) {
        const [audioCleanup, coverCleanup] = await Promise.all([
          supabase.storage.from("track-audio").remove([audioPath]),
          supabase.storage.from("track-artwork").remove([coverPath]),
        ]);
        const cleanupErrors = [audioCleanup.error, coverCleanup.error]
          .filter((cleanupError) => cleanupError !== null)
          .map((cleanupError) => cleanupError.message);
        const cleanupNote = cleanupErrors.length ? ` Asset cleanup failed: ${cleanupErrors.join("; ")}` : "";
        throw new Error(`Could not save track: ${insertError.message}.${cleanupNote}`);
      }

      form.reset();
      setMessage("Track saved as a draft.");
      router.refresh();
    } catch (reason) {
      setError(errorText(reason));
      console.error("RUSKAYA track upload failed", reason);
    } finally {
      setBusy(false);
    }
  }

  async function updateTrack(event: FormEvent<HTMLFormElement>, track: ManagedTrack) {
    event.preventDefault();
    setError("");
    setMessage("");
    const data = new FormData(event.currentTarget);
    const metadata = metadataSchema.safeParse({
      title: data.get("title"),
      genre: data.get("genre") ?? "",
      releaseDate: data.get("releaseDate") ?? "",
    });
    if (!metadata.success) {
      setError(metadata.error.issues[0]?.message ?? "Enter valid track information.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (track.status === "rejected") {
        const { error: reviseError } = await supabase.rpc("revise_rejected_track", {
          p_track_id: track.id,
          p_title: metadata.data.title,
          p_genre: metadata.data.genre || null,
          p_release_date: metadata.data.releaseDate || null,
        });
        if (reviseError) throw new Error(reviseError.message);
      } else {
        const { data: updatedTrack, error: updateError } = await supabase
          .from("tracks")
          .update({
            title: metadata.data.title,
            genre: metadata.data.genre || null,
            release_date: metadata.data.releaseDate || null,
          })
          .eq("id", track.id)
          .eq("artist_id", artistId)
          .select("id")
          .maybeSingle();

        if (updateError) throw new Error(updateError.message);
        if (!updatedTrack) throw new Error("Track not found or you don't have permission to edit it.");
      }
    } catch (reason) {
      setError(`Could not update track: ${errorText(reason)}`);
      console.error("RUSKAYA track update failed", reason);
      setBusy(false);
      return;
    }

    setBusy(false);
    setEditingId(null);
    setMessage(track.status === "rejected" ? "Revisions saved as a draft. You can update the credits and resubmit." : "Track changes saved.");
    router.refresh();
  }

  async function deleteTrack(track: ManagedTrack) {
    if (!window.confirm(`Delete “${track.title}”? This cannot be undone.`)) return;
    setError("");
    setMessage("");
    setBusy(true);
    let supabase: ReturnType<typeof createSupabaseBrowserClient>;
    try {
      supabase = createSupabaseBrowserClient();
    } catch (reason) {
      setBusy(false);
      setError(`Could not delete track: ${errorText(reason)}`);
      console.error("RUSKAYA track deletion failed", reason);
      return;
    }

    let deletedTrack: { id: string } | null;
    try {
      const result = await supabase
        .from("tracks")
        .delete()
        .eq("id", track.id)
        .eq("artist_id", artistId)
        .select("id")
        .maybeSingle();
      if (result.error) throw new Error(result.error.message);
      deletedTrack = result.data;
      if (!deletedTrack) throw new Error("Track not found or you don't have permission to delete it.");
    } catch (reason) {
      setBusy(false);
      setError(`Could not delete track: ${errorText(reason)}`);
      console.error("RUSKAYA track deletion failed", reason);
      return;
    }

    let cleanupErrors: string[] = [];
    try {
      const [audioCleanup, coverCleanup] = await Promise.all([
        track.audio_path
          ? supabase.storage.from("track-audio").remove([track.audio_path])
          : Promise.resolve({ error: null }),
        track.cover_path
          ? supabase.storage.from("track-artwork").remove([track.cover_path])
          : Promise.resolve({ error: null }),
      ]);
      cleanupErrors = [audioCleanup.error, coverCleanup.error]
        .filter((cleanupError) => cleanupError !== null)
        .map((cleanupError) => cleanupError.message);
    } catch (reason) {
      cleanupErrors = [errorText(reason)];
    }

    setBusy(false);
    if (cleanupErrors.length) {
      setError(`Track deleted, but storage cleanup failed: ${cleanupErrors.join("; ")}`);
      console.error("RUSKAYA track asset cleanup failed", cleanupErrors);
    } else {
      setMessage("Track deleted.");
    }
    router.refresh();
  }

  return (
    <div className="space-y-8">
      <section id="track-upload" className="scroll-mt-24 rounded-2xl border border-white/10 bg-[var(--surface-elevated)]/65 p-5 md:p-6">
        <h2 className="text-xl font-semibold">Upload a track</h2>
        <p className="mt-1 text-sm text-white/50">New releases start as private drafts. Add required credits to submit them for approval.</p>
        <form onSubmit={createTrack} className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="space-y-2 text-sm text-white/70 md:col-span-2">
            Track title
            <input name="title" required maxLength={120} className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white" />
          </label>
          <label className="space-y-2 text-sm text-white/70">
            Genre
            <input name="genre" maxLength={80} className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white" />
          </label>
          <label className="space-y-2 text-sm text-white/70">
            Release date
            <input name="releaseDate" type="date" className="h-11 w-full rounded-xl border border-white/10 bg-[var(--background)] px-3 text-white" />
          </label>
          <label className="space-y-2 text-sm text-white/70">
            Audio (MP3, WAV, FLAC; up to 100 MB)
            <input name="audio" type="file" accept=".mp3,.wav,.flac,audio/mpeg,audio/wav,audio/flac" required className="block w-full text-xs text-white/60 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--accent)] file:px-3 file:py-2 file:text-white" />
          </label>
          <label className="space-y-2 text-sm text-white/70">
            Cover artwork (JPG, PNG, WebP; up to 10 MB)
            <input name="cover" type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp" required className="block w-full text-xs text-white/60 file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--accent)] file:px-3 file:py-2 file:text-white" />
          </label>
          <label className="flex items-center gap-2 text-sm text-white/70 md:col-span-2">
            <input name="isExplicit" type="checkbox" className="accent-[var(--accent)]" /> Explicit content
          </label>
          <div className="md:col-span-2">
            <button disabled={busy} className="h-11 rounded-xl bg-[var(--accent)] px-5 font-semibold text-[var(--button-text)] disabled:opacity-50">
              {busy ? "Uploading…" : "Save draft"}
            </button>
          </div>
        </form>
      </section>

      <section id="your-tracks" className="scroll-mt-24 rounded-2xl border border-white/10 bg-[var(--surface-elevated)]/65 p-5 md:p-6">
        <h2 className="text-xl font-semibold">Your tracks</h2>
        {error ? <p role="alert" className="mt-4 rounded-lg bg-[var(--background)] p-3 text-sm text-[var(--accent)]">{error}</p> : null}
        {message ? <p role="status" className="mt-4 text-sm text-[var(--accent)]">{message}</p> : null}
        {tracks.length ? (
          <ul className="mt-4 divide-y divide-white/[0.08]">
            {tracks.map((track) => (
              <li key={track.id} className="py-4">
                {editingId === track.id ? (
                  <form onSubmit={(event) => void updateTrack(event, track)} className="grid gap-3 md:grid-cols-3">
                    <input name="title" defaultValue={track.title} required maxLength={120} aria-label="Track title" className="h-10 rounded-lg border border-white/10 bg-[var(--background)] px-3 text-white" />
                    <input name="genre" defaultValue={track.genre ?? ""} maxLength={80} aria-label="Genre" className="h-10 rounded-lg border border-white/10 bg-[var(--background)] px-3 text-white" />
                    <input name="releaseDate" type="date" defaultValue={track.release_date ?? ""} aria-label="Release date" className="h-10 rounded-lg border border-white/10 bg-[var(--background)] px-3 text-white" />
                    <div className="flex gap-2 md:col-span-3">
                      <button disabled={busy} className="rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-[var(--button-text)] disabled:opacity-50">Save</button>
                      <button type="button" onClick={() => setEditingId(null)} className="rounded-lg border border-white/10 px-4 py-2">Cancel</button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{track.title}</p>
                      <p className="mt-1 text-xs text-white/45">{track.genre || "Uncategorized"} · {track.status === "pending" ? "Awaiting approval" : track.status === "rejected" ? "Rejected · revision needed" : track.status}</p>
                    </div>
                    {track.status === "rejected" && track.review_notes ? <p className="w-full text-sm text-[var(--accent)]">Review note: {track.review_notes}</p> : null}
                    {track.status === "draft" || track.status === "rejected" ? <button disabled={busy} onClick={() => setEditingId(track.id)} className="rounded-lg border border-white/10 px-3 py-2 text-xs hover:bg-white/[0.06] disabled:opacity-50">Edit</button> : null}
                    {track.status === "draft" ? <button disabled={busy} onClick={() => setCreditTrackId(creditTrackId === track.id ? null : track.id)} className="rounded-lg border border-[var(--accent)]/30 px-3 py-2 text-xs text-[var(--accent)] hover:bg-white/[0.06] disabled:opacity-50">Submit for approval</button> : null}
                    {track.status === "published" ? <button disabled={busy} onClick={() => setDiscussionTrackId(discussionTrackId === track.id ? null : track.id)} className="rounded-lg border border-[var(--accent)]/30 px-3 py-2 text-xs text-[var(--accent)] hover:bg-white/[0.06] disabled:opacity-50">{discussionTrackId === track.id ? "Hide discussion" : "Manage discussion"}</button> : null}
                    {track.status !== "published" ? <button disabled={busy} onClick={() => void deleteTrack(track)} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 hover:bg-white/[0.06] disabled:opacity-50">Delete</button> : null}
                  </div>
                )}
                {creditTrackId === track.id ? (
                  <CreditSubmissionForm artistId={artistId} trackId={track.id} onSubmitted={() => setCreditTrackId(null)} />
                ) : null}
                {discussionTrackId === track.id && track.status === "published" ? (
                  <ArtistTrackDiscussion trackId={track.id} trackTitle={track.title} />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-white/45">No tracks yet. Upload a release to create your first draft.</p>
        )}
      </section>
    </div>
  );
}
