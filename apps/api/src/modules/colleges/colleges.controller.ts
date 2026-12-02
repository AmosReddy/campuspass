import { Controller, Get, Param, ParseUUIDPipe, Query } from "@nestjs/common";
import { z } from "zod";
import type { CollegeSummary } from "@campuspass/shared";
import { Public } from "../../common/auth/decorators.js";
import { AppError } from "../../common/errors/app-error.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { CollegesService } from "./colleges.service.js";

const searchQuery = z.object({
  q: z.string().trim().min(2, "Type at least 2 letters").max(100).optional(),
});

@Controller("colleges")
export class CollegesController {
  constructor(private readonly colleges: CollegesService) {}

  /**
   * Without `q`: every active college (sign-up dropdown).
   * With `q`: colleges whose name contains it (the student search bar). An empty list means
   * "this college isn't on CampusPass yet".
   */
  @Public()
  @Get()
  async list(@Query(new ZodValidationPipe(searchQuery)) query: z.output<typeof searchQuery>): Promise<{ items: CollegeSummary[] }> {
    return { items: query.q ? await this.colleges.search(query.q) : await this.colleges.listActive() };
  }

  @Public()
  @Get(":id")
  async get(@Param("id", new ParseUUIDPipe()) id: string): Promise<CollegeSummary> {
    const college = await this.colleges.getActive(id);
    if (!college) throw AppError.notFound("College");
    return college;
  }
}
