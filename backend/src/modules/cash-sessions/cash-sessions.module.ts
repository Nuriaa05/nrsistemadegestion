import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { AdministrativeCashController } from "./administrative-cash.controller";
import { AdministrativeCashService } from "./administrative-cash.service";
import { CashMovementsController } from "./cash-movements.controller";
import { CashMovementsService } from "./cash-movements.service";
import { CashSessionsController } from "./cash-sessions.controller";
import { CashSessionsService } from "./cash-sessions.service";

@Module({
  imports: [PrismaModule],
  controllers: [
    CashSessionsController,
    AdministrativeCashController,
    CashMovementsController,
  ],
  providers: [
    CashSessionsService,
    AdministrativeCashService,
    CashMovementsService,
  ],
  exports: [CashSessionsService, CashMovementsService],
})
export class CashSessionsModule {}
