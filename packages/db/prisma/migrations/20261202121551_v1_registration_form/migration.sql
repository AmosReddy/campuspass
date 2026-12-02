-- v1 Phase 4: the registration form asks for the student's college; the worker records when the
-- QR email was sent so a sweeper can re-send missing ones. Additive only — safe on a live database.
-- (Prisma's generated "DROP INDEX events_search_vector_idx" / "search_vector DROP DEFAULT" removed by
--  hand; src/migrations.test.ts fails if they ever slip in.)

-- AlterTable
ALTER TABLE "registrations" ADD COLUMN     "college_name" TEXT;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "emailed_at" TIMESTAMPTZ(3);
