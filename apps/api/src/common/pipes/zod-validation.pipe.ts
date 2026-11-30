import { PipeTransform } from "@nestjs/common";
import type { ZodType } from "zod";
import { AppError } from "../errors/app-error.js";

/**
 * Validates a request body/query with a Zod schema from @campuspass/shared — the SAME schema the
 * web form uses, so frontend and backend can never disagree about what is valid.
 *
 *   @Body(new ZodValidationPipe(loginSchema)) body: LoginData
 */
export class ZodValidationPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown) {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const fieldErrors = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
      throw AppError.validation(fieldErrors[0]?.message ?? "Invalid input", { fieldErrors });
    }
    return result.data;
  }
}
