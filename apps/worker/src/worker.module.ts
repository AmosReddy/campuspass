import { DynamicModule, Module } from "@nestjs/common";
import { WORKER_CONFIG, type WorkerConfig } from "./config.js";
import { Mailer } from "./email/mailer.js";
import { TicketEmailService } from "./email/ticket-email.service.js";
import { WelcomeEmailService } from "./email/welcome-email.service.js";
import { InfraModule } from "./infra.js";
import { OutboxRelayService } from "./jobs/outbox-relay.service.js";
import { QueuesModule } from "./jobs/queues.js";
import { RunnersService } from "./jobs/runners.service.js";
import { TicketEmailResender } from "./jobs/ticket-email-resender.service.js";

@Module({})
class ConfigModule {
  static forRoot(config: WorkerConfig): DynamicModule {
    return { module: ConfigModule, global: true, providers: [{ provide: WORKER_CONFIG, useValue: config }], exports: [WORKER_CONFIG] };
  }
}

@Module({})
export class WorkerModule {
  /** @param startRunners false in tests: we call the services directly instead of starting loops. */
  static forRoot(config: WorkerConfig, startRunners = true): DynamicModule {
    return {
      module: WorkerModule,
      imports: [ConfigModule.forRoot(config), InfraModule, QueuesModule],
      providers: [
        Mailer,
        TicketEmailService,
        WelcomeEmailService,
        OutboxRelayService,
        TicketEmailResender,
        ...(startRunners ? [RunnersService] : []),
      ],
      exports: [TicketEmailService, WelcomeEmailService, OutboxRelayService, TicketEmailResender],
    };
  }
}
