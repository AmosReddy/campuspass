import { randomUUID } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import type { College, Event } from "@campuspass/db";
import {
  ErrorCode,
  eventTimeErrors,
  isRegistrationOpen,
  POSTER_MAX_BYTES,
  type AdminEventView,
  type CreateEventData,
  type EventDetail,
  type EventSummary,
  type ListEventsQuery,
  type Page,
  type UpdateEventData,
} from "@campuspass/shared";
import { PrismaService, type Tx } from "../../infra/prisma.service.js";
import { IdempotencyService } from "../../infra/idempotency.service.js";
import { StorageService } from "../../infra/storage.service.js";
import { adminCollegeId, type AuthUser } from "../../common/auth/auth-user.js";
import { AppError } from "../../common/errors/app-error.js";
import { AuditService } from "../audit/audit.service.js";
import { encodeCursor, EventsRepository, type EventRow } from "./events.repository.js";
import { detectImageType } from "./image-type.js";

type EventWithCollege = Event & { college: College };

/** Owns the `events` table — including the `reserved` seat counter. */
@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: EventsRepository,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
  ) {}

  // ───────────────────────────── visibility ─────────────────────────────

  /** THE rule for who may see an event. Used by every read path. */
  static canView(event: Pick<Event, "status" | "visibility" | "collegeId">, viewer?: AuthUser): boolean {
    if (viewer && adminCollegeId(viewer) === event.collegeId) return true; // host college sees all its events
    if (event.status !== "PUBLISHED") return false;
    return event.visibility === "OPEN" || viewer?.memberCollegeId === event.collegeId;
  }

  // ───────────────────────────── public reads ─────────────────────────────

  async list(query: ListEventsQuery, viewer?: AuthUser, now = new Date()): Promise<Page<EventSummary>> {
    const rows = await this.repo.search(query, viewer?.memberCollegeId ?? null, now);
    const hasMore = rows.length > query.limit;
    const page = rows.slice(0, query.limit);
    return {
      items: page.map((r) => this.rowToSummary(r)),
      nextCursor: hasMore && page.length ? encodeCursor(page[page.length - 1]!) : null,
    };
  }

  async getPublic(id: string, viewer?: AuthUser): Promise<EventDetail> {
    const event = await this.prisma.db.event.findUnique({ where: { id }, include: { college: true } });
    // 404 (not 403) for hidden events, so outsiders can't even learn that the event exists.
    if (!event || !EventsService.canView(event, viewer)) throw AppError.notFound("Event");
    return this.toDetail(event);
  }

  // ─────────────────── used by the registrations module (inside its transaction) ───────────────────

  /**
   * Loads an event a student wants to register for. Throws 404 if the viewer may not see it
   * (e.g. a college-only event of another college). The caller checks the registration window.
   */
  async getVisibleForRegistration(tx: Tx, eventId: string, viewer: AuthUser): Promise<Event> {
    const event = await tx.event.findUnique({ where: { id: eventId } });
    // Same visibility rule as reads, minus the "host admin sees drafts" preview exception.
    const visible =
      !!event &&
      event.status !== "DRAFT" &&
      (event.visibility === "OPEN" || viewer.memberCollegeId === event.collegeId);
    if (!visible) throw AppError.notFound("Event");
    return event;
  }

  findManyByIds(ids: string[]): Promise<EventWithCollege[]> {
    return this.prisma.db.event.findMany({ where: { id: { in: ids } }, include: { college: true } });
  }

  /** Loads an event owned by the admin's college (404 otherwise). For other modules' admin views. */
  getOwnEvent(user: AuthUser, id: string): Promise<EventWithCollege> {
    return this.loadOwn(user, id);
  }

  /**
   * Take one seat — THE anti-overselling statement. Postgres runs this UPDATE atomically per row:
   * when 500 requests race for the last seat, each waits for the row lock and re-checks
   * `reserved < capacity`, so exactly one gets `1 row updated`; the rest get 0 → "event full".
   */
  async tryReserveSeat(tx: Tx, eventId: string): Promise<boolean> {
    const updated = await tx.$executeRaw`
      UPDATE events SET reserved = reserved + 1, updated_at = now()
      WHERE id = ${eventId}::uuid AND status = 'PUBLISHED' AND reserved < capacity`;
    return updated === 1;
  }

  /** Give one seat back (release/cancel). */
  async releaseSeat(tx: Tx, eventId: string): Promise<void> {
    const updated = await tx.$executeRaw`
      UPDATE events SET reserved = reserved - 1, updated_at = now()
      WHERE id = ${eventId}::uuid AND reserved > 0`;
    if (updated !== 1) this.logger.error({ eventId }, "releaseSeat found no seat to release — counter drift?");
  }

  /** Light read for other modules (tickets, check-in). */
  findById(id: string, tx: Tx = this.prisma.db) {
    return tx.event.findUnique({ where: { id }, include: { college: true } });
  }

  // ───────────────────────────── college admin ─────────────────────────────

  async listOwn(user: AuthUser): Promise<AdminEventView[]> {
    const collegeId = this.requireAdminCollege(user);
    const events = await this.prisma.db.event.findMany({
      where: { collegeId },
      include: { college: true },
      orderBy: [{ startsAt: "desc" }],
    });
    return events.map((e) => this.toAdminView(e));
  }

  async getOwn(user: AuthUser, id: string): Promise<AdminEventView> {
    return this.toAdminView(await this.loadOwn(user, id));
  }

  /**
   * "Post" (publish: true) creates AND publishes in one step; "Save as draft" (publish: false) only creates.
   * With an Idempotency-Key, a double-click on Post creates exactly one event.
   */
  async create(
    user: AuthUser,
    data: CreateEventData,
    idempotencyKey?: string,
    now = new Date(),
  ): Promise<AdminEventView> {
    const collegeId = this.requireAdminCollege(user);
    if (Date.parse(data.startsAt) <= now.getTime()) {
      throw AppError.validation("Start time must be in the future", {
        fieldErrors: [{ path: "startsAt", message: "Start time must be in the future" }],
      });
    }
    const { publish, ...fields } = data;

    const createInTx = async (tx: Tx): Promise<{ id: string }> => {
      if (publish) {
        const college = await tx.college.findUniqueOrThrow({ where: { id: collegeId }, select: { status: true } });
        if (college.status !== "ACTIVE") throw AppError.forbidden("Your college must be verified before posting events");
      }
      const created = await tx.event.create({
        data: {
          ...fields,
          startsAt: new Date(fields.startsAt),
          endsAt: new Date(fields.endsAt),
          // default: registration stays open until the event starts
          registrationClosesAt: new Date(fields.registrationClosesAt ?? fields.startsAt),
          collegeId,
          createdById: user.id,
          status: publish ? "PUBLISHED" : "DRAFT",
          publishedAt: publish ? now : null,
        },
      });
      await this.audit.record(tx, {
        actorId: user.id,
        action: publish ? "event.post" : "event.create",
        entityType: "event",
        entityId: created.id,
      });
      return { id: created.id };
    };

    const { id } = await this.prisma.transaction((tx) =>
      idempotencyKey
        ? this.idempotency.run(tx, { userId: user.id, key: idempotencyKey, scope: "create-event", body: data }, () =>
            createInTx(tx),
          )
        : createInTx(tx),
    );
    if (publish) this.logger.log({ eventId: id }, "Event posted");
    return this.toAdminView(await this.prisma.db.event.findUniqueOrThrow({ where: { id }, include: { college: true } }));
  }

  async update(user: AuthUser, id: string, data: UpdateEventData): Promise<AdminEventView> {
    const event = await this.prisma.transaction(async (tx) => {
      const current = await this.loadOwn(user, id, tx);
      if (current.status === "CANCELLED") {
        throw AppError.conflict(ErrorCode.EVENT_NOT_EDITABLE, "Cancelled events can't be edited");
      }
      const startsAt = data.startsAt ?? current.startsAt.toISOString();
      // Moving the start earlier without a closing time: close registration when it starts.
      const registrationClosesAt =
        data.registrationClosesAt ??
        (Date.parse(startsAt) < current.registrationClosesAt.getTime() ? startsAt : current.registrationClosesAt.toISOString());
      const times = { startsAt, endsAt: data.endsAt ?? current.endsAt.toISOString(), registrationClosesAt };
      const timeErrors = eventTimeErrors(times);
      if (timeErrors.length) throw AppError.validation(timeErrors[0]!.message, { fieldErrors: timeErrors });

      // Capacity can't drop below seats already taken. Checked atomically in the UPDATE itself,
      // so a registration sneaking in between "check" and "write" can't break the rule.
      if (data.capacity !== undefined && data.capacity !== current.capacity) {
        const ok = await tx.$executeRaw`
          UPDATE events SET capacity = ${data.capacity}, updated_at = now()
          WHERE id = ${id}::uuid AND reserved <= ${data.capacity}`;
        if (ok !== 1) {
          const { reserved } = await tx.event.findUniqueOrThrow({ where: { id }, select: { reserved: true } });
          throw AppError.conflict(
            ErrorCode.CAPACITY_BELOW_RESERVED,
            `Capacity can't be lower than the ${reserved} seats already taken`,
            { reserved },
          );
        }
      }
      const { capacity: _capacity, ...rest } = data;
      const updated = await tx.event.update({
        where: { id },
        data: {
          ...rest,
          startsAt: data.startsAt ? new Date(data.startsAt) : undefined,
          endsAt: data.endsAt ? new Date(data.endsAt) : undefined,
          registrationClosesAt: new Date(registrationClosesAt),
        },
        include: { college: true },
      });
      await this.audit.record(tx, {
        actorId: user.id,
        action: "event.update",
        entityType: "event",
        entityId: id,
        data: { fields: Object.keys(data) },
      });
      return updated;
    });
    return this.toAdminView(event);
  }

  async publish(user: AuthUser, id: string, now = new Date()): Promise<AdminEventView> {
    const event = await this.prisma.transaction(async (tx) => {
      const current = await this.loadOwn(user, id, tx);
      if (current.college.status !== "ACTIVE") {
        throw AppError.forbidden("Your college must be verified before publishing events");
      }
      if (current.status !== "DRAFT") {
        throw AppError.conflict(ErrorCode.EVENT_NOT_EDITABLE, "Only draft events can be published");
      }
      if (current.registrationClosesAt <= now) {
        throw AppError.validation("Registration closing time has already passed — update the dates first");
      }
      const updated = await tx.event.update({
        where: { id },
        data: { status: "PUBLISHED", publishedAt: now },
        include: { college: true },
      });
      await this.audit.record(tx, { actorId: user.id, action: "event.publish", entityType: "event", entityId: id });
      return updated;
    });
    this.logger.log({ eventId: id }, "Event published");
    return this.toAdminView(event);
  }

  async cancel(user: AuthUser, id: string): Promise<AdminEventView> {
    const event = await this.prisma.transaction(async (tx) => {
      const current = await this.loadOwn(user, id, tx);
      if (current.status === "CANCELLED") return current;
      const updated = await tx.event.update({ where: { id }, data: { status: "CANCELLED" }, include: { college: true } });
      await this.audit.record(tx, { actorId: user.id, action: "event.cancel", entityType: "event", entityId: id });
      return updated;
    });
    return this.toAdminView(event);
  }

  async uploadPoster(user: AuthUser, id: string, file: { buffer: Buffer; size: number } | undefined) {
    const current = await this.loadOwn(user, id);
    if (!file) throw AppError.validation("Attach an image in the 'poster' field");
    if (file.size > POSTER_MAX_BYTES) throw AppError.validation("Poster must be at most 2 MB");
    // Trust the bytes, not the file name or the browser's claimed Content-Type.
    const type = detectImageType(file.buffer);
    if (!type) throw AppError.validation("Poster must be a JPG, PNG or WebP image");

    const key = `events/${id}/${randomUUID()}.${type.ext}`;
    try {
      await this.storage.put(key, file.buffer, type.mime);
    } catch (err) {
      this.logger.error({ err, eventId: id }, "Poster upload to storage failed");
      throw new AppError(503, ErrorCode.INTERNAL, "Couldn't store the poster right now — try again shortly");
    }
    const updated = await this.prisma.db.event.update({
      where: { id },
      data: { posterKey: key },
      include: { college: true },
    });
    if (current.posterKey) {
      this.storage.delete(current.posterKey).catch((err) => this.logger.warn({ err }, "Old poster cleanup failed"));
    }
    return this.toAdminView(updated);
  }

  // ───────────────────────────── helpers ─────────────────────────────

  private requireAdminCollege(user: AuthUser): string {
    const collegeId = adminCollegeId(user);
    if (!collegeId) throw AppError.forbidden("Only college admins can manage events");
    return collegeId;
  }

  /** Loads an event the user's college owns; 404 otherwise (don't reveal other colleges' drafts). */
  private async loadOwn(user: AuthUser, id: string, tx: Tx = this.prisma.db): Promise<EventWithCollege> {
    const collegeId = this.requireAdminCollege(user);
    const event = await tx.event.findUnique({ where: { id }, include: { college: true } });
    if (!event || event.collegeId !== collegeId) throw AppError.notFound("Event");
    return event;
  }

  private rowToSummary(r: EventRow): EventSummary {
    return {
      id: r.id,
      title: r.title,
      category: r.category as EventSummary["category"],
      tags: r.tags ?? [],
      venue: r.venue,
      startsAt: r.starts_at.toISOString(),
      endsAt: r.ends_at.toISOString(),
      registrationClosesAt: r.registration_closes_at.toISOString(),
      capacity: r.capacity,
      spotsLeft: Math.max(0, r.capacity - r.reserved),
      visibility: r.visibility as EventSummary["visibility"],
      status: r.status as EventSummary["status"],
      posterUrl: this.storage.publicUrl(r.poster_key),
      college: { id: r.college_id, name: r.college_name, city: r.college_city },
    };
  }

  toSummary(e: EventWithCollege): EventSummary {
    return {
      id: e.id,
      title: e.title,
      category: e.category,
      tags: e.tags,
      venue: e.venue,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      registrationClosesAt: e.registrationClosesAt.toISOString(),
      capacity: e.capacity,
      spotsLeft: Math.max(0, e.capacity - e.reserved),
      visibility: e.visibility,
      status: e.status,
      posterUrl: this.storage.publicUrl(e.posterKey),
      college: { id: e.college.id, name: e.college.name, city: e.college.city },
    };
  }

  private toDetail(e: EventWithCollege, now = new Date()): EventDetail {
    return { ...this.toSummary(e), description: e.description, registrationOpen: isRegistrationOpen(e, now) };
  }

  private toAdminView(e: EventWithCollege): AdminEventView {
    return {
      ...this.toDetail(e),
      reserved: e.reserved,
      publishedAt: e.publishedAt?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
    };
  }
}
