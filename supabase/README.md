# FrameDeck database

The [18 December master brief](../docs/product-brief.md) defines projects as root folders,
nested folders, root/folder photos, per-batch upload quality and isolated reviewer
choices. Seven migrations implement the current database model and verified-upload persistence.

All seven migrations, including `20261218000200_verified_photo_uploads.sql`, are applied to the linked Supabase project as of 18 December 2026. Hosted upload RPC access was checked with the server key and public-key access was denied.

## Apply pending migrations

From the repository root, with the CLI authenticated and project linked:

```sh
npx supabase@latest db push --remote --dry-run
npx supabase@latest db push --remote
```

Review dry-run output before pushing. The current linked project has no pending migrations. Future changes must be new files; apply only reviewed pending migrations. The upload-quality and verified-upload migrations preserve existing originals, keys, asset metadata and photo IDs.

If an earlier file appears pending despite being applied, reconcile history
first. Never rerun an applied migration. SQL Editor is an alternative: run the
complete new file once. All schema changes are new migrations, never edits to
applied files. Each file is transactional.

No publishable key can run SQL migrations. Database passwords, service keys and
CLI credentials belong outside tracked files and NEXT_PUBLIC_ variables.

## Model and permissions

Eight tables: profiles, projects, folders, photos, media_assets, share_links,
reviewers, selections. Enums: share_scope, asset_type, input_format, upload_quality, selection_status.

- Profile.id references Auth user ID; signup creates the profile.
- Folder.parent_folder_id and Photo.folder_id nullable = project root. Composite
  foreign keys enforce project membership; locks and triggers prevent move cycles.
- Original dimensions can be unknown. input_format stays null for historical
  records; the migration does not infer it from potentially misleading filenames.
- Photographer selects Optimised (default) or Original for the upload batch.
  photos.upload_quality records the effective per-photo choice. Only JPEG can use
  ORIGINAL; RAW/PNG/WebP/HEIC use OPTIMISED. Clients never select download quality.
- Ready photos require PREVIEW, THUMBNAIL and one matching MASTER or ORIGINAL.
  MASTER is JPEG with long edge <=4000px; preview <=1920px, thumbnail <=320px.
  ORIGINAL is JPEG only; unchanged input bytes are ensured in browser processing
  and are verified by the server upload flow before new photo records are saved.
- A partial unique index prevents both downloadable types even across concurrent
  transactions. Incomplete uploads may temporarily lack the downloadable asset.
  Readiness applies to reviewer listing and selection saving.
- Historical ORIGINAL assets backfill Original quality without changing assets.
  Preview-only historical rows keep null quality and remain incomplete. They need
  an actual master uploaded/reprocessed; a 1920px preview is never relabelled MASTER.
  New rows default to Optimised; a supplied null is rejected. Download asset writes
  require a known input format. Quality changes must match any retained asset.
- New dimension constraints are NOT VALID to preserve older metadata untouched;
  they enforce new writes. Readiness excludes oversized legacy derivatives too.
- is_hidden_from_clients defaults false. Owners retain hidden photos; reviewers
  cannot list their assets or save choices. Reviewer rejection never hides globally.
- Current statuses: UNREVIEWED, SELECTED, REJECTED. Existing REJECT becomes REJECTED;
  KEEP/MUST_HAVE become SELECTED. Exact old values are stored in
  private.selection_status_migration_backup (not exposed to browser roles).
- One selection per reviewer/photo, one asset per photo/type. Existing IDs,
  folder ancestry, filenames, links, comments and selection timestamps are preserved.

Photographer RLS is owner-only. Verified media records and reviewer choices are
read-only for photographers. Session hashes are unavailable to photographers;
reviewers have no direct table access. Folder targets/tokens are immutable;
revocation and expiry remain editable by the owner.

Folders containing photos, child folders or target share links cannot be deleted.
The safe project RPC deletes only projects without photos. Photographer photo deletion uses a private R2 cleanup queue alongside the database cascade.

## Reviewer RPC contract for future Route Handlers

Only service_role can call these functions; no service key goes to a browser.

- `create_reviewer_session(p_share_token,p_name)` validates the link and returns
  a random session token. Store it in an HttpOnly/SameSite cookie, Secure in
  production. Seven-day expiry is capped by link expiry; store only its hash.
- `get_reviewer_folders(p_session_token,p_parent_folder_id default null)` lists
  immediate child navigation items, never a flattened tree.
- `get_reviewer_photos(p_session_token,p_folder_id default null)` lists immediate
  visible ready photos, asset keys and only this reviewer's state/comments.
  Missing choice is represented as UNREVIEWED. Exactly one matching downloadable
  MASTER/ORIGINAL is required alongside both browsing assets. Omitted location
  opens the shared folder or project root.
- `set_reviewer_selection(p_session_token,p_photo_id,p_status,p_comment)` derives
  the reviewer from the session and upserts their single current choice.

Each call rechecks session/link expiry, revocation and current scope. Folder
shares can navigate descendants, never root/siblings. Moving folders/photos out
of scope removes access even if an old selection exists. Hidden photos are
excluded. Future handlers must validate requests, apply the same rules before
signing R2 read/download URLs and choose short URL lifetimes. Previously issued
signed URLs remain valid until expiry. No reviewer account is required.

## Local verification

Use a **fresh disposable PostgreSQL 16 database**, never hosted user data.
Set PGHOST, PGPORT, PGDATABASE and PGUSER to it. bootstrap.sql creates minimal
Supabase roles and auth.users/auth.uid stubs; it is not a full Supabase stack.

```sh
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/bootstrap.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261205000100_core_schema.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261205000200_access_policies.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261205000300_reviewer_access.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261217000100_guarded_project_deletion.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261217000200_project_root_product_model.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261218000100_upload_quality_and_master.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261218000200_verified_photo_uploads.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261220000100_photographer_culling.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/photographer_culling.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/access.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/collection_deletion.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/product_model.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/master_assets.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/photo_uploads.sql
python3 supabase/tests/concurrency.py
python3 scripts/generate-db-types.py
```

Run from repository root with Python 3.9+ and PostgreSQL tools on PATH. SQL tests
roll back their fixtures; concurrency tests clean up their disposable user.
They cover ownership/RLS, cycles and concurrent moves, cross-project constraints,
ready assets, session isolation, moved scope, expiry/revocation, hidden photos,
JPEG/RAW originals, default state and guarded deletion races. Test the legacy
upgrade separately using migration_upgrade.sql, starting with only migrations
through guarded_project_deletion applied to a disposable database. Test the new
MASTER upgrade with master_migration_upgrade.sql on a separate disposable database
with the first five migrations only; that test applies migration six itself.
It checks that an existing ORIGINAL retains its metadata/key and preview-only
history stays incomplete. No R2 objects are rewritten or deleted by any migration.

`frontend/src/types/database.ts` is generated from catalog metadata;
`domain.ts` aliases its rows/enums. Regenerate after schema changes. RPC output
nullability is conservative. Hosted PostgREST/Auth and future R2 flows still
need integration validation; a local mock or SQL stub is not the hosted stack.

## Verified upload persistence

Migration `20261218000200_verified_photo_uploads.sql` adds private upload reservations and service-only start/get/finish/cancel/cleanup RPCs. Finalisation creates the photo and all three assets in one transaction, rechecks ownership and folder membership, and is idempotent. Server object verification must precede finalisation. No existing photos or object keys are rewritten. See [upload setup](../docs/uploads.md).

Migration `20261220000100_photographer_culling.sql` is required for photographer culling. It has been tested locally. Apply it before running the updated workspace against a hosted database. The existing cleanup command also retries pending photo deletion jobs.
