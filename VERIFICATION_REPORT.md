# NaHere verification report

**Release gate: NOT READY for staging or production sign-off.** The release candidate contains the implemented web reference flows and 51 API operations. Live provider, deployment and field acceptance are still open. See the feature matrix for partial features and coverage gaps.

## Input and baseline

- The supplied source archive SHA-256 is `7ac8fa692179c8af485cbbac6104c2327eefcf8682aba3363c9d029a55002dcc`. Paths and symlinks were checked before the original archive was extracted into a separate working baseline. The supplied source had no Git history.
- The input used Turborepo 2.11.13, Next.js 16.3.8, React 19.2.8, NestJS 12, Prisma 7.10.1, Node 24, pnpm 11.25.0, Prisma Pg adapter and a one-model Prisma schema. It had no migrations or product endpoints. Its runtime routes were the API greeting and database health. The original web UI was a landing page and health status component. CI installed, generated Prisma, typechecked, ran a sample unit test and built.
- Baseline commands `CI=1 pnpm install --offline --frozen-lockfile`, `pnpm --filter ./apps/api db:generate`, `pnpm check-types`, `pnpm --filter ./apps/api test` and the original configured lint step reached the build. The baseline build exited 1 due to an unavailable remote Google Geist font. The implementation uses the font assets already in the archive.

## Clean-room command evidence

Execution on 6 December 2026 in Linux, Node 24.22.3, pnpm 11.25.0, local disposable PostgreSQL 17.12/PostGIS 3.5.2, and Chromium 158.0.8127.0. Verification used an extracted ZIP in an empty source directory with a warm pnpm artifact store and an empty UTF-8 database cluster. Node 24.23.0 and PostgreSQL 16 remain the CI/target setup. No cloud accounts or live credentials were used.

| Command or procedure | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Exit 0. Workspace was installed with the existing approved build script policy and updated lockfile. |
| `pnpm --filter ./apps/api db:generate` | Exit 0. Prisma Client 7.10.1 generated. |
| `pnpm check-types` | Exit 0. Three workspace tasks passed. |
| `pnpm lint` | Exit 0. Three workspace tasks passed. |
| `pnpm --filter ./apps/api test` | Exit 0. Six Vitest tests passed across two files. |
| `pnpm build` | Exit 0. Built Nest API and Next.js web with bundled fonts. |
| `pnpm --filter ./apps/api docs:export` | Exit 0. Generated and matched 51 operations against Nest routing metadata. |
| `pnpm --filter ./apps/api db:deploy` twice | Exit 0 both times. Applied four migrations on the empty database, then reported no pending migrations. |
| `NAHERE_ALLOW_SYNTHETIC_SEED=1 pnpm --filter ./apps/api db:seed` | Exit 0. Synthetic fixture seeded. |
| `pnpm --filter ./apps/api test:e2e` | Exit 0. Nine HTTP integration tests passed against the migrated disposable PostGIS instance. |
| `pnpm --filter ./apps/api exec prisma7 migrate resolve --applied 202612060000_legacy_baseline` then deploy on an isolated compatible scaffold DB | Exit 0. Baseline recorded, remaining three migrations applied, and the seeded historical UUID and normalized email were preserved. |
| `pnpm --filter ./apps/web test:e2e` against the built apps and local DB | Exit 0. Four Playwright test executions passed, two scenarios each on desktop and emulated mobile Chromium. |

The complete reproducible command transcript and the synthetic desktop and mobile guest screenshots are included in the evidence archive.

The HTTP test suite exercises registration/login, role restrictions, CSRF, session rotation and logout, PostGIS distances and constraints, distinct building and gate, ownership and revoked grants, RouteTrace checks, provider-disabled routing, moderation audit and database-down readiness. Browser specs cover registration and sign-in, GPS denial/manual fallback, address wizard, share and QR, anonymous routing, revoke, and foreground recording, trimming and publication with synthetic location points.

## Failures investigated during implementation

| Observation | Correction |
| --- | --- |
| `Failed to fetch Geist from Google Fonts` in the original build | Switched to existing bundled Geist assets. |
| ESLint loaded a Babel 7 preset with Babel 8 and later surfaced TypeScript 7 parser incompatibility | Replaced the lint resolver/parser configuration and kept TypeScript 6 localized to the shared lint workspace. |
| Integration test hit the expected registration rate limit during setup | Reused independent signed-in test sessions and reauthenticated the owner after the logout-all case. The application limit stayed active. |
| Refresh reuse fixture wrote a local timezone timestamp | Changed test fixture to write UTC and made runtime Postgres sessions UTC. |
| First browser run matched both “Sign out” buttons | Used an exact locator for the intended control. |
| Standard Playwright Chromium fetch failed in the environment | Used an installed compatible Chromium executable via `NAHERE_CHROMIUM_PATH`. |
| Legacy upgrade reported Prisma `P3005` on a nonempty schema without migration history | Added a separate baseline migration and documented explicit migrate resolve on a compatible legacy database. |

## Security and remaining verification

- Tested address ownership, unrelated account denial, nested entrance isolation, expired/revoked guest access, primary gate constraints, admin denial, generic auth rejection, CSRF, configured CORS, DB readiness failure and no-store responses. SQL geospatial queries use parameters. Request logs omit credentials, URL and payload.
- Remaining local acceptance includes a broader all-endpoint authorization matrix, deterministic code-collision injection, report rate and proxy load coverage, and end-to-end object ownership, access expiry and cleanup with configured storage. Image validation has local tests and disabled storage has an HTTP fallback test. Live R2, geocoding, Places, Google Routes Nigerian modes and NIPOST dataset behavior have no live evidence.
- Physical device accessibility, Safari/Firefox acceptance, weak-network behavior, GPS quality and consenting rider arrival measurements are still open. Playwright emulation is synthetic.
- The web frontend uses the existing homepage and reference flows. Dedicated nested management forms, richer rider UX and production map interaction still need product design integration. The initial moderator form acts by address UUID and lacks an operator queue UI.
- Production rate limiting and edge log policy require infrastructure configuration and review. User and address erasure workflows and account recovery need owner policy. Hosted CI, a real Neon branch, deployment and external staging smoke, and security/field release sign-off remain outstanding.
- P2 is tracked separately. Native, offline, background, recorded Nigerian voice, formal verification, partner delivery, fleet, notification and analytics products remain outside this web release.

## Product UI refresh verification · 8 December 2026

The evidence above records the original release candidate. The product UI refresh was checked from GitHub `main` at `b3a2b37` and a clean export of the revised tree, using Node 24.22.3, pnpm 11.25.0, PostgreSQL 17.12 and PostGIS 3.5.2. No application schema migrations were added.

| Check | Result |
| --- | --- |
| Frozen install, Prisma generation, Nest and Next builds, API/web lint and web type check | Passed in the clean source tree. |
| `pnpm --filter api db:deploy` | Applied four existing migrations to empty native PostgreSQL with PostGIS. The repeat reported no pending migrations. |
| `pnpm --filter api test` | Six unit tests passed, including the Google Routes response and retry contract. |
| `pnpm --filter api test:e2e` | Nine integrated API tests passed against native PostGIS. |
| `pnpm --filter web test:e2e` | Eight runs passed on Chromium, four scenarios each on desktop and emulated mobile. |

The browser suite exercises registration, GPS denial and manual entry, independent building and entrance pins, secondary gate and landmark creation, QR, signed-out guest access, report submission and owner resolution, revocation, sign-out/in and trace recording and publication. The map scenarios intercept browser JavaScript and routing responses to exercise the gate marker, route layer, walking request and fallback. The browser key used by CI is a synthetic fixture.

Initial environment attempts used PGlite, which applied the migrations but failed on some API reads and suite readiness. Switched to native PostgreSQL and PostGIS. The default Playwright browser download was blocked, so the suite used a compatible Chromium binary. An added gate editor test initially matched controls in closed details panels and was corrected to use accessible role locators.

**Pilot gate pending.** Verify live Google Maps and routes on a physical phone using enabled Vercel environments, and run the checklist in [Product UI acceptance](docs/PRODUCT_UI_ACCEPTANCE.md). Live Places, NIPOST, R2 and rider field acceptance are configuration-dependent checks. The operator screen supports moderation by address ID. A moderation queue, native/offline navigation, recorded Nigerian voices, fleet operations and other P2 capabilities remain outside this UI refresh.
