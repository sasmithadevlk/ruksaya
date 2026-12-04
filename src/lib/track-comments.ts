import { z } from "zod";

export const trackCommentSchema = z.object({
  id: z.string().uuid(),
  track_id: z.string().uuid(),
  parent_comment_id: z.string().uuid().nullable(),
  author_name: z.string(),
  body: z.string(),
  is_artist: z.boolean(),
  created_at: z.string(),
});

export const trackCommentsSchema = z.array(trackCommentSchema);

export const pinnedCommentSchema = z.object({
  comment_id: z.string().uuid(),
});

export type TrackComment = z.infer<typeof trackCommentSchema>;
