import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsInt,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class UpdateBusinessSettingsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  address?: string;

  @IsOptional()
  @IsString()
  cuit?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  phone?: string;
}

export class UpdateReceiptSettingsDto {
  @IsOptional()
  @IsString()
  header?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  footer?: string;
}

export class UpdateDefaultMarginDto {
  @IsInt()
  @Min(0)
  defaultMarginPct!: number;
}

export class UpdateComboTicketModeDto {
  @IsIn(["ComboLine", "ComboWithComponents"])
  comboTicketMode!: "ComboLine" | "ComboWithComponents";
}

export class CreateCategoryDto {
  @IsString()
  @IsNotEmpty()
  name!: string;
}

export class UpdateCategoryDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

export class SaveSubcategoryDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  filmBasePriceAmountCents?: number | null;
}

export class CreatePaymentMethodDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  surchargeBasisPoints?: number;

  @IsOptional()
  @IsBoolean()
  cashHandling?: boolean;

  @IsOptional()
  @IsBoolean()
  supportsInstallments?: boolean;

  @IsOptional()
  @IsBoolean()
  collectionEligible?: boolean;
}

export class UpdatePaymentMethodDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10_000)
  surchargeBasisPoints?: number;

  @IsOptional()
  @IsBoolean()
  cashHandling?: boolean;

  @IsOptional()
  @IsBoolean()
  supportsInstallments?: boolean;

  @IsOptional()
  @IsBoolean()
  collectionEligible?: boolean;
}
