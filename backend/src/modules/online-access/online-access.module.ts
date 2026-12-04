import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { OnlineAccessController } from "./online-access.controller";
import { OnlineAccessGuard } from "./online-access.guard";
import { OnlineAccessService } from "./online-access.service";

@Module({
  controllers: [OnlineAccessController],
  providers: [
    OnlineAccessService,
    { provide: APP_GUARD, useClass: OnlineAccessGuard },
  ],
})
export class OnlineAccessModule {}
