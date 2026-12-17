# FrameDeck architecture

Product authority: [17 December brief](product-brief.md). Project is the root folder.
This supersedes the interim gallery model and the old no-originals policy.

## Application and responsibilities

One Next.js application in `frontend/`, one Vercel deployment. Supabase Auth
verifies photographers; Supabase PostgreSQL stores records. Private Cloudflare
R2 will store preview/thumbnail JPEGs and unchanged original JPEGs. RAW originals
never leave the browser. Google Drive and StorageConnection are deferred.

- `src/app/`: pages and layouts. Protected pages verify the user server-side.
- `src/app/api/`: HTTP validation, session/ownership checks and responses.
- `src/server/`: small shared server-only database functions; no NestJS layers.
- `src/components/`: forms, navigation, dialogs and other shared UI.
- `src/lib/process-photo.ts`: existing local JPEG/PNG/WebP, RAW-preview and HEIC processing.

Implemented: auth, project creation/listing, project-root and recursive folder
navigation, folder creation/rename/moves, breadcrumbs and confirmed safe deletion.
Root/folder views query immediate photo metadata only. Actual image display,
uploading, culling, share controls, reviewer screens and downloads remain future work.
Image Lab works locally without uploading or retaining files on the server.
See [folders](folders.md), [projects](projects.md) and [authentication](authentication.md).

## Request flow

Browser → same-origin Route Handler → verified user and project ownership →
Supabase query with user-session RLS → response. Server pages call the shared
server functions directly. Responses are private/no-store, preserving refreshed
session cookies. A service-role key is not needed for photographer CRUD.

Folder moves update `parent_folder_id` within the same project. Composite foreign
keys and database cycle guards are the final authority. Hierarchy changes lock
the project so simultaneous moves cannot introduce cycles. Root is represented
by a null parent/location, not a special hidden folder row.

## Data and access

The migration-backed [UML](objects-uml.mmd) uses eight public tables: profiles,
projects, folders, photos, media_assets, share_links, reviewers and selections.

- Profile.id matches Supabase Auth's user ID. Signup creates the profile.
- A Project owns root photos and folders. Folder parents are optional and recursive.
- Photo has required project_id and nullable folder_id. Original filename is retained;
  original dimensions can be unknown, especially for embedded RAW previews.
- Input format records JPEG/RAW/PNG/WEBP/HEIC. Historical unknown formats remain null.
- Required PREVIEW and THUMBNAIL determine readiness; optional ORIGINAL is JPEG only.
  An ORIGINAL asset cannot be registered for RAW/unknown inputs or a non-JPEG MIME type.
- Photo.is_hidden_from_clients defaults false. Photographers retain access to hidden
  photos; reviewer reads and selection writes exclude them. Reviewer rejection
  changes only that session's selection, never global visibility.
- Selection states are UNREVIEWED, SELECTED and REJECTED. One row per reviewer/photo.
  Missing selection reads as UNREVIEWED. Old REJECT becomes REJECTED; old KEEP and
  MUST_HAVE become SELECTED. Exact prior states are backed up privately by migration.
- PROJECT links have no folder target; FOLDER links cover that folder and descendants.
  Token and target are immutable; revoke/create to change them. Store token hashes only.

RLS restricts photographer data to its owner. Verified asset metadata and reviewer
choices cannot be forged by photographer table writes. Reviewers have no public
table access or required account. Their name is display data, not authentication.
Service credentials always stay server-only.

## Reviewer backend contract

Server-only RPCs validate hashed session credentials, session/link expiry,
revocation and live scope on every request. They coordinate with folder moves
through project locks. Future Route Handlers will keep session tokens in HttpOnly,
SameSite cookies (Secure in production), validate writes and sign R2 URLs.

- `create_reviewer_session`: validates link + name and returns an opaque session.
- `get_reviewer_folders`: lists immediate child folders in the opened location.
- `get_reviewer_photos`: lists immediate, visible, ready photos with only this
  session's choices; it never flattens descendant photos into the current view.
- `set_reviewer_selection`: derives reviewer from session and upserts their choice.

An omitted location opens the shared folder, or project root for a project link.
A folder link can navigate within its descendants but cannot access root/siblings.
Moving a photo or folder out of scope immediately stops new grants and selections.
Already issued signed R2 URLs remain usable until expiry; use short lifetimes.
Future download and image-signing endpoints must reuse these live permission checks.

## Upload and delivery plan

1. Browser processes JPEG/RAW into PREVIEW (up to 1920px, 85% quality) and THUMBNAIL
   (up to 320px, 75%), preserving orientation and aspect ratio without enlargement.
2. Server validates destination ownership and issues signed upload URLs for
   server-chosen keys. Root destinations are valid; no folder is required.
3. Browser uploads derivatives plus untouched original JPEG for JPEG input only,
   directly to private R2. RAW input uploads derivatives only.
4. Server verifies objects before finalising records. Define retries, abandoned
   uploads and object cleanup before implementing persistence.

JPEG downloads use ORIGINAL; RAW downloads use PREVIEW with quality clearly stated.
Image Lab's PNG/WebP/HEIC support remains local; retaining originals is JPEG-only.
Quick Look, justified grids, folder-scoped culling/review and delivery follow the
brief. Review auto-advance and large ZIP strategy before implementing them.
Do not stream multi-GB archives through a Next.js function by default.

## Deletion and rollout

Folders with photos, children or target share links cannot currently be deleted.
Project deletion uses owner-verified `delete_empty_project`, refusing any project
with photos and cascading its empty folders. Permanent photo deletion must later
remove R2 objects as well as records; swipe rejection never deletes.

Historical migrations are immutable. New migrations add guarded deletion and
17 December model changes, preserving IDs and locations. See [database setup](../supabase/README.md).
They are validated on disposable PostgreSQL, not applied to hosted Supabase by
this implementation. Auth and initial three migrations were previously tested
by the user; confirm remote migration history before applying pending files.
