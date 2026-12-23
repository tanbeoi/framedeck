# FrameDeck development checklist

Source of truth: [20 December master product brief](product-brief.md). Project is the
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
| [x] | Progressive photo viewing | Cached thumbnail immediately, decoded preview then retained full quality; intent/nearby preloading, Enter/Escape and expired grants tested |
| [x] | Uncropped photo grid and fit-to-screen viewer | Justified rows preserve proportions; portrait, landscape and panorama images fit desktop/mobile screens without viewer scrolling |
| [x] | Desktop grid density and progressive full-screen viewing | Command-scroll or thumbnail-size slider; zoom in beyond maximum to open the central visible photo |
| [x] | Implement photographer culling | All/Undecided/Photographer’s picks/Hidden filters, restore, undo, confirmed single/bulk deletion and retryable R2 cleanup. Tested locally. |
| [x] | Mark photographer’s picks and hidden photos | Show a gold pick star or red hidden cross in the grid and at the displayed image’s top-right in full-screen review, with hover explanations. |
| [ ] | Validate hosted culling | Apply the culling migration and test with disposable photos at root and in a folder. |
| [ ] | Share project or folder | Together: link hashing/revocation, name entry, session cookie, current descendant/visibility checks on all reads and writes |
| [ ] | Reviewer proofing | AI handles gestures/UI; implement reviewer-specific SELECTED/REJECTED/UNREVIEWED persistence and comments together; clients start with all visible photos UNREVIEWED and see photographer-pick stars; never modify another session |
| [ ] | Results and delivery | A reviewer switcher shows the current project and folder with that client’s selections, rejections and comments, filename export, retained MASTER or ORIGINAL downloads; agree large ZIP strategy first |
| [ ] | Validate and deploy | Permission regression tests, device/camera/network tests, Vercel settings and real photographer/client trials |

Single-photo upload code and its hosted migration are complete. HTTP/database/browser tests pass, and real R2 operations have been verified. Validate your own camera JPEG at project root and inside a folder together. The upload dialog now queues multiple files sequentially and can retry individual failures. Mixed camera files still need device testing.

AI can handle repetitive UI, docs and regression automation. Learn and review
schema relationships, ownership/RLS, sessions, upload verification, culling and
selection logic together. No new framework or backend deployment is needed.

V1.1: pinch/drag selection, transitions, comparison and
folder drag-and-drop. Future: versions, Lightroom/Google Drive, grade voting.
Mandatory reviewer accounts, original RAW storage and a RAW editing engine are
outside the current plan.
