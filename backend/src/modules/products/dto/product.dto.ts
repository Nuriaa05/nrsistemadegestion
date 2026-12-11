import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class CreateProductDto {
  @IsString({ message: "Ingresá un código para el producto." })
  barcode!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsString()
  @IsNotEmpty()
  categoryId!: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  subcategoryId?: string | null;

  @IsOptional()
  @IsString()
  supplierId?: string | null;

  @IsInt()
  @Min(0)
  costAmountCents!: number;

  @IsInt()
  @Min(0)
  priceAmountCents!: number;

  @IsInt()
  @Min(0)
  marginPct!: number;

  @IsInt()
  physicalStock!: number;

  @IsInt()
  @Min(0)
  minStock!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  idealStock?: number | null;

  @IsOptional()
  @IsBoolean()
  requiresCutModel?: boolean;

  @IsOptional()
  @IsBoolean()
  saleEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  compatiblePhoneModel?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  sourceFilmProductId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  filmPriceOverrideAmountCents?: number | null;
}

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  barcode?: string | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  saleEnabled?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  filmPriceOverrideAmountCents?: number | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  categoryId?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  subcategoryId?: string | null;

  @IsOptional()
  @IsString()
  supplierId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  costAmountCents?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceAmountCents?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  marginPct?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  minStock?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  idealStock?: number | null;

  @IsOptional()
  @IsBoolean()
  requiresCutModel?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  compatiblePhoneModel?: string | null;
}

export class ArchiveProductDto {
  @IsBoolean()
  archived!: boolean;
}
