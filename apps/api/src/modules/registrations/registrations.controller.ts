import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  confirmRegistrationSchema,
  IDEMPOTENCY_HEADER,
  type HoldView,
  type MyRegistrationView,
  type RegistrantView,
  type RegistrationStats,
  type TicketView,
} from "@campuspass/shared";
import type { z } from "zod";
import type { AuthUser } from "../../common/auth/auth-user.js";
import { CurrentUser, Roles } from "../../common/auth/decorators.js";
import { AppError } from "../../common/errors/app-error.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { RegistrationsService } from "./registrations.service.js";

const uuid = new ParseUUIDPipe();
const REGISTER_LIMIT = { default: { limit: 20, ttl: 60_000 } };

function idempotencyKey(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(raw)) throw AppError.validation("Invalid Idempotency-Key header");
  return raw;
}

@Controller()
export class RegistrationsController {
  constructor(private readonly registrations: RegistrationsService) {}

  /** Step 1 — click "Register": hold one seat for 10 minutes. */
  @Throttle(REGISTER_LIMIT)
  @Post("events/:eventId/holds")
  startHold(@CurrentUser() user: AuthUser, @Param("eventId", uuid) eventId: string): Promise<HoldView> {
    return this.registrations.startHold(user, eventId);
  }

  /** "Cancel" on the form — give the seat back right away. */
  @HttpCode(204)
  @Delete("holds/:registrationId")
  async release(@CurrentUser() user: AuthUser, @Param("registrationId", uuid) id: string): Promise<void> {
    await this.registrations.releaseHold(user, id);
  }

  /** Step 2 — submit the basic-details form. Send an Idempotency-Key header so retries are safe. */
  @Throttle(REGISTER_LIMIT)
  @HttpCode(200)
  @Post("holds/:registrationId/confirm")
  confirm(
    @CurrentUser() user: AuthUser,
    @Param("registrationId", uuid) id: string,
    @Body(new ZodValidationPipe(confirmRegistrationSchema)) body: z.output<typeof confirmRegistrationSchema>,
    @Headers(IDEMPOTENCY_HEADER) key?: string,
  ): Promise<MyRegistrationView> {
    return this.registrations.confirm(user, id, body, idempotencyKey(key));
  }

  @HttpCode(200)
  @Post("registrations/:registrationId/cancel")
  cancel(@CurrentUser() user: AuthUser, @Param("registrationId", uuid) id: string): Promise<MyRegistrationView> {
    return this.registrations.cancel(user, id);
  }

  @Get("events/:eventId/my-registration")
  async mine(
    @CurrentUser() user: AuthUser,
    @Param("eventId", uuid) eventId: string,
  ): Promise<{ registration: MyRegistrationView | null }> {
    return { registration: await this.registrations.myRegistration(user, eventId) };
  }

  @Get("me/tickets")
  async tickets(@CurrentUser() user: AuthUser): Promise<{ items: TicketView[] }> {
    return { items: await this.registrations.myTickets(user) };
  }

  @Roles("COLLEGE_ADMIN")
  @Get("college/events/:eventId/registrations")
  forAdmin(
    @CurrentUser() user: AuthUser,
    @Param("eventId", uuid) eventId: string,
  ): Promise<{ stats: RegistrationStats; items: RegistrantView[] }> {
    return this.registrations.forEventAdmin(user, eventId);
  }
}
