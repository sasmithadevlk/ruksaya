import { z } from "zod";

export const musicBrainzCreditsSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("matched"),
    recordingTitle: z.string(),
    recordingUrl: z.string().url(),
    contributors: z.array(z.object({
      id: z.string().uuid(),
      name: z.string(),
      roles: z.array(z.string()),
      disambiguation: z.string().nullable(),
      country: z.string().nullable(),
      entityType: z.string().nullable(),
      url: z.string().url(),
    })),
  }),
  z.object({
    status: z.literal("unmatched"),
    reason: z.enum(["no-exact-match", "ambiguous-match"]),
  }),
]);

export type MusicBrainzTrackCredits = z.infer<typeof musicBrainzCreditsSchema>;

export type MusicBrainzContributor = {
  id: string;
  name: string;
  roles: string[];
  disambiguation: string | null;
  country: string | null;
  entityType: string | null;
  url: string;
};
