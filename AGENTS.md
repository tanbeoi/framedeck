# FrameDeck project instructions

## Product source of truth

- Use [the December 20 master brief](FrameDeck_Master_Project_Brief_20Dec.docx), [the Markdown product brief](docs/product-brief.md), and explicit decisions made since the brief. Use [the roadmap](docs/roadmap.md) to track implementation and verification. Older briefs and diagrams are historical.
- FrameDeck is mobile-first browser photo proofing. The project is the root folder. Photos may live at the root or in recursively nested folders. There is no Gallery entity or folder type.
- Navigation, grids, filters, swipe review and bulk actions operate on immediate contents of the open location. Project links can include the whole project, while folder links can include that folder and its descendants. Browsing never flattens descendants.

## Uploads and viewing

- Choose Optimised (default) or Original once per batch. Process photos locally, upload sequentially to private R2 through signed URLs, show per-file progress, and allow independent retries. Verify objects on the server before saving photo and asset metadata atomically.
- Keep PREVIEW (1920 px long edge, JPEG quality 85%) and THUMBNAIL (320 px, 75%) plus exactly one full-quality asset. Optimised keeps a JPEG MASTER up to 4000 px at 90% quality. Original keeps JPEG inputs byte for byte. RAW, HEIC, PNG and WebP use Optimised in either mode.
- Preserve orientation, proportions and original filenames. Never upscale or store RAW originals. Extract the embedded JPEG from RAW, retaining its compressed pixels when within 4000 px and copying missing orientation metadata as needed. Resize larger embedded JPEGs. Ask for an exported JPEG if extraction fails.
- Use uncropped justified rows in photo grids. Desktop density uses Command-scroll or the slider. Maximum zoom shows one photo per row. On phones, pinch on the grid or use the slider to change density. Tap a photo to open full-screen review. Verify pinch and edge scrolling on a real phone.
- Tap or click a photo for progressive full-screen viewing. Show a cached PREVIEW or thumbnail fallback, then replace it with decoded MASTER or ORIGINAL. Preserve the available image on failure and allow retry. Lazy-load grid assets, preload nearby previews, bound concurrency, and ignore stale loads. Fetch full-quality bytes only for the active photo. There is no separate Quick Look mode.

## Photographer workspace and culling

- Use outlined folder tiles on desktop and outlined rows on phones. The folder name opens it. Place Rename, Move and Delete behind a visible three-dot overflow button.
- In Manage photos, tap or click a tile to mark it for bulk actions. Drag horizontally to mark or unmark a range within a row. Drag across rows to mark the inclusive range from the starting tile to the tile under the pointer in reading order. Reversing restores prior marks outside that range, including when crossing the anchor. Hold near a screen edge to extend the range while scrolling. Use a blue outline and slight dimming to distinguish bulk marks from culling decisions.
- The photographer grid defaults to All, with a small green check for selected photos and a red cross for hidden photos. Undecided shows only unreviewed photos. Selected and Hidden are location-scoped filters.
- Swipe right to select and left to hide from clients. The photo follows the finger while the next photo peeks underneath. Only the photo moves. Short drags snap back. Save on release after the swipe threshold, then animate and advance in full-screen view. Matching repeat swipes advance without saving again or replacing Undo history. Desktop arrow keys provide the same decisions.
- In full-screen review, swipe up for the next photo and down for the previous photo. Desktop users can use ArrowDown, ArrowUp, or vertical scrolling. Navigation leaves decisions untouched.

- Revisited selections use Unselect and hidden photos use Unhide. Both return the photo to Undecided. The grid and top-right full-screen Undo arrow share the current location’s in-memory decision history. Each Undo restores one decision in reverse order. Bring that photo back from the side it exited after its image is ready. Respect reduced motion.
- Photographers can undo hiding a photo or use Unhide. Permanent single, bulk and Delete All Hidden actions require confirmation, stay scoped to the current location, remove related records and queue durable storage cleanup. Swiping never deletes files.

## Client review, results and delivery

- Client review is a later step. Reuse the full-screen review interaction with up/down navigation, right/left decisions, comments and undo. The client default shows unreviewed and selected photos. Filters, decisions and comments are private to that reviewer. Client rejection only changes the reviewer's selection.
- Show per-reviewer results and export selected original filenames. Individual and bulk downloads use the retained MASTER or exact ORIGINAL and label the quality. RAW downloads use JPEG masters. Aim for one ZIP with count and progress. Review hosting limits and the ZIP strategy before implementation. Avoid streaming multi-GB archives through Next.js functions.
- Deferred polish includes comparison and folder drag-and-drop. Versions, grade voting, Lightroom, Google Drive and editing integrations are future work.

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

Run `npm run lint`, `npm run typecheck`, and `npm run build` from `frontend/`. Follow [frontend/AGENTS.md](frontend/AGENTS.md) for Next.js guidance. Use the existing browser and disposable database tests for affected behavior. Verify uploads in mixed modes, exact originals, contained images, progressive viewing on slow connections, and scoped sharing after folder moves. Test desktop controls and real phone gestures, and distinguish local tests from hosted verification.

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
