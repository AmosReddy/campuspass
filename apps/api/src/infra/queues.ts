import { Global, Inject, Injectable, Logger, Module, OnModuleDestroy } from "@nestjs/common";
import { Queue } from "bullmq";
import { Jobs, Queues } from "@campuspass/shared";
import { APP_CONFIG, type AppConfig } from "../config/config.js";

function redisConnection(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    username: u.username || undefined,
    password: u.password || undefined,
    tls: u.protocol === "rediss:" ? {} : undefined,
  };
}

/**
 * Producer side of BullMQ: the API only ADDS jobs; the worker app runs them.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  readonly holds: Queue;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.holds = new Queue(Queues.HOLDS, { connection: redisConnection(config.REDIS_URL) });
  }

  /**
   * Ask the worker to expire this hold when its 10 minutes are up.
   * If Redis is down we only log: the worker's 1-minute sweeper expires it anyway (safety net),
   * so a queue outage can never block a registration or leak a seat permanently.
   */
  async scheduleHoldExpiry(registrationId: string, expiresAt: Date): Promise<void> {
    const delay = Math.max(0, expiresAt.getTime() - Date.now()) + 1_000;
    try {
      await this.holds.add(
        Jobs.EXPIRE_HOLD,
        { registrationId },
        {
          delay,
          // same id for the same hold window → re-scheduling the same hold doesn't create duplicates
          jobId: `expire-${registrationId}-${expiresAt.getTime()}`,
          attempts: 5,
          backoff: { type: "exponential", delay: 2_000 },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        },
      );
    } catch (err) {
      this.logger.warn({ err, registrationId }, "Could not schedule hold expiry; sweeper will handle it");
    }
  }

  async onModuleDestroy() {
    await this.holds.close();
  }
}

@Global()
@Module({ providers: [QueueService], exports: [QueueService] })
export class QueueModule {}

export { redisConnection };
