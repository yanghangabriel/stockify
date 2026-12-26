# Manual deployment plan

This file prepares manual deployment only. No project is deployed, linked to a hosting account, or pushed by this change. Do not add `.env` files to Git.

## Before creating deployments

1. Review the working tree and commit history locally. This workspace has staged feature work and generated migrations that are not yet committed; review those changes before choosing a deploy commit.
2. In a non-production operator session, verify Supabase's migration ledger and schema with the repository's Prisma 8 RC custom ORM commands. Confirm the Stage 2A, Stage 2B, Stage 7, and Stage 8 contract chain. Apply only approved migration packages in their dependency order. Do not put migration commands in Render's build or start command.
3. Confirm production Supabase Auth, PostgreSQL, and Storage are available. The read-only database check from this execution environment failed DNS resolution (`ENOTFOUND`); the Supabase Auth check also could not reach its endpoint. These checks did not print credentials. Rerun them from an environment with the intended Supabase network access.
4. Decide the final admin and storefront Vercel URLs. Use the exact HTTPS origins in `CORS_ORIGINS` and configure `STOCKIFY_WEB_URL` with the admin URL.
5. The app's current builds were tested on Node 24. Select Node.js 24.x in Vercel project settings. Render reads the repository `.node-version` file.

## Vercel admin project

Create a Vercel project connected to the repository with:

| Setting | Value |
| --- | --- |
| Root Directory | `apps/web` |
| Include files outside the root directory | Enabled (the npm workspace lockfile is at repository root) |
| Install Command | `npm ci --prefix ../..` (also in `apps/web/vercel.json`) |
| Build Command | `npm run build --workspace=web --prefix ../..` |
| Output Directory | `dist` |
| Node.js | `24.x` |

Set Production and Preview environment variables only as needed:

| Name | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL, public |
| `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase public anon/publishable key only |
| `VITE_API_BASE_URL` | Render API origin, for example `https://your-api.onrender.com`, no trailing slash |
| `VITE_STOREFRONT_BASE_URL` | Deployed storefront Vercel origin, for example `https://your-store.vercel.app`, no trailing slash |

The Vercel rewrite in `apps/web/vercel.json` sends nested React Router paths to `index.html`. The Vite development proxy is not a production proxy.

## Vercel storefront project

Create a second Vercel project from the same repository:

| Setting | Value |
| --- | --- |
| Root Directory | `apps/storefront` |
| Include files outside the root directory | Enabled |
| Install Command | `npm ci --prefix ../..` (also in `apps/storefront/vercel.json`) |
| Build Command | `npm run build --workspace=storefront --prefix ../..` |
| Output Directory | `dist` |
| Node.js | `24.x` |

Set `VITE_API_BASE_URL` to the Render API origin with no trailing slash. The storefront needs no Supabase browser key. Its rewrite supports workspace routes such as `/:workspaceSlug/products`, `/:workspaceSlug/cart`, and `/:workspaceSlug/payment-result` on direct navigation and refresh.

## Render API service

The root [render.yaml](render.yaml) is a Blueprint template. Review it in Render before creating a service; importing a Blueprint can create a service, so do not import it until launch is approved.

| Setting | Value |
| --- | --- |
| Root Directory | repository root |
| Build Command | `npm ci && npm run build --workspace=api` |
| Start Command | `npm run start --workspace=api` |
| Health Check Path | `/api/health/ready` |
| Proxy trust | `TRUST_PROXY=true` behind Render |

Configure these server-only environment variables in Render. Use values from the intended Supabase project; never put them in the repository or Vercel:

| Name | Purpose |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Supabase PostgreSQL runtime connection; use the suitable pooler URL for the API host |
| `SUPABASE_URL` | Backend token verification and Supabase project calls |
| `SUPABASE_PUBLISHABLE_KEY` | Public project key for authoritative Auth user lookup |
| `SUPABASE_SERVICE_ROLE_KEY` | API-only private Storage access; keep secret and rotate only through the owner's normal process |
| `STOCKIFY_INITIAL_OWNER_EMAIL` | Intended verified owner email for the existing one-time bootstrap flow; do not use the example value |
| `STOCKIFY_WEB_URL` | Exact deployed admin dashboard origin for invitation links |
| `CORS_ORIGINS` | Exact admin and storefront HTTPS origins, comma-separated, no wildcard |
| `SUPABASE_JWT_SECRET` | Optional; only for legacy HS256 JWT signing, otherwise leave unset |
| `STOCKIFY_INITIAL_WORKSPACE_ID` | Optional explicit existing workspace for bootstrap ambiguity |
| `STOCKIFY_INITIAL_WORKSPACE_NAME` | Optional workspace name used only if the first workspace must be created |
| `PORT` | Provided by Render; do not hard-code a production port |

`DIRECT_URL` is consumed by the custom Prisma CLI, not by the running API. Keep the direct database credential in the controlled operator environment used to review migrations; do not place it on Render unless an explicitly reviewed operational task requires it. The Render service must not run migrations automatically.

The API binds to `0.0.0.0`, reads Render's `PORT`, handles SIGTERM/SIGINT, closes its HTTP server, then closes the database client. `/api/health` is liveness. `/api/health/ready` performs a read-only database check and returns a generic unavailable response without printing connection details.

## Supabase settings

### Auth

- Set the project Site URL to the deployed admin dashboard origin.
- Add the exact production admin origin and local admin origin to the Auth redirect URL allow-list. Add any additional callback URL only when the Auth flow requires it.
- Customer storefront browsing and checkout do not require a customer Auth account.
- Do not publish admin demo credentials in this repository.

### Database

- API runtime uses `DATABASE_URL`, normally a Supabase pooler connection appropriate for long-running Render services.
- The custom ORM migration CLI reads `DIRECT_URL`; use the direct endpoint in the approved operator environment for schema operations.
- Keep SSL enabled according to the connection string supplied by Supabase.
- Verify the applied migration chain before running the new application. No migration is run on service startup.

### Storage

- Keep the `product-images` bucket private.
- Configure a 5 MiB maximum file size and allow only `image/jpeg`, `image/png`, and `image/webp`.
- The API uses the service-role key to upload, delete, and create one-hour signed URLs. Never add this key to `VITE_*` variables or Vercel settings.
- Verify Storage policies and signed image retrieval from both Vercel origins after deployment. Do not make the bucket public for convenience.

## Safe launch sequence

1. Review and commit the intended source and prepared migration files through the repository's normal process. There are existing uncommitted changes from multiple stages; do not deploy an accidental working-tree bundle.
2. Separately verify/apply all approved pending migrations in dependency order through the Prisma 8 custom ORM workflow. Confirm the live schema and migration ledger; do not use `db reset` or run migrations from Render.
3. Create the Render API service from the reviewed `render.yaml`, set the server-only values, and verify `/api/health/ready` and `/api/health`.
4. Create the admin Vercel project, set its root/build/output settings and public Vite variables, then verify sign-in, workspace switching, and admin API calls.
5. Create the storefront Vercel project, set its root/build/output settings and API origin, then verify an enabled workspace listing, product detail, signed image, cart, checkout, and each clearly labelled demo outcome.
6. Set `STOCKIFY_WEB_URL` and `CORS_ORIGINS` to the final exact origins, then redeploy the API if those values changed.
7. Directly refresh a nested admin route and storefront workspace/product/payment route. Check mobile layouts and a product with no image.
8. Inspect Render logs and browser network responses for failures; confirm no secrets, tracking tokens, or customer request bodies are logged.

## Current limits to review

- The readiness endpoint verifies database reachability, but it could not be exercised successfully from this environment because DNS resolution failed. Local automated tests use mocks and do not prove the production connection.
- The rate limiter is in-memory and per process. It is not a shared limit if Render is scaled to multiple instances.
- There is no real payment provider, webhooks, or real paid order transition. Demo results must remain distinct from genuine `PAID` transactions.
- No hosted image, mobile browser, deployed auth, or cross-origin integration test was run because the projects are not deployed and no production credentials were accessed.
