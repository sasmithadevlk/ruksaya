import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signOutAction } from "@/app/auth/actions";
import { AdminReviewPanel, type ReviewQueueTrack } from "@/components/admin-review-panel";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const reviewQueueSchema = z.array(z.object({
  id: z.string().uuid(),
  title: z.string(),
  genre: z.string().nullable(),
  created_at: z.string(),
  artist: z.string(),
  cover_path: z.string().nullable(),
  audio_path: z.string().nullable(),
  credits: z.array(z.object({
    role: z.string(),
    contributor: z.string(),
  })),
  exceptions: z.array(z.object({
    role: z.string(),
    reason: z.string(),
  })),
}));

export default function AdminPage() {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-white/60">Loading admin review queue…</main>}>
      <AdminPageContent />
    </Suspense>
  );
}

async function AdminPageContent() {
  await connection();
  const supabase = await createSupabaseServerClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();

  if (!userData.user) redirect("/admin/login");
  if (userError) throw new Error(`Could not verify your session: ${userError.message}`);

  const { data: adminResult, error: adminError } = await supabase.rpc("is_ruskaya_admin");
  if (adminError) throw new Error(`Could not verify admin access: ${adminError.message}`);
  const parsedAdmin = z.boolean().safeParse(adminResult);
  if (!parsedAdmin.success) throw new Error("Supabase returned an invalid admin access result.");
  if (!parsedAdmin.data) {
    return (
      <main className="grid min-h-dvh place-items-center px-5 py-12">
        <section className="w-full max-w-lg rounded-3xl border border-white/10 bg-[var(--surface-elevated)] p-8">
          <Link href="/" className="text-xs font-bold tracking-[0.24em] text-[var(--accent)]">RUSKAYA</Link>
          <h1 className="mt-6 text-2xl font-semibold">Admin access required</h1>
          <p className="mt-3 text-sm leading-6 text-white/55">This account is not authorized to review releases. Add its Supabase Auth user ID to the admin allow-list in the Supabase SQL Editor.</p>
          <Link href="/" className="mt-6 inline-block text-sm font-semibold text-[var(--accent)]">Return to music</Link>
        </section>
      </main>
    );
  }

  const { data: queueData, error: queueError } = await supabase.rpc("get_admin_review_queue");
  if (queueError) throw new Error(`Could not load the review queue: ${queueError.message}`);
  const parsedQueue = reviewQueueSchema.safeParse(queueData);
  if (!parsedQueue.success) throw new Error("Supabase returned invalid review queue data.");

  const tracks: ReviewQueueTrack[] = await Promise.all(parsedQueue.data.map(async (track) => {
    const [coverResult, audioResult] = await Promise.all([
      track.cover_path
        ? supabase.storage.from("track-artwork").createSignedUrl(track.cover_path, 3600)
        : Promise.resolve({ data: null, error: null }),
      track.audio_path
        ? supabase.storage.from("track-audio").createSignedUrl(track.audio_path, 3600)
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (coverResult.error) throw new Error(`Could not load artwork for "${track.title}": ${coverResult.error.message}`);
    if (audioResult.error) throw new Error(`Could not load audio for "${track.title}": ${audioResult.error.message}`);

    return {
      ...track,
      coverUrl: coverResult.data?.signedUrl ?? null,
      audioUrl: audioResult.data?.signedUrl ?? null,
    };
  }));

  return (
    <main className="min-h-dvh px-5 py-8 pb-16 md:px-10">
      <div className="mx-auto max-w-6xl">
        <header className="mb-9 flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/" className="text-xs font-bold tracking-[0.24em] text-[var(--accent)]">RUSKAYA</Link>
            <p className="mt-6 text-xs font-bold uppercase tracking-[0.2em] text-[var(--accent)]">Admin</p>
            <h1 className="mt-1 text-3xl font-semibold">Release review</h1>
            <p className="mt-2 text-sm text-white/50">{tracks.length} {tracks.length === 1 ? "track" : "tracks"} awaiting review</p>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/blog" className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/[0.05]">Community blog</Link>
            <Link href="/artist-studio" className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/[0.05]">Artist studio</Link>
            <form action={signOutAction}>
              <button className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/70 hover:bg-white/[0.05]">Sign out</button>
            </form>
          </div>
        </header>
        <AdminReviewPanel tracks={tracks} />
      </div>
    </main>
  );
}
