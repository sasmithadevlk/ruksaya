"use client";

import { BookOpen, Check, Edit3, Heart, PenLine, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BLOG_POST_COLUMNS,
  blogPostRowSchema,
  sortBlogPosts,
  type BlogPost,
  type BlogSortMode,
} from "@/lib/blog";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

function formatPostDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function BlogFeed({
  posts: initialPosts,
  databaseConfigured,
  loadError,
  rankingError,
  rankingNow,
}: {
  posts: BlogPost[];
  databaseConfigured: boolean;
  loadError: string | null;
  rankingError: string | null;
  rankingNow: number;
}) {
  const [posts, setPosts] = useState(initialPosts);
  const [userId, setUserId] = useState<string | null>(null);
  const [likesState, setLikesState] = useState<{ userId: string; ids: Set<string> } | null>(null);
  const [likeBusyId, setLikeBusyId] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(databaseConfigured);
  const [authError, setAuthError] = useState("");
  const [likeError, setLikeError] = useState("");
  const [sortMode, setSortMode] = useState<BlogSortMode>("trending");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<BlogPost | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const postIdsKey = posts.map((post) => post.id).join(",");
  const likedPostIds = likesState?.userId === userId ? likesState.ids : new Set<string>();
  const sortedPosts = useMemo(() => sortBlogPosts(posts, sortMode, rankingNow), [posts, rankingNow, sortMode]);

  useEffect(() => {
    if (!databaseConfigured) return;

    let active = true;
    const supabase = createSupabaseBrowserClient();

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setUserId(session?.user.id ?? null);
    });

    void supabase.auth.getUser()
      .then(({ data, error: authResultError }) => {
        if (
          authResultError
          && authResultError.name !== "AuthSessionMissingError"
          && authResultError.message !== "Auth session missing!"
        ) {
          throw new Error(`Could not check your sign-in: ${authResultError.message}`);
        }
        if (active) setUserId(data.user?.id ?? null);
      })
      .catch((reason: unknown) => {
        if (active) setAuthError(reason instanceof Error ? reason.message : String(reason));
        console.error("RUSKAYA blog sign-in state could not be loaded", reason);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [databaseConfigured]);

  useEffect(() => {
    const likeOwnerId = userId;
    if (!databaseConfigured || rankingError || !likeOwnerId || !postIdsKey) return;
    const activeUserId = likeOwnerId;

    let active = true;
    const supabase = createSupabaseBrowserClient();
    async function loadLikedPosts() {
      try {
        const { data, error: resultError } = await supabase
          .from("blog_post_likes")
          .select("post_id")
          .in("post_id", postIdsKey.split(","));
        if (resultError) throw new Error(resultError.message);
        if (active) setLikesState({ userId: activeUserId, ids: new Set((data ?? []).map((row) => row.post_id)) });
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : String(reason);
        if (active) setLikeError(`Could not load your blog likes: ${message}`);
        console.error("RUSKAYA blog likes could not be loaded", reason);
      }
    }

    void loadLikedPosts();

    return () => {
      active = false;
    };
  }, [databaseConfigured, postIdsKey, rankingError, userId]);

  function openNewPost() {
    setEditingPost(null);
    setTitle("");
    setBody("");
    setError("");
    setNotice("");
    setEditorOpen(true);
  }

  function openEditPost(post: BlogPost) {
    setEditingPost(post);
    setTitle(post.title);
    setBody(post.body);
    setError("");
    setNotice("");
    setEditorOpen(true);
  }

  function closeEditor() {
    if (busy) return;
    setEditorOpen(false);
    setEditingPost(null);
    setError("");
  }

  async function savePost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanTitle = title.trim();
    const cleanBody = body.trim();

    if (!userId) {
      setError("Sign in before publishing a post.");
      return;
    }
    if (cleanTitle.length < 1 || cleanTitle.length > 120) {
      setError("Titles must be between 1 and 120 characters.");
      return;
    }
    if (cleanBody.length < 1 || cleanBody.length > 20000) {
      setError("Post text must be between 1 and 20,000 characters.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");
    try {
      const supabase = createSupabaseBrowserClient();
      const result = editingPost
        ? await supabase
          .from("blog_posts")
          .update({ title: cleanTitle, body: cleanBody })
          .eq("id", editingPost.id)
          .eq("author_id", userId)
          .select(BLOG_POST_COLUMNS)
          .single()
        : await supabase
          .from("blog_posts")
          .insert({ title: cleanTitle, body: cleanBody })
          .select(BLOG_POST_COLUMNS)
          .single();

      if (result.error) throw new Error(result.error.message);
      const parsedPost = blogPostRowSchema.safeParse(result.data);
      if (!parsedPost.success) throw new Error("Supabase returned invalid saved blog post data.");

      const savedPost: BlogPost = {
        ...parsedPost.data,
        like_count: editingPost?.like_count ?? 0,
        author_follower_count: editingPost?.author_follower_count ?? 0,
      };
      setPosts((current) => {
        const updated = editingPost
          ? current.map((post) => post.id === savedPost.id ? savedPost : post)
          : [savedPost, ...current];
        return updated.sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at));
      });
      setEditorOpen(false);
      setEditingPost(null);
      setTitle("");
      setBody("");
      setNotice(editingPost ? "Your post has been updated." : "Your post is now published.");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(`Could not save your post: ${message}`);
      console.error("RUSKAYA blog post save failed", reason);
    } finally {
      setBusy(false);
    }
  }

  async function deletePost(post: BlogPost) {
    if (!userId) return;
    setDeletingPostId(post.id);
    setError("");
    setNotice("");
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: deleteError } = await supabase
        .from("blog_posts")
        .delete()
        .eq("id", post.id)
        .eq("author_id", userId)
        .select("id")
        .maybeSingle();
      if (deleteError) throw new Error(deleteError.message);
      if (!data) throw new Error("The post was not found or you do not have permission to delete it.");

      setPosts((current) => current.filter((item) => item.id !== post.id));
      setConfirmDeleteId(null);
      setNotice("Your post has been deleted.");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(`Could not delete your post: ${message}`);
      console.error("RUSKAYA blog post deletion failed", reason);
    } finally {
      setDeletingPostId(null);
    }
  }

  async function toggleLike(post: BlogPost) {
    if (!userId || rankingError) return;
    const wasLiked = likedPostIds.has(post.id);
    setLikeBusyId(post.id);
    setLikeError("");
    try {
      const supabase = createSupabaseBrowserClient();
      if (wasLiked) {
        const { data, error: deleteError } = await supabase
          .from("blog_post_likes")
          .delete()
          .eq("post_id", post.id)
          .select("post_id")
          .maybeSingle();
        if (deleteError) throw new Error(deleteError.message);
        if (!data) throw new Error("Your like could not be found or removed.");
      } else {
        const { error: insertError } = await supabase
          .from("blog_post_likes")
          .insert({ post_id: post.id });
        if (insertError) throw new Error(insertError.message);
      }

      setLikesState((current) => {
        const next = current?.userId === userId ? new Set(current.ids) : new Set<string>();
        if (wasLiked) next.delete(post.id);
        else next.add(post.id);
        return { userId, ids: next };
      });
      setPosts((current) => current.map((item) => item.id === post.id
        ? { ...item, like_count: Math.max(0, item.like_count + (wasLiked ? -1 : 1)) }
        : item));
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setLikeError(`Could not update your blog like: ${message}`);
      console.error("RUSKAYA blog like update failed", reason);
    } finally {
      setLikeBusyId(null);
    }
  }

  const canPublish = databaseConfigured && !loadError && Boolean(userId);

  return (
    <main className="ruskaya-page min-h-dvh px-5 pb-20 pt-6 sm:px-8 md:px-12">
      <div className="mx-auto max-w-5xl">
        <header className="mb-14 flex flex-wrap items-center justify-between gap-5 border-b border-white/15 pb-5">
          <Link href="/" className="text-sm font-bold tracking-[0.24em]">RUSKAYA</Link>
          <nav aria-label="Main navigation" className="flex items-center gap-2 sm:gap-5">
            <Link href="/" className="px-2 py-2 text-sm text-white/65">Discover</Link>
            <Link href="/blog" aria-current="page" className="px-2 py-2 text-sm font-semibold">Blog</Link>
            {userId ? (
              <Link href="/listener-dashboard" className="px-2 py-2 text-sm text-white/65">Library</Link>
            ) : (
              <Link href="/login" className="px-2 py-2 text-sm text-white/65">Sign in</Link>
            )}
          </nav>
        </header>

        <section className="mb-12 grid gap-8 border-b border-white/15 pb-10 md:grid-cols-[1fr_auto] md:items-end">
          <div>
            <p className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-[var(--accent)]">
              <BookOpen size={15} /> RUSKAYA / Journal
            </p>
            <h1 className="max-w-3xl text-4xl font-semibold leading-[1.05] tracking-tight sm:text-5xl md:text-6xl">
              The stories behind the sound.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-white/65">
              Notes, ideas, and stories shared by the people who make up the RUSKAYA community.
            </p>
          </div>
          {databaseConfigured && !loadError ? (
            authLoading ? (
              <span className="text-sm text-white/55">Checking your account…</span>
            ) : canPublish ? (
              <button
                type="button"
                onClick={openNewPost}
                className="inline-flex min-h-11 items-center justify-center gap-2 border border-white/25 px-5 text-sm font-semibold"
              >
                <PenLine size={16} /> Write a post
              </button>
            ) : (
              <Link href="/login" className="inline-flex min-h-11 items-center justify-center gap-2 border border-white/25 px-5 text-sm font-semibold">
                <PenLine size={16} /> Sign in to write
              </Link>
            )
          ) : null}
        </section>

        {authError ? <p role="alert" className="mb-6 border border-white/20 p-4 text-sm">{authError}</p> : null}
        {loadError ? <p role="alert" className="mb-6 border border-white/20 p-4 text-sm">{loadError}</p> : null}
        {rankingError ? <p role="alert" className="mb-6 border border-white/20 p-4 text-sm">{rankingError}</p> : null}
        {likeError ? <p role="alert" className="mb-6 border border-white/20 p-4 text-sm">{likeError}</p> : null}
        {!databaseConfigured ? (
          <p role="status" className="mb-6 border border-white/20 p-4 text-sm text-white/70">
            Blog posts will appear here after Supabase is configured.
          </p>
        ) : null}
        {notice ? <p role="status" className="mb-6 flex items-center gap-2 text-sm"><Check size={16} />{notice}</p> : null}
        {error && !editorOpen ? <p role="alert" className="mb-6 border border-white/20 p-4 text-sm">{error}</p> : null}

        {editorOpen ? (
          <section aria-labelledby="blog-editor-title" className="mb-10 border border-white/20 bg-white/[0.03] p-5 backdrop-blur-xl sm:p-7">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/55">{editingPost ? "Edit post" : "New story"}</p>
                <h2 id="blog-editor-title" className="mt-2 text-2xl font-semibold">
                  {editingPost ? "Update your post" : "Share something with the community"}
                </h2>
              </div>
              <button type="button" onClick={closeEditor} disabled={busy} className="grid h-10 w-10 shrink-0 place-items-center border border-white/20 disabled:opacity-40" aria-label="Close editor">
                <X size={17} />
              </button>
            </div>
            <form onSubmit={(event) => void savePost(event)} className="space-y-5">
              <label className="block space-y-2 text-sm font-medium">
                Title
                <input
                  type="text"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  maxLength={120}
                  required
                  className="min-h-12 w-full border border-white/20 bg-transparent px-4 text-base"
                  placeholder="Give your story a title"
                />
                <span className="block text-right text-xs text-white/50">{title.length}/120</span>
              </label>
              <label className="block space-y-2 text-sm font-medium">
                Story
                <textarea
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                  maxLength={20000}
                  minLength={1}
                  required
                  rows={10}
                  className="w-full resize-y border border-white/20 bg-transparent px-4 py-3 text-base leading-7"
                  placeholder="What would you like to share?"
                />
                <span className="block text-right text-xs text-white/50">{body.length}/20,000</span>
              </label>
              {error ? <p role="alert" className="border border-white/20 p-3 text-sm">{error}</p> : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-white/55">Posts are published immediately and visible to everyone.</p>
                <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center gap-2 border border-white/30 px-5 text-sm font-semibold disabled:opacity-50">
                  <PenLine size={15} /> {busy ? "Publishing…" : editingPost ? "Save changes" : "Publish post"}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <section aria-label="Community blog feed">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-white/15 pb-3">
            <h2 className="text-xl font-semibold">Community stories</h2>
            <span className="text-xs text-white/50">{posts.length} {posts.length === 1 ? "post" : "posts"}</span>
          </div>
          <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Sort blog posts">
            {([
              ["trending", "Trending"],
              ["liked", "Most liked"],
              ["newest", "Newest"],
              ["artists", "Artist reach"],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={sortMode === mode}
                onClick={() => setSortMode(mode)}
                className={`min-h-10 border px-4 text-xs font-semibold transition ${sortMode === mode ? "border-white/60 bg-white/[0.08]" : "border-white/15 text-white/60 hover:bg-white/[0.04]"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {sortedPosts.length ? (
            <div className="divide-y divide-white/15">
              {sortedPosts.map((post) => (
                <article key={post.id} className="py-8 sm:py-10">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/55">
                    <span className="font-semibold text-white/85">{post.author_name}</span>
                    <span aria-hidden="true">/</span>
                    <time dateTime={post.created_at}>{formatPostDate(post.created_at)}</time>
                    {post.updated_at !== post.created_at ? <span>Updated</span> : null}
                  </div>
                  <h3 className="mt-3 max-w-3xl text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">{post.title}</h3>
                  <div className="mt-4 max-w-3xl whitespace-pre-wrap break-words text-sm leading-7 text-white/75 sm:text-base">
                    {post.body}
                  </div>
                  <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3 text-xs text-white/55">
                    <span>{post.like_count} {post.like_count === 1 ? "like" : "likes"}</span>
                    {post.author_follower_count ? (
                      <span>{post.author_follower_count} {post.author_follower_count === 1 ? "artist follower" : "artist followers"}</span>
                    ) : null}
                    {userId ? (
                      <button
                        type="button"
                        onClick={() => void toggleLike(post)}
                        disabled={likeBusyId === post.id || Boolean(rankingError)}
                        aria-pressed={likedPostIds.has(post.id)}
                        className="inline-flex min-h-9 items-center gap-2 border border-white/20 px-3 font-semibold text-white/80 hover:bg-white/[0.05] disabled:opacity-40"
                      >
                        <Heart size={14} fill={likedPostIds.has(post.id) ? "currentColor" : "none"} />
                        {likeBusyId === post.id ? "Updating…" : likedPostIds.has(post.id) ? "Liked" : "Like"}
                      </button>
                    ) : (
                      <Link href="/login" className="inline-flex min-h-9 items-center gap-2 border border-white/20 px-3 font-semibold text-white/80 hover:bg-white/[0.05]">
                        <Heart size={14} /> Sign in to like
                      </Link>
                    )}
                  </div>
                  {userId === post.author_id ? (
                    <div className="mt-5 flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => openEditPost(post)} className="inline-flex min-h-10 items-center gap-2 border border-white/20 px-3 text-xs font-medium">
                        <Edit3 size={14} /> Edit
                      </button>
                      {confirmDeleteId === post.id ? (
                        <>
                          <span className="text-xs text-white/65">Delete this post?</span>
                          <button
                            type="button"
                            onClick={() => void deletePost(post)}
                            disabled={deletingPostId === post.id}
                            className="inline-flex min-h-10 items-center gap-2 border border-white/30 px-3 text-xs font-semibold disabled:opacity-50"
                          >
                            <Trash2 size={14} /> {deletingPostId === post.id ? "Deleting…" : "Confirm"}
                          </button>
                          <button type="button" onClick={() => setConfirmDeleteId(null)} disabled={deletingPostId === post.id} className="inline-flex min-h-10 items-center gap-2 border border-white/20 px-3 text-xs disabled:opacity-50">
                            <X size={14} /> Keep post
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setConfirmDeleteId(post.id)} className="inline-flex min-h-10 items-center gap-2 border border-white/20 px-3 text-xs font-medium">
                          <Trash2 size={14} /> Delete
                        </button>
                      )}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          ) : loadError || !databaseConfigured ? null : (
            <div className="border border-white/15 px-5 py-12 text-center">
              <BookOpen size={24} className="mx-auto text-white/55" />
              <p className="mt-4 font-medium">No stories yet</p>
              <p className="mt-1 text-sm text-white/55">Be the first to share something with the community.</p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
