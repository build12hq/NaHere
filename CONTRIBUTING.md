# Contributing to NaHere

1. Create a branch from the reviewed baseline. Keep backend, frontend wiring and migration changes reviewable together.
2. Run the verification commands in [README.md](README.md) against a disposable database.
3. With repository-owner approval, open a pull request against main. Seek sign-off from owners of affected contracts and migrations. Merge through reviewed CI.
4. When adding a route, update the shared request schemas, add its synthetic fixture to `docs/endpoint-examples.json`, regenerate OpenAPI and Postman with `pnpm --filter ./apps/api docs:export`, and update the frontend handbook and feature ledger.
5. Add migrations in sequence. Never edit applied history or reset a shared database. Review both fresh install and upgrade on an isolated clone.

| Owner | Responsibility |
| --- | --- |
| Kingdom | API architecture, identity, access control, spatial migrations, RouteTrace, providers and release approval |
| Philip | Address data, entrances, landmarks, postal metadata, profiles, shares, reports and private media |
| John | Product frontend and integration contracts. The reference routes and API console can be replaced incrementally |
| Julia | Acceptance scenarios, QA coordination, pilot feedback and release evidence |

Use synthetic addresses, coordinates and accounts for fixtures. Keep tokens, real personal data, environment files and database dumps out of commits and attachments.
