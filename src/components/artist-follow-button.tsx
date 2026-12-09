"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
import { TASTE_CHANGE_EVENT } from "@/lib/recommendations";

function errorText(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

export function ArtistFollowButton({
  artistId,
  artistName,
  onFollowChange,
}: {
  artistId: string;
  artistName: string;
  onFollowChange?: (following: boolean) => void;
}) {
  const [userId, setUserId] = useState<string | null>(null);
  const [following, setFollowing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadFollowState() {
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

        const currentUserId = authData.user?.id ?? null;
        if (!currentUserId) {
          if (active) setUserId(null);
          return;
        }

        const { data, error: followError } = await supabase
          .from("artist_follows")
          .select("artist_id")
          .eq("artist_id", artistId)
          .maybeSingle();
        if (followError) throw new Error(`Could not check your artist follows: ${followError.message}`);

        if (active) {
          setUserId(currentUserId);
          setFollowing(data !== null);
        }
      } catch (reason) {
        if (active) setError(errorText(reason));
        console.error("RUSKAYA artist follow state could not be loaded", reason);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadFollowState();
    return () => {
      active = false;
    };
  }, [artistId]);

  async function toggleFollow() {
    if (!userId) return;
    setBusy(true);
    setError("");

    try {
      const supabase = createSupabaseBrowserClient();
      if (following) {
        const { data, error: removeError } = await supabase
          .from("artist_follows")
          .delete()
          .eq("artist_id", artistId)
          .select("artist_id")
          .maybeSingle();
        if (removeError) throw new Error(removeError.message);
        if (!data) throw new Error("The artist follow was not found or could not be removed.");
      } else {
        const { error: insertError } = await supabase.from("artist_follows").insert({ artist_id: artistId });
        if (insertError) throw new Error(insertError.message);
      }

      const nextFollowing = !following;
      setFollowing(nextFollowing);
      onFollowChange?.(nextFollowing);
      window.dispatchEvent(new Event(TASTE_CHANGE_EVENT));
    } catch (reason) {
      setError(`Could not update your artist follow: ${errorText(reason)}`);
      console.error("RUSKAYA artist follow update failed", reason);
    } finally {
      setBusy(false);
    }
  }

  if (!userId && !loading) {
    return (
      <div>
        <Link href="/login" className="inline-flex items-center border border-[var(--accent)]/30 bg-white/[0.04] px-4 py-2 text-sm font-semibold text-[var(--accent)] backdrop-blur-lg hover:bg-[var(--accent)]/10">
          Sign in to follow {artistName}
        </Link>
        {error ? <p role="alert" className="mt-2 text-xs text-red-200">{error}</p> : null}
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        disabled={loading || busy}
        aria-pressed={following}
        onClick={() => void toggleFollow()}
        className="inline-flex items-center border border-[var(--accent)]/30 bg-white/[0.04] px-4 py-2 text-sm font-semibold text-[var(--accent)] backdrop-blur-lg transition hover:bg-[var(--accent)]/10 disabled:cursor-wait disabled:opacity-50"
      >
        {loading ? "Loading…" : following ? "Following" : "Follow artist"}
      </button>
      {error ? <p role="alert" className="mt-2 text-xs text-red-200">{error}</p> : null}
    </div>
  );
}
