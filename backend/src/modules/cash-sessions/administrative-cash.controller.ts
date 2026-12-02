import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Post,
  Query,
} from "@nestjs/common";
import { CreateAdministrativeExpenseDto } from "./administrative-cash.dto";
import { AdministrativeCashService } from "./administrative-cash.service";

@Controller("api/administrative-cash")
export class AdministrativeCashController {
  constructor(private readonly cash: AdministrativeCashService) {}

  @Get()
  list(@Query("page", new DefaultValuePipe(0), ParseIntPipe) page: number) {
    return this.cash.list(page);
  }

  @Post("expenses")
  expense(@Body() dto: CreateAdministrativeExpenseDto) {
    return this.cash.expense(dto);
  }
}
