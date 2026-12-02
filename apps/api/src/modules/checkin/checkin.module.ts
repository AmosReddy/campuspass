import { Body, Controller, HttpCode, Module, Post } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { checkinSchema, type CheckinResult } from "@campuspass/shared";
import type { z } from "zod";
import type { AuthUser } from "../../common/auth/auth-user.js";
import { CurrentUser, Roles } from "../../common/auth/decorators.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { EventsModule } from "../events/events.module.js";
import { RegistrationsModule } from "../registrations/registrations.module.js";
import { TicketsModule } from "../tickets/tickets.module.js";
import { CheckinService } from "./checkin.service.js";

@Roles("COLLEGE_ADMIN")
@Controller("college/checkin")
export class CheckinController {
  constructor(private readonly checkin: CheckinService) {}

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @HttpCode(200)
  @Post()
  scan(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(checkinSchema)) body: z.output<typeof checkinSchema>,
  ): Promise<CheckinResult> {
    return this.checkin.checkIn(user, body.token);
  }
}

@Module({
  imports: [TicketsModule, RegistrationsModule, EventsModule],
  controllers: [CheckinController],
  providers: [CheckinService],
})
export class CheckinModule {}
