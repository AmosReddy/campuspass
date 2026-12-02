import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  createEventSchema,
  IDEMPOTENCY_HEADER,
  listEventsQuerySchema,
  POSTER_MAX_BYTES,
  updateEventSchema,
  type AdminEventView,
  type CreateEventData,
  type EventDetail,
  type EventSummary,
  type ListEventsQuery,
  type Page,
  type UpdateEventData,
} from "@campuspass/shared";
import type { AuthUser } from "../../common/auth/auth-user.js";
import { CurrentUser, Public, Roles } from "../../common/auth/decorators.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { parseIdempotencyKey } from "../../infra/idempotency.service.js";
import { EventsService } from "./events.service.js";

const uuid = new ParseUUIDPipe();

/** Public discovery: anyone can browse; a logged-in viewer also sees their own college's college-only events. */
@Controller("events")
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Public()
  @Get()
  list(
    @Query(new ZodValidationPipe(listEventsQuerySchema)) query: ListEventsQuery,
    @CurrentUser() viewer?: AuthUser,
  ): Promise<Page<EventSummary>> {
    return this.events.list(query, viewer);
  }

  @Public()
  @Get(":id")
  get(@Param("id", uuid) id: string, @CurrentUser() viewer?: AuthUser): Promise<EventDetail> {
    return this.events.getPublic(id, viewer);
  }
}

/** Event management for the college admin. Every method also checks the event belongs to THEIR college. */
@Roles("COLLEGE_ADMIN")
@Controller("college/events")
export class CollegeEventsController {
  constructor(private readonly events: EventsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<AdminEventView[]> {
    return this.events.listOwn(user);
  }

  @Get(":id")
  get(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string): Promise<AdminEventView> {
    return this.events.getOwn(user, id);
  }

  /** Send an Idempotency-Key header so a double-click on "Post" creates only one event. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createEventSchema)) body: CreateEventData,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<AdminEventView> {
    return this.events.create(user, body, parseIdempotencyKey(key));
  }

  @Patch(":id")
  update(
    @CurrentUser() user: AuthUser,
    @Param("id", uuid) id: string,
    @Body(new ZodValidationPipe(updateEventSchema)) body: UpdateEventData,
  ): Promise<AdminEventView> {
    return this.events.update(user, id, body);
  }

  @HttpCode(200)
  @Post(":id/publish")
  publish(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string): Promise<AdminEventView> {
    return this.events.publish(user, id);
  }

  @HttpCode(200)
  @Post(":id/cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("id", uuid) id: string): Promise<AdminEventView> {
    return this.events.cancel(user, id);
  }

  /** multipart/form-data with a "poster" file field. Kept in memory (max 2 MB), checked, then sent to S3. */
  @HttpCode(200)
  @Post(":id/poster")
  @UseInterceptors(FileInterceptor("poster", { limits: { fileSize: POSTER_MAX_BYTES, files: 1 } }))
  uploadPoster(
    @CurrentUser() user: AuthUser,
    @Param("id", uuid) id: string,
    @UploadedFile() file?: { buffer: Buffer; size: number },
  ): Promise<AdminEventView> {
    return this.events.uploadPoster(user, id, file);
  }
}
