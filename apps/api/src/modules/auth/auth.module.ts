import { Global, Module } from "@nestjs/common";
import { CollegesModule } from "../colleges/colleges.module.js";
import { UsersModule } from "../users/users.module.js";
import { AccessTokenService } from "./access-token.service.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { RefreshTokenService } from "./refresh-token.service.js";

// Global so the app-wide AuthGuard can inject AccessTokenService.
@Global()
@Module({
  imports: [UsersModule, CollegesModule],
  controllers: [AuthController],
  providers: [AuthService, AccessTokenService, RefreshTokenService],
  exports: [AccessTokenService],
})
export class AuthModule {}
