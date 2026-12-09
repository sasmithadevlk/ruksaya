"use client";

import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Compass,
  ExternalLink,
  Heart,
  Home,
  Info,
  Library,
  ListMusic,
  Mic2,
  Moon,
  Pause,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import type { CatalogTrack } from "@/lib/catalog";
import { buildCatalogPeople, type CatalogPerson } from "@/lib/catalog-people";
import { PersonDetailsDialog } from "@/components/person-details-dialog";
import { SongDetailsDialog } from "@/components/song-details-dialog";
import type { YouTubeMusicSong } from "@/lib/youtube-music-types";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { getRecommendedTracks, TASTE_CHANGE_EVENT } from "@/lib/recommendations";

type Theme = "light" | "dark";
const THEME_CHANGE_EVENT = "ruskaya-theme-change";

type YouTubeMusicSearch = {
  query: string;
  status: "idle" | "loading" | "success" | "error";
  songs: YouTubeMusicSong[];
  error?: string;
};

type YouTubePlayerInstance = {
  stopVideo: () => void;
};

type YouTubeIframeApi = {
  Player: new (
    iframe: HTMLIFrameElement,
    options: {
      events: {
        onStateChange: (event: { data: number }) => void;
      };
    },
  ) => YouTubePlayerInstance;
  PlayerState: {
    ENDED: number;
  };
};

declare global {
  interface Window {
    YT?: YouTubeIframeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeIframeApiPromise: Promise<YouTubeIframeApi> | null = null;

function loadYouTubeIframeApi(): Promise<YouTubeIframeApi> {
  if (window.YT) return Promise.resolve(window.YT);
  if (youtubeIframeApiPromise) return youtubeIframeApiPromise;

  youtubeIframeApiPromise = new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => {
      if (window.YT) {
        resolve(window.YT);
      } else {
        youtubeIframeApiPromise = null;
        reject(new Error("YouTube playback controls did not initialize."));
      }
    };

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      youtubeIframeApiPromise = null;
      reject(new Error("Could not load YouTube playback controls."));
    };
    document.head.appendChild(script);
  });
  return youtubeIframeApiPromise;
}

function subscribeToTheme(onChange: () => void) {
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, onChange);
}

function getThemeSnapshot(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function getServerThemeSnapshot(): Theme {
  return "light";
}

function Cover({ track, small = false }: { track: CatalogTrack; small?: boolean }) {
  const initials = track.title.slice(0, 2).toUpperCase();

  return (
    <div
      role="img"
      aria-label={`${track.title} cover artwork`}
      className={`relative shrink-0 overflow-hidden rounded-[16px] bg-[var(--accent)] ${small ? "h-12 w-12" : "aspect-square w-full"}`}
      style={
        track.coverUrl
          ? {
              backgroundImage: `url("${track.coverUrl}")`,
              backgroundPosition: "center",
              backgroundSize: "cover",
            }
          : undefined
      }
    >
      {!track.coverUrl ? (
        <>
          <div className="absolute inset-[12%] rounded-full border border-white/30" />
          <div className="absolute bottom-[13%] left-[14%] text-[10px] font-bold tracking-[0.24em] text-white/75">{initials}</div>
        </>
      ) : null}
    </div>
  );
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return "--:--";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function RuskayaApp({
  tracks,
  databaseConfigured,
}: {
  tracks: CatalogTrack[];
  databaseConfigured: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const [autoplayEnabled, setAutoplayEnabled] = useState(true);
  const [query, setQuery] = useState("");
  const [catalogTracks, setCatalogTracks] = useState(tracks);
  const [likedTrackIds, setLikedTrackIds] = useState(() => new Set<string>());
  const [followedArtistIds, setFollowedArtistIds] = useState(() => new Set<string>());
  const [tasteLoading, setTasteLoading] = useState(databaseConfigured);
  const [tasteError, setTasteError] = useState("");
  const [queueTracks, setQueueTracks] = useState<CatalogTrack[]>([]);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isSleepTimerOpen, setIsSleepTimerOpen] = useState(false);
  const [sleepTimerSecondsRemaining, setSleepTimerSecondsRemaining] = useState<number | null>(null);
  const [sleepAfterCurrentTrack, setSleepAfterCurrentTrack] = useState(false);
  const [selectedTrack, setSelectedTrack] = useState<CatalogTrack | null>(null);
  const [detailsTrack, setDetailsTrack] = useState<CatalogTrack | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<CatalogPerson | null>(null);
  const [playbackError, setPlaybackError] = useState("");
  const [busyVideoId, setBusyVideoId] = useState<string | null>(null);
  const [externalImportError, setExternalImportError] = useState("");
  const [externalImportNeedsSignIn, setExternalImportNeedsSignIn] = useState(false);
  const [youtubeMusicSearch, setYoutubeMusicSearch] = useState<YouTubeMusicSearch>({
    query: "",
    status: "idle",
    songs: [],
  });
  const audioRef = useRef<HTMLAudioElement>(null);
  const youtubeFrameRef = useRef<HTMLIFrameElement>(null);
  const trackEndedHandlerRef = useRef<() => void>(() => {});
  const sleepTimerSecondsRef = useRef<number | null>(null);
  const queueCloseButtonRef = useRef<HTMLButtonElement>(null);
  const theme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot);
  const closeSongDetails = useCallback(() => setDetailsTrack(null), []);
  const closePersonDetails = useCallback(() => setSelectedPerson(null), []);
  const people = useMemo(() => buildCatalogPeople(catalogTracks), [catalogTracks]);
  const recommendedTracks = useMemo(
    () => getRecommendedTracks(catalogTracks, likedTrackIds, followedArtistIds, selectedTrack?.id ?? null),
    [catalogTracks, followedArtistIds, likedTrackIds, selectedTrack?.id],
  );
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visiblePeople = normalizedQuery
    ? people.filter((person) => person.name.toLocaleLowerCase().includes(normalizedQuery)).slice(0, 8)
    : [];
  const visibleTracks = catalogTracks.filter((track) =>
    `${track.title} ${track.artist} ${track.genre ?? ""} ${track.credits.map((credit) => credit.contributor).join(" ")}`
      .toLocaleLowerCase()
      .includes(normalizedQuery),
  );
  const matchingYouTubeMusicSearch = youtubeMusicSearch.query === query.trim()
    ? youtubeMusicSearch
    : null;
  const sleepTimerActive = sleepTimerSecondsRemaining !== null;

  useEffect(() => {
    let savedTheme: string | null = null;
    try {
      savedTheme = window.localStorage.getItem("ruskaya-theme");
    } catch (reason) {
      console.error("RUSKAYA theme preference could not be loaded", reason);
    }
    document.documentElement.classList.toggle("dark", savedTheme === "dark");
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }, []);

  useEffect(() => {
    if (!databaseConfigured) return;

    let active = true;
    async function loadTaste() {
      try {
        const supabase = createSupabaseBrowserClient();
        const { data: userData, error: userError } = await supabase.auth.getUser();
        if (
          userError
          && userError.name !== "AuthSessionMissingError"
          && userError.message !== "Auth session missing!"
        ) {
          throw new Error(`Could not check your sign-in: ${userError.message}`);
        }
        if (!userData.user) return;

        const [likesResult, followsResult] = await Promise.all([
          supabase.from("track_likes").select("track_id"),
          supabase.from("artist_follows").select("artist_id"),
        ]);
        if (likesResult.error) throw new Error(`Could not load your liked songs: ${likesResult.error.message}`);
        if (followsResult.error) throw new Error(`Could not load followed artists: ${followsResult.error.message}`);

        const likes = z.array(z.object({ track_id: z.string().uuid() })).safeParse(likesResult.data ?? []);
        const follows = z.array(z.object({ artist_id: z.string().uuid() })).safeParse(followsResult.data ?? []);
        if (!likes.success || !follows.success) throw new Error("Supabase returned invalid recommendation preferences.");

        if (active) {
          setLikedTrackIds(new Set(likes.data.map((item) => item.track_id)));
          setFollowedArtistIds(new Set(follows.data.map((item) => item.artist_id)));
        }
      } catch (reason) {
        const message = reason instanceof Error ? reason.message : String(reason);
        if (active) setTasteError(message);
        console.error("RUSKAYA listener taste could not be loaded", reason);
      } finally {
        if (active) setTasteLoading(false);
      }
    }

    void loadTaste();
    window.addEventListener(TASTE_CHANGE_EVENT, loadTaste);
    return () => {
      active = false;
      window.removeEventListener(TASTE_CHANGE_EVENT, loadTaste);
    };
  }, [databaseConfigured]);

  useEffect(() => {
    if (!sleepTimerActive) return;

    const intervalId = window.setInterval(() => {
      const currentSeconds = sleepTimerSecondsRef.current;
      if (currentSeconds === null) return;
      const secondsRemaining = currentSeconds - 1;
      if (secondsRemaining <= 0) {
        sleepTimerSecondsRef.current = null;
        audioRef.current?.pause();
        setSelectedTrack(null);
        setPlaying(false);
        setSleepTimerSecondsRemaining(null);
        setSleepAfterCurrentTrack(false);
        setIsSleepTimerOpen(false);
        return;
      }
      sleepTimerSecondsRef.current = secondsRemaining;
      setSleepTimerSecondsRemaining(secondsRemaining);
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [sleepTimerActive]);

  useEffect(() => {
    if (!selectedTrack?.externalId || selectedTrack.source !== "youtube_music") return;
    const iframe = youtubeFrameRef.current;
    if (!iframe) return;

    let active = true;
    let player: YouTubePlayerInstance | null = null;
    void loadYouTubeIframeApi()
      .then((api) => {
        if (!active) return;
        try {
          player = new api.Player(iframe, {
            events: {
              onStateChange: (event) => {
                if (active && event.data === api.PlayerState.ENDED) trackEndedHandlerRef.current();
              },
            },
          });
        } catch (reason) {
          const message = reason instanceof Error ? reason.message : String(reason);
          if (active) setPlaybackError(`Autoplay controls could not be attached: ${message}`);
          console.error("RUSKAYA YouTube autoplay setup failed", reason);
        }
      })
      .catch((reason: unknown) => {
        const message = reason instanceof Error ? reason.message : String(reason);
        if (active) setPlaybackError(`Autoplay controls are unavailable: ${message}`);
        console.error("RUSKAYA YouTube autoplay setup failed", reason);
      });

    return () => {
      active = false;
      player?.stopVideo();
    };
  }, [selectedTrack?.externalId, selectedTrack?.source]);

  useEffect(() => {
    const searchQuery = query.trim();
    if (searchQuery.length < 2) return;

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      setYoutubeMusicSearch({ query: searchQuery, status: "loading", songs: [] });
      void fetch(`/api/ytmusic/search?q=${encodeURIComponent(searchQuery)}`, {
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) {
            throw new Error("YouTube Music search is temporarily unavailable.");
          }
          return response.json() as Promise<{ songs: YouTubeMusicSong[] }>;
        })
        .then(({ songs }) => {
          setYoutubeMusicSearch({ query: searchQuery, status: "success", songs });
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return;
          const message = reason instanceof Error ? reason.message : String(reason);
          setYoutubeMusicSearch({ query: searchQuery, status: "error", songs: [], error: message });
          console.error("RUSKAYA YouTube Music search request failed", reason);
        });
    }, 350);

    return () => {
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    if (!isQueueOpen) return;

    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsQueueOpen(false);
    };

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    queueCloseButtonRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [isQueueOpen]);

  function toggleTheme() {
    const nextTheme: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.classList.toggle("dark", nextTheme === "dark");
    try {
      window.localStorage.setItem("ruskaya-theme", nextTheme);
    } catch (reason) {
      console.error("RUSKAYA theme preference could not be saved", reason);
    }
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }

  function addToQueue(track: CatalogTrack, position: "next" | "end" = "end") {
    setQueueTracks((current) => {
      const withoutTrack = current.filter((queuedTrack) => queuedTrack.id !== track.id);
      return position === "next" ? [track, ...withoutTrack] : [...withoutTrack, track];
    });
  }

  function moveQueuedTrack(index: number, direction: -1 | 1) {
    setQueueTracks((current) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  }

  function removeQueuedTrack(trackId: string) {
    setQueueTracks((current) => current.filter((track) => track.id !== trackId));
  }

  async function playTrack(track: CatalogTrack) {
    removeQueuedTrack(track.id);
    setSelectedTrack(track);
    setPlaybackError("");
    const audio = audioRef.current;

    if (track.source === "youtube_music" && track.externalId) {
      audio?.pause();
      setPlaying(true);
      setQuery("");
      return;
    }

    if (!audio || !track.audioUrl) {
      setPlaying(false);
      setPlaybackError(`No playable audio is available for “${track.title}”.`);
      return;
    }

    audio.src = track.audioUrl;
    try {
      await audio.play();
      setPlaying(true);
    } catch (reason) {
      setPlaying(false);
      const message = reason instanceof Error ? reason.message : String(reason);
      setPlaybackError(`Could not play “${track.title}”: ${message}`);
      console.error("RUSKAYA playback error", reason);
    }
  }

  async function importOrPlayYouTubeMusicSong(song: YouTubeMusicSong, intent: "play" | "queue" = "play") {
    const existingTrack = catalogTracks.find(
      (track) => track.source === "youtube_music" && track.externalId === song.videoId,
    );
    if (existingTrack) {
      if (intent === "queue") {
        addToQueue(existingTrack);
        setQuery("");
      } else {
        setDetailsTrack(existingTrack);
        await playTrack(existingTrack);
      }
      return;
    }

    setExternalImportError("");
    setExternalImportNeedsSignIn(false);
    setBusyVideoId(song.videoId);

    try {
      const supabase = createSupabaseBrowserClient();
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (
        authError
        && authError.name !== "AuthSessionMissingError"
        && authError.message !== "Auth session missing!"
      ) {
        throw new Error(`Could not check your sign-in: ${authError.message}`);
      }
      if (!authData.user) {
        setExternalImportNeedsSignIn(true);
        setExternalImportError("Sign in to add this song to the shared RUSKAYA catalog.");
        return;
      }

      const { data, error } = await supabase.rpc("import_youtube_music_track", {
        p_video_id: song.videoId,
        p_title: song.title,
        p_artist_name: song.artist,
        p_artist_source_id: song.artistSourceId,
        p_album: song.album,
        p_duration_seconds: song.durationSeconds,
        p_is_explicit: song.explicit,
        p_cover_url: song.thumbnailUrl,
      });
      if (error) {
        if (error.code === "PGRST202" || error.code === "42883") {
          throw new Error("Apply the YouTube Music catalog migration before importing songs.");
        }
        throw new Error(error.message);
      }

      const importResultSchema = z.array(z.object({
        track_id: z.string().uuid(),
        artist_id: z.string().uuid(),
      })).length(1);
      const parsedImport = importResultSchema.safeParse(data);
      if (!parsedImport.success) {
        throw new Error("Supabase returned invalid YouTube Music import data.");
      }

      const importedTrack: CatalogTrack = {
        id: parsedImport.data[0].track_id,
        title: song.title,
        artistId: parsedImport.data[0].artist_id,
        artist: song.artist,
        artistAvatarUrl: null,
        source: "youtube_music",
        externalId: song.videoId,
        album: song.album,
        externalUrl: song.url,
        isExplicit: song.explicit,
        description: null,
        genre: null,
        language: null,
        releaseDate: null,
        durationSeconds: song.durationSeconds,
        coverUrl: song.thumbnailUrl,
        audioUrl: null,
        credits: [],
        creditExceptions: [],
      };

      setCatalogTracks((current) => [
        importedTrack,
        ...current.filter((track) => track.id !== importedTrack.id),
      ]);
      if (intent === "queue") {
        addToQueue(importedTrack);
        setQuery("");
      } else {
        setDetailsTrack(importedTrack);
        await playTrack(importedTrack);
      }
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setExternalImportError(`Could not add "${song.title}" to RUSKAYA: ${message}`);
      console.error("RUSKAYA YouTube Music import failed", reason);
    } finally {
      setBusyVideoId(null);
    }
  }

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio || !selectedTrack) return;

    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }

    if (audio.src && audio.src === selectedTrack.audioUrl) {
      try {
        await audio.play();
        setPlaying(true);
      } catch (reason) {
        setPlaybackError(reason instanceof Error ? reason.message : String(reason));
        console.error("RUSKAYA playback error", reason);
      }
      return;
    }

    await playTrack(selectedTrack);
  }

  function toggleTrackPlayback(track: CatalogTrack) {
    if (selectedTrack?.id === track.id && track.source === "youtube_music") {
      stopPlayback();
      return;
    }

    if (selectedTrack?.id === track.id && playing) {
      audioRef.current?.pause();
      setPlaying(false);
      return;
    }

    void playTrack(track);
  }

  function skipTrack(direction: -1 | 1) {
    if (direction === 1 && queueTracks.length) {
      const [nextTrack, ...remainingTracks] = queueTracks;
      setQueueTracks(remainingTracks);
      void playTrack(nextTrack);
      return;
    }

    if (catalogTracks.length < 1) return;
    const currentIndex = catalogTracks.findIndex((track) => track.id === selectedTrack?.id);
    const nextIndex = currentIndex < 0
      ? 0
      : (currentIndex + direction + catalogTracks.length) % catalogTracks.length;
    void playTrack(catalogTracks[nextIndex]);
  }

  function stopPlayback() {
    audioRef.current?.pause();
    setSelectedTrack(null);
    setPlaying(false);
    setPlaybackError("");
    sleepTimerSecondsRef.current = null;
    setSleepTimerSecondsRemaining(null);
    setSleepAfterCurrentTrack(false);
    setIsSleepTimerOpen(false);
  }

  useEffect(() => {
    trackEndedHandlerRef.current = () => {
      if (sleepAfterCurrentTrack) {
        stopPlayback();
        return;
      }
      if (queueTracks.length) {
        skipTrack(1);
        return;
      }
      if (autoplayEnabled && recommendedTracks.length) {
        void playTrack(recommendedTracks[0]);
        return;
      }
      stopPlayback();
    };
  });

  function buildAutoPlaylist() {
    if (!recommendedTracks.length) {
      setPlaybackError("No new recommendations yet. Like more songs or follow artists to build a mix.");
      return;
    }
    setQueueTracks(recommendedTracks.slice(1));
    setIsQueueOpen(true);
    void playTrack(recommendedTracks[0]);
  }

  function setSleepTimer(minutes: number) {
    const seconds = minutes * 60;
    sleepTimerSecondsRef.current = seconds;
    setSleepTimerSecondsRemaining(seconds);
    setSleepAfterCurrentTrack(false);
    setIsSleepTimerOpen(false);
  }

  function sleepAfterCurrentTrackEnds() {
    if (!selectedTrack) {
      setPlaybackError("Choose a track before setting an end-of-track timer.");
      return;
    }
    sleepTimerSecondsRef.current = null;
    setSleepTimerSecondsRemaining(null);
    setSleepAfterCurrentTrack(true);
    setIsSleepTimerOpen(false);
  }

  function cancelSleepTimer() {
    sleepTimerSecondsRef.current = null;
    setSleepTimerSecondsRemaining(null);
    setSleepAfterCurrentTrack(false);
    setIsSleepTimerOpen(false);
  }

  function subscribeToYouTubePlayer() {
    const playerWindow = youtubeFrameRef.current?.contentWindow;
    if (!playerWindow) return;
    const origin = "https://www.youtube-nocookie.com";
    playerWindow.postMessage(JSON.stringify({ event: "listening", id: "ruskaya-player" }), origin);
    playerWindow.postMessage(
      JSON.stringify({
        event: "command",
        func: "addEventListener",
        args: ["onStateChange"],
        id: "ruskaya-player",
      }),
      origin,
    );
  }

  return (
    <div className="ruskaya-app h-dvh overflow-hidden text-sm">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[220px] flex-col border-r border-white/[0.06] bg-[var(--background)]/95 px-4 py-6 md:flex">
        <Link href="/" className="mb-9 flex items-center gap-3 px-2" aria-label="RUSKAYA home">
          <div className="grid h-9 w-9 place-items-center rounded-full border border-[var(--accent)]/60 text-[var(--accent)]"><Sparkles size={17} /></div>
          <span className="text-lg font-bold tracking-[0.22em]">RUSKAYA</span>
        </Link>
        <nav className="space-y-1" aria-label="Primary navigation">
          <Link href="/" className="flex h-11 items-center gap-3 rounded-xl bg-white/[0.08] px-3 font-medium text-white"><Home size={19} /> Home</Link>
          <a href="#catalog" className="flex h-11 items-center gap-3 rounded-xl px-3 text-white/55 hover:bg-white/[0.05] hover:text-white"><Compass size={19} /> Discover</a>
          <Link href="/blog" className="flex h-11 items-center gap-3 rounded-xl px-3 text-white/55 hover:bg-white/[0.05] hover:text-white"><BookOpen size={19} /> Community Blog</Link>
          <Link href="/listener-dashboard" className="flex h-11 items-center gap-3 rounded-xl px-3 text-white/55 hover:bg-white/[0.05] hover:text-white"><Library size={19} /> Your Library</Link>
          <Link href="/artist-studio" className="flex h-11 items-center gap-3 rounded-xl px-3 text-white/55 hover:bg-white/[0.05] hover:text-white"><Mic2 size={19} /> Artist Studio</Link>
        </nav>
        <div className="mt-8 px-3">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-white/35">Your music</p>
          <Link href="/listener-dashboard#liked-songs" className="flex h-10 items-center gap-3 text-white/65 transition hover:text-[var(--accent)]"><Heart size={17} /> Liked songs</Link>
          <Link href="/listener-dashboard#playlists" className="flex h-10 items-center gap-3 text-white/65 transition hover:text-[var(--accent)]"><ListMusic size={17} /> Playlists</Link>
        </div>
        <Link href="/artist-studio" className="mt-auto flex h-11 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] font-semibold text-[var(--button-text)] hover:bg-[var(--accent)]">
          <Upload size={17} /> Artist Studio
        </Link>
      </aside>

      <main className="app-main h-full overflow-y-auto md:ml-[220px]">
        <header className="sticky top-0 z-50 flex h-20 items-center justify-between bg-[var(--background)]/85 px-5 backdrop-blur-2xl md:px-8">
          <div className="flex gap-2">
            <button onClick={() => history.back()} className="hidden h-9 w-9 place-items-center rounded-full border border-white/10 bg-[var(--background)]/80 text-white/60 md:grid" aria-label="Go back"><ChevronLeft size={18} /></button>
            <button onClick={() => history.forward()} className="hidden h-9 w-9 place-items-center rounded-full border border-white/10 bg-[var(--background)]/80 text-white/60 md:grid" aria-label="Go forward"><ChevronRight size={18} /></button>
          </div>
          <div className="relative z-50 w-full max-w-[560px] md:mr-auto md:ml-4">
            <label className="flex h-11 w-full items-center gap-3 rounded-full border border-white/15 bg-white/[0.045] px-5 text-white/55 shadow-[0_8px_30px_rgba(0,0,0,0.16)] backdrop-blur-xl transition focus-within:border-[var(--accent)]/50 focus-within:bg-white/[0.07]">
              <Search size={18} className="shrink-0 text-[var(--accent)]/75" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setQuery("");
                }}
                className="min-w-0 flex-1 border-0 bg-transparent text-sm text-white outline-none focus-visible:!outline-none focus-visible:ring-0 placeholder:text-white/45"
                placeholder="Search music, artists, contributors"
                aria-label="Search tracks"
              />
            </label>
            {normalizedQuery ? (
              <div
                id="catalog-search-results"
                role="region"
                aria-label="Search suggestions"
                className="absolute left-0 right-0 top-[calc(100%+0.55rem)] max-h-[min(70dvh,520px)] overflow-y-auto rounded-2xl border border-white/15 bg-[var(--background)]/85 p-2 shadow-2xl backdrop-blur-2xl"
              >
                {visiblePeople.length ? (
                  <section aria-label="Matching people">
                    <h2 className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.18em] text-white/40">People</h2>
                    <ul>
                      {visiblePeople.map((person) => (
                        <li key={person.key}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPerson(person);
                              setQuery("");
                            }}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/[0.08]"
                          >
                            <span
                              aria-hidden="true"
                              className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-white/10 bg-[var(--accent)] bg-cover bg-center text-[10px] font-semibold text-[var(--accent)]"
                              style={person.avatarUrl ? { backgroundImage: `url("${person.avatarUrl}")` } : undefined}
                            >
                              {!person.avatarUrl ? person.name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase() : null}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-white">{person.name}</span>
                              <span className="mt-0.5 block truncate text-[11px] text-white/45">
                                {person.kind} · {person.contributions.length} {person.contributions.length === 1 ? "release" : "releases"}
                              </span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {visibleTracks.length ? (
                  <section aria-label="Matching tracks" className={visiblePeople.length ? "mt-2 border-t border-white/[0.08] pt-2" : ""}>
                    <h2 className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/40">Tracks</h2>
                    <ul>
                      {visibleTracks.slice(0, 5).map((track) => (
                        <li key={track.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setDetailsTrack(track);
                              setQuery("");
                            }}
                            className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/[0.08]"
                          >
                            <Cover track={track} small />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-white">{track.title}</span>
                              <span className="mt-0.5 block truncate text-[11px] text-white/45">{track.artist}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
                {matchingYouTubeMusicSearch?.songs.length ? (
                  <section
                    aria-label="YouTube Music results"
                    className={visiblePeople.length || visibleTracks.length ? "mt-2 border-t border-white/[0.08] pt-2" : ""}
                  >
                    <h2 className="px-3 pb-1 pt-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/40">YouTube Music</h2>
                    <ul>
                      {matchingYouTubeMusicSearch.songs.map((song) => {
                        const existingTrack = catalogTracks.find(
                          (track) => track.source === "youtube_music" && track.externalId === song.videoId,
                        );
                        const isBusy = busyVideoId === song.videoId;
                        return (
                        <li key={song.videoId}>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void importOrPlayYouTubeMusicSong(song)}
                              className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/[0.08]"
                              aria-label={`${existingTrack ? "Play" : "Add and play"} ${song.title} by ${song.artist} in RUSKAYA`}
                            >
                              <span
                                role="img"
                                aria-label={`${song.title} cover artwork`}
                                className="h-12 w-12 shrink-0 rounded-[16px] bg-[var(--accent)] bg-cover bg-center"
                                style={song.thumbnailUrl ? { backgroundImage: `url("${song.thumbnailUrl}")` } : undefined}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-white">{song.title}</span>
                                <span className="mt-0.5 block truncate text-[11px] text-white/45">
                                  {song.artist}{song.album ? ` · ${song.album}` : ""}
                                </span>
                              </span>
                              <span className="shrink-0 text-[10px] font-semibold text-[var(--accent)]">
                                {isBusy ? "Adding…" : existingTrack ? "Play" : "Add & play"}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void importOrPlayYouTubeMusicSong(song, "queue")}
                              className="grid h-9 w-9 shrink-0 place-items-center text-white/45 hover:bg-white/[0.08] hover:text-white disabled:opacity-40"
                              aria-label={`Add ${song.title} by ${song.artist} to the queue`}
                              title="Add to queue"
                            >
                              <Plus size={16} />
                            </button>
                            <a
                              href={song.url}
                              target="_blank"
                              rel="noreferrer"
                              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/45 hover:bg-white/[0.08] hover:text-[var(--accent)]"
                              aria-label={`Open ${song.title} on YouTube Music`}
                            >
                              <ExternalLink size={16} />
                            </a>
                          </div>
                        </li>
                        );
                      })}
                    </ul>
                  </section>
                ) : null}
                {externalImportError ? (
                  <p role="alert" className="px-3 py-3 text-center text-sm text-rose-300">
                    {externalImportError}{" "}
                    {externalImportNeedsSignIn ? <Link href="/login" className="font-semibold underline">Sign in</Link> : null}
                  </p>
                ) : null}
                {matchingYouTubeMusicSearch?.status === "loading" ? (
                  <p className="px-3 py-4 text-center text-sm text-white/50">Searching YouTube Music…</p>
                ) : null}
                {!matchingYouTubeMusicSearch && normalizedQuery.length >= 2 ? (
                  <p className="px-3 py-4 text-center text-sm text-white/50">Searching YouTube Music…</p>
                ) : null}
                {matchingYouTubeMusicSearch?.status === "error" ? (
                  <p className="px-3 py-4 text-center text-sm text-rose-300">{matchingYouTubeMusicSearch.error}</p>
                ) : null}
                {matchingYouTubeMusicSearch?.status === "success" &&
                !matchingYouTubeMusicSearch.songs.length &&
                !visiblePeople.length &&
                !visibleTracks.length ? (
                  <p className="px-3 py-5 text-center text-sm text-white/50">No artists, contributors, or songs match.</p>
                ) : null}
                {!matchingYouTubeMusicSearch &&
                !visiblePeople.length &&
                !visibleTracks.length &&
                normalizedQuery.length < 2 ? (
                  <p className="px-3 py-5 text-center text-sm text-white/50">Type at least 2 characters to search YouTube Music.</p>
                ) : null}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="ml-3 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/[0.1] hover:text-white"
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          >
            {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>

        <div className={`px-5 ${selectedTrack?.source === "youtube_music" ? "pb-[280px] md:pb-[240px]" : "pb-10"} md:px-8`}>
          <section className="mb-9">
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.22em] text-[var(--accent)]">Music, with its makers</p>
            <h1 className="mb-5 text-3xl font-semibold tracking-tight md:text-4xl">Discover something real</h1>
            {databaseConfigured ? (
              catalogTracks.length ? (
                <div className="scrollbar-none flex gap-4 overflow-x-auto">
                  {catalogTracks.slice(0, 4).map((track) => (
                    <div key={track.id} className="group relative w-[168px] shrink-0 text-left md:w-[205px]">
                      <button onClick={() => void playTrack(track)} className="w-full text-left" aria-label={`Play ${track.title} by ${track.artist}`}>
                        <div className="relative">
                          <Cover track={track} />
                          <span className="absolute bottom-3 right-3 grid h-11 w-11 place-items-center border border-white/30 bg-white/[0.08] text-white opacity-0 backdrop-blur-xl group-hover:opacity-100">
                            <Play size={18} fill="currentColor" />
                          </span>
                        </div>
                        <span className="mt-3 block truncate font-semibold">{track.title}</span>
                        <span className="mt-1 block truncate text-xs leading-5 text-white/45">{track.artist}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailsTrack(track)}
                        className="absolute right-3 top-3 grid h-9 w-9 place-items-center border border-white/15 bg-[var(--background)]/80 text-white/75 opacity-100 transition hover:bg-white hover:text-black sm:opacity-0 sm:group-hover:opacity-100"
                        aria-label={`View ${track.title} details`}
                      >
                        <Info size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => addToQueue(track)}
                        className="absolute right-14 top-3 grid h-9 w-9 place-items-center border border-white/15 bg-[var(--background)]/80 text-white/75 opacity-100 transition hover:bg-white hover:text-black sm:opacity-0 sm:group-hover:opacity-100"
                        aria-label={`Add ${track.title} by ${track.artist} to the queue`}
                        title="Add to queue"
                      >
                        <Plus size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-2xl border border-white/[0.08] bg-[var(--surface-elevated)]/65 p-5 text-white/60">
                  No published tracks yet. Tracks appear here once they are added to the catalog and approved for release.
                </p>
              )
            ) : (
              <p className="rounded-2xl border border-[var(--accent)]/25 bg-[var(--surface-elevated)]/65 p-5 text-white/70">
                Supabase is not configured. Add the project URL and publishable key from <code className="text-[var(--accent)]">.env.example</code>, then apply the catalog migration to load published music.
              </p>
            )}
          </section>

          {databaseConfigured && recommendedTracks.length ? (
            <section aria-labelledby="for-you-title" className="mb-9 border border-white/[0.08] bg-[var(--surface-elevated)]/45 p-5 md:p-6">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Your next listen</p>
                  <h2 id="for-you-title" className="mt-1 text-xl font-semibold">Made for you</h2>
                  <p className="mt-1 text-xs text-white/50">
                    {tasteLoading
                      ? "Loading your listening taste…"
                      : likedTrackIds.size || followedArtistIds.size
                        ? "Based on songs you like, genres you listen to, and artists you follow."
                        : "Fresh picks for now. Like songs and follow artists to tune your mix."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={buildAutoPlaylist}
                  className="inline-flex min-h-10 items-center gap-2 border border-white/25 px-4 text-xs font-semibold hover:bg-white/[0.06]"
                >
                  <Sparkles size={15} /> Play auto playlist
                </button>
              </div>
              {tasteError ? <p role="status" className="mb-4 text-xs text-white/65">{tasteError}</p> : null}
              <div className="scrollbar-none flex gap-3 overflow-x-auto">
                {recommendedTracks.slice(0, 6).map((track) => (
                  <div key={track.id} className="group relative w-[138px] shrink-0 sm:w-[158px]">
                    <button
                      type="button"
                      onClick={() => void playTrack(track)}
                      className="w-full text-left"
                      aria-label={`Play recommended song ${track.title} by ${track.artist}`}
                    >
                      <Cover track={track} />
                      <span className="mt-2 block truncate text-xs font-semibold">{track.title}</span>
                      <span className="mt-1 block truncate text-[11px] text-white/45">{track.artist}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addToQueue(track, "next")}
                      className="absolute right-2 top-2 grid h-8 w-8 place-items-center border border-white/20 bg-[var(--background)]/85 text-white/80 hover:bg-white/[0.08]"
                      aria-label={`Play ${track.title} next`}
                      title="Play next"
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section id="catalog" className="scroll-mt-24">
            <div className="rounded-[24px] border border-white/[0.07] bg-[var(--surface-elevated)]/65 p-5 md:p-6">
              <div className="mb-5">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Catalog</p>
                <h2 className="mt-1 text-xl font-semibold">{query ? "Search results" : "Published tracks"}</h2>
              </div>
              {normalizedQuery ? (
                <p className="py-5 text-sm text-white/45">Choose a person or track from the search dropdown above.</p>
              ) : databaseConfigured && visibleTracks.length ? (
                <div className="space-y-1">
                  {visibleTracks.map((track, index) => (
                    <div key={track.id} className="group flex items-center rounded-xl hover:bg-white/[0.06]">
                      <button
                        onClick={() => void playTrack(track)}
                        className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left"
                        aria-label={`Play ${track.title} by ${track.artist}`}
                      >
                        <span className="w-5 text-center text-xs text-white/30">{index + 1}</span>
                        <Cover track={track} small />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{track.title}</span>
                          <span className="mt-0.5 block truncate text-xs text-white/45">{track.artist}{track.genre ? ` · ${track.genre}` : ""}</span>
                        </span>
                        <span className="text-xs text-white/35">{formatDuration(track.durationSeconds)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailsTrack(track)}
                        className="mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/45 hover:bg-white/[0.08] hover:text-[var(--accent)]"
                        aria-label={`View ${track.title} details`}
                      >
                        <Info size={17} />
                      </button>
                      <button
                        type="button"
                        onClick={() => addToQueue(track)}
                        className="mr-2 grid h-9 w-9 shrink-0 place-items-center text-white/45 hover:bg-white/[0.08] hover:text-white"
                        aria-label={`Add ${track.title} by ${track.artist} to the queue`}
                        title="Add to queue"
                      >
                        <Plus size={17} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-5 text-sm text-white/45">
                  {databaseConfigured ? "No published tracks to show." : "The catalog will appear here after Supabase is configured."}
                </p>
              )}
            </div>

          </section>
        </div>
      </main>

      {isQueueOpen ? (
        <div
          className="fixed inset-0 z-[70] flex items-end justify-center bg-black/75 md:items-center md:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsQueueOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="queue-title"
            className="flex max-h-[86dvh] w-full max-w-2xl flex-col border border-white/15 bg-[var(--background)] md:max-h-[80dvh]"
          >
            <header className="flex items-start justify-between gap-4 border-b border-white/10 p-5 md:p-6">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/45">
                  {selectedTrack ? "Now playing" : "Up next"}
                </p>
                <h2 id="queue-title" className="mt-1 text-2xl font-semibold">Queue</h2>
                <p className="mt-1 text-sm text-white/50">
                  {queueTracks.length} {queueTracks.length === 1 ? "track" : "tracks"} up next
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!queueTracks.length}
                  onClick={() => setQueueTracks([])}
                  className="inline-flex h-10 items-center gap-2 border border-white/15 px-3 text-xs text-white/70 hover:bg-white/[0.08] disabled:opacity-40"
                >
                  <Trash2 size={15} /> Clear
                </button>
                <button
                  ref={queueCloseButtonRef}
                  type="button"
                  onClick={() => setIsQueueOpen(false)}
                  className="grid h-10 w-10 place-items-center border border-white/15 text-white/70 hover:bg-white/[0.08]"
                  aria-label="Close queue"
                >
                  <X size={17} />
                </button>
              </div>
            </header>
            {queueTracks.length ? (
              <ol className="space-y-1 overflow-y-auto p-3 md:p-4">
                {queueTracks.map((track, index) => (
                  <li key={track.id} className="flex items-center gap-2 border-b border-white/[0.08] p-2 last:border-b-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsQueueOpen(false);
                        void playTrack(track);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left hover:bg-white/[0.06]"
                      aria-label={`Play ${track.title} now`}
                    >
                      <span className="hidden w-5 shrink-0 text-center text-xs text-white/40 sm:inline-block">{index + 1}</span>
                      <Cover track={track} small />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{track.title}</span>
                        <span className="mt-1 block truncate text-xs text-white/45">{track.artist}</span>
                      </span>
                      <span className="hidden text-xs text-white/40 sm:inline">{formatDuration(track.durationSeconds)}</span>
                    </button>
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={() => moveQueuedTrack(index, -1)}
                      className="grid h-8 w-8 shrink-0 place-items-center text-white/55 hover:bg-white/[0.08] hover:text-white disabled:opacity-25 sm:h-9 sm:w-9"
                      aria-label={`Move ${track.title} up in queue`}
                      title="Move up"
                    >
                      <ArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      disabled={index === queueTracks.length - 1}
                      onClick={() => moveQueuedTrack(index, 1)}
                      className="grid h-8 w-8 shrink-0 place-items-center text-white/55 hover:bg-white/[0.08] hover:text-white disabled:opacity-25 sm:h-9 sm:w-9"
                      aria-label={`Move ${track.title} down in queue`}
                      title="Move down"
                    >
                      <ArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeQueuedTrack(track.id)}
                      className="grid h-8 w-8 shrink-0 place-items-center text-white/55 hover:bg-white/[0.08] hover:text-white sm:h-9 sm:w-9"
                      aria-label={`Remove ${track.title} from queue`}
                      title="Remove"
                    >
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="grid min-h-56 place-items-center px-6 text-center">
                <div>
                  <ListMusic size={28} className="mx-auto text-white/45" />
                  <p className="mt-3 font-medium">Your queue is empty</p>
                  <p className="mt-1 text-sm text-white/45">Add tracks from Discover or search to line them up.</p>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : null}

      <audio
        ref={audioRef}
        className="hidden"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => trackEndedHandlerRef.current()}
        onError={() => {
          const message = "Audio could not be loaded. Check the track's storage file and access policy.";
          setPlaybackError(message);
          console.error("RUSKAYA playback error", message);
        }}
      />
      <div
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.07] bg-[var(--background)]/95 backdrop-blur-xl md:bottom-3 md:left-[236px] md:right-4 md:rounded-2xl"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {selectedTrack?.source === "youtube_music" && selectedTrack.externalId ? (
          <div className="mx-auto flex max-w-[1180px] items-center gap-3 px-3 py-3 md:px-4">
            <iframe
              key={selectedTrack.externalId}
              ref={youtubeFrameRef}
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(selectedTrack.externalId)}?autoplay=1&rel=0&enablejsapi=1&playsinline=1`}
              title={`YouTube player: ${selectedTrack.title} by ${selectedTrack.artist}`}
              width="200"
              height="200"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              onLoad={subscribeToYouTubePlayer}
              className="h-[200px] w-[200px] shrink-0 rounded-xl border-0 bg-black"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--accent)]">YouTube Music</p>
              <p className="mt-1 truncate text-sm font-semibold">{selectedTrack.title}</p>
              <p className="truncate text-xs text-white/55">{selectedTrack.artist}</p>
              <div className="mt-3 grid grid-cols-2 gap-1 sm:flex sm:flex-wrap sm:gap-2">
                <button
                  type="button"
                  onClick={() => setDetailsTrack(selectedTrack)}
                  className="inline-flex h-9 w-9 items-center justify-center gap-2 border border-white/15 text-xs text-white/75 hover:bg-white/[0.08] sm:w-auto sm:px-3"
                  aria-label={`View ${selectedTrack.title} details`}
                >
                  <Info size={15} /><span className="hidden sm:inline">Details</span>
                </button>
                <a
                  href={selectedTrack.externalUrl ?? `https://music.youtube.com/watch?v=${encodeURIComponent(selectedTrack.externalId)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-9 w-9 items-center justify-center gap-2 border border-white/15 text-xs text-white/75 hover:bg-white/[0.08] sm:w-auto sm:px-3"
                  aria-label="Open in YouTube Music"
                >
                  <ExternalLink size={15} /><span className="hidden sm:inline">YouTube Music</span>
                </a>
                <button
                  type="button"
                  onClick={() => setIsQueueOpen(true)}
                  className="inline-flex h-9 w-9 items-center justify-center gap-1 border border-white/15 text-xs text-white/75 hover:bg-white/[0.08] sm:w-auto sm:px-3"
                  aria-label={`Open queue with ${queueTracks.length} upcoming ${queueTracks.length === 1 ? "track" : "tracks"}`}
                >
                  <ListMusic size={15} /> {queueTracks.length}
                </button>
                <button
                  type="button"
                  onClick={stopPlayback}
                  className="grid h-9 w-9 place-items-center border border-white/15 text-white/65 hover:bg-white/[0.08] hover:text-white"
                  aria-label="Close YouTube player"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex h-[72px] max-w-[1180px] items-center px-3 md:h-16 md:px-4">
            {selectedTrack ? <Cover track={selectedTrack} small /> : <div className="h-12 w-12 rounded-[16px] bg-[var(--surface-elevated)]" />}
            <div className="ml-3 min-w-0 flex-1 md:w-48 md:flex-none">
              <button
                type="button"
                onClick={() => selectedTrack && setDetailsTrack(selectedTrack)}
                disabled={!selectedTrack}
                className="block max-w-full truncate text-left text-sm font-semibold hover:text-[var(--accent)] disabled:cursor-default"
                aria-label={selectedTrack ? `View ${selectedTrack.title} details` : undefined}
              >
                {selectedTrack?.title ?? "Choose a track"}
              </button>
              <p className="truncate text-xs text-white/45">{playbackError || selectedTrack?.artist || "Your music will appear here"}</p>
            </div>
            <div className="flex flex-1 items-center justify-center gap-5">
              <button onClick={() => skipTrack(-1)} disabled={!catalogTracks.length} className="hidden text-white/50 hover:text-white disabled:opacity-30 md:block" aria-label="Previous track"><SkipBack size={17} /></button>
              <button onClick={() => void togglePlayback()} disabled={!selectedTrack} className="grid h-10 w-10 place-items-center rounded-full bg-white text-[var(--button-text)] disabled:opacity-40" aria-label={playing ? "Pause" : "Play"}>
                {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
              </button>
              <button onClick={() => skipTrack(1)} disabled={!queueTracks.length && !catalogTracks.length} className="hidden text-white/50 hover:text-white disabled:opacity-30 md:block" aria-label="Next track"><SkipForward size={17} /></button>
              <button
                type="button"
                onClick={() => setIsQueueOpen(true)}
                className="inline-flex h-10 items-center gap-2 border border-white/15 px-3 text-xs text-white/75 hover:bg-white/[0.08]"
                aria-label={`Open queue with ${queueTracks.length} upcoming ${queueTracks.length === 1 ? "track" : "tracks"}`}
                title="Open queue"
              >
                <ListMusic size={17} />
                <span>{queueTracks.length}</span>
              </button>
            </div>
            <label className="hidden items-center gap-2 md:flex" aria-label="Volume">
              <Volume2 size={17} className="text-white/50" />
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                defaultValue="0.7"
                onChange={(event) => {
                  if (audioRef.current) audioRef.current.volume = Number(event.target.value);
                }}
                className="w-20 accent-[var(--accent)]"
                aria-label="Volume"
              />
            </label>
          </div>
        )}
        <div className="mx-auto flex max-w-[1180px] items-center justify-end gap-2 px-3 pb-2 md:px-4">
          <button
            type="button"
            onClick={() => setAutoplayEnabled((enabled) => !enabled)}
            aria-pressed={autoplayEnabled}
            className={`inline-flex min-h-8 items-center gap-1.5 border px-3 text-[11px] font-semibold ${autoplayEnabled ? "border-white/40 text-white" : "border-white/15 text-white/50"}`}
            title="Autoplay continues with your recommendations after the queue"
          >
            <Sparkles size={13} /> Autoplay {autoplayEnabled ? "On" : "Off"}
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsSleepTimerOpen((open) => !open)}
              aria-expanded={isSleepTimerOpen}
              aria-haspopup="dialog"
              className="inline-flex min-h-8 items-center gap-1.5 border border-white/15 px-3 text-[11px] font-semibold text-white/70 hover:bg-white/[0.05]"
            >
              <Clock3 size={13} />
              {sleepTimerSecondsRemaining !== null
                ? `Sleep ${formatDuration(sleepTimerSecondsRemaining)}`
                : sleepAfterCurrentTrack
                  ? "Sleep after track"
                  : "Sleep timer"}
            </button>
            {isSleepTimerOpen ? (
              <div
                role="dialog"
                aria-label="Sleep timer settings"
                className="absolute bottom-full right-0 z-50 mb-2 w-52 border border-white/20 bg-[var(--background)] p-2"
              >
                <p className="px-3 py-2 text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">Stop playback</p>
                {[15, 30, 45, 60].map((minutes) => (
                  <button
                    key={minutes}
                    type="button"
                    onClick={() => setSleepTimer(minutes)}
                    className="block min-h-10 w-full px-3 text-left text-xs text-white/80 hover:bg-white/[0.06]"
                  >
                    In {minutes} minutes
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!selectedTrack}
                  onClick={sleepAfterCurrentTrackEnds}
                  className="block min-h-10 w-full px-3 text-left text-xs text-white/80 hover:bg-white/[0.06] disabled:opacity-40"
                >
                  After this track
                </button>
                {sleepTimerSecondsRemaining !== null || sleepAfterCurrentTrack ? (
                  <button
                    type="button"
                    onClick={cancelSleepTimer}
                    className="mt-1 block min-h-10 w-full border-t border-white/10 px-3 text-left text-xs text-white/60 hover:bg-white/[0.06]"
                  >
                    Cancel timer
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
        <nav className="grid h-14 grid-cols-5 border-t border-white/[0.06] md:hidden" aria-label="Mobile navigation">
          <Link href="/" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/70"><Home size={18} /> Home</Link>
          <a href="#catalog" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/60"><Search size={18} /> Discover</a>
          <Link href="/blog" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/60"><BookOpen size={18} /> Blog</Link>
          <Link href="/listener-dashboard" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/70"><Library size={18} /> Library</Link>
          <Link href="/artist-studio" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/50"><Mic2 size={18} /> Studio</Link>
        </nav>
      </div>

      {detailsTrack ? (
        <SongDetailsDialog
          track={detailsTrack}
          catalogPeople={people}
          isPlaying={selectedTrack?.id === detailsTrack.id && (playing || detailsTrack.source === "youtube_music")}
          onClose={closeSongDetails}
          onTogglePlay={toggleTrackPlayback}
        />
      ) : null}
      {selectedPerson ? (
        <PersonDetailsDialog person={selectedPerson} onClose={closePersonDetails} />
      ) : null}
    </div>
  );
}
