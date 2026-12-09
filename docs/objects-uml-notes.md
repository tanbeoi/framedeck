# Folder-based object UML

The updated diagram is [objects-uml.mmd](objects-uml.mmd), an editable Mermaid
class diagram. Paste it into a Mermaid-compatible viewer to render or export.
The folder-based design is approved and implemented in `supabase/migrations/`.
The migrations have been tested locally; application to hosted Supabase is pending.

## Changes from the previous diagram

- `Folder` replaces `Gallery` and optionally references a parent folder.
- `Photo.projectId` is required; `Photo.folderId` is optional. Photos and folders
  can both sit directly inside a project. Photos cannot contain other photos.
- Nested folders stay within a project, with cycle prevention. The model has
  no fixed number of folder levels; practical UI limits can be decided later.
- `ShareScope.FOLDER` replaces `GALLERY`. A folder link covers that folder and
  its descendants; a project link covers the whole project.
- `Reviewer.shareLinkId` makes reviewer scope explicit. Using the approved simple
  session design, one reviewer record represents one share-link session, with
  a hashed random session token and expiry. The same name on another link is
  a separate session. The initial implementation uses a seven-day session, capped by link expiry.
- Supabase Auth manages accounts; Profile IDs match Auth user IDs.
- Remove deferred StorageConnection and Google Drive fields. All MVP inputs
  are local files, including RAW/HEIC processed locally. All stored assets
  are processed copies in private Cloudflare R2; no original assets are stored.
- Original photo dimensions are nullable when unknown. An embedded RAW preview's
  dimensions must not be recorded as the original sensor dimensions.

## Constraints to implement and review with the migrations

- Folder parents, photo folders and folder share-link targets must belong to
  the same project as their child/reference. Moving folders must not create cycles.
- Root folders have no parentFolderId; root photos have no folderId.
- PROJECT share links have no folderId. FOLDER links require a folderId.
- Unique tokenHash and sessionTokenHash; sessions use opaque credentials, not names.
- One current Selection per (reviewerId, photoId), updated when a choice changes.
- One MediaAsset per (photoId, assetType). Zero assets are allowed while an upload
  is incomplete; only ready photos with both processed assets can be reviewed.
- Ownership and RLS protect photographer data. Reviewer requests check session
  expiry, link expiry/revocation and whether the photo is currently in scope.
- Folder access covers current descendants: moving photos/folders changes which
  links can reach them. Recheck scope on access, including existing selections.
  Already issued R2 URLs remain usable until they expire.
- Non-empty folders (including folders targeted by share links) cannot be deleted.
  Project deletion cascades all project records; an explicit UI confirmation is
  still needed before exposing that action. Session cookies belong in the future
  Next.js Route Handlers, not this schema migration.

Application database types and domain aliases now follow the migrations.
The live database and product UI are not changed by the local migration tests.
