import { Pin } from "lucide-react";
import type { TrackComment } from "@/lib/track-comments";

export function TrackCommentCard({
  comment,
  pinned = false,
}: {
  comment: TrackComment;
  pinned?: boolean;
}) {
  return (
    <article
      className={`border p-4 backdrop-blur-lg ${
        comment.is_artist
          ? "border-[var(--accent)]/35 bg-[var(--accent)]/[0.09]"
          : pinned
            ? "border-[var(--accent)]/35 bg-[var(--accent)]/[0.07]"
            : "border-white/10 bg-white/[0.035]"
      }`}
    >
      <header className="mb-2 flex flex-wrap items-center gap-2">
        <span className={`min-w-0 break-words text-sm font-semibold ${comment.is_artist ? "text-[var(--accent)]" : "text-white/75"}`}>
          {comment.author_name}
        </span>
        {comment.is_artist ? (
          <span className="border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
            Artist
          </span>
        ) : null}
        {pinned ? (
          <span className="inline-flex items-center gap-1 border border-[var(--accent)]/35 bg-[var(--accent)]/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
            <Pin size={11} />
            Pinned by artist
          </span>
        ) : null}
        {comment.parent_comment_id ? <span className="text-[10px] uppercase tracking-wider text-white/40">Reply</span> : null}
        <time className="ml-auto text-[11px] text-white/40" dateTime={comment.created_at}>
          {new Date(comment.created_at).toLocaleDateString()}
        </time>
      </header>
      <p className="whitespace-pre-wrap break-words text-sm leading-6 text-white/80">{comment.body}</p>
    </article>
  );
}
