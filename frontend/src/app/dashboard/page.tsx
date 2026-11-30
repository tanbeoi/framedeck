import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = { title: "Workspace" };

export default function Dashboard() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page workspace">
        <p className="eyebrow">YOUR WORKSPACE</p>
        <h1>Room for your next shoot.</h1>
        <p className="intro">
          Projects bring your galleries and client feedback together.
        </p>
        <section className="empty-state" aria-labelledby="project-heading">
          <div className="frame-symbol" aria-hidden="true">
            ＋
          </div>
          <h2 id="project-heading">Your projects will live here</h2>
          <p>
            This workspace is being built. Project creation and your saved
            galleries will become available when the backend is connected.
          </p>
          <span className="badge">Coming soon</span>
        </section>
      </main>
    </>
  );
}
