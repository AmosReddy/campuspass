import { Module } from "@nestjs/common";
import { CollegeEventsController, EventsController } from "./events.controller.js";
import { EventsRepository } from "./events.repository.js";
import { EventsService } from "./events.service.js";

@Module({
  controllers: [EventsController, CollegeEventsController],
  providers: [EventsService, EventsRepository],
  exports: [EventsService],
})
export class EventsModule {}
