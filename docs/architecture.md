# FrameDeck architecture

## Decision and current state

FrameDeck uses one Next.js application in `frontend/`, deployed to Vercel.
It contains UI and Route Handlers; NestJS and the separate backend deployment
have been removed from the plan. The current code is a UI starter, with no
implemented project or storage APIs. Photographer authentication is now
implemented with cookie sessions, Route Handlers, a confirmation callback and
a server-verified dashboard. See [authentication](authentication.md).
The `/image-lab` prototype generates previews and thumbnails locally using
browser decoding and canvas JPEG encoding, with no image uploads or persistence.
Experimental RAW inputs use local embedded-preview extraction; HEIC/HEIF uses
native decoding or a lazy-loaded local decoder. No full RAW conversion is used.
See [image lab testing](image-lab.md) for experimental settings and limits.

References: [system design](../System%20Design.png) and
[object UML](objects-uml.mmd). Where the diagrams retain StorageConnection
or Google Drive, the written MVP scope takes precedence: both are deferred.

## Responsibilities

| Location / service | Responsibility |
| --- | --- |
| `frontend/src/app/` | Pages and layouts |
| `frontend/src/app/api/` (planned) | Receive HTTP requests, validate input and return responses |
| `frontend/src/server/` (planned) | Shared server-only access checks, database and storage logic |
| `frontend/src/components/` | Reusable UI |
| `frontend/src/lib/` | Shared utilities; browser API helper uses same-origin `/api` paths |
| Supabase Auth | Photographer accounts and authentication |
| Supabase PostgreSQL | Profiles, projects, folders, photos, media assets, share links, reviewers and selections |
| Cloudflare R2 | Private preview and thumbnail objects |
| Browser | Local image processing and direct upload of processed images |

Keep related server logic in small functions. Extract shared functions as
needed; do not recreate NestJS modules, dependency injection or service layers
for every entity. Server credentials must stay in server-only code and must
never use a `NEXT_PUBLIC_` environment variable.

## Request flow

For folder creation: browser sends a same-origin request to a Route Handler;
the server verifies the photographer, checks project ownership, validates input,
saves the folder in PostgreSQL and returns the result. Use appropriate RLS
policies alongside server checks. Supabase Auth establishes identity; ownership
checks determine access to application data.

For image uploads:

1. The browser reads a local image and generates an optimised preview and thumbnail.
2. A Route Handler checks photographer access to the destination folder and
   issues temporary presigned upload URLs for server-chosen R2 object keys.
3. The browser uploads only processed images directly to the private R2 bucket.
4. The server verifies uploaded assets before finalising metadata and storage
   references in PostgreSQL. Define retry and incomplete-upload cleanup behaviour
   before implementing this flow.

Do not upload or retain original files. Original filenames and dimensions are
metadata, not stored originals. Test processing performance, memory use, image
orientation and reliability on real mobile browsers before committing to format,
size and batch limits. R2 browser-upload CORS configuration is still required.

For image viewing, the server checks photographer or reviewer access before
issuing temporary signed read URLs. Store object keys, not expiring URLs, in
the database. Revocation stops future access grants; already issued signed URLs
remain usable until they expire.

## Access rules

- Photographers sign in through Supabase Auth and manage only their own projects,
  folders, photos and results. Server checks and RLS enforce ownership.
- Anyone with a valid project or folder share link may access its authorised
  scope. Reviewers enter a name and receive a session; no account or password
  is required. A name alone is not proof of session ownership.
- Generate random, unguessable share tokens; store only their hashes. Support
  revocation and expiry checks.
- Bind reviewer sessions to the authorised share scope. Every reviewer read or
  write must validate that scope and current link validity. Derive the reviewer
  identity from the session rather than trusting a submitted reviewer ID.
- Reviewers can modify only their own selections. Keep session credentials
  private to the session and all sensitive service credentials on the server.
- Define the minimal session mechanism and reviewer database access/RLS approach
  with the user before implementation. Do not expose reviewer tables publicly
  or assume a privileged server database client automatically enforces RLS.

## Data model

The approved [object UML](objects-uml.mmd) is implemented by the three SQL files
in `supabase/migrations/`. Tables and columns use snake_case. The migrations
are tested locally, not yet applied to hosted Supabase.

- Profile IDs match Supabase Auth user IDs. A signup trigger creates profiles;
  existing Auth users are backfilled. A profile owns projects.
- Projects contain photos directly and optional nested folders. A folder has an
  optional parent; a photo has an optional folder. Composite foreign keys enforce
  same-project membership. Triggers prevent cycles and project transfers.
- Original dimensions are nullable, because RAW preview dimensions are not sensor
  dimensions. Media assets contain private R2 keys for PREVIEW and THUMBNAIL only.
- PROJECT share links have no folder; FOLDER links include descendants. Scope and
  token hashes are immutable; revoke a link and create another to change scope.
- Each reviewer record is one share-link session with a random-token hash and
  expiry (seven days or the link expiry, whichever comes first).
- Selections are unique per reviewer/photo and are updated in place.
- Non-empty folders cannot be deleted. Project deletion cascades its records;
  storage-object cleanup will be part of the later upload/deletion implementation.

Photographer RLS permits only owner access. Asset records and reviewer results
are read-only to photographers; verified asset metadata is written by the server.
Reviewers have no direct table access.
Three service-role-only RPCs establish reviewer sessions, list in-scope ready
photos with the session's own choices, and save choices. Future Next.js Route
Handlers will hold session tokens in HttpOnly cookies and call these functions.
The RPCs revalidate sessions, link expiry/revocation, readiness and current folder
scope even though the service role bypasses RLS. Signing R2 URLs remains future work.

See [database setup](../supabase/README.md) for application and verification steps.

## Before implementation

Review database constraints, RLS, session handling, upload lifecycle and API
contracts together. Explain significant backend decisions before coding them.
No major implementation or additional dependencies until the development plan
has been reviewed. See the [roadmap](roadmap.md).
