import {
  IsBoolean,
  IsDateString,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from "class-validator";

export class SupplierDetailsDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  tradeName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  taxCategory?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  documentType?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  documentNumber?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  taxId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  province?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  locality?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  address?: string | null;
}

export class CreateSupplierDto extends SupplierDetailsDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  phone!: string;

  @IsOptional()
  @ValidateIf((_, value: unknown) => value !== "")
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsDateString()
  lastPurchase?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateSupplierDto extends SupplierDetailsDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  phone?: string;

  @IsOptional()
  @ValidateIf((_, value: unknown) => value !== "")
  @IsEmail()
  email?: string | null;

  @IsOptional()
  @IsDateString()
  lastPurchase?: string | null;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  notes?: string | null;
}

export class UpdateSupplierStatusDto {
  @IsBoolean()
  active!: boolean;
}
