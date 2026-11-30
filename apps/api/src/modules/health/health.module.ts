import { Controller, Get, HttpException, HttpStatus, Inject, Module } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { Redis } from "ioredis";
import { Public } from "../../common/auth/decorators.js";
import { PrismaService } from "../../infra/prisma.service.js";
import { REDIS } from "../../infra/redis.js";

/**
 * /health/live  — "is the process up?" (load balancer restarts it if not)
 * /health/ready — "can it serve traffic?" (DB + Redis reachable; otherwise take it out of rotation)
 */
@Public()
@SkipThrottle()
@Controller("health")
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  @Get("live")
  live() {
    return { status: "ok" };
  }

  @Get("ready")
  async ready() {
    const checks = await Promise.allSettled([this.prisma.db.$queryRaw`SELECT 1`, this.redis.ping()]);
    const result = {
      database: checks[0].status === "fulfilled" ? "ok" : "down",
      redis: checks[1].status === "fulfilled" ? "ok" : "down",
    };
    if (Object.values(result).some((v) => v !== "ok")) {
      throw new HttpException({ status: "unavailable", ...result }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return { status: "ok", ...result };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
