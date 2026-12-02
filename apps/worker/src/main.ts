import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { loadConfig } from "./config.js";
import { WorkerModule } from "./worker.module.js";

// No HTTP server: the worker is a Nest "application context" that only runs background jobs.
const app = await NestFactory.createApplicationContext(WorkerModule.forRoot(loadConfig()), {
  logger: ["error", "warn"],
});
app.enableShutdownHooks(); // SIGTERM → finish current jobs, then exit
