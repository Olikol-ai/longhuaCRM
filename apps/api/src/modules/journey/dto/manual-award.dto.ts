import { IsIn, IsInt, IsOptional, IsString, IsUUID, Min, MinLength } from 'class-validator';

export class ManualAwardDto {
  @IsIn(['teacher', 'student'])
  subjectType!: 'teacher' | 'student';

  @IsUUID()
  subjectId!: string;

  @IsString()
  @MinLength(1)
  titleCode!: string;

  @IsOptional()
  @IsString()
  periodKey?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  metricValue?: number;

  @IsString()
  @MinLength(3)
  reason!: string;
}
