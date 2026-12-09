import { randomUUID } from "node:crypto";

import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { isWholesaleEnabled } from "../../config/wholesale.config";
import { PrismaService } from "../../prisma/prisma.service";
import { pricedSubcategorySelect, serializePricedSubcategory } from "../products/film-pricing";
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

const paymentCardInclude = {
  plans: { orderBy: { installmentCount: "asc" } },
} satisfies Prisma.PaymentCardInclude;

export type SettingsResponse = {
  wholesaleEnabled: boolean;
  business: {
    name: string;
    address: string;
    cuit: string;
    phone: string;
  };
  receipt: {
    header: string;
    footer: string;
  };
  defaultMarginPct: number;
  defaultMargin: number;
  comboTicketMode: "ComboLine" | "ComboWithComponents";
  categories: Array<{
    id: string;
    name: string;
    active: boolean;
    subcategories: ReturnType<typeof serializePricedSubcategory>[];
  }>;
  paymentMethods: Array<{
    id: string;
    name: string;
    enabled: boolean;
    surchargeBasisPoints: number;
    commissionBasisPoints: number;
    cashHandling: boolean;
    supportsInstallments: boolean;
    collectionEligible: boolean;
  }>;
  paymentCards: Prisma.PaymentCardGetPayload<{
    include: typeof paymentCardInclude;
  }>[];
};

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(): Promise<SettingsResponse> {
    const [business, receipt, app, categories, paymentMethods, paymentCards] =
      await Promise.all([
        this.prisma.businessSettings.findUnique({ where: { id: "default" } }),
        this.prisma.receiptSettings.findUnique({ where: { id: "default" } }),
        this.prisma.appSettings.findUnique({ where: { id: "default" } }),
        this.findCategories(),
        this.findPaymentMethods(),
        this.prisma.paymentCard.findMany({
          include: paymentCardInclude,
          orderBy: { name: "asc" },
        }),
      ]);

    if (!business || !receipt || !app) {
      throw new NotFoundException("La configuración inicial no está cargada.");
    }

    return {
      wholesaleEnabled: isWholesaleEnabled(),
      business: {
        name: business.name,
        address: business.address,
        cuit: business.cuit,
        phone: business.phone,
      },
      receipt: {
        header: receipt.header,
        footer: receipt.footer,
      },
      defaultMarginPct: app.defaultMarginPct,
      defaultMargin: app.defaultMarginPct,
      comboTicketMode: this.toComboTicketMode(app.comboTicketMode),
      categories,
      paymentMethods,
      paymentCards,
    };
  }

  async updateBusiness(dto: UpdateBusinessSettingsDto) {
    return this.prisma.$transaction(async (tx) => {
      const previousBusiness = await tx.businessSettings.findUniqueOrThrow({
        where: { id: "default" },
        select: { name: true },
      });
      const business = await tx.businessSettings.update({
        where: { id: "default" },
        data: dto,
      });

      if (business.name !== previousBusiness.name) {
        const receipt = await tx.receiptSettings.findUnique({
          where: { id: "default" },
          select: { header: true },
        });

        if (
          receipt?.header.trim().toLowerCase() ===
          previousBusiness.name.trim().toLowerCase()
        ) {
          await tx.receiptSettings.update({
            where: { id: "default" },
            data: { header: "" },
          });
        }
      }

      return business;
    });
  }

  async updateReceipt(dto: UpdateReceiptSettingsDto) {
    return this.prisma.receiptSettings.update({
      where: { id: "default" },
      data: dto,
    });
  }

  async updateDefaultMargin(dto: UpdateDefaultMarginDto) {
    return this.prisma.appSettings.update({
      where: { id: "default" },
      data: { defaultMarginPct: dto.defaultMarginPct },
    });
  }

  async updateComboTicketMode(dto: UpdateComboTicketModeDto) {
    return this.prisma.appSettings.update({
      where: { id: "default" },
      data: { comboTicketMode: dto.comboTicketMode },
    });
  }

  async findCategories() {
    const categories = await this.prisma.category.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        active: true,
        subcategories: {
          orderBy: { name: "asc" },
          select: pricedSubcategorySelect,
        },
      },
    });
    return categories.map((category) => ({
      ...category,
      subcategories: category.subcategories.map(serializePricedSubcategory),
    }));
  }

  async createCategory(dto: CreateCategoryDto) {
    try {
      return await this.prisma.category.create({
        data: {
          id: randomUUID(),
          name: dto.name,
          active: true,
        },
        select: { id: true, name: true, active: true },
      });
    } catch (error) {
      this.handleUniqueError(error, "Ya existe un rubro con ese nombre.");
      throw error;
    }
  }

  async updateCategory(id: string, dto: UpdateCategoryDto) {
    await this.assertCategoryExists(id);

    try {
      return await this.prisma.category.update({
        where: { id },
        data: dto,
        select: { id: true, name: true, active: true },
      });
    } catch (error) {
      this.handleUniqueError(error, "Ya existe un rubro con ese nombre.");
      throw error;
    }
  }

  async deleteCategory(id: string): Promise<{ id: string; deleted: true }> {
    await this.assertCategoryExists(id);

    const productsCount = await this.prisma.product.count({
      where: { categoryId: id },
    });

    if (productsCount > 0) {
      throw new ConflictException(
        "No se puede eliminar el rubro porque tiene productos asociados.",
      );
    }

    try {
      await this.prisma.category.delete({ where: { id } });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new ConflictException(
          "No se puede eliminar el rubro porque tiene productos o subrubros asociados.",
        );
      }
      throw error;
    }

    return { id, deleted: true };
  }

  async createSubcategory(categoryId: string, dto: SaveSubcategoryDto) {
    try {
      const subcategory = await this.prisma.subcategory.create({
        data: {
          name: dto.name,
          filmBasePriceAmountCents: dto.filmBasePriceAmountCents,
          category: { connect: { id: categoryId } },
        },
        select: pricedSubcategorySelect,
      });
      return serializePricedSubcategory(subcategory);
    } catch (error) {
      this.handleUniqueError(
        error,
        "Ya existe un subrubro con ese nombre en este rubro.",
      );
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        throw new NotFoundException("Rubro no encontrado.");
      }
      throw error;
    }
  }

  async updateSubcategory(
    categoryId: string,
    id: string,
    dto: SaveSubcategoryDto,
  ) {
    try {
      const subcategory = await this.prisma.subcategory.update({
        where: { id, categoryId },
        data: { name: dto.name, filmBasePriceAmountCents: dto.filmBasePriceAmountCents },
        select: pricedSubcategorySelect,
      });
      return serializePricedSubcategory(subcategory);
    } catch (error) {
      this.handleUniqueError(
        error,
        "Ya existe un subrubro con ese nombre en este rubro.",
      );
      this.handleMissingSubcategory(error);
      throw error;
    }
  }

  async deleteSubcategory(categoryId: string, id: string) {
    try {
      await this.prisma.subcategory.delete({ where: { id, categoryId } });
      return { id, deleted: true };
    } catch (error) {
      this.handleMissingSubcategory(error);
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2003"
      ) {
        throw new ConflictException(
          "No se puede eliminar el subrubro porque tiene productos asociados.",
        );
      }
      throw error;
    }
  }

  private handleMissingSubcategory(error: unknown): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      throw new NotFoundException(
        "Subrubro no encontrado en este rubro.",
      );
    }
  }

  async findPaymentMethods() {
    return this.prisma.paymentMethod.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        enabled: true,
        surchargeBasisPoints: true,
        commissionBasisPoints: true,
        cashHandling: true,
        supportsInstallments: true,
        collectionEligible: true,
      },
    });
  }

  async createPaymentMethod(dto: CreatePaymentMethodDto) {
    try {
      return await this.prisma.paymentMethod.create({
        data: {
          id: randomUUID(),
          name: dto.name,
          enabled: dto.enabled ?? true,
          surchargeBasisPoints: dto.surchargeBasisPoints ?? 0,
          commissionBasisPoints: dto.commissionBasisPoints ?? 0,
          cashHandling: dto.cashHandling ?? false,
          supportsInstallments: dto.supportsInstallments ?? false,
          collectionEligible: dto.collectionEligible ?? false,
        },
        select: {
          id: true,
          name: true,
          enabled: true,
          surchargeBasisPoints: true,
          commissionBasisPoints: true,
          cashHandling: true,
          supportsInstallments: true,
          collectionEligible: true,
        },
      });
    } catch (error) {
      this.handleUniqueError(
        error,
        "Ya existe un medio de pago con ese nombre.",
      );
      throw error;
    }
  }

  async updatePaymentMethod(id: string, dto: UpdatePaymentMethodDto) {
    await this.assertPaymentMethodExists(id);

    try {
      return await this.prisma.paymentMethod.update({
        where: { id },
        data: dto,
        select: {
          id: true,
          name: true,
          enabled: true,
          surchargeBasisPoints: true,
          commissionBasisPoints: true,
          cashHandling: true,
          supportsInstallments: true,
          collectionEligible: true,
        },
      });
    } catch (error) {
      this.handleUniqueError(
        error,
        "Ya existe un medio de pago con ese nombre.",
      );
      throw error;
    }
  }

  async deletePaymentMethod(
    id: string,
  ): Promise<{ id: string; deleted: true }> {
    await this.assertPaymentMethodExists(id);

    const [salesCount, collectionsCount, refundsCount] = await Promise.all([
      this.prisma.sale.count({ where: { paymentMethodId: id } }),
      this.prisma.collection.count({ where: { paymentMethodId: id } }),
      this.prisma.refund.count({ where: { paymentMethodId: id } }),
    ]);

    if (salesCount + collectionsCount + refundsCount > 0) {
      throw new ConflictException(
        "No se puede eliminar el método de pago porque tiene operaciones asociadas.",
      );
    }

    await this.prisma.paymentMethod.delete({ where: { id } });

    return { id, deleted: true };
  }

  async savePaymentCard(dto: SavePaymentCardDto, id?: string) {
    try {
      const data = { ...dto, name: dto.name.trim() };
      return id
        ? await this.prisma.paymentCard.update({
            where: { id },
            data,
            include: paymentCardInclude,
          })
        : await this.prisma.paymentCard.create({ data, include: paymentCardInclude });
    } catch (error) {
      this.handleUniqueError(error, "Ya existe una tarjeta con ese nombre.");
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException("Tarjeta no encontrada.");
      }
      throw error;
    }
  }

  async savePaymentCardPlan(cardId: string, dto: SavePaymentCardPlanDto, id?: string) {
    try {
      return id
        ? await this.prisma.paymentCardPlan.update({ where: { id, cardId }, data: dto })
        : await this.prisma.paymentCardPlan.create({
            data: { ...dto, card: { connect: { id: cardId } } },
          });
    } catch (error) {
      this.handleUniqueError(error, "La tarjeta ya tiene un plan con esa cantidad de cuotas.");
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        throw new NotFoundException(id ? "Plan de tarjeta no encontrado." : "Tarjeta no encontrada.");
      }
      throw error;
    }
  }

  private async assertCategoryExists(id: string): Promise<void> {
    const category = await this.prisma.category.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!category) {
      throw new NotFoundException("Rubro no encontrado.");
    }
  }

  private async assertPaymentMethodExists(id: string): Promise<void> {
    const paymentMethod = await this.prisma.paymentMethod.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!paymentMethod) {
      throw new NotFoundException("Medio de pago no encontrado.");
    }
  }

  private handleUniqueError(error: unknown, message: string): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ConflictException(message);
    }
  }

  private toComboTicketMode(
    value: string,
  ): "ComboLine" | "ComboWithComponents" {
    return value === "ComboWithComponents" ? value : "ComboLine";
  }
}
