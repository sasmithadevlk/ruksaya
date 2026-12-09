import { z } from "zod";

export const BLOG_POST_COLUMNS = "id,author_id,author_name,title,body,created_at,updated_at";

export const blogPostRowSchema = z.object({
  id: z.string().uuid(),
  author_id: z.string().uuid(),
  author_name: z.string().min(1).max(80),
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(20000),
  created_at: z.string().datetime({ offset: true }),
  updated_at: z.string().datetime({ offset: true }),
});

export const blogPostSchema = blogPostRowSchema.extend({
  like_count: z.coerce.number().int().nonnegative(),
  author_follower_count: z.coerce.number().int().nonnegative(),
});

export const blogPostsSchema = z.array(blogPostSchema);

export type BlogPost = z.infer<typeof blogPostSchema>;
export type BlogSortMode = "trending" | "liked" | "newest" | "artists";

export function sortBlogPosts(posts: readonly BlogPost[], mode: BlogSortMode, now: number) {
  return [...posts].sort((left, right) => {
    if (mode === "newest") {
      return Date.parse(right.created_at) - Date.parse(left.created_at);
    }

    if (mode === "liked") {
      return right.like_count - left.like_count
        || right.author_follower_count - left.author_follower_count
        || Date.parse(right.created_at) - Date.parse(left.created_at);
    }

    if (mode === "artists") {
      return right.author_follower_count - left.author_follower_count
        || right.like_count - left.like_count
        || Date.parse(right.created_at) - Date.parse(left.created_at);
    }

    return getBlogPostScore(right, now) - getBlogPostScore(left, now)
      || Date.parse(right.created_at) - Date.parse(left.created_at);
  });
}

function getBlogPostScore(post: BlogPost, now: number) {
  const ageHours = Math.max(0, (now - Date.parse(post.created_at)) / 3_600_000);
  const likesScore = Math.log1p(post.like_count) * 2;
  const artistReachScore = Math.log1p(post.author_follower_count) * 1.5;
  const freshnessScore = 5 * Math.exp(-ageHours / 72);
  return likesScore + artistReachScore + freshnessScore;
}
