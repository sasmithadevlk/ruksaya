"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export type ReviewQueueTrack = {
  id: string;
  title: string;
  genre: string | null;
  created_at: string;
  artist: string;
  cover_path: string | null;
  audio_path: string | null;
  coverUrl: string | null;
  audioUrl: string | null;
  credits: { role: string; contributor: string }[];
  exceptions: { role: string; reason: string }[];
};

export function AdminReviewPanel({ tracks }: { tracks: ReviewQueueTrack[] }) {
  const router = useRouter();
  const [busyTrackId, setBusyTrackId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function review(track: ReviewQueueTrack, decision: "publish" | "reject", notes: string) {
    setError("");
    if (decision === "reject" && notes.trim().length < 3) {
      setError(`Add a rejection reason for “${track.title}” (at least 3 characters).`);
      return;
    }

    setBusyTrackId(track.id);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: reviewError } = await supabase.rpc("review_pending_track", {
        p_track_id: track.id,
        p_decision: decision,
        p_notes: notes.trim() || null,
      });

      if (reviewError) throw new Error(reviewError.message);
      router.refresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(`Could not ${decision === "publish" ? "publish" : "reject"} “${track.title}”: ${message}`);
      console.error("RUSKAYA admin track review failed", reason);
    } finally {
      setBusyTrackId(null);
    }
  }

  return (
    <section>
      {error ? <p role="alert" className="mb-5 rounded-xl border border-[var(--accent)]/20 bg-[var(--surface-elevated)] p-4 text-sm text-[var(--accent)]">{error}</p> : null}
      {tracks.length ? (
        <ul className="space-y-5">
          {tracks.map((track) => (
            <ReviewCard key={track.id} track={track} busy={busyTrackId === track.id} onReview={review} />
          ))}
        </ul>
      ) : (
        <div className="rounded-2xl border border-white/10 bg-[var(--surface-elevated)]/65 p-8 text-center">
          <h2 className="text-lg font-semibold">The queue is clear</h2>
          <p className="mt-2 text-sm text-white/50">Submitted releases will appear here for review.</p>
        </div>
      )}
    </section>
  );
}

function ReviewCard({
  track,
  busy,
  onReview,
}: {
  track: ReviewQueueTrack;
  busy: boolean;
  onReview: (track: ReviewQueueTrack, decision: "publish" | "reject", notes: string) => void;
}) {
  const [notes, setNotes] = useState("");
  const date = new Date(track.created_at);

  return (
    <li className="rounded-2xl border border-white/10 bg-[var(--surface-elevated)]/65 p-5 md:p-6">
      <div className="flex flex-col gap-5 md:flex-row">
        <div
          role="img"
          aria-label={`${track.title} cover artwork`}
          className="h-32 w-32 shrink-0 rounded-xl bg-[var(--accent)] bg-cover bg-center"
          style={track.coverUrl ? { backgroundImage: `url("${track.coverUrl}")` } : undefined}
        />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Submitted by {track.artist}</p>
          <h2 className="mt-1 text-xl font-semibold">{track.title}</h2>
          <p className="mt-1 text-xs text-white/45">
            {[track.genre, Number.isNaN(date.getTime()) ? null : date.toLocaleDateString()].filter(Boolean).join(" · ") || "Genre not specified"}
          </p>
          {track.audioUrl ? <audio controls preload="none" src={track.audioUrl} className="mt-4 h-10 w-full max-w-md" /> : <p className="mt-4 text-xs text-white/45">No audio file is available.</p>}

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">Credits</h3>
              {track.credits.length ? (
                <ul className="mt-2 space-y-1">
                  {track.credits.map((credit, index) => <li key={`${credit.role}-${credit.contributor}-${index}`} className="text-sm text-white/75"><span className="text-white/45">{credit.role}:</span> {credit.contributor}</li>)}
                </ul>
              ) : <p className="mt-2 text-sm text-white/45">No contributor credits listed.</p>}
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">Not applicable</h3>
              {track.exceptions.length ? (
                <ul className="mt-2 space-y-2">
                  {track.exceptions.map((exception) => <li key={exception.role} className="text-sm text-white/75"><span className="text-white/45">{exception.role}:</span> {exception.reason}</li>)}
                </ul>
              ) : <p className="mt-2 text-sm text-white/45">No exceptions declared.</p>}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 border-t border-white/[0.08] pt-5">
        <label className="block text-xs font-medium text-white/55">
          Review note (required to reject; max 500 characters)
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            rows={2}
            className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-[var(--background)] px-3 py-2 text-sm text-white"
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-3">
          <button type="button" disabled={busy} onClick={() => onReview(track, "publish", notes)} className="rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-semibold text-[var(--button-text)] disabled:opacity-50">
            {busy ? "Saving…" : "Approve & publish"}
          </button>
          <button type="button" disabled={busy} onClick={() => onReview(track, "reject", notes)} className="rounded-xl border border-white/15 px-5 py-2.5 text-sm font-semibold text-white/75 disabled:opacity-50">
            Reject with note
          </button>
        </div>
      </div>
    </li>
  );
}
