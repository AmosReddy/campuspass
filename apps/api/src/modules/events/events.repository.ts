import { Injectable } from "@nestjs/common";
import { Prisma } from "@campuspass/db";
import type { ListEventsQuery } from "@campuspass/shared";
import { PrismaService } from "../../infra/prisma.service.js";

export interface EventRow {
  id: string;
  college_id: string;
  title: string;
  category: string;
  tags: string[] | null;
  venue: string;
  starts_at: Date;
  ends_at: Date;
  registration_closes_at: Date;
  capacity: number;
  reserved: number;
  visibility: string;
  status: string;
  poster_key: string | null;
  college_name: string;
  college_city: string;
}

/**
 * Turns what the user typed into a Postgres tsquery: "hack nig" → "hack & nig:*".
 * Only the LAST word gets prefix matching (search-as-you-type), and only if it has 3+ letters,
 * so "ai" doesn't match "air". Everything except letters/digits is dropped (no injection possible,
 * and the value is passed as a bind parameter anyway).
 */
export function toTsQuery(q: string): string | null {
  const words = q.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8);
  if (!words?.length) return null;
  return words.map((w, i) => (i === words.length - 1 && w.length >= 3 ? `${w}:*` : w)).join(" & ");
}

/** Cursor = position of the last item seen ("keyset pagination") — fast and stable even as rows are added. */
export function encodeCursor(row: { starts_at: Date; id: string }): string {
  return Buffer.from(`${row.starts_at.toISOString()}|${row.id}`).toString("base64url");
}
export function decodeCursor(cursor: string): { startsAt: Date; id: string } | null {
  const [iso, id] = Buffer.from(cursor, "base64url").toString().split("|");
  const startsAt = new Date(iso ?? "");
  if (!id || Number.isNaN(startsAt.getTime()) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  return { startsAt, id };
}

@Injectable()
export class EventsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Public search. Visibility is enforced HERE, in SQL, so a college-only event can never leak:
   * published AND (open to all OR the viewer is a member of the host college).
   */
  async search(query: ListEventsQuery, memberCollegeId: string | null, now: Date): Promise<EventRow[]> {
    const conditions: Prisma.Sql[] = [
      Prisma.sql`e.status = 'PUBLISHED'`,
      memberCollegeId
        ? Prisma.sql`(e.visibility = 'OPEN' OR e.college_id = ${memberCollegeId}::uuid)`
        : Prisma.sql`e.visibility = 'OPEN'`,
      // default: everything that hasn't ended yet
      query.from ? Prisma.sql`e.starts_at >= ${new Date(query.from)}` : Prisma.sql`e.ends_at > ${now}`,
    ];
    if (query.to) conditions.push(Prisma.sql`e.starts_at <= ${new Date(query.to)}`);
    if (query.category) conditions.push(Prisma.sql`e.category = ${query.category}::"EventCategory"`);
    if (query.collegeId) conditions.push(Prisma.sql`e.college_id = ${query.collegeId}::uuid`);
    if (query.tag) conditions.push(Prisma.sql`${query.tag} = ANY(e.tags)`);
    if (query.q) {
      const tsq = toTsQuery(query.q);
      const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conditions.push(
        tsq
          ? Prisma.sql`(e.search_vector @@ to_tsquery('english', ${tsq}) OR c.name ILIKE ${like})`
          : Prisma.sql`c.name ILIKE ${like}`,
      );
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (c) conditions.push(Prisma.sql`(e.starts_at, e.id) > (${c.startsAt}, ${c.id}::uuid)`);
    }

    return this.prisma.db.$queryRaw<EventRow[]>`
      SELECT e.id, e.college_id, e.title, e.category::text, e.tags, e.venue, e.starts_at, e.ends_at,
             e.registration_closes_at, e.capacity, e.reserved, e.visibility::text, e.status::text,
             e.poster_key, c.name AS college_name, c.city AS college_city
      FROM events e
      JOIN colleges c ON c.id = e.college_id
      WHERE ${Prisma.join(conditions, " AND ")}
      ORDER BY e.starts_at, e.id
      LIMIT ${query.limit + 1}`;
  }
}
