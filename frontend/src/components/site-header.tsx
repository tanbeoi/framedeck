import Link from "next/link";
import { Suspense } from "react";
import { createServerSupabase } from "@/server/supabase/server";

function AccountLink({ signedIn }: { signedIn: boolean }) {
  return signedIn ? (
    <form action="/api/auth/sign-out" method="post">
      <button className="account-signout" type="submit">
        Sign out
      </button>
    </form>
  ) : (
    <Link href="/sign-in">Sign in</Link>
  );
}

async function CurrentAccount() {
  // Public pages also work without configuring Supabase.
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  ) {
    return <AccountLink signedIn={false} />;
  }
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  return <AccountLink signedIn={!error && !!user} />;
}

export function SiteHeader({ signedIn }: { signedIn?: boolean }) {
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
        {signedIn === undefined ? (
          <Suspense
            fallback={
              <span className="account-loading" aria-label="Checking account">
                Account
              </span>
            }
          >
            <CurrentAccount />
          </Suspense>
        ) : (
          <AccountLink signedIn={signedIn} />
        )}
      </nav>
    </header>
  );
}
