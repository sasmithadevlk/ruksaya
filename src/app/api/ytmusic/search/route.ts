import YTMusic from "ytmusic-api";
import type { YouTubeMusicSong } from "@/lib/youtube-music-types";

let ytmusicPromise: Promise<YTMusic> | null = null;

async function getYTMusicClient() {
  if (!ytmusicPromise) {
    ytmusicPromise = new YTMusic().initialize({
      GL: "US",
      HL: "en",
      cache: { ttl: 60_000, size: 50 },
      retry: { retries: 1, delay: 300 },
      timeout: 10_000,
    });
  }

  try {
    return await ytmusicPromise;
  } catch (reason) {
    ytmusicPromise = null;
    throw reason;
  }
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (query.length < 2 || query.length > 100) {
    return Response.json({ error: "Search terms must be between 2 and 100 characters." }, { status: 400 });
  }

  try {
    const ytmusic = await getYTMusicClient();
    const songs = await ytmusic.searchSongs(query, { limit: 8 });

    return Response.json({
      songs: songs.map((song): YouTubeMusicSong => ({
        videoId: song.videoId,
        title: song.name,
        artist: song.artist.name,
        artistSourceId: song.artist.artistId,
        album: song.album?.name ?? null,
        durationSeconds: song.duration,
        explicit: song.explicit,
        thumbnailUrl: song.thumbnails[song.thumbnails.length - 1]?.url ?? null,
        url: `https://music.youtube.com/watch?v=${encodeURIComponent(song.videoId)}`,
      })),
    });
  } catch (reason) {
    console.error("RUSKAYA YouTube Music search failed", reason);
    return Response.json({ error: "YouTube Music search is temporarily unavailable." }, { status: 502 });
  }
}
