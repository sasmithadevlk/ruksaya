"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { ContributorSearchPopup, type ContributorSelection } from "@/components/contributor-search-popup";

const roles = [
  { slug: "composer", label: "Composer", required: true },
  { slug: "lyricist", label: "Lyricist", required: true },
  { slug: "mixing-engineer", label: "Mixing engineer", required: true },
  { slug: "mastering-engineer", label: "Mastering engineer", required: true },
  { slug: "music-producer", label: "Music producer", required: false },
] as const;

type CreditEntry = { roleSlug: string; names: string[] };
type CreditException = { roleSlug: string; reason: string };
type ContributorAvatarUpdate = { contributorId: string | null; roleSlug: string; name: string; path: string };
type SelectedContributor = ContributorSelection & { roleSlug: string };

const avatarTypes: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
const AVATAR_LIMIT = 5 * 1024 * 1024;

export function CreditSubmissionForm({
  artistId,
  trackId,
  onSubmitted,
}: {
  artistId: string;
  trackId: string;
  onSubmitted: () => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [contributorsByRole, setContributorsByRole] = useState<Record<string, ContributorSelection[]>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const formData = new FormData(event.currentTarget);
    const credits: CreditEntry[] = [];
    const exceptions: CreditException[] = [];
    const avatarFiles: { contributorId: string | null; roleSlug: string; name: string; file: File; contentType: string }[] = [];
    const selectedContributors: SelectedContributor[] = [];

    for (const role of roles) {
      const contributors = contributorsByRole[role.slug] ?? [];
      const names = contributors.map((contributor) => contributor.name.trim());
      const notApplicable = formData.get(`na-${role.slug}`) === "on";
      const reason = String(formData.get(`reason-${role.slug}`) ?? "").trim();

      if (names.length > 20) {
        setError(`Add no more than 20 ${role.label.toLowerCase()} contributors.`);
        return;
      }
      if (names.some((name) => name.length < 2 || name.length > 100)) {
        setError(`${role.label} names must be between 2 and 100 characters.`);
        return;
      }
      for (const [index, contributor] of contributors.entries()) {
        const name = contributor.name;
        const file = formData.get(`avatar-${role.slug}-${index}`);
        if (!(file instanceof File) || file.size === 0) continue;

        const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
        const contentType = avatarTypes[extension];
        if (!contentType || (file.type && file.type !== contentType)) {
          setError(`${name}'s photo must be JPG, PNG, or WebP.`);
          return;
        }
        if (file.size > AVATAR_LIMIT) {
          setError(`${name}'s photo must be 5 MB or smaller.`);
          return;
        }
        avatarFiles.push({ contributorId: contributor.id, roleSlug: role.slug, name, file, contentType });
      }
      if (role.required && names.length > 0 && notApplicable) {
        setError(`Enter ${role.label.toLowerCase()} names or mark the role not applicable, not both.`);
        return;
      }
      if (role.required && names.length === 0 && !notApplicable) {
        setError(`Add at least one ${role.label.toLowerCase()} or choose Not applicable.`);
        return;
      }
      if (role.required && notApplicable && (reason.length < 3 || reason.length > 500)) {
        setError(`Give a 3–500 character reason for ${role.label.toLowerCase()} being not applicable.`);
        return;
      }

      if (names.length) {
        credits.push({ roleSlug: role.slug, names });
        selectedContributors.push(...contributors.map((contributor) => ({ ...contributor, roleSlug: role.slug })));
      }
      if (role.required && notApplicable) exceptions.push({ roleSlug: role.slug, reason });
    }

    if (formData.get("creditsConfirmed") !== "on") {
      setError("Confirm that these credits are accurate and authorized before submitting.");
      return;
    }

    setBusy(true);
    const uploadedAvatarPaths: string[] = [];
    let supabase: ReturnType<typeof createSupabaseBrowserClient> | null = null;
    try {
      supabase = createSupabaseBrowserClient();
      const avatarUpdates: ContributorAvatarUpdate[] = [];
      const uploadedContributors = new Set<string>();
      for (const avatar of avatarFiles) {
        const contributorKey = avatar.contributorId ?? avatar.name.toLocaleLowerCase();
        if (uploadedContributors.has(contributorKey)) continue;

        const extension = avatar.file.name.split(".").pop()?.toLowerCase() ?? "";
        const path = `${artistId}/contributors/${crypto.randomUUID()}.${extension}`;
        const { error: avatarError } = await supabase.storage
          .from("track-artwork")
          .upload(path, avatar.file, { contentType: avatar.contentType, upsert: false });
        if (avatarError) throw new Error(`${avatar.name}'s photo upload failed: ${avatarError.message}`);

        uploadedAvatarPaths.push(path);
        uploadedContributors.add(contributorKey);
        avatarUpdates.push({
          contributorId: avatar.contributorId,
          roleSlug: avatar.roleSlug,
          name: avatar.name,
          path,
        });
      }

      const { error: submissionError } = await supabase.rpc("submit_track_for_review_with_contributors", {
        p_track_id: trackId,
        p_credits: credits,
        p_exceptions: exceptions,
        p_credits_confirmed: true,
        p_avatar_updates: avatarUpdates,
        p_selected_contributors: selectedContributors.filter((contributor) => contributor.id !== null),
      });

      if (submissionError) throw new Error(submissionError.message);
      uploadedAvatarPaths.length = 0;
      onSubmitted();
      router.refresh();
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      let cleanupNote = "";
      if (supabase && uploadedAvatarPaths.length) {
        try {
          const { error: cleanupError } = await supabase.storage.from("track-artwork").remove(uploadedAvatarPaths);
          if (cleanupError) cleanupNote = ` Avatar cleanup also failed: ${cleanupError.message}`;
        } catch (cleanupReason) {
          const cleanupMessage = cleanupReason instanceof Error ? cleanupReason.message : String(cleanupReason);
          cleanupNote = ` Avatar cleanup also failed: ${cleanupMessage}`;
        }
      }
      setError(`Could not submit track: ${message}.${cleanupNote}`);
      console.error("RUSKAYA track review submission failed", reason);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 rounded-xl border border-[var(--accent)]/20 bg-[var(--background)]/70 p-4">
      <h3 className="font-semibold text-[var(--accent)]">Music Credits &amp; DNA</h3>
      <p className="mt-1 text-xs leading-5 text-white/50">
        Search for an existing contributor or add a new one. Composer, lyricist, mixing, and mastering credits are required; if a role does not apply, provide a reason.
      </p>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {roles.map((role) => (
          <fieldset key={role.slug} className="min-w-0 space-y-2">
            <legend className="text-sm font-medium text-white/75">
              {role.label}{role.required ? " *" : " (optional)"}
            </legend>
            <ContributorSearchPopup
              selected={contributorsByRole[role.slug] ?? []}
              onChange={(contributors) => setContributorsByRole((current) => ({
                ...current,
                [role.slug]: contributors,
              }))}
              disabled={busy}
            />
            {(contributorsByRole[role.slug] ?? []).map((contributor, index) => (
              <label key={`${role.slug}-${contributor.id ?? contributor.name}-${index}`} className="block rounded-lg border border-white/[0.07] bg-[var(--surface-elevated)]/60 p-2.5 text-xs text-white/60">
                <span className="mb-2 block">Optional photo for {contributor.name} · JPG, PNG, or WebP · up to 5 MB</span>
                <input
                  type="file"
                  name={`avatar-${role.slug}-${index}`}
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  aria-label={`Photo for ${contributor.name}`}
                  className="block w-full text-[11px] text-white/55 file:mr-2 file:rounded-md file:border-0 file:bg-[var(--accent)] file:px-2 file:py-1 file:text-white"
                />
              </label>
            ))}
            {role.required ? (
              <>
                <label className="flex items-center gap-2 text-xs text-white/60">
                  <input type="checkbox" name={`na-${role.slug}`} className="accent-[var(--accent)]" />
                  Not applicable
                </label>
                <input
                  name={`reason-${role.slug}`}
                  maxLength={500}
                  placeholder="Reason if not applicable"
                  aria-label={`${role.label} not applicable reason`}
                  className="h-9 w-full rounded-lg border border-white/10 bg-[var(--surface-elevated)] px-3 text-xs text-white placeholder:text-white/35"
                />
              </>
            ) : null}
          </fieldset>
        ))}
      </div>

      <label className="mt-4 flex items-start gap-2 text-xs leading-5 text-white/65">
        <input type="checkbox" name="creditsConfirmed" className="mt-1 accent-[var(--accent)]" />
        I confirm these credits are accurate and authorized.
      </label>
      {error ? <p role="alert" className="mt-3 text-sm text-[var(--accent)]">{error}</p> : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <button disabled={busy} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--button-text)] disabled:opacity-50">
          {busy ? "Submitting…" : "Submit for approval"}
        </button>
        <button type="button" disabled={busy} onClick={onSubmitted} className="rounded-lg border border-white/10 px-4 py-2 text-sm text-white/70 disabled:opacity-50">
          Cancel
        </button>
      </div>
    </form>
  );
}
