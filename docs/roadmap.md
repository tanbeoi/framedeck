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
| [x] | Apply 18 December migrations | MASTER/quality and verified-upload persistence applied to linked Supabase; server-only RPC access checked |
| [x] | Add upload photo control | Button/dialog on roots and folders, quality selection, processing and upload progress |
| [x] | Upload multiple photos | One quality setting per batch, per-file progress, independent failures and retries |
| [ ] | Validate one persistent upload on your device | Together: private R2, signed direct upload, object verification, save metadata, retry/cleanup; honour per-batch quality, verify all three assets, never upload RAW |
| [x] | Progressive photo viewing | Cached thumbnail immediately, decoded preview then retained full quality; intent/nearby preloading, Space/Escape and expired grants tested |
| [x] | Uncropped photo grid and fit-to-screen viewer | Justified rows preserve proportions; portrait, landscape and panorama images fit desktop/mobile screens without viewer scrolling |
| [ ] | Grid density and remaining Quick Look navigation | Adjustable thumbnail size and arrow navigation; test root/folder scope and slow phones together |
| [ ] | Photographer culling | Together: selected/rejected filters, hide/restore, undo and confirmed deletion with R2 cleanup; immediate photos only |
| [ ] | Share project or folder | Together: link hashing/revocation, name entry, session cookie, current descendant/visibility checks on all reads and writes |
| [ ] | Reviewer proofing | AI handles gestures/UI; implement SELECTED/REJECTED/UNREVIEWED persistence and comments together; never modify another session |
| [ ] | Results and delivery | Private per-reviewer picks/comments, filename export, retained MASTER or ORIGINAL downloads; agree large ZIP strategy first |
| [ ] | Validate and deploy | Permission regression tests, device/camera/network tests, Vercel settings and real photographer/client trials |

Single-photo upload code and its hosted migration are complete. HTTP/database/browser tests pass, and real R2 operations have been verified. Validate your own camera JPEG at project root and inside a folder together. The upload dialog now queues multiple files sequentially and can retry individual failures. Mixed camera files still need device testing.

AI can handle repetitive UI, docs and regression automation. Learn and review
schema relationships, ownership/RLS, sessions, upload verification, culling and
selection logic together. No new framework or backend deployment is needed.

V1.1: pinch/drag selection, transitions, long-press previews, comparison and
folder drag-and-drop. Future: versions, Lightroom/Google Drive, grade voting.
Mandatory reviewer accounts, original RAW storage and a RAW editing engine are
outside the current plan.
