"use client";

import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Heart,
  Home,
  Info,
  Library,
  ListMusic,
  Mic2,
  Moon,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Sparkles,
  Sun,
  Upload,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CatalogTrack } from "@/lib/catalog";
import { buildCatalogPeople, type CatalogPerson } from "@/lib/catalog-people";
import { PersonDetailsDialog } from "@/components/person-details-dialog";
import { SongDetailsDialog } from "@/components/song-details-dialog";

type Theme = "light" | "dark";
const THEME_CHANGE_EVENT = "ruskaya-theme-change";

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
      className={`relative shrink-0 overflow-hidden rounded-[16px] bg-[#3a506b] ${small ? "h-12 w-12" : "aspect-square w-full"}`}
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
  const [query, setQuery] = useState("");
  const [selectedTrack, setSelectedTrack] = useState<CatalogTrack | null>(tracks[0] ?? null);
  const [detailsTrack, setDetailsTrack] = useState<CatalogTrack | null>(null);
  const [selectedPerson, setSelectedPerson] = useState<CatalogPerson | null>(null);
  const [playbackError, setPlaybackError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);
  const theme = useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerThemeSnapshot);
  const closeSongDetails = useCallback(() => setDetailsTrack(null), []);
  const closePersonDetails = useCallback(() => setSelectedPerson(null), []);
  const people = useMemo(() => buildCatalogPeople(tracks), [tracks]);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visiblePeople = normalizedQuery
    ? people.filter((person) => person.name.toLocaleLowerCase().includes(normalizedQuery)).slice(0, 8)
    : [];
  const visibleTracks = tracks.filter((track) =>
    `${track.title} ${track.artist} ${track.genre ?? ""} ${track.credits.map((credit) => credit.contributor).join(" ")}`
      .toLocaleLowerCase()
      .includes(normalizedQuery),
  );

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

  async function playTrack(track: CatalogTrack) {
    setSelectedTrack(track);
    setPlaybackError("");
    const audio = audioRef.current;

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
    if (selectedTrack?.id === track.id && playing) {
      audioRef.current?.pause();
      setPlaying(false);
      return;
    }

    void playTrack(track);
  }

  function skipTrack(direction: -1 | 1) {
    if (tracks.length < 1) return;
    const currentIndex = tracks.findIndex((track) => track.id === selectedTrack?.id);
    const nextIndex = currentIndex < 0
      ? 0
      : (currentIndex + direction + tracks.length) % tracks.length;
    void playTrack(tracks[nextIndex]);
  }

  return (
    <div className="h-dvh overflow-hidden text-sm">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[220px] flex-col border-r border-white/[0.06] bg-[#10182f]/95 px-4 py-6 md:flex">
        <Link href="/" className="mb-9 flex items-center gap-3 px-2" aria-label="RUSKAYA home">
          <div className="grid h-9 w-9 place-items-center rounded-full border border-[#6fffe9]/60 text-[#6fffe9]"><Sparkles size={17} /></div>
          <span className="text-lg font-bold tracking-[0.22em]">RUSKAYA</span>
        </Link>
        <nav className="space-y-1" aria-label="Primary navigation">
          <Link href="/" className="flex h-11 items-center gap-3 rounded-xl bg-white/[0.08] px-3 font-medium text-white"><Home size={19} /> Home</Link>
          <a href="#catalog" className="flex h-11 items-center gap-3 rounded-xl px-3 text-white/55 hover:bg-white/[0.05] hover:text-white"><Compass size={19} /> Discover</a>
          <Link href="/listener-dashboard" className="flex h-11 items-center gap-3 rounded-xl px-3 text-white/55 hover:bg-white/[0.05] hover:text-white"><Library size={19} /> Your Library</Link>
          <Link href="/artist-studio" className="flex h-11 items-center gap-3 rounded-xl px-3 text-white/55 hover:bg-white/[0.05] hover:text-white"><Mic2 size={19} /> Artist Studio</Link>
        </nav>
        <div className="mt-8 px-3">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-white/35">Your music</p>
          <Link href="/listener-dashboard#liked-songs" className="flex h-10 items-center gap-3 text-white/65 transition hover:text-[#6fffe9]"><Heart size={17} /> Liked songs</Link>
          <Link href="/listener-dashboard#playlists" className="flex h-10 items-center gap-3 text-white/65 transition hover:text-[#6fffe9]"><ListMusic size={17} /> Playlists</Link>
        </div>
        <Link href="/artist-studio" className="mt-auto flex h-11 items-center justify-center gap-2 rounded-xl bg-[#5bc0be] font-semibold text-[#0b132b] hover:bg-[#6fffe9]">
          <Upload size={17} /> Artist Studio
        </Link>
      </aside>

      <main className="app-main h-full overflow-y-auto md:ml-[220px]">
        <header className="sticky top-0 z-50 flex h-20 items-center justify-between px-5 md:px-8">
          <div className="flex gap-2">
            <button onClick={() => history.back()} className="hidden h-9 w-9 place-items-center rounded-full border border-white/10 bg-[#0b132b]/80 text-white/60 md:grid" aria-label="Go back"><ChevronLeft size={18} /></button>
            <button onClick={() => history.forward()} className="hidden h-9 w-9 place-items-center rounded-full border border-white/10 bg-[#0b132b]/80 text-white/60 md:grid" aria-label="Go forward"><ChevronRight size={18} /></button>
          </div>
          <div className="relative z-50 w-full max-w-[560px] md:mr-auto md:ml-4">
            <label className="flex h-11 w-full items-center gap-3 rounded-full border border-white/15 bg-white/[0.045] px-5 text-white/55 shadow-[0_8px_30px_rgba(0,0,0,0.16)] backdrop-blur-xl transition focus-within:border-[#6fffe9]/50 focus-within:bg-white/[0.07]">
              <Search size={18} className="shrink-0 text-[#6fffe9]/75" />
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
                className="absolute left-0 right-0 top-[calc(100%+0.55rem)] max-h-[min(70dvh,520px)] overflow-y-auto rounded-2xl border border-white/15 bg-[#11182d]/85 p-2 shadow-2xl backdrop-blur-2xl"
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
                              className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-white/10 bg-[#3a506b] bg-cover bg-center text-[10px] font-semibold text-[#a6fff2]"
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
                {!visiblePeople.length && !visibleTracks.length ? (
                  <p className="px-3 py-5 text-center text-sm text-white/50">No artists, contributors, or tracks match.</p>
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

        <div className="px-5 pb-10 md:px-8">
          <section className="mb-9">
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.22em] text-[#6fffe9]">Music, with its makers</p>
            <h1 className="mb-5 text-3xl font-semibold tracking-tight md:text-4xl">Discover something real</h1>
            {databaseConfigured ? (
              tracks.length ? (
                <div className="scrollbar-none flex gap-4 overflow-x-auto">
                  {tracks.slice(0, 4).map((track) => (
                    <div key={track.id} className="group relative w-[168px] shrink-0 text-left md:w-[205px]">
                      <button onClick={() => void playTrack(track)} className="w-full text-left" aria-label={`Play ${track.title} by ${track.artist}`}>
                        <div className="relative">
                          <Cover track={track} />
                          <span className="absolute bottom-3 right-3 grid h-11 w-11 translate-y-2 place-items-center rounded-full bg-[#6fffe9] text-[#0b132b] opacity-0 shadow-xl group-hover:translate-y-0 group-hover:opacity-100">
                            <Play size={18} fill="currentColor" />
                          </span>
                        </div>
                        <span className="mt-3 block truncate font-semibold">{track.title}</span>
                        <span className="mt-1 block truncate text-xs leading-5 text-white/45">{track.artist}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDetailsTrack(track)}
                        className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-[#0b132b]/80 text-white/75 opacity-100 backdrop-blur transition hover:bg-[#6fffe9] hover:text-[#0b132b] sm:opacity-0 sm:group-hover:opacity-100"
                        aria-label={`View ${track.title} details`}
                      >
                        <Info size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-2xl border border-white/[0.08] bg-[#1c2541]/65 p-5 text-white/60">
                  No published tracks yet. Tracks appear here once they are added to the catalog and approved for release.
                </p>
              )
            ) : (
              <p className="rounded-2xl border border-[#5bc0be]/25 bg-[#1c2541]/65 p-5 text-white/70">
                Supabase is not configured. Add the project URL and publishable key from <code className="text-[#6fffe9]">.env.example</code>, then apply the catalog migration to load published music.
              </p>
            )}
          </section>

          <section id="catalog" className="scroll-mt-24">
            <div className="rounded-[24px] border border-white/[0.07] bg-[#1c2541]/65 p-5 md:p-6">
              <div className="mb-5">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#5bc0be]">Catalog</p>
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
                        className="mr-2 grid h-9 w-9 shrink-0 place-items-center rounded-full text-white/45 hover:bg-white/[0.08] hover:text-[#6fffe9]"
                        aria-label={`View ${track.title} details`}
                      >
                        <Info size={17} />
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

      <div
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.07] bg-[#10182f]/95 backdrop-blur-xl md:bottom-3 md:left-[236px] md:right-4 md:rounded-2xl"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex h-[72px] max-w-[1180px] items-center px-3 md:h-16 md:px-4">
          {selectedTrack ? <Cover track={selectedTrack} small /> : <div className="h-12 w-12 rounded-[16px] bg-[#1c2541]" />}
          <div className="ml-3 min-w-0 flex-1 md:w-48 md:flex-none">
            <button
              type="button"
              onClick={() => selectedTrack && setDetailsTrack(selectedTrack)}
              disabled={!selectedTrack}
              className="block max-w-full truncate text-left text-sm font-semibold hover:text-[#6fffe9] disabled:cursor-default"
              aria-label={selectedTrack ? `View ${selectedTrack.title} details` : undefined}
            >
              {selectedTrack?.title ?? "Choose a track"}
            </button>
            <p className="truncate text-xs text-white/45">{playbackError || selectedTrack?.artist || "Your music will appear here"}</p>
          </div>
          <audio
            ref={audioRef}
            className="hidden"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onError={() => {
              const message = "Audio could not be loaded. Check the track's storage file and access policy.";
              setPlaybackError(message);
              console.error("RUSKAYA playback error", message);
            }}
          />
          <div className="flex flex-1 items-center justify-center gap-5">
            <button onClick={() => skipTrack(-1)} disabled={!tracks.length} className="hidden text-white/50 hover:text-white disabled:opacity-30 md:block" aria-label="Previous track"><SkipBack size={17} /></button>
            <button onClick={() => void togglePlayback()} disabled={!selectedTrack} className="grid h-10 w-10 place-items-center rounded-full bg-white text-[#0b132b] disabled:opacity-40" aria-label={playing ? "Pause" : "Play"}>
              {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>
            <button onClick={() => skipTrack(1)} disabled={!tracks.length} className="hidden text-white/50 hover:text-white disabled:opacity-30 md:block" aria-label="Next track"><SkipForward size={17} /></button>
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
              className="w-20 accent-[#6fffe9]"
              aria-label="Volume"
            />
          </label>
        </div>
        <nav className="grid h-14 grid-cols-4 border-t border-white/[0.06] md:hidden" aria-label="Mobile navigation">
          <Link href="/" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/70"><Home size={18} /> Home</Link>
          <a href="#catalog" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/60"><Search size={18} /> Discover</a>
          <Link href="/listener-dashboard" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/70"><Library size={18} /> Library</Link>
          <Link href="/artist-studio" className="flex flex-col items-center justify-center gap-1 text-[10px] text-white/50"><Mic2 size={18} /> Studio</Link>
        </nav>
      </div>

      {detailsTrack ? (
        <SongDetailsDialog
          track={detailsTrack}
          catalogPeople={people}
          isPlaying={playing && selectedTrack?.id === detailsTrack.id}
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
