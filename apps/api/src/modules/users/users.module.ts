import { Module } from "@nestjs/common";
import { CollegesModule } from "../colleges/colleges.module.js";
import { UsersService } from "./users.service.js";

@Module({
  imports: [CollegesModule],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
