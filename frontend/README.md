# Framedeck frontend

See the [root README](../README.md) for setup and verification commands.

- `src/app/`: Pages, root layout, global styles, and not-found page.
- `src/components/`: Shared UI components.
- `src/lib/api.ts`: Fetch wrapper and HTTP error handling for the future NestJS API.
- `src/types/domain.ts`: Initial project, gallery, and selection types based on the diagrams; validate against future backend DTOs.

`NEXT_PUBLIC_API_URL` defaults to `http://localhost:3001`. Configure it in
`.env.local` before connecting the backend. It is public browser configuration,
so never include secrets. Changes require restarting development or rebuilding.
The API client is not called by the starter pages. Authentication and backend
CORS settings must be defined when the API is implemented.

The starter uses system fonts so builds do not require a font download.
