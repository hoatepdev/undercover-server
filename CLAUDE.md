# CLAUDE.md — Undercover Server

Guidance for Claude Code when working in `undercover-server`.

## Project Context

- Authoritative backend for the realtime Undercover party game.
- Stack: NestJS 10, TypeScript strict, Socket.IO, Prisma, PostgreSQL, JWT, Swagger, Jest, Supertest, Docker Compose, Redis prepared for future realtime infrastructure.
- Main source directory: `src/`.
- Prisma directory: `prisma/`.
- Use `@/*` imports for paths under `src/*`.

## Required Workflow

- Before starting any task, read root [`../STATE.md`](../STATE.md) and treat it as the project source of truth.
- Before finishing any task, update [`../STATE.md`](../STATE.md) with current status, changed files, decisions, known issues, and next tasks.
- Verify README assumptions against source code before making implementation decisions.

## Commands

Run from `undercover-server/`:

- `npm run start:dev` — start NestJS in watch mode.
- `npm run prisma:generate` — generate Prisma client.
- `npx prisma migrate dev` — apply local development migrations.
- `npm run seed` — seed Vietnamese word packs.
- `npm run typecheck` — TypeScript no emit.
- `npm run lint` — ESLint.
- `npm run test` — Jest tests with Prisma generate.
- `npm run test:e2e` — Supertest E2E tests.
- `npm run build` — Prisma generate + Nest build.
- `docker compose up -d postgres redis` — start local infrastructure.

## Implementation Guidelines

- Keep the server authoritative for room state, game state, role assignment, voting, Mr. White guesses, and win conditions.
- Keep Socket.IO gateways thin: authenticate/validate events, call services/domain logic, then broadcast snapshots.
- Place game rules and state transitions in domain/services rather than controllers or gateways.
- Never log tokens, secret words, or private roles in production paths.
- Preserve per-socket/private behavior: private roles and viewer-specific snapshots must only be sent to the correct socket/session.
- Treat Redis as future infrastructure unless implementing and documenting a concrete adapter/presence/pub-sub/rate-limit change.
- Update Prisma schema, migrations, seed data, DTOs, and tests together when data contracts change.

## Verification Expectations

- For data/model changes, run `npm run prisma:generate` and the narrowest relevant tests.
- For API/realtime behavior changes, add or update Jest/Supertest coverage where practical.
- Record commands run and any failures in `../STATE.md` if they affect project status.
