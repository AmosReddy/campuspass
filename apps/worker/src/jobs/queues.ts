import { Global, Inject, Module, OnModuleDestroy } from "@nestjs/common";
import { Queue } from "bullmq";
import { Queues } from "@campuspass/shared";
import { redisConnection, WORKER_CONFIG, type WorkerConfig } from "../config.js";

export const EMAIL_QUEUE = Symbol("EMAIL_QUEUE");
export const HOLDS_QUEUE = Symbol("HOLDS_QUEUE");

class QueueCloser implements OnModuleDestroy {
  constructor(
    @Inject(EMAIL_QUEUE) private readonly email: Queue,
    @Inject(HOLDS_QUEUE) private readonly holds: Queue,
  ) {}
  async onModuleDestroy() {
    await Promise.all([this.email.close(), this.holds.close()]);
  }
}

@Global()
@Module({
  providers: [
    {
      provide: EMAIL_QUEUE,
      inject: [WORKER_CONFIG],
      useFactory: (c: WorkerConfig) => new Queue(Queues.EMAIL, { connection: redisConnection(c.REDIS_URL) }),
    },
    {
      provide: HOLDS_QUEUE,
      inject: [WORKER_CONFIG],
      useFactory: (c: WorkerConfig) => new Queue(Queues.HOLDS, { connection: redisConnection(c.REDIS_URL) }),
    },
    QueueCloser,
  ],
  exports: [EMAIL_QUEUE, HOLDS_QUEUE],
})
export class QueuesModule {}
