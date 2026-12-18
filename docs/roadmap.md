# FrameDeck development checklist

Source of truth: [18 December master product brief](product-brief.md). Project is the
root folder. Per-batch Optimised/Original determines retained JPEG quality; RAW originals are never stored.

| Done | Step | Who / acceptance |
| --- | --- | --- |
| [x] | Align existing app and documentation | AI: project root, recursive folders, current brief saved locally |
| [x] | Local Image Lab | Per-batch quality, three retained assets, mixed-format tests, RAW extraction and HEIC; broader real-device testing remains |
| [x] | Photographer auth | Signup, confirmation, signin, signout, protected workspace; user confirmed hosted email flow |
| [x] | Projects | Create dialog, owner-only list, open root, confirmed safe deletion |
| [x] | Nested folders | Create, rename, move, breadcrumbs, safe deletion; root photos need no folder |
| [x] | Align database to brief locally | New migration: JPEG ORIGINAL rules, input format, hidden visibility, reviewer states and immediate-location RPCs |
| [x] | Apply first five migrations | Confirmed in linked Supabase migration history |
| [x] | Align master/quality schema locally | MASTER + effective upload quality, exactly one download asset and complete-photo readiness; no existing originals removed |
| [ ] | Apply 18 December migration | Together: inspect history/dry-run, apply only pending MASTER/quality migration |
| [x] | Add upload photo control | Button/dialog on roots and folders; local quality selection and preparation, no persistence yet |
| [ ] | Upload one photo | Together: private R2, signed direct upload, object verification, save metadata, retry/cleanup; honour per-batch quality, verify all three assets, never upload RAW |
| [ ] | Browse photos | AI builds justified uncropped grid, density control and Quick Look; test root/folder scope and slow phones together |
| [ ] | Photographer culling | Together: selected/rejected filters, hide/restore, undo and confirmed deletion with R2 cleanup; immediate photos only |
| [ ] | Share project or folder | Together: link hashing/revocation, name entry, session cookie, current descendant/visibility checks on all reads and writes |
| [ ] | Reviewer proofing | AI handles gestures/UI; implement SELECTED/REJECTED/UNREVIEWED persistence and comments together; never modify another session |
| [ ] | Results and delivery | Private per-reviewer picks/comments, filename export, retained MASTER or ORIGINAL downloads; agree large ZIP strategy first |
| [ ] | Validate and deploy | Permission regression tests, device/camera/network tests, Vercel settings and real photographer/client trials |

The next implementation milestone is one persistent upload into either project
root or an opened folder, with PREVIEW, THUMBNAIL and its MASTER or ORIGINAL verified. Agree upload lifecycle
and R2 settings before coding that step. No upload feature was added by the
folder/model update.

AI can handle repetitive UI, docs and regression automation. Learn and review
schema relationships, ownership/RLS, sessions, upload verification, culling and
selection logic together. No new framework or backend deployment is needed.

V1.1: pinch/drag selection, transitions, long-press previews, comparison and
folder drag-and-drop. Future: versions, Lightroom/Google Drive, grade voting.
Mandatory reviewer accounts, original RAW storage and a RAW editing engine are
outside the current plan.
