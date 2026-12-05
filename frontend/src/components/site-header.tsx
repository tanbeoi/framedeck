import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="site-header">
      <Link className="brand" href="/" aria-label="Framedeck home">
        <span className="brand-mark" aria-hidden="true">
          f.
        </span>
        framedeck
      </Link>
      <nav aria-label="Main navigation">
        <Link href="/dashboard">Workspace</Link>
        <Link href="/image-lab">Image lab</Link>
      </nav>
    </header>
  );
}
