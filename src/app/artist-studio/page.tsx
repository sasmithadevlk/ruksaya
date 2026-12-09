import { Suspense } from "react";
import { io } from "next/cache";
import { UserRound } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ArtistProfileEditor } from "@/components/artist-profile-editor";
import { ArtistOnboardingForm } from "@/components/artist-onboarding-form";
import { TrackManager, type ManagedTrack } from "@/components/track-manager";
import { signOutAction } from "@/app/auth/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const artistSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string(),
  biography: z.string().nullable(),
  avatar_path: z.string().nullable(),
});

const managedTracksSchema = z.array(z.object({
  id: z.string().uuid(),
  title: z.string(),
  genre: z.string().nullable(),
  release_date: z.string().nullable(),
  is_explicit: z.boolean(),
  status: z.enum(["draft", "pending", "published", "rejected"]),
  audio_path: z.string().nullable(),
  cover_path: z.string().nullable(),
  review_notes: z.string().nullable(),
}));

export default async function ArtistStudioPage() {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-white/60">Loading Artist Studio…</main>}>
      <ArtistStudioContent />
    </Suspense>
  );
}

async function ArtistStudioContent() {
  await io();
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();

  if (!userData.user) redirect("/login");
  if (userError) throw new Error(`Could not verify your session: ${userError.message}`);

  const { data: artistRecord, error: artistError } = await supabase
    .from("artists")
    .select("id,display_name,biography,avatar_path")
    .eq("owner_id", userData.user.id)
    .maybeSingle();

  if (artistError) throw new Error(`Could not load artist profile: ${artistError.message}`);

  const parsedArtist = artistSchema.nullable().safeParse(artistRecord);
  if (!parsedArtist.success) throw new Error("Supabase returned an invalid artist profile.");
  const artist = parsedArtist.data;

  if (!artist) {
    return (
      <main className="min-h-dvh px-5 py-12 md:px-10">
        <div className="mx-auto max-w-3xl">
          <Link href="/" className="text-xs font-bold tracking-[0.24em] text-[var(--accent)]">RUSKAYA</Link>
          <p className="mt-10 text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent)]">Artist Studio</p>
          <h1 className="mt-2 text-3xl font-semibold">Set up your artist profile</h1>
          <p className="mt-3 max-w-xl text-white/55">Create the artist profile that will own your tracks and uploaded assets.</p>
          <ArtistOnboardingForm />
          <form action={signOutAction} className="mt-8">
            <button className="text-sm text-white/45 hover:text-white">Sign out</button>
          </form>
        </div>
      </main>
    );
  }

  const avatarResult = artist.avatar_path
    ? await supabase.storage.from("track-artwork").createSignedUrl(artist.avatar_path, 3600)
    : { data: null, error: null };
  if (avatarResult.error) throw new Error(`Could not load artist profile photo: ${avatarResult.error.message}`);
  const avatarUrl = avatarResult.data?.signedUrl ?? null;

  const { data: trackRows, error: tracksError } = await supabase
    .from("tracks")
    .select("id,title,genre,release_date,is_explicit,status,audio_path,cover_path,review_notes")
    .eq("artist_id", artist.id)
    .order("created_at", { ascending: false });

  if (tracksError) throw new Error(`Could not load artist tracks: ${tracksError.message}`);
  const parsedTracks = managedTracksSchema.safeParse(trackRows ?? []);
  if (!parsedTracks.success) throw new Error("Supabase returned invalid artist track data.");
  const tracks: ManagedTrack[] = parsedTracks.data;

  return (
    <main className="min-h-dvh px-5 py-8 pb-16 md:px-10">
      <div className="mx-auto max-w-5xl">
        <header className="mb-9 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div
              role="img"
              aria-label={`${artist.display_name} profile photo`}
              className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border border-white/10 bg-[var(--surface-elevated)] bg-cover bg-center text-white/55"
              style={avatarUrl ? { backgroundImage: `url("${avatarUrl}")` } : undefined}
            >
              {!avatarUrl ? <UserRound size={25} /> : null}
            </div>
            <div className="min-w-0">
              <Link href="/" className="text-xs font-bold tracking-[0.24em] text-[var(--accent)]">RUSKAYA</Link>
              <p className="mt-3 text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent)]">Artist Studio</p>
              <h1 className="mt-1 break-words text-2xl font-semibold sm:text-3xl">{artist.display_name}</h1>
            </div>
          </div>
          <form action={signOutAction}>
            <button className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/[0.05]">Sign out</button>
          </form>
        </header>
        <nav aria-label="Artist Studio sections" className="mb-8 flex gap-2 overflow-x-auto border-y border-white/10 bg-white/[0.025] py-3 md:flex-wrap md:border-0 md:bg-transparent md:py-0">
          <Link href="/" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Discover</Link>
          <Link href="/blog" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Community blog</Link>
          <Link href="/listener-dashboard" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Library</Link>
          <a href="#track-upload" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Upload track</a>
          <a href="#your-tracks" className="inline-flex min-h-11 shrink-0 items-center border border-white/10 px-4 text-xs font-medium text-white/70 hover:border-[var(--accent)]/40 hover:text-[var(--accent)]">Your tracks</a>
        </nav>
        <ArtistProfileEditor
          artistId={artist.id}
          displayName={artist.display_name}
          biography={artist.biography}
          avatarPath={artist.avatar_path}
          avatarUrl={avatarUrl}
        />
        <TrackManager artistId={artist.id} tracks={tracks} />
      </div>
    </main>
  );
}
