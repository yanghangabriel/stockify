# Stockify production deployment

This project is a monorepo with a Vite frontend in `apps/web`, an Express API in `apps/api`, and Supabase PostgreSQL as its persistent database. The simplest setup with the current code is a Vercel static frontend plus a Render Node web service for the API, with Supabase kept as-is. The API supports a platform-provided `PORT`, binds to `0.0.0.0`, and exposes `GET /api/health` for Render health checks. Vercel documents direct Vite deployment; Render supports Node web services and HTTP health checks. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) · [Render web services](https://render.com/docs/web-services) · [Render health checks](https://render.com/docs/health-checks)

Netlify can host the static Vite frontend too. Railway is a reasonable alternative for the API, but Render's documented health-check and web-service setup is a straightforward fit for this Express server. No deployment has been performed.

## Before deployment

1. Review and apply the existing database migrations through your normal controlled release process. Phase 7–9 migration folders are present locally and may be required by the current application. This repository work did not run or apply any migration.
2. Confirm that the production Supabase project has the expected schema and Supabase Auth configuration.
3. Use the Supabase PostgreSQL connection string for the API's server-side `DATABASE_URL` only. Use a pooled connection string if your Supabase configuration recommends one for the hosting platform. Never put it in `VITE_*` variables.
4. Set `CORS_ORIGINS` to the exact deployed frontend origin(s), comma-separated. Do not use `*`.
5. Set `TRUST_PROXY=true` only when the API is behind the platform's trusted single reverse proxy.

## API service (Render)

- Create a Node web service from this repository.
- Root directory: repository root.
- Build command: `npm ci && npm run build --workspace=api`
- Start command: `npm run start --workspace=api`
- Health check path: `/api/health`
- Set the server-side variables listed below in the Render service settings. Do not upload `.env` files.
- Set `CORS_ORIGINS` after the frontend URL is known, then redeploy the API.

The same API can run on Railway using `npm run build --workspace=api` as the build command and `npm run start --workspace=api` as the start command. Configure `PORT` through the platform and expose `/api/health` as its health endpoint.

## Frontend (Vercel)

- Import the repository and keep the project root at the repository root so npm can resolve the workspaces.
- Install command: `npm ci`.
- Build command: `npm run build --workspace=web`.
- Output directory: `apps/web/dist`.
- Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_AVATAR_BUCKET`, and `VITE_API_BASE_URL` in the frontend's build environment.
- Set `VITE_API_BASE_URL` to the API origin, without a trailing slash, for a split deployment. The Supabase anon/publishable key is public by design; never set a service-role key in Vite.

For a same-origin reverse proxy instead, leave `VITE_API_BASE_URL` empty and configure the hosting edge to forward `/api/*` to the API. The Vite development proxy only applies to local development; it is not a production proxy.

## Environment variables

API host:

- `DATABASE_URL` — server-only Supabase PostgreSQL connection string.
- `SUPABASE_URL` — Supabase project URL used for backend token verification.
- `SUPABASE_JWT_SECRET` — only when the project uses a legacy HS256 signing key; keep server-only.
- `STOCKIFY_INITIAL_OWNER_EMAIL` — initial workspace owner bootstrap email if needed by the existing auth flow.
- `STOCKIFY_WEB_URL` — frontend origin used for invitation links.
- `CORS_ORIGINS` — exact browser origins allowed to call the API.
- `PORT` — provided by the hosting service (local default is 3000).
- `TRUST_PROXY` — `true` only behind the hosting service's trusted proxy.

Frontend build:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_SUPABASE_AVATAR_BUCKET` (optional if using the default bucket)
- `VITE_API_BASE_URL` — API origin for split hosting.

Example templates are in `apps/api/.env.example` and `apps/web/.env.example`. Keep real `.env` files out of version control and hosting build artifacts.

## Local production checks

From the repository root:

```text
npm run test --workspace=api
npm run build --workspace=api
npm run build --workspace=web
npm run lint --workspace=web
```

The API tests use the Node built-in test runner and a placeholder local database URL; they exercise HTTP safeguards without connecting to Supabase. Database-backed workflow, authorization-isolation, and UI end-to-end tests still need a dedicated non-production test project and test accounts before calling this fully production verified.
