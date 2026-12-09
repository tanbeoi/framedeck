import { SiteHeader } from "@/components/site-header";
import { AuthForm } from "@/components/auth-form";

const errors: Record<string, string> = {
  invalid:
    "Enter a valid email and password. For sign-up, include your name and use at least 8 password characters.",
  credentials:
    "We couldn’t sign you in. Check your email and password, and confirm your email before trying again.",
  signup:
    "We couldn’t create the account. Check your details and password, or try signing in if you already have an account.",
  "rate-limit":
    "Too many attempts. Please wait a few minutes before trying again.",
  unavailable:
    "We couldn’t reach authentication right now. Please try again shortly.",
  confirmation:
    "That confirmation link couldn’t finish signing you in. It may have expired, already been used, or been opened in a different browser. Try signing in; if your email is still unconfirmed, request a new link by signing up again.",
};
const messages: Record<string, string> = {
  "check-email":
    "Check your email for a confirmation link. Open it in the same browser where you signed up, then return here to sign in if needed.",
  "signed-out": "You’ve signed out.",
};
export function AuthPage({
  signup,
  error,
  message,
}: {
  signup: boolean;
  error?: string;
  message?: string;
}) {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page workspace">
        <section className="auth-panel">
          <p className="eyebrow">PHOTOGRAPHER WORKSPACE</p>
          <h1>{signup ? "Make room for your work." : "Welcome back."}</h1>
          <p className="intro">
            {signup
              ? "Create your FrameDeck account to organise shoots and collect client selections."
              : "Sign in to your FrameDeck account."}
          </p>
          {error && (
            <p className="lab-error" role="alert">
              {errors[error] ?? "Something went wrong. Please try again."}
            </p>
          )}
          {message && messages[message] && (
            <p className="auth-notice" role="status">
              {messages[message]}
            </p>
          )}
          <AuthForm signup={signup} />
        </section>
      </main>
    </>
  );
}
