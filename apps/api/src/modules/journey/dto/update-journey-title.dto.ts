import { IsBoolean, IsInt, IsOptional, IsString, Min, MinLength, ValidateIf } from 'class-validator';

export class UpdateJourneyTitleDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  threshold?: number | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(1)
  title?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}
