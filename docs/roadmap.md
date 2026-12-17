# FrameDeck development checklist

Source of truth: [17 December product brief](product-brief.md). Project is the
root folder. JPEG originals are retained; RAW originals are never stored.

| Done | Step | Who / acceptance |
| --- | --- | --- |
| [x] | Align existing app and documentation | AI: project root, recursive folders, current brief saved locally |
| [x] | Local Image Lab | AI built JPEG/PNG/WebP, experimental RAW and HEIC processing; user tested Sony/Fujifilm; broader device testing remains |
| [x] | Photographer auth | Signup, confirmation, signin, signout, protected workspace; user confirmed hosted email flow |
| [x] | Projects | Create dialog, owner-only list, open root, confirmed safe deletion |
| [x] | Nested folders | Create, rename, move, breadcrumbs, safe deletion; root photos need no folder |
| [x] | Align database to brief locally | New migration: JPEG ORIGINAL rules, input format, hidden visibility, reviewer states and immediate-location RPCs |
| [ ] | Apply pending migrations to Supabase | Together: inspect history/dry-run, apply only unapplied files, confirm hosted behaviour |
| [ ] | Upload one photo | Together: private R2, signed direct upload, object verification, save metadata, retry/cleanup; retain original JPEG bytes, never RAW |
| [ ] | Browse photos | AI builds justified uncropped grid, density control and Quick Look; test root/folder scope and slow phones together |
| [ ] | Photographer culling | Together: selected/rejected filters, hide/restore, undo and confirmed deletion with R2 cleanup; immediate photos only |
| [ ] | Share project or folder | Together: link hashing/revocation, name entry, session cookie, current descendant/visibility checks on all reads and writes |
| [ ] | Reviewer proofing | AI handles gestures/UI; implement SELECTED/REJECTED/UNREVIEWED persistence and comments together; never modify another session |
| [ ] | Results and delivery | Private per-reviewer picks/comments, filename export, original JPEG or RAW-derived preview downloads; agree large ZIP strategy first |
| [ ] | Validate and deploy | Permission regression tests, device/camera/network tests, Vercel settings and real photographer/client trials |

The next implementation milestone is one persistent upload into either project
root or an opened folder, with both derivatives verified. Agree upload lifecycle
and R2 settings before coding that step. No upload feature was added by the
folder/model update.

AI can handle repetitive UI, docs and regression automation. Learn and review
schema relationships, ownership/RLS, sessions, upload verification, culling and
selection logic together. No new framework or backend deployment is needed.

V1.1: pinch/drag selection, transitions, long-press previews, comparison and
folder drag-and-drop. Future: versions, Lightroom/Google Drive, grade voting.
Mandatory reviewer accounts, original RAW storage and a RAW editing engine are
outside the current plan.
