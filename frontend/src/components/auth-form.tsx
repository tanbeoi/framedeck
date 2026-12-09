"use client";
import Link from "next/link";
import { useId, useState } from "react";

export function AuthForm({ signup }: { signup: boolean }) {
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const passwordId = useId();
  return (
    <form
      className="auth-form"
      action={`/api/auth/${signup ? "sign-up" : "sign-in"}`}
      method="post"
      onSubmit={() => setPending(true)}
    >
      {signup && (
        <label>
          Your name
          <input name="name" required maxLength={200} autoComplete="name" />
        </label>
      )}
      <label>
        Email
        <input
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
        />
      </label>
      <div className="auth-password-field">
        <label htmlFor={passwordId}>Password</label>
        <div className="auth-password-row">
          <input
            id={passwordId}
            name="password"
            type={showPassword ? "text" : "password"}
            required
            minLength={signup ? 8 : undefined}
            maxLength={1024}
            autoComplete={signup ? "new-password" : "current-password"}
          />
          <button
            className="password-toggle"
            type="button"
            aria-controls={passwordId}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
      </div>
      {signup && (
        <p className="auth-hint">
          Use at least 8 characters. You’ll receive an email to confirm your
          account.
        </p>
      )}
      <button className="button" type="submit" disabled={pending}>
        {pending ? "Please wait…" : signup ? "Create account" : "Sign in"}
      </button>
      <p>
        {signup ? "Already have an account? " : "New to FrameDeck? "}
        <Link href={signup ? "/sign-in" : "/sign-up"}>
          {signup ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
