import { Body, Controller, Delete, Get, Param, Patch, Post } from "@nestjs/common";

import {
  CreateCategoryDto,
  CreatePaymentMethodDto,
  SavePaymentCardDto,
  SavePaymentCardPlanDto,
  SaveSubcategoryDto,
  UpdateBusinessSettingsDto,
  UpdateCategoryDto,
  UpdateComboTicketModeDto,
  UpdateDefaultMarginDto,
  UpdatePaymentMethodDto,
  UpdateReceiptSettingsDto,
} from "./dto/settings.dto";
import { SettingsService } from "./settings.service";

@Controller("api/settings")
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  getSettings() {
    return this.settingsService.getSettings();
  }

  @Patch("business")
  updateBusiness(@Body() dto: UpdateBusinessSettingsDto) {
    return this.settingsService.updateBusiness(dto);
  }

  @Patch("receipt")
  updateReceipt(@Body() dto: UpdateReceiptSettingsDto) {
    return this.settingsService.updateReceipt(dto);
  }

  @Patch("default-margin")
  updateDefaultMargin(@Body() dto: UpdateDefaultMarginDto) {
    return this.settingsService.updateDefaultMargin(dto);
  }

  @Patch("combo-ticket-mode")
  updateComboTicketMode(@Body() dto: UpdateComboTicketModeDto) {
    return this.settingsService.updateComboTicketMode(dto);
  }

  @Get("categories")
  findCategories() {
    return this.settingsService.findCategories();
  }

  @Post("categories")
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.settingsService.createCategory(dto);
  }

  @Patch("categories/:id")
  updateCategory(@Param("id") id: string, @Body() dto: UpdateCategoryDto) {
    return this.settingsService.updateCategory(id, dto);
  }

  @Delete("categories/:id")
  deleteCategory(@Param("id") id: string) {
    return this.settingsService.deleteCategory(id);
  }

  @Post("categories/:categoryId/subcategories")
  createSubcategory(
    @Param("categoryId") categoryId: string,
    @Body() dto: SaveSubcategoryDto,
  ) {
    return this.settingsService.createSubcategory(categoryId, dto);
  }

  @Patch("categories/:categoryId/subcategories/:id")
  updateSubcategory(
    @Param("categoryId") categoryId: string,
    @Param("id") id: string,
    @Body() dto: SaveSubcategoryDto,
  ) {
    return this.settingsService.updateSubcategory(categoryId, id, dto);
  }

  @Delete("categories/:categoryId/subcategories/:id")
  deleteSubcategory(
    @Param("categoryId") categoryId: string,
    @Param("id") id: string,
  ) {
    return this.settingsService.deleteSubcategory(categoryId, id);
  }

  @Get("payment-methods")
  findPaymentMethods() {
    return this.settingsService.findPaymentMethods();
  }

  @Post("payment-methods")
  createPaymentMethod(@Body() dto: CreatePaymentMethodDto) {
    return this.settingsService.createPaymentMethod(dto);
  }

  @Patch("payment-methods/:id")
  updatePaymentMethod(
    @Param("id") id: string,
    @Body() dto: UpdatePaymentMethodDto,
  ) {
    return this.settingsService.updatePaymentMethod(id, dto);
  }

  @Delete("payment-methods/:id")
  deletePaymentMethod(@Param("id") id: string) {
    return this.settingsService.deletePaymentMethod(id);
  }

  @Post("payment-cards")
  createPaymentCard(@Body() dto: SavePaymentCardDto) {
    return this.settingsService.savePaymentCard(dto);
  }

  @Patch("payment-cards/:id")
  updatePaymentCard(@Param("id") id: string, @Body() dto: SavePaymentCardDto) {
    return this.settingsService.savePaymentCard(dto, id);
  }

  @Post("payment-cards/:cardId/plans")
  createPaymentCardPlan(
    @Param("cardId") cardId: string,
    @Body() dto: SavePaymentCardPlanDto,
  ) {
    return this.settingsService.savePaymentCardPlan(cardId, dto);
  }

  @Patch("payment-cards/:cardId/plans/:id")
  updatePaymentCardPlan(
    @Param("cardId") cardId: string,
    @Param("id") id: string,
    @Body() dto: SavePaymentCardPlanDto,
  ) {
    return this.settingsService.savePaymentCardPlan(cardId, dto, id);
  }
}
