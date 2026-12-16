import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";

class OrderItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  productId!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  qty!: number;
}

export class QuoteSalesOrderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  customerId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items!: OrderItemDto[];
}

class OrderShippingDto {
  @IsOptional()
  @IsString()
  @MaxLength(230)
  address?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(16)
  postalCode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  province?: string | null;
}

export class CreateSalesOrderDto extends QuoteSalesOrderDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  operationId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  paymentMethodId!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  depositAmountCents!: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  expectedPricingFingerprint?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsString()
  pickupDate?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => OrderShippingDto)
  shipping?: OrderShippingDto;
}

export class UpdateSalesOrderPickupDateDto {
  @ValidateIf((_dto, value) => value !== null)
  @IsString()
  pickupDate!: string | null;
}

export class OrderPaymentDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  paymentMethodId?: string;
}

export class CancelSalesOrderDto {
  @IsString()
  @MaxLength(500)
  reason!: string;
}

const statuses = [
  "Reserved",
  "Completed",
  "Cancelled",
  "Overdue",
  "PendingBalance",
] as const;

export class ListSalesOrdersDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  page?: number;

  @IsOptional()
  @IsIn(statuses)
  status?: (typeof statuses)[number];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  search?: string;
}
