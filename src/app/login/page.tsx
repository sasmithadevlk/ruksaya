import { Suspense } from "react";
import { AuthForm } from "@/components/auth-form";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Suspense fallback={<main className="grid min-h-dvh place-items-center text-white/60">Loading sign in…</main>}>
      <LoginPageContent searchParams={searchParams} />
    </Suspense>
  );
}

async function LoginPageContent({
  searchParams,
}: {
  searchParams: PageProps<"/login">["searchParams"];
}) {
  const query = await searchParams;
  const next = query.next === "/admin" || query.next === "/listener-dashboard"
    ? query.next
    : undefined;

  return <AuthForm mode="login" next={next} />;
}
