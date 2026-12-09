"use client";

import { Heart, MessageCircle, Send } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState, type FormEvent } from "react";
import { TrackCommentCard } from "@/components/track-comment-card";
import type { CatalogTrack } from "@/lib/catalog";
import {
  pinnedCommentSchema,
  trackCommentSchema,
  trackCommentsSchema,
  type TrackComment,
} from "@/lib/track-comments";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { TASTE_CHANGE_EVENT } from "@/lib/recommendations";

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

export function TrackEngagement({
  track,
  showLike = true,
}: {
  track: CatalogTrack;
  showLike?: boolean;
}) {
  const idPrefix = useId();
  const titleId = `${idPrefix}-track-comments-title`;
  const commentFieldId = `${idPrefix}-song-comment`;
  const [userId, setUserId] = useState<string | null>(null);
  const [isLiked, setIsLiked] = useState(false);
  const [isArtistOwner, setIsArtistOwner] = useState(false);
  const [comments, setComments] = useState<TrackComment[]>([]);
  const [pinnedCommentId, setPinnedCommentId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"like" | "comment" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadEngagement() {
      setLoading(true);
      setError("");
      try {
        const supabase = createSupabaseBrowserClient();
        const [authResult, commentsResult, pinResult] = await Promise.all([
          supabase.auth.getUser(),
          supabase
            .from("track_comments")
            .select("id,track_id,parent_comment_id,author_name,body,is_artist,created_at")
            .eq("track_id", track.id)
            .order("created_at", { ascending: true }),
          supabase
            .from("track_comment_pins")
            .select("comment_id")
            .eq("track_id", track.id)
            .maybeSingle(),
        ]);

        if (
          authResult.error
          && authResult.error.name !== "AuthSessionMissingError"
          && authResult.error.message !== "Auth session missing!"
        ) {
          throw new Error(`Could not check your sign-in: ${authResult.error.message}`);
        }
        if (commentsResult.error) throw new Error(`Could not load comments: ${commentsResult.error.message}`);
        if (pinResult.error) throw new Error(`Could not load the artist's pinned comment: ${pinResult.error.message}`);

        const parsedComments = trackCommentsSchema.safeParse(commentsResult.data);
        if (!parsedComments.success) throw new Error("The comment data returned by Supabase is invalid.");
        const parsedPin = pinResult.data === null
          ? null
          : pinnedCommentSchema.safeParse(pinResult.data);
        if (parsedPin !== null && !parsedPin.success) throw new Error("The pinned comment data returned by Supabase is invalid.");
        const currentPinnedCommentId = parsedPin?.success ? parsedPin.data.comment_id : null;

        const currentUserId = authResult.data.user?.id ?? null;
        let liked = false;
        let isOwner = false;

        if (currentUserId) {
          const [likeResult, ownerResult] = await Promise.all([
            supabase
              .from("track_likes")
              .select("track_id")
              .eq("track_id", track.id)
              .maybeSingle(),
            supabase
              .from("artists")
              .select("id")
              .eq("id", track.artistId)
              .eq("owner_id", currentUserId)
              .maybeSingle(),
          ]);
          if (likeResult.error) throw new Error(`Could not check your song like: ${likeResult.error.message}`);
          if (ownerResult.error) throw new Error(`Could not check Artist Studio access: ${ownerResult.error.message}`);
          liked = likeResult.data !== null;
          isOwner = ownerResult.data !== null;
        }

        if (active) {
          setUserId(currentUserId);
          setIsLiked(liked);
          setIsArtistOwner(isOwner);
          setComments(parsedComments.data);
          setPinnedCommentId(currentPinnedCommentId);
        }
      } catch (reason) {
        if (active) setError(errorText(reason));
        console.error("RUSKAYA track engagement could not be loaded", reason);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadEngagement();
    return () => {
      active = false;
    };
  }, [track.artistId, track.id]);

  async function toggleLike() {
    if (!userId) return;
    setBusy("like");
    setError("");
    try {
      const supabase = createSupabaseBrowserClient();
      if (isLiked) {
        const { data, error: removeError } = await supabase
          .from("track_likes")
          .delete()
          .eq("track_id", track.id)
          .select("track_id")
          .maybeSingle();
        if (removeError) throw new Error(removeError.message);
        if (!data) throw new Error("The song like was not found or could not be removed.");
      } else {
        const { error: likeError } = await supabase.from("track_likes").insert({ track_id: track.id });
        if (likeError) throw new Error(likeError.message);
      }
      setIsLiked(!isLiked);
      window.dispatchEvent(new Event(TASTE_CHANGE_EVENT));
    } catch (reason) {
      setError(`Could not update your song like: ${errorText(reason)}`);
      console.error("RUSKAYA song like update failed", reason);
    } finally {
      setBusy(null);
    }
  }

  async function addComment(event: FormEvent<HTMLFormElement>, parentCommentId: string | null) {
    event.preventDefault();
    const body = (parentCommentId ? replyText : commentText).trim();
    if (!userId || !body) return;
    if (body.length > 1000) {
      setError("Comments must be 1,000 characters or fewer.");
      return;
    }

    setBusy("comment");
    setError("");
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: commentError } = await supabase
        .from("track_comments")
        .insert({ track_id: track.id, parent_comment_id: parentCommentId, body })
        .select("id,track_id,parent_comment_id,author_name,body,is_artist,created_at")
        .single();
      if (commentError) throw new Error(commentError.message);

      const parsedComment = trackCommentSchema.safeParse(data);
      if (!parsedComment.success) throw new Error("The saved comment returned by Supabase is invalid.");
      setComments((current) => [...current, parsedComment.data]);
      if (parentCommentId) {
        setReplyText("");
        setReplyToId(null);
      } else {
        setCommentText("");
      }
    } catch (reason) {
      const message = errorText(reason);
      setError(
        parentCommentId && message.includes("Only the track artist can reply to comments.")
          ? "Listener replies are not enabled in Supabase yet. Apply migration 202612040007_listener_comment_replies.sql."
          : `Could not post your comment: ${message}`,
      );
      console.error("RUSKAYA track comment submission failed", reason);
    } finally {
      setBusy(null);
    }
  }

  const rootComments = comments.filter((comment) => comment.parent_comment_id === null);

  return (
    <section className="mt-8 border-t border-white/10 pt-7" aria-labelledby={titleId}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Community</p>
          <h2 id={titleId} className="mt-1 flex items-center gap-2 text-xl font-semibold">
            <MessageCircle size={19} />
            Song discussion
          </h2>
        </div>
        {showLike ? (
          <button
            type="button"
            disabled={!userId || loading || busy !== null}
            aria-pressed={isLiked}
            onClick={() => void toggleLike()}
            className="inline-flex items-center gap-2 border border-[var(--accent)]/30 bg-white/[0.04] px-4 py-2 text-sm font-semibold text-[var(--accent)] backdrop-blur-lg transition hover:bg-[var(--accent)]/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Heart size={17} fill={isLiked ? "currentColor" : "none"} />
            {isLiked ? "Liked" : "Like song"}
          </button>
        ) : null}
      </div>

      {error ? <p role="alert" className="mb-4 border border-red-300/30 bg-red-500/10 p-3 text-sm text-red-100">{error}</p> : null}

      {!loading && userId && isArtistOwner ? (
        <p className="mb-6 border border-[var(--accent)]/25 bg-[var(--accent)]/[0.06] p-4 text-sm text-white/70 backdrop-blur-lg">
          Artist replies and comment pins are managed in the <Link href="/artist-studio#your-tracks" className="font-semibold text-[var(--accent)] hover:underline">Artist Studio</Link>.
        </p>
      ) : !loading && userId ? (
        <form onSubmit={(event) => void addComment(event, null)} className="mb-6 border border-white/10 bg-white/[0.035] p-4 backdrop-blur-lg">
          <label htmlFor={commentFieldId} className="mb-2 block text-sm font-medium">Add a comment</label>
          <textarea
            id={commentFieldId}
            value={commentText}
            onChange={(event) => setCommentText(event.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="Share a thought about this song…"
            className="w-full resize-y border border-white/15 bg-black/10 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-xs text-white/40">{commentText.length}/1000</span>
            <button
              type="submit"
              disabled={!commentText.trim() || busy !== null}
              className="inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--button-text)] disabled:opacity-50"
            >
              <Send size={15} />
              Post comment
            </button>
          </div>
        </form>
      ) : !loading ? (
        <p className="mb-6 border border-white/10 bg-white/[0.035] p-4 text-sm text-white/65 backdrop-blur-lg">
          <Link href="/login" className="font-semibold text-[var(--accent)] hover:underline">Sign in</Link> to like this song or comment and reply in the discussion.
        </p>
      ) : null}

      {loading ? <p className="py-4 text-sm text-white/50">Loading discussion…</p> : null}
      {!loading && !error && !rootComments.length ? <p className="py-4 text-sm text-white/50">No comments yet. Start the conversation.</p> : null}

      <div className="space-y-4">
        {rootComments.map((comment) => {
          const replies = comments.filter((reply) => reply.parent_comment_id === comment.id);
          return (
            <div key={comment.id}>
              <TrackCommentCard comment={comment} pinned={pinnedCommentId === comment.id} />
              {!isArtistOwner && userId ? (
                <div className="mt-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      setReplyToId(replyToId === comment.id ? null : comment.id);
                      setReplyText("");
                    }}
                    className="text-xs font-semibold text-[var(--accent)] transition hover:text-white disabled:opacity-50"
                  >
                    {replyToId === comment.id ? "Cancel reply" : "Reply"}
                  </button>
                  {replyToId === comment.id ? (
                    <form
                      onSubmit={(event) => void addComment(event, comment.id)}
                      className="mt-3 border border-white/10 bg-white/[0.035] p-4 backdrop-blur-lg"
                    >
                      <label htmlFor={`${idPrefix}-reply-${comment.id}`} className="mb-2 block text-sm font-medium">
                        Reply as a listener
                      </label>
                      <textarea
                        id={`${idPrefix}-reply-${comment.id}`}
                        value={replyText}
                        onChange={(event) => setReplyText(event.target.value)}
                        maxLength={1000}
                        rows={2}
                        placeholder="Write a reply…"
                        className="w-full resize-y border border-white/15 bg-black/10 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-[var(--accent)] focus:outline-none"
                      />
                      <div className="mt-3 flex items-center justify-between gap-3">
                        <span className="text-xs text-white/40">{replyText.length}/1000</span>
                        <button
                          type="submit"
                          disabled={!replyText.trim() || busy !== null}
                          className="inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--button-text)] disabled:opacity-50"
                        >
                          <Send size={15} />
                          Post reply
                        </button>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : null}
              {replies.length ? (
                <div className="ml-5 mt-3 space-y-3 border-l-2 border-[var(--accent)]/35 pl-4 sm:ml-8">
                  {replies.map((reply) => (
                    <TrackCommentCard key={reply.id} comment={reply} pinned={pinnedCommentId === reply.id} />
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
