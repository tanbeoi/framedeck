# FrameDeck

Mobile-first photo proofing for photographers and clients.

The current product source of truth is [the 17 December product brief](docs/product-brief.md),
with its original DOCX saved in `docs/source/`. It supersedes earlier product notes.

## Stack

- Next.js, React and TypeScript for the UI and backend Route Handlers.
- Supabase PostgreSQL for application data and Supabase Auth for photographers.
- Private Cloudflare R2 for previews, thumbnails and unchanged JPEG originals (planned).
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
Try local image processing at http://localhost:3000/image-lab (also linked in the navigation).
The landing page and Image Lab need no service configuration. Photographer authentication uses Supabase; configure its public URL and
publishable key in `frontend/.env.local` (see `.env.example`). Visit `/sign-up`
to create an account and `/sign-in` to open the protected workspace. See
[authentication setup and testing](docs/authentication.md). R2 is not connected.
There is no separate backend server.

## Checks

Run from `frontend/`:

```sh
npm run lint
npm run typecheck
npm run test:auth
npm run build
npm start
```

`npm start` serves the production build.

## Structure

- `frontend/`: The entire Next.js application, including `/api` routes.
- `docs/architecture.md`: Responsibilities, data flow and access rules.
- `docs/roadmap.md`: Development checklist and learning responsibilities.
- `AGENTS.md`: Project instructions for coding assistants.

Currently implemented: landing page, protected project/folder workspace, database domain
types, an unused browser API helper and a local image-processing prototype.
Database migrations and access policies are saved and locally tested; see
[supabase/README.md](supabase/README.md) before applying them to your project.
Sign-up, sign-in, confirmation, session refresh and sign-out are implemented.
Project creation and owner-filtered listing are implemented on `/dashboard`;
see [the project walkthrough](docs/projects.md). Project-root and recursive folder navigation, create dialogs, folder rename/move and confirmed safe deletion are implemented.
Uploads, sharing, proofing, results and
exports remain planned. See [image lab testing](docs/image-lab.md) for prototype
settings and the device test checklist.
Google Drive integration and StorageConnection are outside the MVP.

The upload design retains original JPEGs unchanged for full-quality downloads,
plus PREVIEW and THUMBNAIL derivatives. RAW files stay local: extract their
embedded JPEG and upload only processed copies. Uploading is not implemented yet.
Projects act as root folders: photos can live directly there or in nested folders.
There is no Gallery entity or folder type. See [folder management](docs/folders.md)
for the UI, access rules and pending migrations. The new migrations are tested
locally; this implementation has not applied them to hosted Supabase.
