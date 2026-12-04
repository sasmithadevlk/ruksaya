import { Suspense } from "react";
import { connection } from "next/server";
import { RuskayaApp } from "@/components/ruskaya-app";
import { getPublishedTracks } from "@/lib/catalog";

function HomeLoading() {
  return (
    <main className="grid min-h-dvh place-items-center text-white/60">
      Loading the RUSKAYA catalog…
    </main>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<HomeLoading />}>
      <DynamicHome />
    </Suspense>
  );
}

async function DynamicHome() {
  await connection();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const databaseConfigured = Boolean(url && publishableKey);
  const tracks = databaseConfigured ? await getPublishedTracks() : [];

  return <RuskayaApp tracks={tracks} databaseConfigured={databaseConfigured} />;
}
