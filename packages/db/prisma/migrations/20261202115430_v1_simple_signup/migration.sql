-- v1: institute sign-up asks only for the college name; students may type an unregistered college.
-- Additive / relaxing changes only — safe on a live database.
-- (Prisma also generated "DROP INDEX events_search_vector_idx" and "ALTER search_vector DROP DEFAULT";
--  both were removed by hand: they are hand-written rules from the init migration, see README.md.)

-- AlterTable
ALTER TABLE "colleges" ALTER COLUMN "address" DROP NOT NULL,
ALTER COLUMN "city" DROP NOT NULL;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "unlisted_college_name" TEXT;
