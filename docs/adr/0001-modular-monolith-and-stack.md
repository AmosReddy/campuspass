# ADR-0001: Modular monolith, monorepo and toolchain versions

- **Status:** Accepted
- **Date:** 2026-11-30

## Context
CampusPass needs a web app, an HTTP API and background jobs (emails, hold expiry). It is built by one
developer for learning and a portfolio, but must be structured like a professional, scalable system
(see `CLAUDE.md` §4). Several tools moved on since the stack was chosen, so some versions needed a decision.

## Decision
1. **Modular monolith.** One NestJS API (`apps/api`) split into modules that own their tables
   (`auth`, `users`, `colleges`, `events`, `registrations`, `tickets`, `checkin`, `audit`, `outbox`, `health`).
   A separate NestJS **worker** process (`apps/worker`) runs background jobs from BullMQ queues.
2. **Cross-module transactions through public methods.** When one action must change several modules'
   data atomically (e.g. confirming a registration changes the seat counter, the registration, the ticket
   and the outbox), the owning module exposes a method that takes a transaction handle
   (`events.tryReserveSeat(tx, …)`, `tickets.issue(tx, …)`). No module writes another module's tables.
3. **pnpm workspaces + Turborepo**, with `packages/shared` (Zod schemas, enums, types), `packages/db`
   (Prisma schema, migrations, client factory, shared SQL operations) and `packages/config`.
4. **ESM everywhere.** NestJS 12 ships as ES modules, so every package is `"type": "module"`.
   Relative imports in Node packages end in `.js`.
5. **TypeScript 6.0, not 7.** TS 7 (the native rewrite) is latest, but NestJS relies on
   `emitDecoratorMetadata` and tooling that use the classic compiler API. 6.0 is fully supported.
6. **Prisma 7** with the `prisma-client` generator and the `pg` driver adapter.
7. **SeaweedFS instead of MinIO** for local S3-compatible storage. MinIO stopped publishing free
   Docker images in 2025. SeaweedFS is Apache-2.0 and speaks the same S3 API, so production
   (Cloudflare R2) only changes environment variables.
8. **pnpm's minimum-release-age policy stays on.** Packages published in the last ~24 h are rejected
   (most supply-chain attacks are caught within hours). When a brand-new version is rejected we pin the
   previous version instead of adding an exception.

## Alternatives considered
- **Microservices from day one** — independent deploys, but far more operational work (networking,
  distributed transactions) than a prototype needs. The module boundaries let us extract services later.
- **Single NestJS process running jobs in-process** — simpler, but slow email/PDF work would compete with
  HTTP requests and couldn't scale separately.
- **CommonJS** — older default for NestJS; mixing it with ESM-only packages causes confusing interop bugs.

## Consequences
- Clear ownership and testable boundaries; the API stays stateless and horizontally scalable.
- A few operations used by both api and worker (hold expiry, outbox claiming) live in
  `packages/db/src/operations.ts` as single atomic SQL statements.
- Hand-written SQL in migrations (CHECK constraints, full-text search column) must be preserved when
  generating future migrations — review generated SQL before applying (see `packages/db/README.md`).
