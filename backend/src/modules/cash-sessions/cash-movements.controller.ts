import { Controller, Get, Query } from "@nestjs/common";
import { CashMovementsService } from "./cash-movements.service";
import { ListCashMovementsDto } from "./cash-sessions.dto";

@Controller("api/cash-movements")
export class CashMovementsController {
  constructor(private readonly movements: CashMovementsService) {}

  @Get()
  list(@Query() query: ListCashMovementsDto) {
    return this.movements.list(query);
  }
}
