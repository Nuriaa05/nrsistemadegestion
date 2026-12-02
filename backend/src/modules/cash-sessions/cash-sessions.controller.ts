import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from "@nestjs/common";
import { CloseCashSessionDto, OpenCashSessionDto } from "./cash-sessions.dto";
import { CashSessionsService } from "./cash-sessions.service";

@Controller("api/cash-sessions")
export class CashSessionsController {
  constructor(private readonly sessions: CashSessionsService) {}

  @Get()
  list(@Query("page", new DefaultValuePipe(0), ParseIntPipe) page: number) {
    return this.sessions.list(page);
  }

  @Post("open")
  open(@Body() dto: OpenCashSessionDto) {
    return this.sessions.open(dto.openingAmountCents);
  }

  @Post(":id/close")
  @HttpCode(200)
  close(@Param("id") id: string, @Body() dto: CloseCashSessionDto) {
    return this.sessions.close(id, dto.countedAmountCents);
  }
}
