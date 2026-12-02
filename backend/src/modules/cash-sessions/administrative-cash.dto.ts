import { IsInt, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";

export class CreateAdministrativeExpenseDto {
  @IsUUID("4")
  operationId!: string;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  amountCents!: number;

  @IsString()
  @MaxLength(200)
  description!: string;
}
