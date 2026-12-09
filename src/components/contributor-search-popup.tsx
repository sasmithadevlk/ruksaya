"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { z } from "zod";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export type ContributorSelection = {
  id: string | null;
  name: string;
};

type ContributorResult = ContributorSelection & {
  contributions: string[];
};

const contributorSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string(),
});
const creditSchema = z.object({
  contributor_id: z.string().uuid(),
  track_id: z.string().uuid(),
  role_id: z.string().uuid().nullable(),
});
const trackSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  artist_id: z.string().uuid(),
});
const roleSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});
const artistSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string(),
});

async function searchContributors(query: string): Promise<ContributorResult[]> {
  const supabase = createSupabaseBrowserClient();
  const contributorsResult = await supabase
    .from("music_contributors")
    .select("id,display_name")
    .ilike("display_name", `%${query}%`)
    .order("display_name")
    .limit(10);

  if (contributorsResult.error) {
    throw new Error(`Contributor search failed: ${contributorsResult.error.message}`);
  }
  const parsedContributors = z.array(contributorSchema).safeParse(contributorsResult.data);
  if (!parsedContributors.success) {
    throw new Error("Supabase returned invalid contributor search results.");
  }
  const contributors = parsedContributors.data;
  if (!contributors.length) return [];

  const contributorIds = contributors.map((contributor) => contributor.id);
  const creditsResult = await supabase
    .from("track_credits")
    .select("contributor_id,track_id,role_id")
    .in("contributor_id", contributorIds)
    .order("credit_order")
    .limit(100);
  if (creditsResult.error) {
    throw new Error(`Could not load contributor credits: ${creditsResult.error.message}`);
  }
  const parsedCredits = z.array(creditSchema).safeParse(creditsResult.data);
  if (!parsedCredits.success) {
    throw new Error("Supabase returned invalid contributor credits.");
  }

  const trackIds = [...new Set(parsedCredits.data.map((credit) => credit.track_id))];
  const roleIds = [...new Set(parsedCredits.data.flatMap((credit) => credit.role_id ? [credit.role_id] : []))];
  const [tracksResult, rolesResult] = await Promise.all([
    trackIds.length
      ? supabase.from("tracks").select("id,title,artist_id").in("id", trackIds).eq("status", "published")
      : Promise.resolve({ data: [], error: null }),
    roleIds.length
      ? supabase.from("contributor_roles").select("id,name").in("id", roleIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (tracksResult.error) {
    throw new Error(`Could not load published contributor tracks: ${tracksResult.error.message}`);
  }
  if (rolesResult.error) {
    throw new Error(`Could not load contributor roles: ${rolesResult.error.message}`);
  }

  const parsedTracks = z.array(trackSchema).safeParse(tracksResult.data);
  const parsedRoles = z.array(roleSchema).safeParse(rolesResult.data);
  if (!parsedTracks.success || !parsedRoles.success) {
    throw new Error("Supabase returned invalid contributor history.");
  }

  const artistIds = [...new Set(parsedTracks.data.map((track) => track.artist_id))];
  const artistsResult = artistIds.length
    ? await supabase.from("artists").select("id,display_name").in("id", artistIds)
    : { data: [], error: null };
  if (artistsResult.error) {
    throw new Error(`Could not load artist names for contributor history: ${artistsResult.error.message}`);
  }
  const parsedArtists = z.array(artistSchema).safeParse(artistsResult.data);
  if (!parsedArtists.success) {
    throw new Error("Supabase returned invalid contributor history artist data.");
  }

  const trackById = new Map(parsedTracks.data.map((track) => [track.id, track]));
  const roleById = new Map(parsedRoles.data.map((role) => [role.id, role.name]));
  const artistById = new Map(parsedArtists.data.map((artist) => [artist.id, artist.display_name]));
  const contributionByContributor = new Map<string, string[]>();

  for (const credit of parsedCredits.data) {
    const track = trackById.get(credit.track_id);
    if (!track) continue;
    const artist = artistById.get(track.artist_id);
    const role = credit.role_id ? roleById.get(credit.role_id) : null;
    if (!artist || !role) continue;
    const contributions = contributionByContributor.get(credit.contributor_id) ?? [];
    contributions.push(`${role} · ${track.title} — ${artist}`);
    contributionByContributor.set(credit.contributor_id, contributions);
  }

  return contributors.map((contributor) => ({
    id: contributor.id,
    name: contributor.display_name,
    contributions: contributionByContributor.get(contributor.id) ?? [],
  }));
}

export function ContributorSearchPopup({
  selected,
  onChange,
  disabled,
}: {
  selected: ContributorSelection[];
  onChange: (contributors: ContributorSelection[]) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ContributorResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectionError, setSelectionError] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const closePopup = useCallback(() => {
    setOpen(false);
    setQuery("");
    setResults([]);
    setLoading(false);
    setError("");
  }, []);

  useEffect(() => {
    const normalizedQuery = query.trim();
    let active = true;
    if (!open || normalizedQuery.length < 2) return;

    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      void searchContributors(normalizedQuery)
        .then((contributors) => {
          if (active) setResults(contributors);
        })
        .catch((reason: unknown) => {
          if (active) {
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closePopup();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = document.querySelectorAll<HTMLElement>(
        '[data-contributor-dialog] button:not([disabled]), [data-contributor-dialog] input:not([disabled])',
      );
      if (!focusable.length) return;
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
    searchInputRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [closePopup, open]);

  function addContributor(contributor: ContributorSelection) {
    setSelectionError("");
    if (selected.length >= 20) {
      setSelectionError("Add no more than 20 contributors to this role.");
      return;
    }
    if (selected.some((entry) =>
      entry.id === contributor.id
      || entry.name.toLocaleLowerCase() === contributor.name.toLocaleLowerCase()
    )) {
      setSelectionError(`${contributor.name} is already selected for this role.`);
      return;
    }
    onChange([...selected, contributor]);
    closePopup();
  }

  const trimmedQuery = query.trim();
  const exactMatch = results.some((contributor) =>
    contributor.name.toLocaleLowerCase() === trimmedQuery.toLocaleLowerCase()
  );

  return (
    <>
      <div className="space-y-2">
        {selected.length ? (
          <ul className="space-y-2">
            {selected.map((contributor, index) => (
              <li key={`${contributor.id ?? contributor.name}-${index}`} className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[var(--surface-elevated)]/60 px-3 py-2">
                <span className="min-w-0 truncate text-sm text-white/85">
                  {contributor.name}
                  {contributor.id ? null : <span className="ml-2 text-[10px] uppercase tracking-wide text-[var(--accent)]/70">New contributor</span>}
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onChange(selected.filter((_, selectedIndex) => selectedIndex !== index))}
                  className="shrink-0 rounded px-2 py-1 text-xs text-white/55 hover:bg-white/[0.08] hover:text-white disabled:opacity-50"
                  aria-label={`Remove ${contributor.name}`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setSelectionError("");
            setOpen(true);
          }}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-[var(--accent)]/30 px-3 text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent)]/10 disabled:opacity-50"
        >
          <Search size={14} />
          Search or add contributor
        </button>
        {selectionError ? <p role="alert" className="text-xs text-[var(--accent)]">{selectionError}</p> : null}
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-[70] grid place-items-center bg-black/75 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePopup();
          }}
        >
          <section
            data-contributor-dialog
            role="dialog"
            aria-modal="true"
            aria-labelledby="contributor-search-title"
            className="flex max-h-[85dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[var(--background)] shadow-2xl"
          >
            <header className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-[var(--accent)]">Contributor directory</p>
                <h2 id="contributor-search-title" className="mt-1 text-lg font-semibold">Find or add a contributor</h2>
                <p className="mt-1 text-xs text-white/45">This is a contributor card, not an artist profile.</p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closePopup}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/10 text-white/65 hover:bg-white/[0.08]"
                aria-label="Close contributor search"
              >
                <X size={17} />
              </button>
            </header>

            <div className="overflow-y-auto p-5">
              <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-[var(--background)] px-3">
                <Search size={16} className="shrink-0 text-white/40" />
                <input
                  ref={searchInputRef}
                  value={query}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setQuery(value);
                    setResults([]);
                    setError("");
                    setLoading(value.trim().length >= 2);
                  }}
                  maxLength={100}
                  placeholder="Search by contributor name"
                  aria-label="Search contributors"
                  className="h-11 min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35"
                />
              </label>

              {trimmedQuery.length < 2 ? (
                <p className="py-5 text-center text-sm text-white/45">Type at least 2 characters to search.</p>
              ) : null}
              {loading ? <p role="status" className="py-5 text-center text-sm text-white/50">Searching contributors…</p> : null}
              {error ? <p role="alert" className="py-4 text-sm text-[var(--accent)]">{error}</p> : null}

              {!loading && !error && trimmedQuery.length >= 2 ? (
                <ul className="mt-3 space-y-2">
                  {results.map((contributor) => (
                    <li key={contributor.id} className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
                      <div className="flex items-center gap-3">
                        <div aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-xs font-semibold text-[var(--accent)]">
                          {contributor.name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white">{contributor.name}</p>
                          {contributor.contributions.length ? (
                            <ul className="mt-1 space-y-1">
                              {contributor.contributions.slice(0, 3).map((contribution) => (
                                <li key={contribution} className="truncate text-[11px] text-white/50">{contribution}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1 text-[11px] text-white/40">No published contributions yet</p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => addContributor(contributor)}
                          className="shrink-0 rounded-lg bg-[var(--accent)] px-3 py-2 text-xs font-semibold text-[var(--button-text)] hover:bg-[var(--accent)] disabled:opacity-50"
                        >
                          Select
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {!loading && !error && trimmedQuery.length >= 2 && !exactMatch ? (
                <button
                  type="button"
                  disabled={disabled || trimmedQuery.length > 100}
                  onClick={() => addContributor({ id: null, name: trimmedQuery })}
                  className="mt-3 w-full rounded-xl border border-dashed border-[var(--accent)]/35 px-4 py-3 text-left text-sm text-[var(--accent)] hover:bg-[var(--accent)]/[0.07] disabled:opacity-50"
                >
                  Add “{trimmedQuery}” as a new contributor
                </button>
              ) : null}
            </div>
          </section>
        </div>
      ) : null}
    </>
  );
}
