"use client";

import { AudioLines, BadgeCheck, CalendarDays, Disc3, Music2, Pause, Play, UsersRound, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { PersonDetailsDialog } from "@/components/person-details-dialog";
import { TrackEngagement } from "@/components/track-engagement";
import type { CatalogTrack } from "@/lib/catalog";
import type { CatalogPerson } from "@/lib/catalog-people";

type ContributorNode = {
  id: string | null;
  name: string;
  roles: string[];
  avatarUrl: string | null;
  isVerified: boolean;
  isOverflow?: boolean;
};

function groupContributors(credits: CatalogTrack["credits"]): ContributorNode[] {
  const grouped = new Map<string, ContributorNode>();

  for (const credit of credits) {
    const contributor = grouped.get(credit.contributorId) ?? {
      id: credit.contributorId,
      name: credit.contributor,
      roles: [],
      avatarUrl: credit.avatarUrl,
      isVerified: false,
    };
    contributor.roles.push(credit.role);
    contributor.avatarUrl ||= credit.avatarUrl;
    contributor.isVerified ||= credit.isVerified;
    grouped.set(credit.contributorId, contributor);
  }

  return [...grouped.values()];
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

export function SongDetailsDialog({
  track,
  catalogPeople,
  isPlaying,
  onClose,
  onTogglePlay,
}: {
  track: CatalogTrack;
  catalogPeople: CatalogPerson[];
  isPlaying: boolean;
  onClose: () => void;
  onTogglePlay: (track: CatalogTrack) => void;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const [selectedPerson, setSelectedPerson] = useState<CatalogPerson | null>(null);
  const personDialogOpenRef = useRef(false);
  const closePersonDialog = useCallback(() => setSelectedPerson(null), []);

  useEffect(() => {
    personDialogOpenRef.current = selectedPerson !== null;
  }, [selectedPerson]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (personDialogOpenRef.current) return;
        onClose();
        return;
      }

      if (event.key !== "Tab") return;
      const focusableElements = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusableElements?.length) return;

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

  const contributors = groupContributors(track.credits);
  const visibleContributors: ContributorNode[] = contributors.length > 8
    ? [
        ...contributors.slice(0, 7),
        {
          id: null,
          name: `+${contributors.length - 7} more`,
          roles: ["contributors"],
          avatarUrl: null,
          isVerified: false,
          isOverflow: true,
        },
      ]
    : contributors;
  const graphNodes = visibleContributors.map((contributor, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / Math.max(visibleContributors.length, 1);
    return {
      ...contributor,
      x: 400 + Math.cos(angle) * 260,
      y: 260 + Math.sin(angle) * 170,
    };
  });
  const releaseDate = track.releaseDate
    ? new Date(`${track.releaseDate}T00:00:00`).toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
      })
    : null;
  const artistPerson = catalogPeople.find((person) => person.key === `artist:${track.artistId}`);

  function openContributor(contributorId: string | null) {
    if (!contributorId) return;
    const person = catalogPeople.find((entry) => entry.kind === "Contributor" && entry.id === contributorId);
    if (person) setSelectedPerson(person);
  }

  return (
    <>
    <div
      className="fixed inset-0 z-[60] grid place-items-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="song-details-title"
        className="max-h-[92dvh] w-full max-w-5xl overflow-y-auto overscroll-contain rounded-3xl border border-white/10 bg-[#10182f] shadow-2xl"
      >
        <div className="sticky top-0 z-10 flex justify-end border-b border-white/[0.06] bg-[#10182f]/95 p-3 backdrop-blur">
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/10 text-white/65 hover:bg-white/[0.08] hover:text-white"
            aria-label="Close song details"
          >
            <X size={19} />
          </button>
        </div>

        <div className="px-5 pb-8 sm:px-8 sm:pb-10">
          <div className="grid gap-6 pb-8 pt-3 sm:grid-cols-[200px_1fr] sm:items-end sm:gap-8">
            <div
              role="img"
              aria-label={`${track.title} cover artwork`}
              className="aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-[#1c2541] bg-cover bg-center shadow-xl"
              style={track.coverUrl ? { backgroundImage: `url("${track.coverUrl}")` } : undefined}
            >
              {!track.coverUrl ? (
                <div className="grid h-full place-items-center text-4xl font-semibold tracking-widest text-[#6fffe9]/70">
                  {track.title.slice(0, 2).toUpperCase()}
                </div>
              ) : null}
            </div>

            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.22em] text-[#6fffe9]">Track details</p>
              <h1 id="song-details-title" className="mt-3 break-words text-3xl font-semibold tracking-tight sm:text-4xl">
                {track.title}
              </h1>
              <p className="mt-2 text-lg text-white/65">{track.artist}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {track.genre ? (
                  <span className="rounded-full border border-[#5bc0be]/30 bg-[#5bc0be]/10 px-3 py-1 text-xs font-medium text-[#a6fff2]">
                    {track.genre}
                  </span>
                ) : null}
                <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/55">
                  {track.durationSeconds === null
                    ? "Duration unavailable"
                    : `${Math.floor(track.durationSeconds / 60)}:${String(track.durationSeconds % 60).padStart(2, "0")}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onTogglePlay(track)}
                disabled={!track.audioUrl}
                className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-[#6fffe9] px-5 font-semibold text-[#0b132b] hover:bg-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isPlaying ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
                {isPlaying ? "Pause track" : "Play track"}
              </button>
            </div>
          </div>

          <section className="border-t border-white/10 pt-7" aria-labelledby="song-dna-title">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#9b8cff]">RUSKAYA DNA</p>
                <h2 id="song-dna-title" className="mt-2 text-2xl font-semibold">The people behind this track</h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-white/50">
                  Follow the connections from the artist to every credited contributor.
                </p>
              </div>
              <div className="flex items-center gap-2 rounded-full border border-[#8f83ff]/25 bg-[#776bff]/10 px-3 py-2 text-xs text-white/70">
                <UsersRound size={15} className="text-[#b8adff]" />
                {contributors.length} {contributors.length === 1 ? "contributor" : "contributors"}
              </div>
            </div>

            <div className="mt-6 grid gap-4 lg:grid-cols-[1.35fr_0.85fr]">
              <div>
                <div
                  role="group"
                  aria-label="Song DNA contributor map"
                  className="relative hidden aspect-[16/10] min-h-[360px] overflow-hidden rounded-3xl border border-[#8f83ff]/30 bg-[#11152f] md:block"
                >
                  <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(100,76,255,0.28),rgba(17,21,47,0.16)_48%,rgba(6,10,31,0.92)_100%)]" />
                  <div className="absolute inset-0 opacity-30 [background-image:linear-gradient(rgba(174,167,255,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(174,167,255,0.08)_1px,transparent_1px)] [background-size:44px_44px]" />

                  <svg viewBox="0 0 800 520" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
                    <defs>
                      <linearGradient id="song-dna-edge" x1="0" x2="1" y1="0" y2="1">
                        <stop offset="0%" stopColor="#9b8cff" stopOpacity="0.8" />
                        <stop offset="100%" stopColor="#66e9ed" stopOpacity="0.24" />
                      </linearGradient>
                    </defs>
                    <circle cx="400" cy="260" r="118" fill="none" stroke="#9b8cff" strokeOpacity="0.12" />
                    <circle cx="400" cy="260" r="168" fill="none" stroke="#9b8cff" strokeDasharray="3 9" strokeOpacity="0.2" />
                    {graphNodes.map((node) => (
                      <g key={node.id ?? node.name}>
                        <line x1="400" y1="260" x2={node.x} y2={node.y} stroke="url(#song-dna-edge)" strokeWidth="1.5" />
                        <circle cx={node.x} cy={node.y} r="4" fill="#b8adff" />
                      </g>
                    ))}
                  </svg>

                  <button
                    type="button"
                    onClick={() => artistPerson && setSelectedPerson(artistPerson)}
                    aria-label={`View ${track.artist} contributions`}
                    className="absolute left-1/2 top-1/2 z-10 flex w-[156px] -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-2xl border border-[#a99dff]/50 bg-[#10142c]/90 p-3 text-center shadow-[0_0_45px_rgba(115,98,255,0.35)] backdrop-blur hover:border-[#6fffe9]/70"
                  >
                    <div
                      className="h-[76px] w-[76px] overflow-hidden rounded-full border-2 border-[#b8adff]/80 bg-cover bg-center"
                      style={
                        track.artistAvatarUrl || track.coverUrl
                          ? { backgroundImage: `url("${track.artistAvatarUrl ?? track.coverUrl}")` }
                          : undefined
                      }
                    >
                      {!track.artistAvatarUrl && !track.coverUrl ? (
                        <div className="grid h-full place-items-center bg-[#282456] text-xl font-bold text-white">{initials(track.artist)}</div>
                      ) : null}
                    </div>
                    <p className="mt-2 max-w-full truncate text-sm font-semibold">{track.artist}</p>
                    <p className="max-w-full truncate text-[11px] text-white/50">{track.title}</p>
                  </button>

                  {graphNodes.map((node) => (
                    <button
                      type="button"
                      key={node.id ?? node.name}
                      disabled={node.isOverflow}
                      onClick={() => openContributor(node.id)}
                      aria-label={node.isOverflow ? node.name : `View ${node.name} contributions`}
                      className="absolute z-10 w-[132px] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[#aaa0ff]/30 bg-[#171a38]/95 p-2.5 text-left shadow-lg backdrop-blur transition hover:border-[#6fffe9]/60 disabled:cursor-default"
                      style={{ left: `${(node.x / 800) * 100}%`, top: `${(node.y / 520) * 100}%` }}
                    >
                      <div className="flex items-center gap-2">
                        <div
                          role={node.avatarUrl ? "img" : undefined}
                          aria-label={node.avatarUrl ? `${node.name} profile photo` : undefined}
                          className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-[#8f83ff]/40 bg-[#292451] bg-cover bg-center text-[10px] font-bold text-[#c7c0ff]"
                          style={node.avatarUrl ? { backgroundImage: `url("${node.avatarUrl}")` } : undefined}
                        >
                          {!node.avatarUrl ? (node.isOverflow ? "+" : initials(node.name)) : null}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[11px] font-semibold" title={node.name}>{node.name}</p>
                          <p className="truncate text-[9px] leading-4 text-[#b8adff]" title={node.roles.join(", ")}>
                            {node.isOverflow ? node.roles[0] : node.roles.slice(0, 2).join(" · ")}
                            {!node.isOverflow && node.roles.length > 2 ? ` +${node.roles.length - 2}` : ""}
                          </p>
                        </div>
                      </div>
                    </button>
                  ))}

                  {!graphNodes.length ? (
                    <p className="absolute bottom-5 left-0 right-0 text-center text-xs text-white/45">Contributor credits are not available yet.</p>
                  ) : null}
                </div>

                <div className="mt-4 rounded-2xl border border-[#8f83ff]/25 bg-[#151936] p-4 md:hidden">
                  <div className="flex items-center gap-3">
                    <div
                      className="h-14 w-14 shrink-0 rounded-full border-2 border-[#a99dff]/70 bg-cover bg-center"
                      style={
                        track.artistAvatarUrl || track.coverUrl
                          ? { backgroundImage: `url("${track.artistAvatarUrl ?? track.coverUrl}")` }
                          : undefined
                      }
                    >
                      {!track.artistAvatarUrl && !track.coverUrl ? (
                        <div className="grid h-full place-items-center font-semibold text-white">{initials(track.artist)}</div>
                      ) : null}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{track.artist}</p>
                      <p className="truncate text-xs text-white/50">{track.title}</p>
                    </div>
                    <AudioLines size={18} className="ml-auto shrink-0 text-[#b8adff]" />
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {contributors.map((contributor) => (
                      <button
                        key={contributor.id}
                        type="button"
                        onClick={() => openContributor(contributor.id)}
                        aria-label={`View ${contributor.name} contributions`}
                        className="inline-flex items-center gap-2 rounded-full border border-[#8f83ff]/25 bg-[#776bff]/10 py-1 pl-1 pr-3 text-xs text-white/75 hover:border-[#6fffe9]/50"
                      >
                        <span
                          role={contributor.avatarUrl ? "img" : undefined}
                          aria-label={contributor.avatarUrl ? `${contributor.name} profile photo` : undefined}
                          className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full bg-[#292451] bg-cover bg-center text-[9px] font-bold text-[#c7c0ff]"
                          style={contributor.avatarUrl ? { backgroundImage: `url("${contributor.avatarUrl}")` } : undefined}
                        >
                          {!contributor.avatarUrl ? initials(contributor.name) : null}
                        </span>
                        <span>{contributor.name}</span>
                      </button>
                    ))}
                    {!contributors.length ? <span className="text-xs text-white/45">Contributor credits are not available yet.</span> : null}
                  </div>
                </div>
              </div>

              <aside className="space-y-4">
                <article className="rounded-3xl border border-[#8f83ff]/25 bg-gradient-to-br from-[#25204b] to-[#14172f] p-5">
                  <div className="flex items-center gap-2">
                    <Disc3 size={17} className="text-[#b8adff]" />
                    <h3 className="font-semibold">About the song</h3>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-white/60">
                    {track.description?.trim() || "No song story has been shared for this release yet."}
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    {[
                      { label: "Genre", value: track.genre },
                      { label: "Language", value: track.language },
                      { label: "Released", value: releaseDate },
                      {
                        label: "Duration",
                        value: track.durationSeconds === null
                          ? null
                          : `${Math.floor(track.durationSeconds / 60)}:${String(track.durationSeconds % 60).padStart(2, "0")}`,
                      },
                    ].map(({ label, value }) => (
                      <div key={label} className="rounded-xl border border-white/[0.07] bg-black/10 px-3 py-2">
                        <p className="text-[9px] font-bold uppercase tracking-[0.15em] text-white/35">{label}</p>
                        <p className="mt-1 truncate text-xs font-medium text-white/75">{value || "Not set"}</p>
                      </div>
                    ))}
                  </div>
                </article>

                <article className="rounded-3xl border border-[#8f83ff]/25 bg-[#14172f]/90 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Music2 size={17} className="text-[#b8adff]" />
                      <h3 className="font-semibold">Credits</h3>
                    </div>
                    <span className="text-xs text-white/40">{track.credits.length} entries</span>
                  </div>
                  {track.credits.length ? (
                    <ul className="mt-4 space-y-3">
                      {track.credits.map((credit, index) => (
                        <li key={`${credit.role}-${credit.contributorId}-${index}`} className="border-t border-white/[0.07] pt-3 first:border-0 first:pt-0">
                          <button
                            type="button"
                            onClick={() => openContributor(credit.contributorId)}
                            aria-label={`View ${credit.contributor} contributions`}
                            className="flex w-full items-start justify-between gap-3 rounded-lg text-left hover:bg-white/[0.03]"
                          >
                          <div className="flex min-w-0 items-start gap-3">
                            <div
                              role={credit.avatarUrl ? "img" : undefined}
                              aria-label={credit.avatarUrl ? `${credit.contributor} profile photo` : undefined}
                              className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-[#8f83ff]/25 bg-[#292451] bg-cover bg-center text-[10px] font-bold text-[#c7c0ff]"
                              style={credit.avatarUrl ? { backgroundImage: `url("${credit.avatarUrl}")` } : undefined}
                            >
                              {!credit.avatarUrl ? initials(credit.contributor) : null}
                            </div>
                            <div className="min-w-0">
                              <p className="text-[11px] font-medium text-[#b8adff]">{credit.role}</p>
                              <p className="mt-1 truncate text-sm font-semibold">{credit.contributor}</p>
                              {credit.description ? <p className="mt-1 text-xs leading-5 text-white/45">{credit.description}</p> : null}
                            </div>
                          </div>
                          {credit.isVerified ? <BadgeCheck size={15} className="mt-1 shrink-0 text-[#8ee8d7]" aria-label="Verified contributor" /> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-4 text-sm text-white/45">Contributor credits haven’t been added to this release yet.</p>
                  )}
                </article>
              </aside>
            </div>

            {track.creditExceptions.length ? (
              <article className="mt-4 rounded-2xl border border-[#8f83ff]/20 bg-[#171a38] p-5">
                <div className="flex items-center gap-2">
                  <CalendarDays size={16} className="text-[#b8adff]" />
                  <h3 className="text-sm font-semibold">Credit notes</h3>
                </div>
                <ul className="mt-3 space-y-2">
                  {track.creditExceptions.map((exception) => (
                    <li key={`${exception.role}-${exception.reason}`} className="text-sm leading-6 text-white/60">
                      <span className="font-medium text-white/80">{exception.role}:</span> {exception.reason}
                    </li>
                  ))}
                </ul>
              </article>
            ) : null}
          </section>
          <TrackEngagement track={track} />
        </div>
      </section>
    </div>
    {selectedPerson ? (
      <PersonDetailsDialog person={selectedPerson} onClose={closePersonDialog} />
    ) : null}
    </>
  );
}
