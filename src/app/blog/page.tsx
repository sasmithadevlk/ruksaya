import type { Metadata } from "next";
import { Suspense } from "react";
import { io } from "next/cache";
import { BlogFeed } from "@/components/blog-feed";
import {
  BLOG_POST_COLUMNS,
  blogPostRowSchema,
  blogPostsSchema,
} from "@/lib/blog";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Community Blog | RUSKAYA",
  description: "Stories, ideas, and updates from the RUSKAYA music community.",
};

const migrationMessage = "The blog feed is not ready yet. Apply migration 202612090001_public_blog_posts.sql in Supabase.";
const rankingMigrationMessage = "Blog likes and ranking are unavailable. Apply migration 202612090002_blog_ranking_and_likes.sql in Supabase.";

export default function BlogPage() {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-white/60">Loading the community blog…</main>}>
      <BlogPageContent />
    </Suspense>
  );
}

async function BlogPageContent() {
  await io();
  const databaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );

  if (!databaseConfigured) {
    return <BlogFeed posts={[]} databaseConfigured={false} loadError={null} rankingError={null} rankingNow={0} />;
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("blog_posts")
    .select(BLOG_POST_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error("RUSKAYA blog feed could not be loaded", error);
    const message = error.code === "42P01" || error.code === "PGRST205"
      ? migrationMessage
      : "Could not load blog posts. Please refresh the page and try again.";
    return <BlogFeed posts={[]} databaseConfigured loadError={message} rankingError={null} rankingNow={0} />;
  }

  const parsedRows = blogPostRowSchema.array().safeParse(data ?? []);
  if (!parsedRows.success) {
    console.error("RUSKAYA blog feed returned invalid data", parsedRows.error);
    return <BlogFeed posts={[]} databaseConfigured loadError="The blog returned invalid post data. Please try again later." rankingError={null} rankingNow={0} />;
  }
  const rankingNow = parsedRows.data[0] ? Date.parse(parsedRows.data[0].created_at) : 0;

  const { data: statsData, error: statsError } = await supabase.rpc("get_blog_post_stats", {
    p_post_ids: parsedRows.data.map((post) => post.id),
  });
  let rankingError: string | null = null;
  let statsByPostId = new Map<string, { like_count: number; author_follower_count: number }>();

  if (statsError) {
    console.error("RUSKAYA blog ranking stats could not be loaded", statsError);
    rankingError = ["PGRST202", "PGRST205", "42883", "42P01"].includes(statsError.code)
      ? rankingMigrationMessage
      : "Could not load blog ranking statistics. Likes and ranking may be unavailable.";
  } else {
    const statsSchema = blogPostsSchema.element.pick({
      id: true,
      like_count: true,
      author_follower_count: true,
    }).array();
    const parsedStats = statsSchema.safeParse(statsData ?? []);
    if (!parsedStats.success) {
      console.error("RUSKAYA blog ranking returned invalid data", parsedStats.error);
      rankingError = "Blog ranking returned invalid data. Likes and ranking may be unavailable.";
    } else {
      statsByPostId = new Map(parsedStats.data.map((stats) => [stats.id, stats]));
    }
  }

  const posts = parsedRows.data.map((post) => ({
    ...post,
    like_count: statsByPostId.get(post.id)?.like_count ?? 0,
    author_follower_count: statsByPostId.get(post.id)?.author_follower_count ?? 0,
  }));
  const parsedPosts = blogPostsSchema.safeParse(posts);
  if (!parsedPosts.success) {
    console.error("RUSKAYA blog feed returned invalid ranked posts", parsedPosts.error);
    return <BlogFeed posts={[]} databaseConfigured loadError="The blog returned invalid post data. Please try again later." rankingError={null} rankingNow={rankingNow} />;
  }

  return (
    <BlogFeed
      posts={parsedPosts.data}
      databaseConfigured
      loadError={null}
      rankingError={rankingError}
      rankingNow={rankingNow}
    />
  );
}
