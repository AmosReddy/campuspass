/**
 * Guard for the hand-written SQL in the first migration (see packages/db/README.md).
 *
 * Prisma doesn't understand the generated full-text column `events.search_vector` or its GIN index,
 * so every `prisma migrate dev` proposes dropping/altering them. If someone forgets to delete those
 * lines from a new migration, search silently breaks in production. This test catches it in CI.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const dir = path.resolve(import.meta.dirname, "../prisma/migrations");
const migrations = readdirSync(dir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const [initial, ...later] = migrations;

const FORBIDDEN = [
  /DROP\s+INDEX\s+"?events_search_vector_idx"?/i,
  /"search_vector"\s+DROP\s+DEFAULT/i,
  /DROP\s+COLUMN\s+"?search_vector"?/i,
  /DROP\s+CONSTRAINT\s+"?events_reserved_within_capacity"?/i,
  /DROP\s+FUNCTION\s+immutable_array_to_string/i,
];

/** SQL without comments (the warnings we write in comments mention these statements). */
function sqlOf(name: string): string {
  return readFileSync(path.join(dir, name, "migration.sql"), "utf8").replace(/--.*$/gm, "");
}

describe("migrations keep the hand-written database rules", () => {
  it("the first migration creates them", () => {
    const sql = sqlOf(initial!);
    expect(sql).toMatch(/CREATE INDEX "events_search_vector_idx"/);
    expect(sql).toMatch(/events_reserved_within_capacity/);
  });

  it.each(later)("%s doesn't drop or alter them", (name) => {
    const sql = sqlOf(name);
    for (const rule of FORBIDDEN) expect(sql, `matched ${rule}`).not.toMatch(rule);
  });
});
