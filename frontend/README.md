# FrameDeck application

This directory contains both UI and backend code in a single Next.js application.
See the [root README](../README.md) for setup and checks.

- `src/app/`: Pages, layout, global styles and not-found page.
- `src/app/api/`: Next.js Route Handlers.
- `src/server/`: Shared server-only permission, database and storage logic.
- `src/components/`: Shared UI.
- `src/app/image-lab/`: Local photo picker and comparison UI.
- `src/lib/process-photo.ts`: Browser decoding, experimental RAW-preview extraction, HEIC decoding, resizing and JPEG encoding.
- `src/lib/supabase/client.ts`: Supabase browser client using the public project settings.
- `src/lib/api.ts`: Browser fetch helper using same-origin `/api` paths.
- `src/types/domain.ts`: Aliases for the generated migration-backed database types.

The landing page and Image Lab run without Supabase configuration. To use the
Supabase browser helper, set `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `.env.local` using `.env.example` as a
reference, then restart the dev server. Import `createClient` from
`@/lib/supabase/client` inside browser components. It uses the cookie-based
browser helper from `@supabase/ssr`.

Photographer authentication now includes sign-up/sign-in pages, a confirmation
callback, per-request server clients, session refresh and a protected dashboard.
See [the auth walkthrough](../docs/authentication.md). Keep sensitive credentials
server-only; no service key is used for photographer auth. R2 is not connected.
The unused browser API helper accepts paths such as `/api/projects` and no
longer needs NEXT_PUBLIC_API_URL. Relative browser requests are not intended
for server-side fetching; server code should call shared server functions.
The starter uses system fonts so builds require no font download.

See [image lab testing](../docs/image-lab.md) for settings and manual tests.

Current product requirements: [18 December master brief](../docs/product-brief.md).
Project/folder management: [setup and migrations](../docs/folders.md).
Creation uses native dialogs; deletion requires confirmation. No image uploading
is included. `src/server/folders.ts` queries immediate children, root/folder photos and ancestors.

Image Lab has a per-batch Optimised/Original selector and local MASTER/ORIGINAL,
PREVIEW and THUMBNAIL results. `npm run test:image-lab` runs real headless Chrome
checks (set CHROME_BIN outside macOS). No R2 upload is included. See
[processing rules](../docs/image-lab.md) and [database setup](../supabase/README.md).
