"use client";

import { useCallback, useEffect, useRef } from "react";
import { BadgeCheck, Music2, X } from "lucide-react";
import type { CatalogPerson } from "@/lib/catalog-people";
import { ArtistFollowButton } from "@/components/artist-follow-button";

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

export function PersonDetailsDialog({
  person,
  onClose,
}: {
  person: CatalogPerson;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => onClose(), [onClose]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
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
  }, [close]);

  return (
    <div
      className="fixed inset-0 z-[80] grid place-items-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="person-details-title"
        className="flex max-h-[88dvh] w-full max-w-xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[var(--background)] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-white/[0.08] p-5 sm:p-6">
          <div className="flex min-w-0 items-center gap-4">
            <div
              role={person.avatarUrl ? "img" : undefined}
              aria-label={person.avatarUrl ? `${person.name} photo` : undefined}
              className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--accent)]/40 bg-[var(--accent)] bg-cover bg-center text-sm font-bold text-[var(--accent)]"
              style={person.avatarUrl ? { backgroundImage: `url("${person.avatarUrl}")` } : undefined}
            >
              {!person.avatarUrl ? initials(person.name) : null}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent)]">{person.kind}</p>
              <h2 id="person-details-title" className="mt-1 flex items-center gap-2 truncate text-xl font-semibold">
                <span className="truncate">{person.name}</span>
                {person.isVerified ? <BadgeCheck size={17} className="shrink-0 text-[var(--accent)]" aria-label="Verified contributor" /> : null}
              </h2>
              <p className="mt-1 text-xs text-white/45">
                {person.contributions.length} {person.contributions.length === 1 ? "release" : "releases"} in the catalog
              </p>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={close}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 text-white/65 hover:bg-white/[0.08] hover:text-white"
            aria-label={`Close ${person.name} details`}
          >
            <X size={17} />
          </button>
        </header>

        <div className="overflow-y-auto p-5 sm:p-6">
          {person.kind === "Artist" ? (
            <div className="mb-5">
              <ArtistFollowButton artistId={person.id} artistName={person.name} />
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <Music2 size={16} className="text-[var(--accent)]" />
            <h3 className="font-semibold">Contributions</h3>
          </div>
          {person.contributions.length ? (
            <ul className="mt-4 space-y-3">
              {person.contributions.map((contribution) => (
                <li key={contribution.trackId} className="flex gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3">
                  <div
                    role={contribution.coverUrl ? "img" : undefined}
                    aria-label={contribution.coverUrl ? `${contribution.trackTitle} cover artwork` : undefined}
                    className="h-12 w-12 shrink-0 rounded-xl bg-[var(--accent)] bg-cover bg-center"
                    style={contribution.coverUrl ? { backgroundImage: `url("${contribution.coverUrl}")` } : undefined}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{contribution.trackTitle}</p>
                    <p className="mt-1 truncate text-xs text-white/50">{contribution.artist}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {contribution.roles.map((role) => (
                        <span key={role} className="rounded-full border border-[var(--accent)]/25 bg-[var(--accent)]/10 px-2 py-1 text-[10px] text-[var(--accent)]">
                          {role}
                        </span>
                      ))}
                    </div>
                    {contribution.description ? (
                      <p className="mt-2 text-xs leading-5 text-white/45">{contribution.description}</p>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 rounded-xl border border-white/[0.08] p-4 text-sm text-white/50">
              No published contributions are listed yet.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
