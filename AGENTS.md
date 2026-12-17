# FrameDeck project instructions

## Product source of truth

- Follow docs/product-brief.md and docs/source/FrameDeck_Project_Brief_2026-12-17.docx over older product notes.
- Project is the root folder: allow photos at root and arbitrary nested folders. There is no Gallery entity or folder type.
- Views, filters, swipes and bulk actions affect immediate photos in the opened location only. Sharing can include descendants, but navigation must not flatten them.
- Original JPEG retention, optional ORIGINAL assets (JPEG only), photographer hiding/culling and reviewer UNREVIEWED/SELECTED/REJECTED are required in their respective future features.
- Old KEEP/MUST_HAVE enums and the no-originals policy are legacy; do not build new features around them.
- Current scope is projects and nested folder management (create, rename, move, delete). Uploads, culling, gestures and ZIP implementation are not part of this step.

## Architecture

- Keep UI and backend in the existing `frontend/` Next.js application.
- Use Next.js Route Handlers in `src/app/api/` and small shared server-only
  functions in `src/server/` when needed. Do not recreate NestJS-style complexity.
- Supabase PostgreSQL stores data; Supabase Auth authenticates photographers.
- Use private Cloudflare R2 for browser-generated previews/thumbnails and retained original JPEGs when uploading is implemented.
  Retain unchanged original JPEGs when uploads are implemented; never upload or retain original RAW files.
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
- Projects contain root photos and optional nested folders. Parent folders, photo locations and share targets must belong to the same project; prevent cycles and cross-project moves.
- Required PREVIEW/THUMBNAIL assets and optional ORIGINAL for JPEG inputs only. RAW originals are forbidden.
- Reviewer states are UNREVIEWED, SELECTED and REJECTED. Photographer hiding is separate from reviewer rejection.
- Revalidate current folder ancestry, share validity and hidden-photo state before issuing any client asset URLs or accepting selections.
- Preserve records and IDs in migrations; historical selection values are archived privately when consolidated.
- The initial migrations are validated locally, but hosted application must be confirmed separately.
- Reviewer database functions are server-only (service_role); never expose the service key to browsers.
- Use the SQL access tests and concurrent-folder-move test for database changes.
