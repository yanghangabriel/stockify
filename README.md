# Stockify

Stockify is a portfolio demonstration for multi-workspace inventory operations and public storefronts. It is not a live commerce service. Checkout records orders, and the Stage 8 payment screen simulates outcomes only: **no payment provider is connected and no real payment is processed**.

## Features

- Supabase Auth-backed admin dashboard and workspace membership isolation.
- Products, categories, warehouses, inventory movements, suppliers, purchase orders, audit logs, and notifications.
- Separate public catalog for each enabled workspace, with published products, live availability, categories, search, and private product images served through signed URLs.
- Workspace-scoped cart and server-priced checkout with order snapshots and temporary stock reservations.
- Order tracking protected by an unguessable token.
- Clearly labelled demo-only FPX, card, e-wallet, and cash-on-delivery scenarios. No card or banking credentials are requested.

## Architecture

```mermaid
flowchart LR
  Visitor[Storefront visitor] --> SF[Vercel: apps/storefront]
  Admin[Workspace administrator] --> WEB[Vercel: apps/web]
  SF --> API[Render: Express API]
  WEB --> API
  WEB --> AUTH[Supabase Auth]
  API --> AUTH
  API --> DB[(Supabase PostgreSQL)]
  API --> STORAGE[Supabase Storage: private product-images bucket]
  API -. temporary signed image URLs .-> SF
```

The API validates Supabase access tokens and workspace membership for admin routes. Public storefront endpoints return only published store data and require the workspace slug. Admin and customer order details use workspace checks or the order's tracking token. Supabase service-role credentials are read by the API only.

## Monorepo

| Path | Role |
| --- | --- |
| `apps/web` | React and Vite admin dashboard |
| `apps/storefront` | React and Vite customer storefront |
| `apps/api` | Express API and Prisma 8 RC custom ORM contract/migrations |
| `packages/shared` | Shared workspace package location |

## Local setup

Use Node.js 24 (the version tested for this project) and npm. From the repository root:

```sh
npm ci
```

Create local files from the templates, then fill in your own development values:

- `apps/api/.env` from `apps/api/.env.example`
- `apps/web/.env` from `apps/web/.env.example`
- `apps/storefront/.env` from `apps/storefront/.env.example`

Do not commit these files. Keep the Supabase service-role key only in `apps/api/.env`. For local development, set API `CORS_ORIGINS` to both `http://localhost:5173` and `http://localhost:5174`; Vite uses the next available port when both frontends run at once. Leave each frontend's `VITE_API_BASE_URL` empty to use its local `/api` Vite proxy.

Set up the API environment:

- `DATABASE_URL`: API runtime database URL. A Supabase pooler URL is generally suitable for a hosted API.
- `DIRECT_URL`: direct database connection used by the Prisma 8 custom ORM CLI. It is not needed by API runtime and should not be used to auto-run migrations on Render.
- `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`: backend Supabase project and public key used for auth checks.
- `SUPABASE_SERVICE_ROLE_KEY`: backend-only Storage access. Never prefix this with `VITE_`.
- `SUPABASE_JWT_SECRET`: only for a legacy HS256 Supabase signing setup; leave unset for asymmetric JWKS verification.
- `STOCKIFY_INITIAL_OWNER_EMAIL`: verified email allowed to use the existing first-owner setup flow.
- `STOCKIFY_WEB_URL`: local admin URL used in workspace invitation links.
- `CORS_ORIGINS`: exact local origins, comma-separated; no wildcard.
- `TRUST_PROXY=false` locally. Set true only behind Render's trusted proxy.

Frontend variables:

- Admin: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (or `VITE_SUPABASE_PUBLISHABLE_KEY`), `VITE_API_BASE_URL`, and `VITE_STOREFRONT_BASE_URL`.
- Storefront: `VITE_API_BASE_URL`.
- Vite variables are included in browser assets. Use only public Supabase keys and public API origins there.

Start each app in its own terminal:

```sh
npm run dev --workspace=api
npm run dev --workspace=web
npm run dev --workspace=storefront
```

Run workspace checks from the repository root:

```sh
npm test
npm run build
npm run lint --workspace=web
```

## Database setup and migration safety

The API uses Prisma 8 RC packages and a custom ORM configuration in `apps/api/prisma.config.ts`. `DATABASE_URL` is runtime configuration; the custom CLI reads `DIRECT_URL`. Review the project's generated migration operations and DDL before any migration release. Do not use database reset commands or automatic migration-on-startup behavior.

The repository currently includes prepared Stage 2A, Stage 2B, Stage 7, and Stage 8 migration packages. A read-only `SELECT 1` connectivity check from this execution environment failed with DNS `ENOTFOUND`; the Supabase Auth verification request also could not reach its endpoint. No credentials or connection strings were printed. Before launch, rerun connectivity and use the project's custom migration workflow to compare the live schema and migration ledger, then apply approved pending migrations in dependency order through a controlled operator session. No deployment or database migration is included in this work.

## Deployment

Deployment settings and manual steps are in [DEPLOYMENT.md](DEPLOYMENT.md). Two Vercel projects use `apps/web` and `apps/storefront`; the API uses the root Render blueprint in `render.yaml`. Supabase stays the auth, database, and Storage service.

Before public launch, set the Supabase Auth site URL and redirect allow-list to the deployed admin URL and intended local development URLs. Set the API's CORS list to the exact admin and storefront origins. Configure `product-images` as a private bucket with the limits and MIME types documented in `DEPLOYMENT.md`.

## Demo payment

The payment choices and success/failure/cancellation results are deterministic simulations. The API stores `DEMO_SUCCESS`, `DEMO_FAILED`, or `DEMO_CANCELLED`, never treats a demo success as `PAID`, and keeps the order pending for fulfillment. The UI states that no real money was transferred. No gateway, card form, redirect, bank callback, or webhook exists.

## Demo walkthrough

Use the manual [demo data guide](DEMO_DATA.md) to prepare a fictional `NovaTech Supplies` workspace. The guide does not run database writes. Create the records from the admin UI in a disposable development workspace, publish only the listed catalog products, then visit the workspace's storefront slug. The demo loader can attach the included laptop stand and keyboard photos when those products have no existing ProductImage records. Use the synthetic `.test` checkout identity in that guide. For the payment screen, choose any method and simulate success, failure, or cancellation; do not enter payment details.

## Portfolio screenshot checklist

Capture fresh screenshots from a configured non-production demo after reviewing the visible customer data. No screenshots are included in this repository yet.

1. Admin dashboard overview.
2. Product management.
3. Inventory management.
4. Product image gallery.
5. Storefront homepage.
6. Product details.
7. Shopping cart.
8. Checkout with the **DEMO MODE** indicator.
9. Order confirmation or demo payment result.
10. Admin order management.

## Screenshots

Screenshots will be added after the demo environment is configured and captured. Do not treat the checklist above as evidence that screenshots or live flows have been verified.

## Known limitations

- The storefront and admin need their respective Vercel project URLs and environment variables configured before production API requests work. `VITE_API_BASE_URL` must point to the Render API when there is no same-origin proxy.
- The API's in-memory rate limiter is per process. It is not a shared cross-instance limit if the service is later scaled horizontally.
- Checkout reservations expire after 30 minutes. The current demo payment result does not consume stock or authorize fulfillment.
- Database migrations and production Supabase Auth/Storage settings require manual review and configuration. They are not changed by deployment.
- Admin dashboard access requires a real, separately managed Supabase Auth account. No demo credentials are created or published here.
- Automated UI and deployed-image checks require a non-production hosted test environment; the local build and API tests do not prove live Supabase connectivity.
