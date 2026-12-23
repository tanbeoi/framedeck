# FrameDeck master product brief — 20 December 2026

Current source of truth. [Original DOCX](../FrameDeck_Master_Project_Brief_20Dec.docx). Supersedes earlier briefs.

FrameDeck

Master product brief, MVP scope and roadmap

## 01  Product and storage model

FrameDeck is a mobile-first web app for photographers to cull, share, review, select and deliver photos. Clients access a private browser link without an account or app installation. Swipe-based selection and uncropped photo grids are the main differentiators.

Discovery: photographer feedback highlighted slow loading, square-cropped thumbnails, confusing multi-ZIP downloads and the need to cull before sharing. Final delivery, quick preview and flexible layout are proposed responses; broader demand remains to be validated.

### Projects and nested folders

A project acts as the root folder. Photos may sit directly in the project or in any nested folder. Folders can contain photos and other folders (e.g. Wedding → Unedited → Ceremony). No Gallery entity or folder types; mixed JPEG and RAW inputs are supported.

### Image handling and storage

At upload, the photographer chooses Optimised (default) or Original for the batch. Only JPEGs honour Original mode; RAW inputs always become JPEG masters. The choice does not restrict folder contents or client review.

| Upload input / choice | Retained download file | Original stored? |
| --- | --- | --- |
| JPEG — Optimised (default) | Master JPEG, max. 4000 px, quality 90% | No |
| JPEG — Original | Original JPEG, exact uploaded bytes | Yes |
| RAW — either choice | Extracted JPEG master, max. 4000 px | No RAW file |

| Image asset | Max. long edge | JPEG quality | Purpose |
| --- | --- | --- | --- |
| MASTER | 4000 px | 90%* | Full-quality view and download |
| PREVIEW | 1920 px | 85% | Temporary full-screen loading image |
| THUMBNAIL | 320 px | 75% | Folder grid |
| ORIGINAL | Unchanged | Unchanged | Original JPEG download |

All processing happens locally before upload. Preserve aspect ratio, orientation and filenames; never upscale. RAW extraction uses the camera’s embedded JPEG (not full RAW development). If extraction fails, request an exported JPEG. JPEG quality is an encoder setting, not a guaranteed file size.

* RAW: keep the embedded JPEG unchanged if within 4000 px; otherwise resize and encode at 90%. Original mode retains JPEG bytes as-is but still generates preview and thumbnail. Current Image Lab input limits: JPEG 40 MiB; RAW 150 MiB (experimental).

### Technical baseline

Next.js + TypeScript on Vercel (Route Handlers); Supabase Auth and PostgreSQL; private Cloudflare R2. Process images locally and upload the retained assets directly to R2 via signed URLs. Verify ownership, reviewer scope and uploaded objects server-side.

Folder has projectId and nullable parentFolderId; Photo has projectId and nullable folderId (null = project root), input filename, format and effective upload quality. Each photo requires PREVIEW, THUMBNAIL and exactly one downloadable asset: MASTER (optimised JPEG or RAW-derived JPEG) or ORIGINAL (unchanged JPEG). Record asset dimensions, byte size and R2 key.

Sharing and visibility: ShareLink references projectId and optional folderId (null = whole project; otherwise that folder and its descendants only). Enforce scope on every read, review and download. Photo.isHiddenFromClients defaults to false; photographer rejection sets true, restoration sets false. Client rejection only updates their Selection.

## 02  Folder navigation and review

Swipe review within the opened folder or project root; folders themselves are not swipeable.

Review: Up/down navigates immediate photos; right selects; left rejects. Select, Reject, Comment and Undo buttons remain available. Proposed: auto-advance after decisions; tap Comment to open input.

Reviewer state: UNREVIEWED, SELECTED or REJECTED. Default view shows unreviewed and selected photos; Selected/Rejected are virtual filters per reviewer, scoped to the current folder or project root. Photographer picks do not preselect a client’s reviewer state: when client review is implemented, all visible photos start UNREVIEWED and photographer picks are indicated separately. Rejecting never moves or deletes files.

Use justified rows to preserve image composition and ordering rather than square crops.

Folder view: Show immediate folders as navigation items and photos in an adjustable justified grid. Tap a folder to open it; tap a photo for full-screen review. Swipe, bulk actions and filters affect only photos in the opened location, never nested folders. Root photos follow the same rules.

Progressive full-screen viewing: Open a photo by clicking it or zooming beyond the largest grid size with Command-scroll. Show a cached PREVIEW immediately when available, with the thumbnail as fallback. Escape returns to the grid. Per the latest viewing clarification, automatically upgrade an opened image to its retained MASTER or ORIGINAL after the preview has decoded and painted. Never preload full-quality files for the grid or neighboring photos.

Performance: Lazy-load thumbnails, cache authorised assets, preload nearby previews and limit concurrency. Test on phones and slow networks.

### Photographer culling before sharing

Reuse review interface: Photographers select photos or hide them from clients in the current folder. Selecting a photo makes it a photographer’s pick, marked with a gold star in the grid and at the top-right corner of the displayed image in the full-screen viewer. Hovering the full-screen star explains that the photographer picked the photo as a favourite. Hidden photos show a red cross in the same full-screen position; hovering explains that the photo is hidden from clients. Picks are available in a Photographer’s picks filter. Hidden photos remain in the photographer’s Hidden view for undo or restore.

Deletion: Only photographers can permanently delete photos individually or in bulk (including Delete All Hidden within the current location). Confirm first; remove stored assets and related records. Never delete on swipe.

## 03  Implementation roadmap

### V1 — Core workflow

Foundation: Auth, projects, nested folders (create, rename, move, delete), per-batch upload quality, local JPEG/RAW processing, direct R2 upload with progress/retries, metadata and scoped share links. Clients enter a name; selections and comments remain reviewer-specific.

Review: Folder-scoped swipes and buttons, undo/restore, filtered views, bulk tap/click selection, justified grid, density adjustment and progressive full-screen viewing; photographer culling and confirmed deletion.

Results and delivery: Per-reviewer picks/comments and selected filename export. Individual and bulk downloads use the retained MASTER or ORIGINAL for each photo; RAW downloads are JPEG only. Clearly label actual download quality. No client-side option can recover an unstored original.

Bulk download: Aim for one ZIP with file count/progress. Validate large ZIPs and hosting limits; avoid routing multi-GB files through Next.js functions.

### V1.1 — Experience polish

Pinch density control, drag-to-select photos, smooth full-screen transitions, animations, image comparison and drag-and-drop folder management. Preserve normal scrolling and accessibility.

### Future implementation bank

Edited photo version stacking, voting on preferred colour grades and side-by-side comparison; Lightroom and Google Drive integrations; preset import and built-in editing only if justified. Prefer externally edited uploads over a RAW editing engine. If needed later, add PhotoVersion records linked to a Photo, with their own assets and separate reviewer preferences.

### Build sequence and acceptance checks

1. Foundation and upload → 2. Folder navigation and progressive full-screen viewing → 3. Photographer culling and client review → 4. Results, downloads and testing.

Verify: Mixed JPEG/RAW inputs work in both upload modes; optimised JPEGs and RAW masters obey the long-edge limit; original-quality JPEG bytes remain intact. RAW originals never reach R2. Verify derivative dimensions, filenames, actual asset sizes and correct downloads in mixed batches. Prevent folder cycles and cross-project references. Check nested share scope after moves, hidden-photo access, owner-only delete, folder-scoped actions, uncropped photos, reviewer isolation, accurate exports and complete downloads.

Validate: Test representative devices, cameras and network speeds. Trial real photoshoots with photographers and clients; prioritise deferred features only with evidence.

### Codex handover

Inspect the repository and schema first. Replace any remaining Gallery references with recursive Folder; migrate existing data safely. Reuse Image Lab processing and add batch-quality selection plus MASTER/ORIGINAL asset handling. Preserve existing original files; do not silently re-encode or delete them during migration. Update upload, display, download and deletion paths. Validate folder scope, RAW extraction and bulk ZIP strategy before coding.
