import Link from "next/link";
export default function NotFound() {
  return (
    <main id="main" className="page workspace">
      <p className="eyebrow">404</p>
      <h1>This frame is missing.</h1>
      <p className="intro">The page you are looking for could not be found.</p>
      <Link className="button" href="/">
        Back to Framedeck
      </Link>
    </main>
  );
}
