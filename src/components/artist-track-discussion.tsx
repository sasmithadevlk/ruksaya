"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Send } from "lucide-react";
import { TrackCommentCard } from "@/components/track-comment-card";
import { pinnedCommentSchema, trackCommentSchema, trackCommentsSchema, type TrackComment } from "@/lib/track-comments";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

export function ArtistTrackDiscussion({
  trackId,
  trackTitle,
}: {
  trackId: string;
  trackTitle: string;
}) {
  const [comments, setComments] = useState<TrackComment[]>([]);
  const [pinnedCommentId, setPinnedCommentId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;

    async function loadDiscussion() {
      setLoading(true);
      setError("");
      try {
        const supabase = createSupabaseBrowserClient();
        const [commentsResult, pinResult] = await Promise.all([
          supabase
            .from("track_comments")
            .select("id,track_id,parent_comment_id,author_name,body,is_artist,created_at")
            .eq("track_id", trackId)
            .order("created_at", { ascending: true }),
          supabase
            .from("track_comment_pins")
            .select("comment_id")
            .eq("track_id", trackId)
            .maybeSingle(),
        ]);
        if (commentsResult.error) throw new Error(`Could not load comments: ${commentsResult.error.message}`);
        if (pinResult.error) throw new Error(`Could not load the pinned comment: ${pinResult.error.message}`);

        const parsedComments = trackCommentsSchema.safeParse(commentsResult.data);
        if (!parsedComments.success) throw new Error("Supabase returned invalid comment data.");
        const parsedPin = pinResult.data === null ? null : pinnedCommentSchema.safeParse(pinResult.data);
        if (parsedPin !== null && !parsedPin.success) throw new Error("Supabase returned invalid pinned comment data.");
        const currentPinnedCommentId = parsedPin?.success ? parsedPin.data.comment_id : null;

        if (active) {
          setComments(parsedComments.data);
          setPinnedCommentId(currentPinnedCommentId);
        }
      } catch (reason) {
        if (active) setError(errorText(reason));
        console.error("RUSKAYA artist discussion could not be loaded", reason);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDiscussion();
    return () => {
      active = false;
    };
  }, [trackId]);

  async function replyToComment(event: FormEvent<HTMLFormElement>, parentCommentId: string) {
    event.preventDefault();
    const body = (replyDrafts[parentCommentId] ?? "").trim();
    if (!body) return;
    if (body.length > 1000) {
      setError("Replies must be 1,000 characters or fewer.");
      return;
    }

    setBusyKey(`reply:${parentCommentId}`);
    setError("");
    setMessage("");
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: replyError } = await supabase
        .from("track_comments")
        .insert({ track_id: trackId, parent_comment_id: parentCommentId, body })
        .select("id,track_id,parent_comment_id,author_name,body,is_artist,created_at")
        .single();
      if (replyError) throw new Error(replyError.message);
      const parsedReply = trackCommentSchema.safeParse(data);
      if (!parsedReply.success) throw new Error("The saved artist reply returned by Supabase is invalid.");

      setComments((current) => [...current, parsedReply.data]);
      setReplyDrafts((current) => ({ ...current, [parentCommentId]: "" }));
      setMessage(`Reply posted on "${trackTitle}".`);
    } catch (reason) {
      setError(`Could not post artist reply: ${errorText(reason)}`);
      console.error("RUSKAYA artist reply failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  async function togglePin(comment: TrackComment) {
    const isPinned = pinnedCommentId === comment.id;
    const key = `pin:${comment.id}`;
    setBusyKey(key);
    setError("");
    setMessage("");
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: pinError } = isPinned
        ? await supabase.rpc("unpin_track_comment", { p_track_id: trackId })
        : await supabase.rpc("pin_track_comment", { p_track_id: trackId, p_comment_id: comment.id });
      if (pinError) throw new Error(pinError.message);

      setPinnedCommentId(isPinned ? null : comment.id);
      setMessage(isPinned ? "Comment unpinned." : "Comment pinned. This replaces the song's previous pinned comment.");
    } catch (reason) {
      setError(`Could not update the pinned comment: ${errorText(reason)}`);
      console.error("RUSKAYA comment pin update failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  const rootComments = comments.filter((comment) => comment.parent_comment_id === null);

  return (
    <section className="mt-4 border border-white/10 bg-[var(--background)]/65 p-4 backdrop-blur-xl" aria-label={`Discussion for ${trackTitle}`}>
      <header className="mb-4">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Artist tools</p>
        <h3 className="mt-1 text-lg font-semibold">Song discussion</h3>
        <p className="mt-1 text-xs text-white/50">Reply as the artist and pin one comment for this song. Pinning another replaces the current pin.</p>
      </header>

      {error ? <p role="alert" className="mb-3 border border-red-300/30 bg-red-500/10 p-3 text-sm text-red-100">{error}</p> : null}
      {message ? <p role="status" className="mb-3 border border-[var(--accent)]/25 bg-[var(--accent)]/[0.07] p-3 text-sm text-[var(--accent)]">{message}</p> : null}
      {loading ? <p className="py-4 text-sm text-white/50">Loading discussion…</p> : null}
      {!loading && !error && !rootComments.length ? <p className="py-4 text-sm text-white/50">There are no comments to manage yet.</p> : null}

      <div className="space-y-4">
        {rootComments.map((comment) => {
          const replies = comments.filter((reply) => reply.parent_comment_id === comment.id);
          const replyText = replyDrafts[comment.id] ?? "";
          return (
            <div key={comment.id}>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <TrackCommentCard comment={comment} pinned={pinnedCommentId === comment.id} />
                </div>
                <PinCommentButton
                  isPinned={pinnedCommentId === comment.id}
                  busy={busyKey === `pin:${comment.id}`}
                  disabled={busyKey !== null}
                  onClick={() => void togglePin(comment)}
                />
              </div>
              <form onSubmit={(event) => void replyToComment(event, comment.id)} className="ml-4 mt-3 border-l-2 border-[var(--accent)]/35 pl-4">
                <label htmlFor={`artist-reply-${trackId}-${comment.id}`} className="mb-2 block text-sm font-medium text-[var(--accent)]">
                  Reply as artist
                </label>
                <textarea
                  id={`artist-reply-${trackId}-${comment.id}`}
                  value={replyText}
                  onChange={(event) => setReplyDrafts((current) => ({ ...current, [comment.id]: event.target.value }))}
                  maxLength={1000}
                  rows={2}
                  className="w-full resize-y border border-[var(--accent)]/25 bg-white/[0.035] px-3 py-2 text-sm text-white focus:border-[var(--accent)] focus:outline-none"
                />
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="text-xs text-white/40">{replyText.length}/1000</span>
                  <button
                    type="submit"
                    disabled={!replyText.trim() || busyKey !== null}
                    className="inline-flex items-center gap-2 bg-[var(--accent)] px-3 py-2 text-sm font-semibold text-[var(--button-text)] disabled:opacity-50"
                  >
                    <Send size={14} />
                    {busyKey === `reply:${comment.id}` ? "Posting…" : "Reply"}
                  </button>
                </div>
              </form>
              {replies.length ? (
                <div className="ml-4 mt-3 space-y-3 border-l-2 border-[var(--accent)]/25 pl-4 sm:ml-8">
                  {replies.map((reply) => (
                    <div key={reply.id} className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <TrackCommentCard comment={reply} pinned={pinnedCommentId === reply.id} />
                      </div>
                      <PinCommentButton
                        isPinned={pinnedCommentId === reply.id}
                        busy={busyKey === `pin:${reply.id}`}
                        disabled={busyKey !== null}
                        onClick={() => void togglePin(reply)}
                      />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function PinCommentButton({
  isPinned,
  busy,
  disabled,
  onClick,
}: {
  isPinned: boolean;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={isPinned}
      onClick={onClick}
      className={`shrink-0 border px-3 py-2 text-xs font-semibold disabled:opacity-50 ${
        isPinned
          ? "border-[var(--accent)]/40 bg-[var(--accent)]/10 text-[var(--accent)]"
          : "border-white/10 text-white/60 hover:border-[var(--accent)]/30 hover:text-[var(--accent)]"
      }`}
      aria-label={isPinned ? "Unpin this comment" : "Pin this comment"}
    >
      {busy ? "Saving…" : isPinned ? "Unpin" : "Pin"}
    </button>
  );
}
