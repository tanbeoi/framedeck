# Framedeck architecture

Framedeck is a swipe-based photo proofing app for photographers and clients.
The supplied system and data-model diagrams guide the planned architecture.

## Current implementation

`frontend/` contains a Next.js App Router application using React, TypeScript,
Tailwind CSS, ESLint, and the `@/*` import alias for `src/`. It includes a
landing page, a workspace shell at `/dashboard`, shared components, initial
domain types, and a REST fetch helper. There are no backend calls yet.
`backend/` is a placeholder for NestJS.

## Planned system

- Users access the Next.js frontend over HTTPS.
- The frontend communicates with a NestJS REST API.
- NestJS owns authentication, users, projects, galleries, share links, photos,
  media assets, storage, image processing, reviewers, selections, and exports.
- PostgreSQL stores application records and relationships.
- Cloudflare R2 stores optimized preview and thumbnail images.
- Google Drive provides an external image source for folder selection and import.

A user owns projects; projects contain galleries and reviewers. Galleries
contain photos, and photos have optimized media assets. Reviewers make photo
selections using `REJECT`, `KEEP`, or `MUST_HAVE`. Share links can target a
project or gallery. Photos can originate from local uploads or Google Drive.

## Integration boundary

The frontend API URL is configured through `NEXT_PUBLIC_API_URL` (locally
`http://localhost:3001`). The backend contract, authentication mechanism, CORS,
reviewer sessions, upload flow, and deployment configuration remain to be
implemented. No storage credentials belong in the frontend environment.
