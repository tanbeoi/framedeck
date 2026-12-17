# Create and list projects

Sign in and open `/dashboard`. Choose Create project to open a dialog, enter a
name and optional description, then save. On success the dialog closes, shows confirmation and
refreshes the saved-project list. The latest 100 projects are shown, newest first.
Project cards open their root, with immediate photos and folders. See [folder management](folders.md)
for create/delete dialogs, nested navigation, rename/move and pending migrations.

## Request flow

1. `collection-controls.tsx` sends JSON to `POST /api/projects`.
2. The Route Handler checks same-origin submission and verifies the user with
   Supabase Auth. It returns 401 if signed out; transient provider failures return 503.
3. It trims and validates name (1–200 characters) and description (up to 10,000).
4. `src/server/projects.ts` inserts the row with the verified user's ID. Submitted
   owner IDs are ignored. The publishable key and user session are used, not a
   service-role key, so the existing database RLS policy also applies.
5. The dashboard reads projects with an explicit owner filter and the same RLS.
   `GET /api/projects` exposes the same owner-filtered list for clients.

Responses are private/no-store and preserve refreshed session cookies. The
browser retains inputs on errors and blocks duplicate submission while saving.
An ambiguous network failure asks the user to refresh the list before retrying,
because the server may have saved the record before the response was lost.
A list-loading failure is shown as an error, not an empty project collection.

No database migrations, new dependencies, account creation or hosted test-data
writes are needed for this feature. The existing `projects` table and owner
policies must already be applied. If they are unavailable, a save/load error is
shown; no privileged fallback is used.

## Try it with your Supabase project

- Create a project with a description and refresh; it should still appear.
- Sign out and sign in as a second photographer. The first account's projects
  must not appear. Create another project and switch back to check isolation.
- Try an empty/whitespace-only name and inspect useful validation feedback.
- Try a long description and narrow/mobile layout.

## Automated verification

From `frontend/`, run `npm run test:auth` or `npm run test:auth:dev`. The existing
isolated test harness now mocks Auth and the project REST interface with two
identities. It checks anonymous denial, malformed/oversized input, CSRF, spoofed
owner IDs, repeated-request persistence, dashboard output, two-account isolation,
database failure/retry and session refresh. These tests never write to hosted
Supabase. The previously validated SQL ownership tests cover actual RLS; this
mock is not a replacement for those SQL tests or the live account walkthrough.

A browser check against the mock workspace also submitted the mobile form,
confirmed the new card appeared without a full navigation, confirmed fields
cleared, and checked the 390-pixel layout for horizontal overflow.
