import { Suspense } from "react";
import type { Metadata } from "next";
import { AuthPage } from "@/components/auth-page";
export const metadata: Metadata = { title: "Create account" };
async function Content({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  return <AuthPage signup error={params.error} />;
}

export default function Page(props: Parameters<typeof Content>[0]) {
  return (
    <Suspense
      fallback={
        <main id="main" className="page workspace">
          <p>Loading…</p>
        </main>
      }
    >
      <Content {...props} />
    </Suspense>
  );
}
