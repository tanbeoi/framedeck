# Photographer authentication

## Try it locally

1. Run `npm run dev` from `frontend/` and open http://localhost:3000/sign-up.
2. Enter your name, email and a password of at least eight characters.
3. Open Supabase's confirmation email in the same browser where you signed up.
4. The callback establishes your session and redirects to `/dashboard`.
5. Refresh: you should remain signed in. Click Sign out, then revisit `/dashboard`;
   you should be asked to sign in. Try a wrong password too.

Supabase dashboard configuration: enable Email and Confirm email; Site URL
`http://localhost:3000`, Redirect URLs `http://localhost:3000/**`. The existing
default confirmation email template works with this PKCE callback flow. When
using another port or deploying, update the allowed URLs accordingly.

The PKCE verifier cookie is created during signup, so the email link needs the
same browser. If the email was already confirmed but session exchange fails,
ordinary email/password sign-in can finish login. An expired/unconfirmed link
has an error message and the user can retry signup to request confirmation.
If delivery fails because of the project's Supabase mail configuration or limits,
check its Auth logs; custom SMTP is needed before broad public email testing.

## Follow one request

The sign-in form POSTs to `/api/auth/sign-in`. The handler validates input and
same-origin submission, asks Supabase to verify the email/password, then writes
the session cookies and redirects to the workspace. Supabase handles passwords;
FrameDeck stores no password in PostgreSQL or logs.

The server render helper first awaits Next.js `connection()` so auth SDK clock
reads happen at request time rather than during prerendering. It is called inside
the dashboard Suspense boundary.

The Next.js `src/proxy.ts` refreshes cookie sessions on auth pages and dashboard
routes. Dashboard rendering separately calls `auth.getUser()` to verify the
session with Supabase; it does not trust an email, browser state or an unverified
cookie. Database access policies remain the final ownership boundary for rows.
Future APIs must verify their own user rather than relying only on Proxy.

Sign-up POSTs to `/api/auth/sign-up` and supplies display-name metadata for the
existing profile trigger. Confirmation returns to `/auth/callback`, which
exchanges the code for a cookie session. Its redirect destination is fixed;
it never follows a user-supplied `next` URL.

Sign-out POSTs to `/api/auth/sign-out` and uses local-session scope (this browser).
GET cannot sign out, and cross-origin submissions are rejected. Signing out does
not revoke sessions on other devices. Auth responses are private/no-store;
Supabase's refresh cookies and cache headers are preserved in responses.

The shared header displays Sign out for a verified signed-in user, and Sign in
for a signed-out user. Dashboard passes its already-verified state; public pages
resolve the header account control inside a request-time Suspense boundary.
Proxy refreshes sessions on those pages too. No account-specific header is
shared through a public cache.

The homepage and Image Lab remain public. Project creation and listing are implemented; folder
management remains a future feature. See [project flow](projects.md). The service-role key is not used for
photographer authentication; the publishable key and user session are sufficient.

## Code locations

- `frontend/src/components/auth-form.tsx`: native POST forms, browser validation and pending state.
- `frontend/src/app/api/auth/[action]/route.ts`: sign-up, sign-in and sign-out.
- `frontend/src/app/auth/callback/route.ts`: email code exchange.
- `frontend/src/server/supabase/server.ts`: per-request server/render clients.
- `frontend/src/proxy.ts`: session refresh and response-cookie propagation.
- `frontend/src/app/dashboard/page.tsx`: verified-user gate and sign-out button.

## Verification

From `frontend/`, run `npm run test:auth`. This builds a separate production app
at `.next-auth-test/` with an ephemeral local mock Auth server and serves it on
port 3112. It never uses the real project's URL, sends emails, creates Supabase
users or writes application rows. It leaves an existing dev server alone.

Checks cover anonymous/forged-session denial, input and credential errors,
same-origin enforcement, POST-only sign-out, PKCE signup cookies, confirmation,
fixed redirects, session persistence and refresh, and logout. Lint, typecheck
and a production build are also run separately. Real hosted email delivery,
Supabase project configuration and the Auth-to-Profile trigger still need the
manual real-account walkthrough above.

Run `npm run test:auth:dev` for the same isolated checks in development mode,
including detection of unstable-value prerender errors.
