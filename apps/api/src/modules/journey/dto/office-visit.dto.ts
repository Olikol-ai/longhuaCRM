import { IsOptional, IsString, IsUUID, MinLength } from 'class-validator';

export class CreateOfficeVisitDto {
  @IsUUID()
  userId!: string;

  @IsOptional()
  @IsString()
  visitedAt?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  comment?: string;
}
