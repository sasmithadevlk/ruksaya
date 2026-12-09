import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signOutAction } from "@/app/auth/actions";
import { ListenerLibrary } from "@/components/listener-library";
import { getPublishedTracks } from "@/lib/catalog";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const savedTracksSchema = z.array(z.object({
  track_id: z.string().uuid(),
}));
const playlistsSchema = z.array(z.object({
  id: z.string().uuid(),
  name: z.string(),
}));
const playlistTracksSchema = z.array(z.object({
  playlist_id: z.string().uuid(),
  track_id: z.string().uuid(),
}));

export default function ListenerDashboardPage() {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-white/60">Loading your library…</main>}>
      <ListenerDashboardContent />
    </Suspense>
  );
}

async function ListenerDashboardContent() {
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();

  if (!userData.user) redirect("/login?next=%2Flistener-dashboard");
  if (userError) throw new Error(`Could not verify your session: ${userError.message}`);

  const [
    { data: savedRows, error: savedError },
    { data: likedRows, error: likedError },
    { data: followedRows, error: followedError },
    { data: playlistRows, error: playlistsError },
    tracks,
  ] = await Promise.all([
    supabase.from("listener_library").select("track_id").order("created_at", { ascending: false }),
    supabase.from("track_likes").select("track_id").order("created_at", { ascending: false }),
    supabase.from("artist_follows").select("artist_id").order("created_at", { ascending: false }),
    supabase.from("playlists").select("id,name").order("created_at", { ascending: false }),
    getPublishedTracks(),
  ]);
  if (savedError) throw new Error(`Could not load your saved tracks: ${savedError.message}`);
  if (likedError) throw new Error(`Could not load your liked songs: ${likedError.message}`);
  if (followedError) throw new Error(`Could not load the artists you follow: ${followedError.message}`);
  if (playlistsError) throw new Error(`Could not load your playlists: ${playlistsError.message}`);

  const parsedSavedTracks = savedTracksSchema.safeParse(savedRows ?? []);
  if (!parsedSavedTracks.success) throw new Error("Supabase returned invalid saved track data.");
  const parsedLikedTracks = savedTracksSchema.safeParse(likedRows ?? []);
  if (!parsedLikedTracks.success) throw new Error("Supabase returned invalid liked track data.");
  const parsedFollows = z.array(z.object({ artist_id: z.string().uuid() })).safeParse(followedRows ?? []);
  if (!parsedFollows.success) throw new Error("Supabase returned invalid followed artist data.");
  const parsedPlaylists = playlistsSchema.safeParse(playlistRows ?? []);
  if (!parsedPlaylists.success) throw new Error("Supabase returned invalid playlist data.");

  const playlistIds = parsedPlaylists.data.map((playlist) => playlist.id);
  const playlistTrackResult = playlistIds.length
    ? await supabase.from("playlist_tracks").select("playlist_id,track_id").in("playlist_id", playlistIds)
    : { data: [], error: null };
  if (playlistTrackResult.error) throw new Error(`Could not load your playlist tracks: ${playlistTrackResult.error.message}`);
  const parsedPlaylistTracks = playlistTracksSchema.safeParse(playlistTrackResult.data ?? []);
  if (!parsedPlaylistTracks.success) throw new Error("Supabase returned invalid playlist track data.");
  const trackIdsByPlaylist = new Map<string, string[]>();
  for (const item of parsedPlaylistTracks.data) {
    const trackIds = trackIdsByPlaylist.get(item.playlist_id) ?? [];
    trackIds.push(item.track_id);
    trackIdsByPlaylist.set(item.playlist_id, trackIds);
  }

  return (
    <main className="min-h-dvh px-5 py-8 pb-16 md:px-10">
      <div className="mx-auto max-w-6xl">
        <header className="mb-9 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/" className="text-xs font-bold tracking-[0.24em] text-[var(--accent)]">RUSKAYA</Link>
            <p className="mt-6 text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent)]">Listener dashboard</p>
            <h1 className="mt-1 text-3xl font-semibold">Your library</h1>
            <p className="mt-2 text-sm text-white/50">{userData.user.email ?? "Signed-in listener"}</p>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/" className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/[0.05]">Discover music</Link>
            <form action={signOutAction}>
              <button className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/[0.05]">Sign out</button>
            </form>
          </div>
        </header>
        <nav
          aria-label="Library sections"
          className="sticky top-0 z-20 -mx-5 mb-8 flex gap-2 overflow-x-auto border-y border-white/10 bg-[var(--background)]/85 px-5 py-3 backdrop-blur-xl md:static md:mx-0 md:flex-wrap md:rounded-xl md:border md:px-3"
        >
          <a href="#liked-songs" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Liked songs</a>
          <a href="#saved-music" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Saved music</a>
          <a href="#playlists" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Playlists</a>
          <a href="#followed-artists" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Artists</a>
          <Link href="/blog" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Community blog</Link>
          <a href="#explore" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Explore</a>
        </nav>
        <ListenerLibrary
          tracks={tracks}
          savedTrackIds={parsedSavedTracks.data.map((item) => item.track_id)}
          likedTrackIds={parsedLikedTracks.data.map((item) => item.track_id)}
          followedArtistIds={parsedFollows.data.map((item) => item.artist_id)}
          playlists={parsedPlaylists.data.map((playlist) => ({
            ...playlist,
            trackIds: trackIdsByPlaylist.get(playlist.id) ?? [],
          }))}
        />
      </div>
    </main>
  );
}
