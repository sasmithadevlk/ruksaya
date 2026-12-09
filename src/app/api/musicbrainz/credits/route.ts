import { z } from "zod";
import { getMusicBrainzTrackCredits } from "@/lib/musicbrainz";

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const parsed = z.object({
    title: z.string().trim().min(1).max(120),
    artist: z.string().trim().min(1).max(120),
    duration: z.number().int().nonnegative().max(86_400).nullable(),
  }).safeParse({
    title: searchParams.get("title"),
    artist: searchParams.get("artist"),
    duration: searchParams.has("duration") ? Number(searchParams.get("duration")) : null,
  });

  if (!parsed.success) {
    return Response.json({ error: "Song title, artist, or duration is invalid." }, { status: 400 });
  }

  try {
    const credits = await getMusicBrainzTrackCredits(
      parsed.data.title,
      parsed.data.artist,
      parsed.data.duration,
    );
    return Response.json(credits);
  } catch (reason) {
    console.error("RUSKAYA MusicBrainz credit lookup failed", reason);
    return Response.json(
      { error: "MusicBrainz contributor details are temporarily unavailable." },
      { status: 502 },
    );
  }
}
