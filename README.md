# NaHere

NaHere lets residents record a building and its actual entrance, share directions with guests or rider accounts, and publish a foreground GPS trace for the final approach. Build12 Product 01.

| Workspace | Responsibility |
| --- | --- |
| `apps/api` | NestJS ESM API, Prisma and PostgreSQL/PostGIS, authentication, sharing and provider adapters |
| `apps/web` | Next.js/tailwind shell and reference screens, TanStack Query, RHF/Zod and transient Zustand recording |
| `packages/contracts` | Portable DTO types and shared Zod request schemas |
| `packages/ui` | Existing shared UI components |

## Local setup

Use Node 24 and pnpm 11.25.0. PostgreSQL 16 with PostGIS is the intended target. If you have Docker, the following runs a disposable database. An isolated Neon development branch works as well.

```sh
docker run --name nahere-dev -e POSTGRES_DB=nahere -e POSTGRES_USER=nahere \
  -e POSTGRES_PASSWORD=local-dev-only -p 127.0.0.1:5432:5432 -d postgis/postgis:16-3.5
pnpm install --frozen-lockfile
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

On PowerShell use `Copy-Item apps/api/.env.example apps/api/.env` and `Copy-Item apps/web/.env.example apps/web/.env.local`. Run the Docker command as one line or supply an isolated PostGIS connection without Docker. Put the generated value in `JWT_ACCESS_SECRET` locally. If using R2, Google or a licensed postal endpoint, see [OWNER_TODO.md](OWNER_TODO.md). The app supports manual address entry and directions with these providers disabled.

```sh
pnpm --filter ./apps/api db:generate
pnpm --filter ./apps/api db:deploy
pnpm build
```

For a populated database created from the scaffold, use the explicit baseline procedure in the deployment runbook before running migrate deploy.

Run optional synthetic seed against a disposable DB with `NAHERE_ALLOW_SYNTHETIC_SEED=1` and set `NAHERE_SEED_PASSWORD` locally if you need to sign into the fixture. Then run `pnpm --filter ./apps/api db:seed`. Leave any pre-existing shared database and credentials alone.

In separate shells run `pnpm dev:api` and `pnpm dev:web`. The web app is at [localhost:3000](http://localhost:3000), API readiness at [localhost:4000/api/v1/health](http://localhost:4000/api/v1/health) and development Swagger at [localhost:4000/docs](http://localhost:4000/docs). Use localhost consistently in browser URLs to keep cookie domains aligned.

## Verify

```sh
pnpm check-types
pnpm lint
pnpm --filter ./apps/api test
pnpm --filter ./apps/api docs:export
pnpm --filter ./apps/api test:e2e
pnpm --filter ./apps/web exec playwright install chromium
pnpm --filter ./apps/web test:e2e
```

The API E2E suite uses a built API, starts the process on port 4400, and requires the `DATABASE_URL` environment variable pointing to a disposable migrated database. The browser suite requires the development or built web and API on ports 3000 and 4000 with optional providers disabled. For a preinstalled compatible browser, set `NAHERE_CHROMIUM_PATH`. Web builds use bundled Geist fonts. On API readiness failure, check the runtime database URL, PostGIS installation and connectivity before checking the browser.

See [frontend integration](docs/FRONTEND_INTEGRATION.md), [contributing](CONTRIBUTING.md), [owner checklist](OWNER_TODO.md) and [deployment runbook](docs/DEPLOYMENT_RUNBOOK.md).
