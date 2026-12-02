import { Controller, Get } from "@nestjs/common";
import type { CollegeSummary } from "@campuspass/shared";
import { Public } from "../../common/auth/decorators.js";
import { CollegesService } from "./colleges.service.js";

@Controller("colleges")
export class CollegesController {
  constructor(private readonly colleges: CollegesService) {}

  /** For the signup dropdown and the "college" search filter. */
  @Public()
  @Get()
  async list(): Promise<{ items: CollegeSummary[] }> {
    return { items: await this.colleges.listActive() };
  }
}
