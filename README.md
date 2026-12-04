# NaHere

**Intelligent digital addressing and last-mile location infrastructure.**

Build12 — Product 01

## Overview

NaHere is an intelligent addressing platform designed to improve location discovery, address accuracy, building entrance identification and last-mile navigation.

## Engineering Stack

| Layer | Technology |
|---|---|
| Monorepo | Turborepo |
| Package Manager | pnpm 11.25.0 |
| Runtime | Node.js 24.23.0 |
| Frontend | Next.js, React, TypeScript |
| Styling | Tailwind CSS, shadcn/ui |
| State Management | Zustand, TanStack Query |
| Backend | NestJS |
| ORM | Prisma 7.10.1 |
| Database | Neon PostgreSQL |
| Geospatial Engine | PostGIS |
| API Documentation | Swagger |
| Testing | Vitest |
| CI | GitHub Actions |

## Repository Structure

- `apps/web` — Frontend application
- `apps/api` — Backend application
- `packages/contracts` — Shared API contracts
- `packages/ui` — Shared UI components
- `packages/eslint-config` — Shared lint configuration
- `packages/typescript-config` — Shared TypeScript configuration

## Getting Started

Clone the repository:

`git clone https://github.com/build12hq/NaHere.git`

`cd NaHere`

Install dependencies:

`pnpm install --frozen-lockfile`

Copy the environment templates:

- `apps/api/.env.example` to `apps/api/.env`
- `apps/web/.env.example` to `apps/web/.env.local`

Request authorized development database credentials from the engineering lead. Never use production database credentials for local development.

## Running the Applications

Frontend:

`pnpm dev:web`

Backend:

`pnpm dev:api`

## Development Endpoints

- Frontend: http://localhost:3000
- Backend: http://localhost:4000/api/v1
- Swagger: http://localhost:4000/docs
- Health: http://localhost:4000/api/v1/health

## Engineering Checks

Before submitting a pull request, run:

`pnpm build`

`pnpm check-types`

`pnpm --filter "./apps/api" exec vitest run`

## Contribution Workflow

1. Pull the latest changes from main.
2. Create a feature branch.
3. Implement the assigned task.
4. Run all engineering checks.
5. Push your feature branch.
6. Open a pull request against main.
7. Request a review from the engineering lead.
8. Resolve review comments before merging.

Do not push directly to main without authorization.

## Database Policy

Database schema changes must be coordinated between backend engineers. Do not execute destructive migrations or reset shared databases.

Never commit environment credentials, API keys or generated Prisma Client files.

## Engineering Culture

Build with purpose. Communicate clearly. Maintain ownership. Deliver quality.

**Build12 — Speed with Excellence.**