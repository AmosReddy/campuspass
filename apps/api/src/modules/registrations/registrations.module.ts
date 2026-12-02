import { Module } from "@nestjs/common";
import { EventsModule } from "../events/events.module.js";
import { TicketsModule } from "../tickets/tickets.module.js";
import { UsersModule } from "../users/users.module.js";
import { RegistrationsController } from "./registrations.controller.js";
import { RegistrationsService } from "./registrations.service.js";

@Module({
  imports: [EventsModule, TicketsModule, UsersModule],
  controllers: [RegistrationsController],
  providers: [RegistrationsService],
  exports: [RegistrationsService],
})
export class RegistrationsModule {}
