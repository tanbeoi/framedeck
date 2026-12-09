# FrameDeck database

The folder-based schema is approved, saved as migrations and tested on a
disposable PostgreSQL 16 database. **It has not been applied to hosted Supabase.**
The publishable key can use allowed APIs but cannot run SQL migrations.

## Apply to your development project

In the Supabase dashboard, confirm the intended development project, then open
**SQL Editor → New query**. Run each entire file, in this order, once:

1. `migrations/20261205000100_core_schema.sql`: tables, constraints, profile
   creation and tree guards. All tables immediately get RLS with no public access.
2. `migrations/20261205000200_access_policies.sql`: explicit photographer grants
   and owner RLS policies; reviewer tables remain unavailable for public writes.
3. `migrations/20261205000300_reviewer_access.sql`: server-only reviewer RPCs.

Each migration is transactional. If it fails, that file rolls back. Do not
rerun an already successful file. Save changes as new migrations after applying.
SQL Editor application does not populate Supabase CLI migration history. If you
later adopt `supabase db push`, reconcile the already-applied versions first;
do not push these again blindly. With authenticated Supabase CLI access from
the outset, use its normal link/dry-run/db-push workflow instead.

No database password, secret key or service-role key belongs in a tracked file
or a `NEXT_PUBLIC_` variable. No production credentials are required to run the
local tests below. The migrations do not configure Cloudflare R2 or build pages.

## What is implemented

- Eight tables: profiles, projects, folders, photos, media_assets, share_links,
  reviewers and selections; three enums matching the approved UML.
- Auth signup creates a profile; existing users get profiles on migration.
- Nested folders and project-root photos; same-project composite foreign keys.
- Cycle prevention serialises folder edits per project, including simultaneous
  moves. IDs, project membership and project ownership cannot be reassigned.
- Empty folder deletion only: first remove/move photos, child folders and target
  share links. Project/Auth deletion cascades database rows. R2 object deletion
  will need server cleanup later; SQL cannot remove R2 objects.
- Photographer RLS and explicit privileges. Asset records are read-only for
  photographers; the server must verify uploads and choose object keys before
  finalising them. Owners can read results but cannot
  change reviewer choices or fetch session-token hashes.
- SHA-256 hex hashes for share and session tokens. Generate at least 32 random
  bytes for a share token on the server, return the raw token only to the owner
  when creating the link, and insert its SHA-256 hash as `token_hash`.
- Share scope is fixed after creation. Expiry/revocation can be updated.
- One current selection per reviewer/photo; one asset per photo/type. Reviewer
  reads and writes require both preview and thumbnail asset records.

## Reviewer access: future Route Handler contract

`anon` and `authenticated` cannot execute these functions directly. Future
Next.js Route Handlers call them with a server-only service key:

- `create_reviewer_session(p_share_token, p_name)` validates the share and returns
  a reviewer ID, a random session token and expiry. Put the raw session token in
  an HttpOnly, SameSite cookie (Secure in production). Never expose it in URLs
  or logs. Session lasts seven days, capped by the link's expiry.
- `get_reviewer_photos(p_session_token)` lists only currently in-scope ready photos,
  their processed asset references and this session's own choices. The handler
  must still authorise and sign private R2 read URLs; object keys are not URLs.
- `set_reviewer_selection(p_session_token, p_photo_id, p_status, p_comment)`
  derives the reviewer from the token and upserts that reviewer's choice.
  There is deliberately no caller-supplied reviewer ID.

Each call checks session expiry, link expiry/revocation and current folder scope.
Folder shares include all descendants. Moving a photo/folder changes access;
an old selection cannot bypass the new scope. Already-issued R2 URLs last until
expiry. Server routes must validate input and origin for cookie-authenticated
writes; authentication, cookie handling and R2 upload verification are future
features. Do not create alternate service-role table-write paths that skip
these checks. No mandatory reviewer account has been added.

## Local verification

Use **a fresh disposable database only**. `tests/bootstrap.sql` imitates the
minimal Supabase roles and Auth identity function; it is not the full Supabase
stack and must never run on hosted Supabase. For example, start a temporary
PostgreSQL server, then set PGHOST, PGPORT, PGDATABASE and PGUSER to that database.

```sh
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/bootstrap.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261205000100_core_schema.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261205000200_access_policies.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/20261205000300_reviewer_access.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/access.sql
python3 supabase/tests/concurrency.py
python3 scripts/generate-db-types.py
```

Run these from the repository root. PostgreSQL tools and Python 3.9+ are needed;
no new frontend test dependency is required. The access tests roll back fixtures;
the concurrency test cleans up its test user. Never point them at real user data.
The tests cover ownership isolation, grants, cycles, cross-project relationships,
ready assets, session isolation, upsert uniqueness, moved-photo scope, forged
credentials, expiry/revocation and cascade behaviour. Hosted Auth/PostgREST and
future server-cookie flows need integration tests once connected.

`frontend/src/types/database.ts` is generated from PostgreSQL catalog metadata;
`domain.ts` aliases its row types. Regenerate after schema changes. RPC output
nullability is conservative. A later authenticated Supabase CLI can also generate
its standard types from the applied schema.
