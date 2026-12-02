import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { Worker, type Job, type Queue } from "bullmq";
import type { Logger } from "pino";
import { expireDueHolds } from "@campuspass/db";
import { Jobs, Queues } from "@campuspass/shared";
import { redisConnection, WORKER_CONFIG, type WorkerConfig } from "../config.js";
import { Database, LOGGER } from "../infra.js";
import { TicketEmailService } from "../email/ticket-email.service.js";
import { WelcomeEmailService } from "../email/welcome-email.service.js";
import { OutboxRelayService } from "./outbox-relay.service.js";
import { EMAIL_QUEUE, HOLDS_QUEUE } from "./queues.js";
import { TicketEmailResender } from "./ticket-email-resender.service.js";

/**
 * Starts everything the worker does:
 *  • BullMQ consumers for the "email" and "holds" queues
 *  • a repeating "sweep expired holds" job every minute (safety net if a delayed job was missed)
 *  • the outbox relay poll loop
 * Several worker processes can run at once: BullMQ hands each job to one of them, and the relay and
 * sweeper use SKIP LOCKED / conditional updates so they never double-process.
 */
@Injectable()
export class RunnersService implements OnApplicationBootstrap, OnApplicationShutdown {
  private workers: Worker[] = [];
  private relayTimer: NodeJS.Timeout | undefined;
  private stopping = false;

  constructor(
    private readonly database: Database,
    private readonly email: TicketEmailService,
    private readonly relay: OutboxRelayService,
    private readonly resender: TicketEmailResender,
    private readonly welcome: WelcomeEmailService,
    @Inject(HOLDS_QUEUE) private readonly holdsQueue: Queue,
    @Inject(EMAIL_QUEUE) private readonly emailQueue: Queue,
    @Inject(WORKER_CONFIG) private readonly config: WorkerConfig,
    @Inject(LOGGER) private readonly log: Logger,
  ) {}

  async onApplicationBootstrap() {
    const connection = redisConnection(this.config.REDIS_URL);

    this.workers.push(
      new Worker(
        Queues.EMAIL,
        async (job: Job<{ registrationId?: string }>) => {
          if (job.name === Jobs.RESEND_MISSING_TICKET_EMAILS) return this.resender.requeueMissing();
          if (job.name === Jobs.SEND_WELCOME_EMAIL) return this.welcome.send(job.data.registrationId!);
          return this.email.send(job.data.registrationId!);
        },
        { connection, concurrency: 5 },
      ),
      new Worker(
        Queues.HOLDS,
        async (job: Job<{ registrationId?: string }>) => {
          if (job.name === Jobs.EXPIRE_HOLD) {
            return expireDueHolds(this.database.db, { registrationId: job.data.registrationId });
          }
          if (job.name === Jobs.SWEEP_EXPIRED_HOLDS) {
            const n = await expireDueHolds(this.database.db);
            if (n) this.log.info({ expired: n }, "Sweeper expired holds");
            return n;
          }
          return undefined;
        },
        { connection, concurrency: 5 },
      ),
    );
    for (const w of this.workers) {
      w.on("failed", (job, err) =>
        this.log.error({ queue: w.name, jobId: job?.id, attempts: job?.attemptsMade, err }, "Job failed"),
      );
    }

    // Repeating sweeper — upsert makes it idempotent across restarts and multiple worker instances.
    await this.holdsQueue.upsertJobScheduler(
      "sweep-expired-holds",
      { every: this.config.HOLD_SWEEP_EVERY_MS },
      { name: Jobs.SWEEP_EXPIRED_HOLDS, data: {}, opts: { removeOnComplete: 100, removeOnFail: 100 } },
    );
    // Safety net for ticket emails lost by the queue (e.g. Redis restarted on the free tier).
    await this.emailQueue.upsertJobScheduler(
      "resend-missing-ticket-emails",
      { every: this.config.TICKET_EMAIL_RESEND_EVERY_MS },
      { name: Jobs.RESEND_MISSING_TICKET_EMAILS, data: {}, opts: { removeOnComplete: 100, removeOnFail: 100 } },
    );

    this.pollOutbox();
    this.log.info("Worker started: email + holds consumers, sweeper, outbox relay");
  }

  /** Poll the outbox; when a batch was full, poll again immediately to drain bursts quickly. */
  private pollOutbox = () => {
    if (this.stopping) return;
    this.relay
      .relayOnce()
      .catch((err) => {
        this.log.error({ err }, "Outbox relay poll failed");
        return 0;
      })
      .then((n) => {
        if (this.stopping) return;
        this.relayTimer = setTimeout(this.pollOutbox, n >= 20 ? 0 : this.config.OUTBOX_POLL_MS);
      });
  };

  async onApplicationShutdown() {
    this.stopping = true;
    clearTimeout(this.relayTimer);
    // let in-flight jobs finish before exiting (graceful shutdown)
    await Promise.all(this.workers.map((w) => w.close()));
  }
}
