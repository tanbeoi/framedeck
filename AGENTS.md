# FrameDeck project instructions

## Architecture

- Keep UI and backend in the existing `frontend/` Next.js application.
- Use Next.js Route Handlers in `src/app/api/` and small shared server-only
  functions in `src/server/` when needed. Do not recreate NestJS-style complexity.
- Supabase PostgreSQL stores data; Supabase Auth authenticates photographers.
- Use private Cloudflare R2 for browser-generated previews and thumbnails only.
  Never upload or retain original image files.
- One repository, one Next.js deployment on Vercel; no separate backend server.
- Google Drive and StorageConnection are deferred beyond the MVP.

## Access and data rules

- Photographers may manage only their own data. Enforce permissions on the
  server with appropriate Supabase RLS policies.
- Reviewers need only a valid share link and a name; no mandatory account.
- Use random share tokens, store their hashes, and support revocation.
- Bind reviewer sessions to authorised project/folder scope; verify current
  link validity and session ownership for access and selection changes.
- Enforce one current selection per reviewer/photo with a database constraint.
- Keep service credentials server-only; issue temporary signed R2 URLs only
  after permission checks. Never put secrets in NEXT_PUBLIC_ variables.

## Collaboration and scope

- Explain significant architectural and backend decisions before implementing.
- Do not start major implementation or install unnecessary dependencies until
  the updated development plan has been reviewed with the user.
- Keep the user involved in database design, auth, RLS, sessions, upload flow
  and selection logic; AI can handle boilerplate and repetitive UI.
- Follow docs/architecture.md and docs/roadmap.md. Written MVP scope takes
  precedence over deferred entities still visible in the reference diagrams.
- Preserve unrelated user changes and do not commit unless requested.

## Verification

Run appropriate checks from frontend/: npm run lint, npm run typecheck and
npm run build. Follow frontend/AGENTS.md for version-specific Next.js guidance.

## Approved database design

- Use supabase/migrations for schema and policy changes; never edit an applied migration.
- Projects contain optional nested folders and photos at any level. No cross-project moves or folder cycles.
- The initial migrations are validated locally, but hosted application must be confirmed separately.
- Reviewer database functions are server-only (service_role); never expose the service key to browsers.
- Use the SQL access tests and concurrent-folder-move test for database changes.
