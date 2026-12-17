# FrameDeck database

The [17 December brief](../docs/product-brief.md) defines projects as root folders,
nested folders, root/folder photos, JPEG-only retained originals and isolated
reviewer choices. Five migrations implement the current database model.

The user previously ran the initial three migrations in hosted Supabase. The two
17 December migrations are validated locally and have **not been pushed by this
implementation**. Confirm hosted history rather than assuming a SQL Editor run
was recorded by the CLI.

## Apply pending migrations

From the repository root, with the CLI authenticated and project linked:

```sh
npx supabase@latest db push --remote --dry-run
npx supabase@latest db push --remote
```

Review dry-run output before pushing. The new files are:

- `20261217000100_guarded_project_deletion.sql`: owner-verified project deletion
  refuses projects with photos; unguarded authenticated DELETE is revoked.
- `20261217000200_project_root_product_model.sql`: input format, hidden visibility,
  optional ORIGINAL (JPEG only), new reviewer states and immediate-location RPCs.

If either was already applied, do not run it again. If the initial three appear
pending despite having been run in SQL Editor, reconcile migration history first
using the procedure already used for this project. Never blindly rerun them.
SQL Editor is an alternative: run each complete unapplied file once, in order.
Each file is transactional. Never edit a migration already applied anywhere.

No publishable key can run SQL migrations. Database passwords, service keys and
CLI credentials belong outside tracked files and NEXT_PUBLIC_ variables.

## Model and permissions

Eight tables: profiles, projects, folders, photos, media_assets, share_links,
reviewers, selections. Enums: share_scope, asset_type, input_format, selection_status.

- Profile.id references Auth user ID; signup creates the profile.
- Folder.parent_folder_id and Photo.folder_id nullable = project root. Composite
  foreign keys enforce project membership; locks and triggers prevent move cycles.
- Original dimensions can be unknown. input_format stays null for historical
  records; the migration does not infer it from potentially misleading filenames.
- PREVIEW and THUMBNAIL make a ready photo. ORIGINAL is optional and allowed only
  for JPEG input and image/jpeg MIME. RAW originals cannot be registered. Actual
  JPEG byte preservation and uploaded-object verification belong in future upload code.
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
The safe project RPC deletes only projects without photos. Future permanent photo
deletion must also remove R2 objects; a SQL cascade alone cannot do that.

## Reviewer RPC contract for future Route Handlers

Only service_role can call these functions; no service key goes to a browser.

- `create_reviewer_session(p_share_token,p_name)` validates the link and returns
  a random session token. Store it in an HttpOnly/SameSite cookie, Secure in
  production. Seven-day expiry is capped by link expiry; store only its hash.
- `get_reviewer_folders(p_session_token,p_parent_folder_id default null)` lists
  immediate child navigation items, never a flattened tree.
- `get_reviewer_photos(p_session_token,p_folder_id default null)` lists immediate
  visible ready photos, asset keys and only this reviewer's state/comments.
  Missing choice is represented as UNREVIEWED. A third ORIGINAL asset does not
  prevent readiness. Omitted location opens the shared folder or project root.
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
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/access.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/collection_deletion.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/product_model.sql
python3 supabase/tests/concurrency.py
python3 scripts/generate-db-types.py
```

Run from repository root with Python 3.9+ and PostgreSQL tools on PATH. SQL tests
roll back their fixtures; concurrency tests clean up their disposable user.
They cover ownership/RLS, cycles and concurrent moves, cross-project constraints,
ready assets, session isolation, moved scope, expiry/revocation, hidden photos,
JPEG/RAW originals, default state and guarded deletion races. Test the legacy
upgrade separately using migration_upgrade.sql, starting with only migrations
through guarded_project_deletion applied to a disposable database.

`frontend/src/types/database.ts` is generated from catalog metadata;
`domain.ts` aliases its rows/enums. Regenerate after schema changes. RPC output
nullability is conservative. Hosted PostgREST/Auth and future R2 flows still
need integration validation; a local mock or SQL stub is not the hosted stack.
