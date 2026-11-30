# Framedeck

Swipe-based photo proofing for photographers and clients.

## Local development

Use Node.js 24 LTS (see `frontend/.nvmrc`) and npm.

```sh
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The workspace is at `/dashboard`.

## Checks

Run from `frontend/`:

```sh
npm run lint
npm run typecheck
npm run build
npm start
```

`npm start` serves the production build. The backend will use port 3001.

## Structure

- `frontend/`: Next.js App Router, React, TypeScript, Tailwind CSS, ESLint.
- `backend/`: Reserved for the NestJS REST API.
- `docs/architecture.md`: System boundaries and planned services.

The frontend currently contains a landing page and an empty workspace shell.
Authentication, project persistence, uploads, Drive imports, sharing, proofing,
and exports are planned features and are not implemented yet.
