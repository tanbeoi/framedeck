# Projects as root folders

Follow the [18 December master brief](product-brief.md). There is no Gallery entity or
folder type. A project can contain photos directly and any number of nested
folders; each folder can contain photos and more folders.

## Try the current app

1. Sign in at `/dashboard`. **Create project** opens its form in a dialog.
2. Open a project: you are at its root, with immediate folders and photo records.
3. **Create folder** creates a child of the current location. Open it and repeat
   to nest folders. Breadcrumbs navigate back through parents to the project.
4. **Rename** opens a name dialog. **Move** lets you browse destinations inside
   the same project; choose Project root to move a folder to the top level.
5. **Delete** asks for confirmation. Cancel/Escape leaves records alone. Nonempty
   folders or folders with share links are protected. An empty project can be
   deleted with its empty folder tree; projects with photos are protected.

Creation forms stay hidden until opened. Names are 1–200 characters. Failures
retain inputs and display errors. Photo cards currently show metadata only:
image uploads and R2 viewing are a separate next step. Auth and Image Lab remain.

## API and database

- `/api/projects`: list/create own projects.
- `/api/projects/:projectId`: get/delete owned project.
- `/api/projects/:projectId/folders`: GET immediate root children; POST name and
  optional parent_folder_id. GET may specify `?parent_folder_id=UUID`.
- `/api/projects/:projectId/folders/:folderId`: GET, PATCH name and/or
  parent_folder_id (null = root), DELETE.

All requests verify photographer identity and project membership. Writes check
same origin. Supabase user-session queries also enforce owner RLS. The database
prevents cycles, cross-project moves and deletion of referenced folders. Root
and folder photo queries select only the current location, not descendants.

Existing top-level `folders` rows used by the previous gallery UI remain intact.
No table rename, row deletion or photo relocation is needed. Public URLs now use
`folders`; update any old bookmarked gallery URL to the folder path with the same ID.

## New migrations

After the original three files, apply only the pending migrations:

- `20261217000100_guarded_project_deletion.sql`: atomically owner-check/delete
  projects without photos; revoke unguarded authenticated DELETE.
- `20261217000200_project_root_product_model.sql`: input format, hidden visibility,
  JPEG-only ORIGINAL assets, current reviewer states, scope-safe immediate
  folder/photo listing. Preserve prior choice values in a private backup table.

Creating/browsing folders uses the existing hierarchy schema. New backend fields
and RPC signatures require the second migration; safe project deletion needs the
first. Neither new migration was pushed to hosted Supabase by this implementation.
Use the terminal workflow in [database setup](../supabase/README.md), reconciling
history for files previously run in SQL Editor. Never rerun an applied migration.

## Verification

Frontend HTTP tests use two mocked identities to check hierarchy CRUD, root vs
child photos, breadcrumbs after moves, spoofed inputs, ownership, cross-origin
writes, guarded deletion, errors and auth refresh. SQL tests exercise real RLS,
cycle/foreign-key constraints, JPEG-original restrictions, hidden photos, session
isolation, current share boundaries after moves and concurrent folder edits.
Hosted Supabase and actual R2 integration still need live validation.

The latest master brief adds `20261218000100_upload_quality_and_master.sql`.
The first five migrations were confirmed in hosted history; this new one is
local only. See [Image Lab](image-lab.md) for per-batch quality and the three
retained files. Folder APIs and project ownership rules are unchanged.

## Upload photo control

Project roots and folder pages now have an **Upload photo** button. It opens a
native dialog showing the current destination, a single-file picker and
Optimised/Original quality. **Prepare photo** uses the existing browser processor
and displays a preview and the three retained file sizes. Quality changes clear
the previous preparation; Close/Escape resets the dialog and releases its URL.
Errors are shown in the dialog. This step prepares locally only; it does not
upload to R2 or save records. Server signing, verification and persistence are
still the next jointly reviewed step.
