# FrameDeck

Mobile-first photo proofing for photographers and clients.

The current product source of truth is [the 20 December master product brief](docs/product-brief.md),
with its original DOCX at the repository root. It supersedes earlier product notes.

## Stack

- Next.js, React and TypeScript for the UI and backend Route Handlers.
- Supabase PostgreSQL for application data and Supabase Auth for photographers.
- Private Cloudflare R2 for previews, thumbnails and one retained MASTER or ORIGINAL per photo (planned).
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
[authentication setup and testing](docs/authentication.md). Private R2 uploads require the server settings in `.env.example`; see [upload setup](docs/uploads.md).
There is no separate backend server.

## Checks

Run from `frontend/`:

```sh
npm run lint
npm run typecheck
npm run test:auth
npm run test:image-lab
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
Batch uploads with per-file retries and signed photo viewing are implemented. Sharing, proofing, results and exports remain planned. See [image lab testing](docs/image-lab.md) for prototype
settings and the device test checklist.
Google Drive integration and StorageConnection are outside the MVP.

The photographer chooses Optimised (default) or Original per batch. Optimised
JPEGs and RAW inputs retain a JPEG MASTER up to 4000px; JPEG Original mode retains
exact input bytes. Every photo also gets PREVIEW and THUMBNAIL. Clients download
whichever file was retained. RAW sensor files never leave the browser.

Image Lab tests processing locally with up to five files per batch. The workspace Upload photos dialog saves the selected files one at a time to private R2. Projects act as root folders with photos and nested folders;
see [folder management](docs/folders.md). The first seven migrations are applied to the linked Supabase project. Apply the eighth migration for photographer culling before running the updated workspace. See [upload setup](docs/uploads.md).
