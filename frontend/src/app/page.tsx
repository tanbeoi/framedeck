import Link from "next/link";
import { SiteHeader } from "@/components/site-header";

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page">
        <section className="hero">
          <p className="eyebrow">PHOTO PROOFING, SIMPLIFIED</p>
          <h1>
            Great photos.
            <br />
            <span>Clear decisions.</span>
          </h1>
          <p className="intro">
            A focused space to share your work, gather client selections, and
            find the frames that matter.
          </p>
          <Link className="button" href="/dashboard">
            Open workspace
          </Link>
        </section>
        <section className="steps" aria-label="The Framedeck workflow">
          {[
            [
              "Organize your work",
              "Keep photos at the project root or organise them into nested folders.",
            ],
            [
              "Share a perspective",
              "Invite clients to review a project or an individual folder.",
            ],
            [
              "Find the final frames",
              "Bring selections together for a simpler handoff.",
            ],
          ].map(([title, description]) => (
            <article key={title}>
              <h2>{title}</h2>
              <p>{description}</p>
            </article>
          ))}
        </section>
        <footer>
          Built for the space between the shoot and the final edit.
        </footer>
      </main>
    </>
  );
}
