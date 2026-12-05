# FrameDeck

Mobile-first photo proofing for photographers and clients.

## Stack

- Next.js, React and TypeScript for the UI and backend Route Handlers.
- Supabase PostgreSQL for application data and Supabase Auth for photographers.
- Private Cloudflare R2 storage for browser-generated previews and thumbnails.
- Vercel for the single Next.js deployment, in one GitHub repository.

## Local development

Use Node.js 24 LTS (see `frontend/.nvmrc`) and npm.

```sh
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The workspace shell is at `/dashboard`.
The starter currently requires no service credentials. Supabase and R2 are
not connected yet. There is no separate backend server.

## Checks

Run from `frontend/`:

```sh
npm run lint
npm run typecheck
npm run build
npm start
```

`npm start` serves the production build.

## Structure

- `frontend/`: The entire Next.js application, including future `/api` routes.
- `docs/architecture.md`: Responsibilities, data flow and access rules.
- `docs/roadmap.md`: Development checklist and learning responsibilities.
- `AGENTS.md`: Project instructions for coding assistants.

Currently implemented: landing page, empty workspace shell, initial domain
types and an unused browser API helper. Authentication, database persistence,
image processing, uploads, sharing, proofing, results and exports remain planned.
Google Drive integration and StorageConnection are outside the MVP.

Original image files are never uploaded or retained by FrameDeck. The browser
reads them locally to generate previews and thumbnails; only those processed
images are uploaded. The database retains original filenames and image metadata.
