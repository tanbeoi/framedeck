import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createServerSupabase } from "@/server/supabase/server";
import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = { title: "Workspace" };

export default function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main id="main" className="page workspace">
          <p>Opening workspace…</p>
        </main>
      }
    >
      <ProtectedDashboard searchParams={searchParams} />
    </Suspense>
  );
}

async function ProtectedDashboard({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) redirect("/sign-in");
  return (
    <>
      <SiteHeader signedIn />
      <main id="main" className="page workspace">
        <p className="eyebrow">YOUR WORKSPACE</p>
        {params.error === "sign-out" && (
          <p className="lab-error" role="alert">
            Sign-out could not finish. Please try again.
          </p>
        )}
        <div className="workspace-account">
          <p>Signed in as {user.email}</p>
        </div>
        <h1>Room for your next shoot.</h1>
        <p className="intro">
          Projects bring your folders and client feedback together.
        </p>
        <section className="empty-state" aria-labelledby="project-heading">
          <div className="frame-symbol" aria-hidden="true">
            ＋
          </div>
          <h2 id="project-heading">Your projects will live here</h2>
          <p>
            This workspace is being built. Project creation and your saved
            folders will become available when the backend is connected.
          </p>
          <span className="badge">Coming soon</span>
        </section>
      </main>
    </>
  );
}
