import { DeleteCollectionButton } from "@/components/collection-controls";
import { CreateProjectForm } from "@/components/create-project-form";
import { listProjects } from "@/server/projects";
import Link from "next/link";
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
  const { data: projects, error: projectError } = await listProjects(
    supabase,
    user.id,
  );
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
          Start a project, then add photos at its root or organise them into folders.
        </p>
        <div className="collection-toolbar">
          <CreateProjectForm />
        </div>
        <section className="project-list" aria-labelledby="project-list-title">
          <div className="project-list-heading">
            <h2 id="project-list-title">Your projects</h2>
            {projects && (
              <span className="auth-hint">
                {projects.length}
                {projects.length === 100 ? " most recent" : " saved"}
              </span>
            )}
          </div>
          {projectError ? (
            <div className="lab-error" role="alert">
              <p>
                Your projects could not be loaded. Your saved projects have not
                been removed.
              </p>
              <Link href="/dashboard" prefetch={false}>
                Try loading again
              </Link>
            </div>
          ) : projects?.length ? (
            <ul className="project-grid">
              {projects.map((project) => (
                <li className="project-card" key={project.id}>
                  <h3>
                    <Link href={`/dashboard/projects/${project.id}`}>
                      {project.name}
                    </Link>
                  </h3>
                  {project.description && (
                    <p className="project-description">{project.description}</p>
                  )}
                  <p className="auth-hint">
                    Created{" "}
                    <time dateTime={project.created_at}>
                      {new Intl.DateTimeFormat("en-AU", {
                        dateStyle: "medium",
                        timeZone: "Australia/Melbourne",
                      }).format(new Date(project.created_at))}
                    </time>
                  </p>
                  <div className="card-actions">
                    <Link href={`/dashboard/projects/${project.id}`}>
                      Open project
                    </Link>
                    <DeleteCollectionButton
                      kind="project"
                      name={project.name}
                      endpoint={`/api/projects/${project.id}`}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-state">
              <h3>No projects yet</h3>
              <p>
                Use Create project to add your first shoot. It will stay here
                when you come back.
              </p>
            </div>
          )}
        </section>
      </main>
    </>
  );
}
