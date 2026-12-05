# FrameDeck architecture

## Decision and current state

FrameDeck uses one Next.js application in `frontend/`, deployed to Vercel.
It contains UI and Route Handlers; NestJS and the separate backend deployment
have been removed from the plan. The current code is a UI starter, with no
implemented API endpoints, authentication, database or storage integration.
The `/image-lab` prototype generates previews and thumbnails locally using
browser decoding and canvas JPEG encoding, with no image uploads or persistence.
Experimental RAW inputs use local embedded-preview extraction; HEIC/HEIF uses
native decoding or a lazy-loaded local decoder. No full RAW conversion is used.
See [image lab testing](image-lab.md) for experimental settings and limits.

References: [system design](../System%20Design.png) and
[object UML](../Objects%20UML.png). Where the diagrams retain StorageConnection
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
| Supabase PostgreSQL | Profiles, projects, galleries, photos, media assets, share links, reviewers and selections |
| Cloudflare R2 | Private preview and thumbnail objects |
| Browser | Local image processing and direct upload of processed images |

Keep related server logic in small functions. Extract shared functions as
needed; do not recreate NestJS modules, dependency injection or service layers
for every entity. Server credentials must stay in server-only code and must
never use a `NEXT_PUBLIC_` environment variable.

## Request flow

For gallery creation: browser sends a same-origin request to a Route Handler;
the server verifies the photographer, checks project ownership, validates input,
saves the gallery in PostgreSQL and returns the result. Use appropriate RLS
policies alongside server checks. Supabase Auth establishes identity; ownership
checks determine access to application data.

For image uploads:

1. The browser reads a local image and generates an optimised preview and thumbnail.
2. A Route Handler checks photographer access to the destination gallery and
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
  galleries, photos and results. Server checks and RLS enforce ownership.
- Anyone with a valid project or gallery share link may access its authorised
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

- Supabase Auth owns photographer identity. `Profile` replaces custom `User`;
  its ID corresponds to the Supabase Auth user ID.
- A profile owns projects (`Project.userId`); a project contains galleries and
  reviewers; a gallery contains photos; photos have preview/thumbnail assets.
- Share links target a project or gallery and contain `tokenHash`, `scope`,
  `expiresAt` and `revokedAt`. Define constraints so a gallery link targets a
  gallery within its project and a project link has no gallery target.
- A reviewer has at most one current selection per photo, enforced by a unique
  database constraint on `(reviewerId, photoId)`. Status is `REJECT`, `KEEP` or
  `MUST_HAVE`; changing a choice updates the existing selection.
- Reviewer-to-share/session binding needs to be added to the implementation
  design; the diagram's project association alone does not enforce gallery scope.
- StorageConnection, Google Drive imports and provider-account handling are
  deferred. MVP uploads use local files only.

## Before implementation

Review database constraints, RLS, session handling, upload lifecycle and API
contracts together. Explain significant backend decisions before coding them.
No major implementation or additional dependencies until the development plan
has been reviewed. See the [roadmap](roadmap.md).
