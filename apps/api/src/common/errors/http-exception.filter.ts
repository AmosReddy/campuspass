import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from "@nestjs/common";
import { ThrottlerException } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { ErrorCode, type ApiErrorBody } from "@campuspass/shared";
import { AppError } from "./app-error.js";

/**
 * Turns every thrown error into the same JSON shape:
 *   { "error": { "code", "message", "details"?, "requestId" } }
 * Unknown errors become a generic 500 — internal details are logged, never sent to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger("ExceptionFilter");

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    const requestId = req.id ? String(req.id) : undefined;

    const { status, body } = this.toBody(exception);
    if (status >= 500) {
      this.logger.error({ err: exception, requestId }, "Unhandled error");
    }
    body.error.requestId = requestId;
    res.status(status).json(body);
  }

  private toBody(exception: unknown): { status: number; body: ApiErrorBody } {
    if (exception instanceof AppError) {
      return {
        status: exception.status,
        body: { error: { code: exception.code, message: exception.message, details: exception.details } },
      };
    }
    if (exception instanceof ThrottlerException) {
      return {
        status: HttpStatus.TOO_MANY_REQUESTS,
        body: { error: { code: ErrorCode.RATE_LIMITED, message: "Too many requests — please slow down" } },
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code =
        status === 401
          ? ErrorCode.UNAUTHENTICATED
          : status === 403
            ? ErrorCode.FORBIDDEN
            : status === 404
              ? ErrorCode.NOT_FOUND
              : status === 413
                ? ErrorCode.VALIDATION_FAILED
                : status < 500
                  ? ErrorCode.VALIDATION_FAILED
                  : ErrorCode.INTERNAL;
      return { status, body: { error: { code, message: exception.message } } };
    }
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: { error: { code: ErrorCode.INTERNAL, message: "Something went wrong" } },
    };
  }
}
