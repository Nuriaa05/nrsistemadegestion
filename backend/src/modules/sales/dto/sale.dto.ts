import { Transform, Type } from "class-transformer";
import {
  ArrayMinSize,
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";

export class ListSalesQueryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  categoryId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  subcategoryId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(500)
  take?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  skip?: number;
}

export class SaleCutModelDto {
  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  model!: string;

  @IsInt()
  @Min(1)
  @Max(2147483647)
  qty!: number;
}

export class CreateSaleItemDto {
  @IsOptional()
  @IsIn(["Product", "Combo"])
  itemType?: "Product" | "Combo";

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  itemId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  productId?: string;

  @IsInt()
  @Min(1)
  qty!: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SaleCutModelDto)
  cutModels?: SaleCutModelDto[];
}

class CreateSaleCheckoutItemDto extends CreateSaleItemDto {
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  manualBasePriceAmountCents?: number;
}

export class DirectPlanDto {
  @IsInt() @Min(1) @Max(120) installmentCount!: number;
  @IsString() firstDueDate!: string;
  @IsOptional() @IsInt() @Min(0) @Max(100000) surchargeBasisPoints?: number;
  @IsOptional() @IsInt() @Min(0) upfrontAmountCents?: number;
  @IsOptional() @IsString() @IsNotEmpty() upfrontPaymentMethodId?: string;
  @IsOptional() @IsInt() @Min(0) upfrontCashReceivedAmountCents?: number;
}

export class CardSettlementDto {
  @IsString() dueDate!: string;
  @IsInt() @Min(1) grossAmountCents!: number;
  @IsInt() @Min(0) feeAmountCents!: number;
}

export class CardPlanDto {
  @IsInt() @Min(1) @Max(120) installmentCount!: number;
  @IsString() @IsNotEmpty() @MaxLength(100) processor!: string;
  @IsOptional() @IsString() @MaxLength(200) reference?: string;
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CardSettlementDto)
  settlements?: CardSettlementDto[];
}

export class CardPaymentDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  cardName!: string;

  @IsInt()
  @Min(1)
  @Max(120)
  installmentCount!: number;
}

export class CombinedPaymentMethodDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  paymentMethodId!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  cashReceivedAmountCents?: number;

  @IsOptional()
  @ValidateNested()
  @Type(() => CardPaymentDto)
  cardPayment?: CardPaymentDto;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  cardPaymentPlanId?: string;
}

export class CombinedPaymentDto {
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  firstAmountCents!: number;

  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => CombinedPaymentMethodDto)
  methods!: CombinedPaymentMethodDto[];
}

export class CreateSaleDto {
  @IsOptional()
  @IsBoolean()
  applyRetailPricing?: boolean;

  @IsOptional()
  @IsBoolean()
  reviewInvoice?: boolean;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  expectedPricingFingerprint?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  customerId?: string;

  @IsOptional()
  @IsIn(["Immediate", "DirectInstallments", "CardInstallments"])
  paymentTerms?: "Immediate" | "DirectInstallments" | "CardInstallments";

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  operationId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => DirectPlanDto)
  directPlan?: DirectPlanDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CardPlanDto)
  cardPlan?: CardPlanDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CardPaymentDto)
  cardPayment?: CardPaymentDto;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  cardPaymentPlanId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CombinedPaymentDto)
  combinedPayment?: CombinedPaymentDto;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  customerPhone?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  paymentMethodId?: string;

  @IsIn(["Pendiente", "Entregado"])
  deliveryStatus!: "Pendiente" | "Entregado";

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateSaleCheckoutItemDto)
  items!: CreateSaleCheckoutItemDto[];

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  couponCode?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  cashReceivedAmountCents?: number;

  @IsOptional()
  @IsBoolean()
  allowNegativeStock?: boolean;
}

export class QuoteSaleDto extends CreateSaleDto {
  @IsOptional()
  @IsBoolean()
  pricingOnly?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  directSurchargeBasisPoints?: number;
}

export class CancelSaleDto {
  @IsOptional()
  @IsString()
  reason?: string | null;
}
