# @campuspass/db

Prisma schema, migrations, demo seed and the database client factory.

```bash
pnpm db:migrate     # create/apply migrations on the dev database (prisma migrate dev)
pnpm --filter @campuspass/db migrate:test   # apply migrations to the TEST database
pnpm db:seed        # wipe + load demo data (password for every demo account: Password123)
```

## ⚠️ Hand-written SQL in migrations

Prisma can't express some rules, so the first migration contains SQL written by hand:

- `CHECK (reserved >= 0 AND reserved <= capacity)` and other CHECK constraints on `events`/`registrations`
- the generated full-text column `events.search_vector` and its GIN index
- the `immutable_array_to_string()` helper function

When you generate a new migration (`prisma migrate dev --create-only`), **read the SQL before applying
it** and remove anything that would drop or alter these. Prisma ignores CHECK constraints, but it may try
to change `search_vector` if you edit that field in `schema.prisma`.

## Shared operations

`src/operations.ts` holds single-statement SQL used by both the API and the worker
(`expireDueHolds`, `claimOutboxBatch`). Each is atomic, so it's safe when many processes run it at once.
