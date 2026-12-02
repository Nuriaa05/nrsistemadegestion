import { Type } from "class-transformer";
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import type {
  FiscalEnvironment,
  FiscalIssuer,
  FiscalRecipient,
} from "./fiscal-document";

export class FiscalIssuerDto implements FiscalIssuer {
  @Matches(/^\d{11}$/) cuit!: string;
  @IsString() @IsNotEmpty() @MaxLength(150) name!: string;
  @IsString() @IsNotEmpty() @MaxLength(230) address!: string;
  @IsString() @IsNotEmpty() @MaxLength(50) grossIncome!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) activityStart!: string;
  @IsInt() @Min(1) @Max(99999) pointOfSale!: number;
}

export class SaveBillingSettingsDto {
  @IsIn(["homologation", "production"]) environment!: FiscalEnvironment;
  @IsBoolean() enabled!: boolean;
  @IsObject()
  @ValidateNested()
  @Type(() => FiscalIssuerDto)
  issuer!: FiscalIssuerDto;
  @IsOptional() @IsString() @MaxLength(16000) certificate?: string;
  @IsOptional() @IsString() @MaxLength(16000) privateKey?: string;
  @IsOptional() @IsBoolean() confirmProduction?: boolean;
}

export class SetAutomaticBillingDto {
  @IsIn(["homologation", "production"]) environment!: FiscalEnvironment;
  @IsBoolean() automatic!: boolean;
}

export class LookupFiscalRecipientDto {
  @IsIn(["homologation", "production"]) environment!: FiscalEnvironment;
  @IsString() @MaxLength(16) cuit!: string;
}

class FiscalRecipientDto implements FiscalRecipient {
  @IsInt() @Min(1) @Max(99) vatCondition!: number;
  @IsIn([80, 86, 87, 96, 99]) documentType!: number;
  @IsString() @IsNotEmpty() @MaxLength(16) documentNumber!: string;
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsString() @MaxLength(230) address?: string;
}

export class FiscalReviewDto {
  @IsIn(["homologation", "production"]) environment!: FiscalEnvironment;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) issueDate?: string;
}

export class IssueInvoiceDto extends FiscalReviewDto {
  @Matches(/^[\w-]{8,128}$/) operationId!: string;
  @IsObject()
  @ValidateNested()
  @Type(() => FiscalRecipientDto)
  recipient!: FiscalRecipientDto;
}

export class IssueCreditNoteDto extends FiscalReviewDto {
  @Matches(/^[\w-]{8,128}$/) operationId!: string;
  @IsString() @IsNotEmpty() @MaxLength(300) reason!: string;
}
