# FrameDeck project instructions

## Product source of truth

- Follow docs/product-brief.md and FrameDeck_Master_Project_Brief_20Dec.docx over older product notes.
- Project is the root folder: allow photos at root and arbitrary nested folders. There is no Gallery entity or folder type.
- Views, filters, swipes and bulk actions affect immediate photos in the opened location only. Sharing can include descendants, but navigation must not flatten them.
- Photographer chooses Optimised (default) or Original per upload batch. Only JPEG honours Original; RAW/PNG/WebP/HEIC resolve to Optimised. Clients download the retained file and cannot change quality.
- Require PREVIEW, THUMBNAIL and exactly one downloadable MASTER (4000px/90%) or ORIGINAL (JPEG, exact input bytes). Never store RAW originals.
- Photographer hiding/culling and reviewer UNREVIEWED/SELECTED/REJECTED remain required.
- Old KEEP/MUST_HAVE enums and the no-originals policy are legacy; do not build new features around them.
- Current approved step is sequential batch photo uploads at project root or in a folder: private R2, verified assets, atomic metadata saving and desktop grid density with progressive full-screen viewing (cached PREVIEW or thumbnail fallback, then decoded MASTER/ORIGINAL). Preload nearby previews only, never full-quality grid assets. Photographer culling uses the existing viewer. Rejecting is reversible; permanent deletion requires confirmation and a durable storage cleanup job. Client review and ZIP delivery are subsequent steps.

## Architecture

- Keep UI and backend in the existing `frontend/` Next.js application.
- Use Next.js Route Handlers in `src/app/api/` and small shared server-only
  functions in `src/server/` when needed. Do not recreate NestJS-style complexity.
- Supabase PostgreSQL stores data; Supabase Auth authenticates photographers.
- Use private Cloudflare R2 for browser-generated MASTER/PREVIEW/THUMBNAIL or retained ORIGINAL JPEGs according to effective upload quality. Never upload original RAW files.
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
- Ready photos require PREVIEW/THUMBNAIL plus one MASTER or ORIGINAL matching photos.upload_quality. Incomplete uploads may temporarily lack assets; never allow both download types.
- Preserve existing original objects and metadata. Historical preview-only photos remain incomplete; never relabel a preview as MASTER. Use only new migrations.
- RAW JPEG masters within 4000px avoid recompression; copy inherited orientation into EXIF if absent, preserving compressed pixels. Original JPEG mode always preserves every input byte.
- Reviewer states are UNREVIEWED, SELECTED and REJECTED. Photographer hiding is separate from reviewer rejection.
- Revalidate current folder ancestry, share validity and hidden-photo state before issuing any client asset URLs or accepting selections.
- Preserve records and IDs in migrations; historical selection values are archived privately when consolidated.
- The initial migrations are validated locally, but hosted application must be confirmed separately.
- Reviewer database functions are server-only (service_role); never expose the service key to browsers.
- Use the SQL access tests and concurrent-folder-move test for database changes.
