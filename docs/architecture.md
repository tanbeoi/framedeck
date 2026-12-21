# FrameDeck architecture

Product authority: [20 December master brief](product-brief.md). Project is the root folder.
This supersedes the interim gallery model and the old no-originals policy.

## Application and responsibilities

One Next.js application in `frontend/`, one Vercel deployment. Supabase Auth
verifies photographers; Supabase PostgreSQL stores records. Private Cloudflare
R2 stores preview/thumbnail JPEGs and a retained MASTER or ORIGINAL for each photo. RAW originals
never leave the browser. Google Drive and StorageConnection are deferred.

- `src/app/`: pages and layouts. Protected pages verify the user server-side.
- `src/app/api/`: HTTP validation, session/ownership checks and responses.
- `src/server/`: small shared server-only database functions; no NestJS layers.
- `src/components/`: forms, navigation, dialogs and other shared UI.
- `src/lib/process-photo.ts`: existing local JPEG/PNG/WebP, RAW-preview and HEIC processing.

Implemented: auth, project creation/listing, project-root and recursive folder
navigation, folder creation/rename/moves, breadcrumbs and confirmed safe deletion.
Root/folder views query immediate photo metadata only. The upload queue saves files sequentially and supports per-file retries. Culling, share controls, reviewer screens and downloads remain future work.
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
- Effective upload_quality is OPTIMISED or ORIGINAL, decided by the photographer at upload. Only JPEG can use ORIGINAL; all other supported formats use OPTIMISED.
- Readiness requires PREVIEW, THUMBNAIL and one matching MASTER or ORIGINAL. MASTER must be JPEG with long edge at most 4000px. ORIGINAL must be JPEG input bytes unchanged.
- A partial unique index permits at most one downloadable asset; incomplete uploads may temporarily have none. Reviewer reads and selections reject incomplete photos.
- Historical ORIGINAL records keep their keys/metadata and resolve to ORIGINAL quality. Preview-only history keeps unknown quality and stays incomplete; no silent re-encoding or promotion.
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

## Upload and delivery

1. Photographer chooses Optimised (default) or Original for the batch. Browser creates PREVIEW (1920px/85%) and THUMBNAIL (320px/75%) plus the retained download file, without enlargement.
   Optimised JPEG gets MASTER (4000px/90%); Original JPEG keeps exact bytes as ORIGINAL. RAW always yields a JPEG MASTER, retained without recompression within 4000px or resized at 90% above that.
2. Server validates destination ownership and issues signed upload URLs for
   server-chosen keys. Root destinations are valid; no folder is required.
3. Browser uploads PREVIEW, THUMBNAIL and the chosen MASTER or ORIGINAL directly to private R2. RAW sensor files are never uploaded.
4. Server verifies size, content type, SHA-256 and JPEG dimensions, copies verified objects to permanent private keys, then atomically saves photo metadata and its three assets.

A private upload reservation supplies stable retry IDs and tracks cancelled/expired uploads. Only server credentials can invoke finalisation. The browser receives PUT access to temporary keys only; replaying a PUT cannot change a saved image. Ownership and destination membership are checked again when saving. Signed read URLs expire after three minutes. See [upload lifecycle and cleanup](uploads.md).

Downloads use the retained MASTER or ORIGINAL; clients cannot choose or recover an unstored original. RAW downloads are JPEG masters, not the 1920px preview.
Image Lab supports local PNG/WebP/HEIC too; they produce JPEG masters in either batch mode.
RAW previews inherit missing container orientation through an EXIF metadata copy, preserving compressed JPEG pixels. Otherwise small embedded JPEG bytes are unchanged. JPEG Original mode always uses the original File, never a canvas export.
The current viewer uses the cached PREVIEW when available, falls back to the thumbnail, and upgrades to the retained MASTER/ORIGINAL once decoded. The owned page supplies signed URLs up front; expired grants renew through the protected endpoint. Private two-minute browser caching stays within the three-minute signed lifetime. Intent/adjacent-preview preloads share a bounded queue with two active loads, and never preload full-quality files. Click opens the full-screen viewer and Escape closes it.

The photo grid uses justified rows with narrow gutters. Complete rows fill the available width. A sparse final row keeps its target density. Thumbnails preserve image proportions and filenames serve as accessible button labels. The viewer reserves title/control space within the viewport and contains the entire image, including portrait and panoramic photos.

Reviewer proofing and delivery follow the
brief. Review auto-advance and large ZIP strategy before implementing them.
Do not stream multi-GB archives through a Next.js function by default.

## Deletion and rollout

Folders with photos, children or target share links cannot currently be deleted.
Project deletion uses owner-verified `delete_empty_project`, refusing any project
with photos and cascading its empty folders. Photographer culling keeps selections and hidden status on the photo. The rejected filter and every bulk action operate on the opened location. Confirmed deletion checks the owner, location, and expected decision for every photo in one transaction, saves verified R2 keys in a private cleanup job, and cascades related rows. The server deletes the objects and acknowledges the job. Operators can retry outstanding jobs with `npm run uploads:cleanup` from frontend/. Swipe rejection only updates the decision.

Historical migrations are immutable. New migrations add guarded deletion and
17 December model changes and 18 December upload-quality support, preserving IDs and locations. See [database setup](../supabase/README.md).
The first seven migrations are applied to the linked Supabase project. Migration eight adds photographer culling and awaits hosted application. Local tests use disposable data.
