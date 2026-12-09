"use client";

import { useState, type FormEvent } from "react";
import { Heart, ListMusic, MessageCircle, Plus, Trash2 } from "lucide-react";
import { z } from "zod";
import type { CatalogTrack } from "@/lib/catalog";
import { ArtistFollowButton } from "@/components/artist-follow-button";
import { TrackEngagement } from "@/components/track-engagement";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type ListenerPlaylist = {
  id: string;
  name: string;
  trackIds: string[];
};

type FollowedArtist = {
  id: string;
  name: string;
  avatarUrl: string | null;
};

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

export function ListenerLibrary({
  tracks,
  savedTrackIds,
  likedTrackIds,
  followedArtistIds,
  playlists,
}: {
  tracks: CatalogTrack[];
  savedTrackIds: string[];
  likedTrackIds: string[];
  followedArtistIds: string[];
  playlists: ListenerPlaylist[];
}) {
  const [savedIds, setSavedIds] = useState(() => new Set(savedTrackIds));
  const [likedIds, setLikedIds] = useState(() => new Set(likedTrackIds));
  const [followedIds, setFollowedIds] = useState(() => new Set(followedArtistIds));
  const [playlistItems, setPlaylistItems] = useState(playlists);
  const [playlistName, setPlaylistName] = useState("");
  const [trackSelections, setTrackSelections] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const savedTracks = tracks.filter((track) => savedIds.has(track.id));
  const likedTracks = tracks.filter((track) => likedIds.has(track.id));
  const artistsById = new Map<string, FollowedArtist>();
  for (const track of tracks) {
    if (!artistsById.has(track.artistId)) {
      artistsById.set(track.artistId, {
        id: track.artistId,
        name: track.artist,
        avatarUrl: track.artistAvatarUrl,
      });
    }
  }
  const followedArtists = [...followedIds]
    .map((artistId) => artistsById.get(artistId))
    .filter((artist): artist is FollowedArtist => artist !== undefined);

  async function toggleSaved(track: CatalogTrack) {
    setError("");
    setMessage("");
    const key = `save:${track.id}`;
    setBusyKey(key);
    try {
      const supabase = createSupabaseBrowserClient();
      const isSaved = savedIds.has(track.id);
      if (isSaved) {
        const { data, error: removeError } = await supabase
          .from("listener_library")
          .delete()
          .eq("track_id", track.id)
          .select("track_id")
          .maybeSingle();
        if (removeError) throw new Error(removeError.message);
        if (!data) throw new Error("Saved track not found or you don't have permission to remove it.");
      } else {
        const { error: saveError } = await supabase.from("listener_library").insert({ track_id: track.id });
        if (saveError) throw new Error(saveError.message);
      }

      setSavedIds((current) => {
        const next = new Set(current);
        if (isSaved) next.delete(track.id);
        else next.add(track.id);
        return next;
      });
    } catch (reason) {
      setError(`Could not update your saved music: ${errorText(reason)}`);
      console.error("RUSKAYA listener library update failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  async function toggleLiked(track: CatalogTrack) {
    setError("");
    setMessage("");
    const key = `like:${track.id}`;
    setBusyKey(key);
    try {
      const supabase = createSupabaseBrowserClient();
      const isLiked = likedIds.has(track.id);
      if (isLiked) {
        const { data, error: removeError } = await supabase
          .from("track_likes")
          .delete()
          .eq("track_id", track.id)
          .select("track_id")
          .maybeSingle();
        if (removeError) throw new Error(removeError.message);
        if (!data) throw new Error("Song like not found or you don't have permission to remove it.");
      } else {
        const { error: likeError } = await supabase.from("track_likes").insert({ track_id: track.id });
        if (likeError) throw new Error(likeError.message);
      }

      setLikedIds((current) => {
        const next = new Set(current);
        if (isLiked) next.delete(track.id);
        else next.add(track.id);
        return next;
      });
    } catch (reason) {
      setError(`Could not update your liked songs: ${errorText(reason)}`);
      console.error("RUSKAYA song like update failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  async function createPlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    const parsedName = z.string().trim().min(1).max(60).safeParse(playlistName);
    if (!parsedName.success) {
      setError("Playlist names must be between 1 and 60 characters.");
      return;
    }

    setBusyKey("create-playlist");
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: insertError } = await supabase
        .from("playlists")
        .insert({ name: parsedName.data })
        .select("id,name")
        .single();
      if (insertError) throw new Error(insertError.message);

      const playlistSchema = z.object({ id: z.string().uuid(), name: z.string() });
      const parsedPlaylist = playlistSchema.safeParse(data);
      if (!parsedPlaylist.success) throw new Error("The new playlist returned by Supabase is invalid.");
      setPlaylistItems((current) => [{ ...parsedPlaylist.data, trackIds: [] }, ...current]);
      setPlaylistName("");
      setMessage(`Created "${parsedPlaylist.data.name}".`);
    } catch (reason) {
      setError(`Could not create playlist: ${errorText(reason)}`);
      console.error("RUSKAYA playlist creation failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  async function deletePlaylist(playlist: ListenerPlaylist) {
    setError("");
    setMessage("");
    setBusyKey(`delete-playlist:${playlist.id}`);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: deleteError } = await supabase
        .from("playlists")
        .delete()
        .eq("id", playlist.id)
        .select("id")
        .maybeSingle();
      if (deleteError) throw new Error(deleteError.message);
      if (!data) throw new Error("Playlist not found or you don't have permission to delete it.");
      setPlaylistItems((current) => current.filter((item) => item.id !== playlist.id));
    } catch (reason) {
      setError(`Could not delete playlist: ${errorText(reason)}`);
      console.error("RUSKAYA playlist deletion failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  async function addTrackToPlaylist(playlist: ListenerPlaylist) {
    const trackId = trackSelections[playlist.id];
    if (!trackId) return;
    setError("");
    setMessage("");
    setBusyKey(`add-track:${playlist.id}`);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error: addError } = await supabase
        .from("playlist_tracks")
        .insert({ playlist_id: playlist.id, track_id: trackId });
      if (addError) throw new Error(addError.message);
      setPlaylistItems((current) => current.map((item) =>
        item.id === playlist.id ? { ...item, trackIds: [...item.trackIds, trackId] } : item,
      ));
      setTrackSelections((current) => ({ ...current, [playlist.id]: "" }));
    } catch (reason) {
      setError(`Could not add the track to "${playlist.name}": ${errorText(reason)}`);
      console.error("RUSKAYA playlist track addition failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  async function removeTrackFromPlaylist(playlist: ListenerPlaylist, trackId: string) {
    setError("");
    setMessage("");
    setBusyKey(`remove-track:${playlist.id}:${trackId}`);
    try {
      const supabase = createSupabaseBrowserClient();
      const { data, error: removeError } = await supabase
        .from("playlist_tracks")
        .delete()
        .eq("playlist_id", playlist.id)
        .eq("track_id", trackId)
        .select("track_id")
        .maybeSingle();
      if (removeError) throw new Error(removeError.message);
      if (!data) throw new Error("Track not found in this playlist or you don't have permission to remove it.");
      setPlaylistItems((current) => current.map((item) =>
        item.id === playlist.id ? { ...item, trackIds: item.trackIds.filter((id) => id !== trackId) } : item,
      ));
    } catch (reason) {
      setError(`Could not remove the track from "${playlist.name}": ${errorText(reason)}`);
      console.error("RUSKAYA playlist track removal failed", reason);
    } finally {
      setBusyKey(null);
    }
  }

  function updateFollow(artistId: string, following: boolean) {
    setFollowedIds((current) => {
      const next = new Set(current);
      if (following) next.add(artistId);
      else next.delete(artistId);
      return next;
    });
  }

  return (
    <div className="space-y-10">
      {error ? <p role="alert" className="border border-red-300/30 bg-red-500/10 p-4 text-sm text-red-100">{error}</p> : null}
      {message ? <p role="status" className="border border-[var(--accent)]/25 bg-[var(--accent)]/[0.07] p-4 text-sm text-[var(--accent)]">{message}</p> : null}

      <section id="liked-songs" className="scroll-mt-24">
        <div className="mb-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Your music</p>
          <h2 className="mt-1 flex items-center gap-2 text-xl font-semibold"><Heart size={19} /> Liked songs</h2>
        </div>
        {likedTracks.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {likedTracks.map((track) => (
              <li key={track.id}>
                <TrackCard
                  track={track}
                  saved={savedIds.has(track.id)}
                  liked
                  busySaved={busyKey === `save:${track.id}`}
                  busyLiked={busyKey === `like:${track.id}`}
                  onToggleSaved={() => void toggleSaved(track)}
                  onToggleLiked={() => void toggleLiked(track)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="border border-white/10 bg-white/[0.035] p-6 text-sm text-white/55 backdrop-blur-lg">Songs you like will appear here.</p>
        )}
      </section>

      <section id="saved-music" className="scroll-mt-24">
        <div className="mb-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Saved music</p>
          <h2 className="mt-1 text-xl font-semibold">Your collection</h2>
        </div>
        {savedTracks.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {savedTracks.map((track) => (
              <li key={track.id}>
                <TrackCard
                  track={track}
                  saved
                  liked={likedIds.has(track.id)}
                  busySaved={busyKey === `save:${track.id}`}
                  busyLiked={busyKey === `like:${track.id}`}
                  onToggleSaved={() => void toggleSaved(track)}
                  onToggleLiked={() => void toggleLiked(track)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="border border-white/10 bg-white/[0.035] p-6 text-sm text-white/55 backdrop-blur-lg">Save releases from Explore to build your collection.</p>
        )}
      </section>

      <section id="playlists" className="scroll-mt-24">
        <div className="mb-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Made for you</p>
          <h2 className="mt-1 flex items-center gap-2 text-xl font-semibold"><ListMusic size={19} /> Playlists</h2>
        </div>
        <form onSubmit={(event) => void createPlaylist(event)} className="mb-5 flex flex-wrap gap-3 border border-white/10 bg-white/[0.035] p-4 backdrop-blur-lg">
          <label className="sr-only" htmlFor="new-playlist-name">New playlist name</label>
          <input
            id="new-playlist-name"
            value={playlistName}
            onChange={(event) => setPlaylistName(event.target.value)}
            maxLength={60}
            placeholder="Name your playlist"
            className="min-w-[220px] flex-1 border border-white/15 bg-black/10 px-3 py-2 text-sm text-white placeholder:text-white/40 focus:border-[var(--accent)] focus:outline-none"
          />
          <button type="submit" disabled={!playlistName.trim() || busyKey === "create-playlist"} className="inline-flex items-center gap-2 bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--button-text)] disabled:opacity-50">
            <Plus size={16} />
            {busyKey === "create-playlist" ? "Creating…" : "Create playlist"}
          </button>
        </form>

        {playlistItems.length ? (
          <ul className="grid gap-4 md:grid-cols-2">
            {playlistItems.map((playlist) => {
              const playlistTracks = playlist.trackIds
                .map((trackId) => tracks.find((track) => track.id === trackId))
                .filter((track): track is CatalogTrack => track !== undefined);
              const availableTracks = tracks.filter((track) => !playlist.trackIds.includes(track.id));
              return (
                <li key={playlist.id} className="border border-white/10 bg-[var(--surface-elevated)]/55 p-4 backdrop-blur-xl">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold">{playlist.name}</h3>
                      <p className="mt-1 text-xs text-white/45">{playlistTracks.length} {playlistTracks.length === 1 ? "song" : "songs"}</p>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === `delete-playlist:${playlist.id}`}
                      onClick={() => void deletePlaylist(playlist)}
                      className="grid h-9 w-9 shrink-0 place-items-center border border-white/10 text-white/55 hover:border-red-300/30 hover:text-red-200 disabled:opacity-50"
                      aria-label={`Delete ${playlist.name}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {playlistTracks.length ? (
                    <ul className="mt-4 divide-y divide-white/[0.08]">
                      {playlistTracks.map((track) => (
                        <li key={track.id} className="flex items-center justify-between gap-3 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{track.title}</p>
                            <p className="truncate text-xs text-white/45">{track.artist}</p>
                          </div>
                          <button
                            type="button"
                            disabled={busyKey === `remove-track:${playlist.id}:${track.id}`}
                            onClick={() => void removeTrackFromPlaylist(playlist, track.id)}
                            className="px-2 py-1 text-xs text-white/45 hover:text-white disabled:opacity-50"
                            aria-label={`Remove ${track.title} from ${playlist.name}`}
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-4 text-sm text-white/45">Add a song to start this playlist.</p>
                  )}
                  {availableTracks.length ? (
                    <div className="mt-4 flex gap-2">
                      <label className="sr-only" htmlFor={`playlist-track-${playlist.id}`}>Choose a song for {playlist.name}</label>
                      <select
                        id={`playlist-track-${playlist.id}`}
                        value={trackSelections[playlist.id] ?? ""}
                        onChange={(event) => setTrackSelections((current) => ({ ...current, [playlist.id]: event.target.value }))}
                        className="min-w-0 flex-1 border border-white/15 bg-[var(--background)] px-3 py-2 text-sm text-white"
                      >
                        <option value="">Choose a published song</option>
                        {availableTracks.map((track) => (
                          <option key={track.id} value={track.id}>{track.title} — {track.artist}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!trackSelections[playlist.id] || busyKey === `add-track:${playlist.id}`}
                        onClick={() => void addTrackToPlaylist(playlist)}
                        className="border border-[var(--accent)]/30 px-3 py-2 text-sm font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-50"
                      >
                        Add
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="border border-white/10 bg-white/[0.035] p-6 text-sm text-white/55 backdrop-blur-lg">Create a private playlist and add songs from the published catalog.</p>
        )}
      </section>

      <section id="followed-artists" className="scroll-mt-24">
        <div className="mb-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Stay connected</p>
          <h2 className="mt-1 text-xl font-semibold">Artists you follow</h2>
        </div>
        {followedArtists.length ? (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {followedArtists.map((artist) => (
              <li key={artist.id} className="flex items-center justify-between gap-3 border border-white/10 bg-white/[0.035] p-3 backdrop-blur-lg">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    role={artist.avatarUrl ? "img" : undefined}
                    aria-label={artist.avatarUrl ? `${artist.name} profile photo` : undefined}
                    className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden border border-white/10 bg-[var(--accent)] bg-cover bg-center text-xs font-semibold text-white/65"
                    style={artist.avatarUrl ? { backgroundImage: `url("${artist.avatarUrl}")` } : undefined}
                  >
                    {!artist.avatarUrl ? artist.name.slice(0, 1).toUpperCase() : null}
                  </div>
                  <p className="truncate text-sm font-semibold">{artist.name}</p>
                </div>
                <ArtistFollowButton
                  artistId={artist.id}
                  artistName={artist.name}
                  onFollowChange={(following) => updateFollow(artist.id, following)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="border border-white/10 bg-white/[0.035] p-6 text-sm text-white/55 backdrop-blur-lg">Follow an artist from their profile to see them here.</p>
        )}
      </section>

      <section id="explore" className="scroll-mt-24">
        <div className="mb-4">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[var(--accent)]">Explore</p>
          <h2 className="mt-1 text-xl font-semibold">Published releases</h2>
        </div>
        {tracks.length ? (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tracks.map((track) => (
              <li key={track.id}>
                <TrackCard
                  track={track}
                  saved={savedIds.has(track.id)}
                  liked={likedIds.has(track.id)}
                  busySaved={busyKey === `save:${track.id}`}
                  busyLiked={busyKey === `like:${track.id}`}
                  onToggleSaved={() => void toggleSaved(track)}
                  onToggleLiked={() => void toggleLiked(track)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="border border-white/10 bg-white/[0.035] p-6 text-sm text-white/55 backdrop-blur-lg">No releases have been published yet. Check back soon.</p>
        )}
      </section>
    </div>
  );
}

function TrackCard({
  track,
  saved,
  liked,
  busySaved,
  busyLiked,
  onToggleSaved,
  onToggleLiked,
}: {
  track: CatalogTrack;
  saved: boolean;
  liked: boolean;
  busySaved: boolean;
  busyLiked: boolean;
  onToggleSaved: () => void;
  onToggleLiked: () => void;
}) {
  const [discussionOpen, setDiscussionOpen] = useState(false);

  return (
    <article className="overflow-hidden border border-white/10 bg-[var(--surface-elevated)]/65 backdrop-blur-xl">
      <div
        role="img"
        aria-label={`${track.title} cover artwork`}
        className="aspect-square bg-[var(--accent)] bg-cover bg-center"
        style={track.coverUrl ? { backgroundImage: `url("${track.coverUrl}")` } : undefined}
      />
      <div className="p-4">
        <h3 className="truncate font-semibold">{track.title}</h3>
        <p className="mt-1 truncate text-sm text-white/50">{track.artist}{track.genre ? ` · ${track.genre}` : ""}</p>
        {track.source === "youtube_music" && track.externalId ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(track.externalId)}?rel=0`}
            title={`YouTube player: ${track.title} by ${track.artist}`}
            width="320"
            height="200"
            allow="encrypted-media; picture-in-picture"
            allowFullScreen
            loading="lazy"
            className="mt-3 aspect-[8/5] w-full rounded-lg border-0 bg-black"
          />
        ) : track.audioUrl ? (
          <audio controls preload="none" src={track.audioUrl} className="mt-3 h-10 w-full" />
        ) : (
          <p className="mt-3 text-xs text-white/40">Audio unavailable</p>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busySaved || busyLiked}
            aria-pressed={saved}
            onClick={onToggleSaved}
            className="border border-white/15 px-3 py-2 text-xs font-semibold text-white/70 hover:bg-white/[0.05] disabled:opacity-50"
          >
            {busySaved ? "Updating…" : saved ? "In collection" : "Save to collection"}
          </button>
          <button
            type="button"
            disabled={busyLiked || busySaved}
            aria-pressed={liked}
            onClick={onToggleLiked}
            className="inline-flex items-center justify-center gap-1 border border-[var(--accent)]/25 px-3 py-2 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-50"
          >
            <Heart size={14} fill={liked ? "currentColor" : "none"} />
            {busyLiked ? "Updating…" : liked ? "Liked" : "Like song"}
          </button>
        </div>
        <button
          type="button"
          aria-expanded={discussionOpen}
          onClick={() => setDiscussionOpen((open) => !open)}
          className="mt-3 inline-flex w-full items-center justify-center gap-2 border border-[var(--accent)]/25 px-3 py-2 text-xs font-semibold text-[var(--accent)] transition hover:bg-[var(--accent)]/10"
        >
          <MessageCircle size={14} />
          {discussionOpen ? "Hide discussion" : "Comments & replies"}
        </button>
        {discussionOpen ? <TrackEngagement track={track} showLike={false} /> : null}
      </div>
    </article>
  );
}
