# NaHere change manifest

Input source SHA-256 `7ac8fa692179c8af485cbbac6104c2327eefcf8682aba3363c9d029a55002dcc`.

The original ZIP had no Git metadata. The baseline was the validated and separately extracted original archive, staged locally for diffing. The patch applies to that source tree. See `ARCHIVE_MANIFEST.csv` for file-level hashes in the delivered ZIP.

| Area | Main changes |
| --- | --- |
| API platform | Added application configuration, redacted HTTP logs, request IDs, validation, throttling, CORS, request limits and error mapping. Preserved greeting and health conventions. Production hides Swagger. |
| Identity and access | Added account and role management, Argon2id, per-session JWT family checks, refresh rotation and reuse handling, cookie/CSRF controls, profile lookup and central address access. |
| Addressing | Added owner CRUD, optimistic versions, idempotent create, distinct pins, entrance and landmark management, postal metadata and archive. |
| Sharing and moderation | Added private token grants, QR payload, recipient grants and inbox, public code, expiry/revoke, correction reports, role-gated moderation and audit records. |
| Navigation | Added PostGIS, geocoding, Places, travel modes and provider fallback, recorded route drafts, publication and owner-reviewed final segments. |
| Media | Added scoped presigned staging uploads, server-side byte/type validation and WebP sanitation, short-lived authorized reads, removal and operator cleanup. |
| Database | Added a scaffold baseline migration, PostGIS extension migration, product tables and spatial/concurrency constraints. Existing scaffold rows require explicit baselining before migration and approved onboarding before sign-in. UUIDs and timestamps are retained. |
| Web | Kept the original landing page and local fonts, added a dashboard entry, reference wizard, account/guest/rider/operator routes, QR UI, foreground recorder, relative route drawing and API console. |
| Tooling | Added API and browser suites, disposable PostGIS CI, runnable synthetic seed and operator tools. Replaced the broken Babel lint resolution with a TypeScript-aware config using TS 6 inside the lint workspace; the app TypeScript versions remain intact. |
| Removed source artifact | Deleted the archived generated `apps/api/tsconfig.build.tsbuildinfo` and ignored subsequent build outputs. Removed automatic Observe wiring from the app in favor of structured request logging without URLs or payloads. |
| Handoff | Added endpoint-by-endpoint handbook, contract artifacts, feature matrix, owner checklist, deployment runbook and verification report. |

The detailed file change list follows.
    M	.github/workflows/ci.yml
    M	.gitignore
    A	CHANGE_MANIFEST.md
    A	CONTRIBUTING.md
    A	FEATURE_MATRIX.csv
    A	OWNER_TODO.md
    M	README.md
    A	apps/api/.env.example
    M	apps/api/package.json
    A	apps/api/prisma/migrations/202612060000_legacy_baseline/migration.sql
    A	apps/api/prisma/migrations/202612060001_extensions/migration.sql
    A	apps/api/prisma/migrations/202612060002_identity_and_addresses/migration.sql
    A	apps/api/prisma/migrations/202612060003_spatial_invariants/migration.sql
    A	apps/api/prisma/migrations/migration_lock.toml
    M	apps/api/prisma/schema.prisma
    M	apps/api/prisma7.config.ts
    A	apps/api/scripts/export-contract.mjs
    A	apps/api/scripts/operator.mjs
    M	apps/api/src/app.module.ts
    A	apps/api/src/application.ts
    M	apps/api/src/health/health.controller.ts
    M	apps/api/src/main.ts
    M	apps/api/src/prisma/prisma.service.ts
    A	apps/api/src/product/addresses.ts
    A	apps/api/src/product/auth.ts
    A	apps/api/src/product/config.ts
    A	apps/api/src/product/http.ts
    A	apps/api/src/product/media.ts
    A	apps/api/src/product/postcodes.ts
    A	apps/api/src/product/product.module.ts
    A	apps/api/src/product/product.spec.ts
    A	apps/api/src/product/provider-http.ts
    A	apps/api/src/product/providers.ts
    A	apps/api/src/product/reports.ts
    A	apps/api/src/product/shares.ts
    A	apps/api/src/product/spatial.ts
    A	apps/api/src/product/traces.ts
    M	apps/api/test/app.e2e-spec.ts
    D	apps/api/tsconfig.build.tsbuildinfo
    M	apps/web/.env.example
    A	apps/web/app/[...reference]/page.tsx
    M	apps/web/app/layout.tsx
    M	apps/web/app/page.tsx
    A	apps/web/components/integration-console.tsx
    A	apps/web/components/reference-app.tsx
    A	apps/web/components/reference.module.css
    A	apps/web/e2e/arrival.spec.ts
    M	apps/web/lib/api.ts
    M	apps/web/next.config.js
    M	apps/web/package.json
    A	apps/web/playwright.config.ts
    A	docs/DEPLOYMENT_RUNBOOK.md
    A	docs/FRONTEND_INTEGRATION.md
    A	docs/NaHere.postman_collection.json
    A	docs/endpoint-examples.json
    A	docs/openapi.json
    M	packages/contracts/package.json
    M	packages/contracts/src/index.ts
    A	packages/contracts/src/schemas.ts
    M	packages/eslint-config/base.js
    M	packages/eslint-config/next.js
    M	packages/eslint-config/package.json
    M	pnpm-lock.yaml
    M	turbo.json
    A	VERIFICATION_REPORT.md

## Product UI refresh

The follow-up patch uses GitHub `main` at `b3a2b37` as its baseline. It updates the integrated `apps/web` workspace and preserves the API endpoint surface, existing migrations, prototype and deployment architecture.

- Branded and reorganised the account, dashboard, address, rider, moderation and guest screens.
- Added an anonymous public-code finder, the guest interactive map, provider/trace lines, Google Maps handoff and separate routing outcomes.
- Extended address setup and editing with map pin controls, optional street search and postcode confirmation. Added in-app gate and landmark editing, owner report triage, landmark photo selection and WhatsApp sharing.
- Added credential-free Google Routes diagnostics and browser regressions. Removed a tracked generated TypeScript build cache.
- Added a Windows patch workflow and a physical-device test checklist in [Product UI acceptance](docs/PRODUCT_UI_ACCEPTANCE.md).
