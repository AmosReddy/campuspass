import { HttpStatus } from "@nestjs/common";
import { ErrorCode } from "@campuspass/shared";

/**
 * The one error type services throw. It carries a stable machine-readable `code` (the frontend
 * switches on it) and the HTTP status. The global filter turns it into the standard error JSON.
 */
export class AppError extends Error {
  constructor(
    readonly status: HttpStatus,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }

  static notFound(what = "Resource") {
    return new AppError(HttpStatus.NOT_FOUND, ErrorCode.NOT_FOUND, `${what} not found`);
  }
  static forbidden(message = "You are not allowed to do this") {
    return new AppError(HttpStatus.FORBIDDEN, ErrorCode.FORBIDDEN, message);
  }
  static unauthenticated(message = "Please log in") {
    return new AppError(HttpStatus.UNAUTHORIZED, ErrorCode.UNAUTHENTICATED, message);
  }
  static conflict(code: ErrorCode, message: string, details?: unknown) {
    return new AppError(HttpStatus.CONFLICT, code, message, details);
  }
  static validation(message: string, details?: unknown) {
    return new AppError(HttpStatus.BAD_REQUEST, ErrorCode.VALIDATION_FAILED, message, details);
  }
}
