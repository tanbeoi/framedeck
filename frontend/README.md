# FrameDeck application

This directory contains both UI and backend code in a single Next.js application.
See the [root README](../README.md) for setup and checks.

- `src/app/`: Pages, layout, global styles and not-found page.
- `src/app/api/` (planned): Next.js Route Handlers.
- `src/server/` (planned): Shared server-only permission, database and storage logic.
- `src/components/`: Shared UI.
- `src/app/image-lab/`: Local photo picker and comparison UI.
- `src/lib/process-photo.ts`: Browser decoding, experimental RAW-preview extraction, HEIC decoding, resizing and JPEG encoding.
- `src/lib/api.ts`: Browser fetch helper using same-origin `/api` paths.
- `src/types/domain.ts`: Initial types; reconcile with reviewed database design.

No Supabase or R2 credentials are needed for the starter. Configure them when
those integrations are implemented; keep sensitive credentials server-only.
The unused browser API helper accepts paths such as `/api/galleries` and no
longer needs NEXT_PUBLIC_API_URL. Relative browser requests are not intended
for server-side fetching; server code should call shared server functions.
The starter uses system fonts so builds require no font download.

See [image lab testing](../docs/image-lab.md) for settings and manual tests.
