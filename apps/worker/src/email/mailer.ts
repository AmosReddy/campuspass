import { Inject, Injectable } from "@nestjs/common";
import nodemailer, { type SendMailOptions, type Transporter } from "nodemailer";
import { WORKER_CONFIG, type WorkerConfig } from "../config.js";

/** The one SMTP connection the worker uses (Mailpit locally, Gmail in production). */
@Injectable()
export class Mailer {
  private readonly transport: Transporter;

  constructor(@Inject(WORKER_CONFIG) private readonly config: WorkerConfig) {
    this.transport = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
    });
  }

  async send(mail: Omit<SendMailOptions, "from">): Promise<void> {
    await this.transport.sendMail({ from: this.config.MAIL_FROM, ...mail });
  }
}
