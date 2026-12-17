# FrameDeck project brief — 17 December 2026

Current source of truth. [Original DOCX](source/FrameDeck_Project_Brief_2026-12-17.docx). Supersedes previous product briefs.

FrameDeck

Consolidated product brief, MVP scope and roadmap

01  Product and storage model

FrameDeck is a mobile-first web app for photographers to cull, share, review, select and deliver photos. Clients access a private browser link without an account or app installation. Swipe-based selection and uncropped photo grids are the main differentiators.

Discovery: photographer feedback highlighted slow loading, square-cropped thumbnails, confusing multi-ZIP downloads and the need to cull before sharing. Final delivery, quick preview and flexible layout are proposed responses; broader demand remains to be validated.

Projects and nested folders

A project acts as the root folder. Photos may sit directly in the project or in any nested folder. Folders can contain photos and other folders (e.g. Wedding → Unedited → Ceremony). No Gallery entity or folder types; mixed JPEG and RAW inputs are supported.

Image handling and storage

| Rule | JPEG input | RAW input |
| --- | --- | --- |
| Retain source | Original JPEG, unchanged | Never store original RAW |
| Local processing | Generate derivatives | Extract embedded JPEG; generate derivatives |
| Preview / thumbnail | Required for both formats | Required for both formats |
| Downloadable image | Full-resolution original JPEG | Optimised JPEG preview only |
| Input limit (current Image Lab) | 40 MiB | 150 MiB (experimental) |

Use the existing Image Lab settings: previews up to 1,920 px at JPEG quality 85%; thumbnails up to 320 px at 75%. Preserve aspect ratio and orientation; do not enlarge smaller images. Embedded preview extraction is not full RAW development. If extraction fails, request an exported JPEG.

Technical baseline

Next.js + TypeScript on Vercel (Route Handlers); Supabase Auth and PostgreSQL; private Cloudflare R2. Process images locally and upload the retained assets directly to R2 via signed URLs. Verify ownership, reviewer scope and uploaded objects server-side.

Folder has projectId and nullable parentFolderId (null = project root). Photo has projectId and nullable folderId (null = project root), plus input filename and metadata. Require PREVIEW and THUMBNAIL; ORIGINAL is optional (JPEG only). Preserve filenames for Lightroom matching.

Sharing and visibility: ShareLink references projectId and optional folderId (null = whole project; otherwise that folder and its descendants only). Enforce scope on every read, review and download. Photo.isHiddenFromClients defaults to false; photographer rejection sets true, restoration sets false. Client rejection only updates their Selection.

02  Folder navigation and review

Swipe review within the opened folder or project root; folders themselves are not swipeable.

Review: Up/down navigates immediate photos; right selects; left rejects. Select, Reject, Comment and Undo buttons remain available. Proposed: auto-advance after decisions; tap Comment to open input.

Reviewer state: UNREVIEWED, SELECTED or REJECTED. Default view shows unreviewed and selected photos; Selected/Rejected are virtual filters per reviewer, scoped to the current folder or project root. Rejecting never moves or deletes files.

Use justified rows to preserve image composition and ordering rather than square crops.

Folder view: Show immediate folders as navigation items and photos in an adjustable justified grid. Tap a folder to open it; tap a photo for full-screen review. Swipe, bulk actions and filters affect only photos in the opened location, never nested folders. Root photos follow the same rules.

Quick Look: Space opens/closes preview, Escape closes, arrows navigate. Show the cached thumbnail, then sharper preview. Load original JPEG only when viewing full quality or downloading.

Performance: Lazy-load thumbnails, cache authorised assets, preload nearby previews and limit concurrency. Test on phones and slow networks.

Photographer culling before sharing

Reuse review interface: Photographers select or reject in the current folder. Rejections hide photos from clients but keep them in the photographer’s rejected view for undo or restore.

Deletion: Only photographers can permanently delete photos individually or in bulk (including Delete All Rejected within the current location). Confirm first; remove stored assets and related records. Never delete on swipe.

03  Implementation roadmap

V1 — Core workflow

Foundation: Auth, projects, nested folders (create, rename, move, delete), JPEG/RAW processing, direct R2 upload with progress/retries, metadata and project/folder share links. Clients enter a name; selections and comments remain reviewer-specific.

Review: Folder-scoped swipes and buttons, undo/restore, filtered views, bulk tap/click selection, justified grid, density adjustment and Quick Look; photographer culling and confirmed deletion.

Results and delivery: Per-reviewer picks/comments and selected filename export. Individual and bulk downloads in each location. JPEG downloads use the original; RAW inputs use the optimised JPEG. Clearly show available quality.

Bulk download: Aim for one ZIP with file count/progress. Validate large ZIPs and hosting limits; avoid routing multi-GB files through Next.js functions.

V1.1 — Experience polish

Pinch density control, drag-to-select photos, smooth full-screen transitions, mobile long-press and desktop click-and-hold preview, animations, image comparison and drag-and-drop folder management. Preserve normal scrolling and accessibility.

Future implementation bank

Edited photo version stacking, voting on preferred colour grades and side-by-side comparison; Lightroom and Google Drive integrations; preset import and built-in editing only if justified. Prefer externally edited uploads over a RAW editing engine. If needed later, add PhotoVersion records linked to a Photo, with their own assets and separate reviewer preferences.

Build sequence and acceptance checks

1. Foundation and upload → 2. Folder navigation and Quick Look → 3. Photographer culling and client review → 4. Results, downloads and testing.

Verify: Mixed JPEG/RAW inputs work; original JPEG bytes remain intact; RAW originals are never stored. Parent folders and photos belong to their project; prevent folder cycles. Verify nested share boundaries, including after folder moves, and folder-scoped actions. Hidden photos remain inaccessible to clients; clients cannot delete files. Confirm uncropped photos, isolated reviewer states, accurate exports and complete downloads.

Validate: Test representative devices, cameras and network speeds. Trial real photoshoots with photographers and clients; prioritise deferred features only with evidence.

Codex handover

Inspect the repository and schema first. Replace Gallery with recursive Folder and migrate galleryId references to folderId without losing existing photos or data. Keep the existing storage and RAW pipeline. Remove obsolete KEEP/MUST_HAVE mapping and no-originals policy. Validate folder moves/deletion, share scope and bulk ZIP strategy before coding.
