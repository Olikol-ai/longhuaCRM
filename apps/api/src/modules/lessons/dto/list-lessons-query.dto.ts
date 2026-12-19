import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';

const YMD = /^\d{4}-\d{2}-\d{2}$/;

function emptyToUndefined(value: unknown): unknown {
  if (value === '' || value === null || value === undefined) {
    return undefined;
  }
  return value;
}

/**
 * Optional GET /lessons query. Omitted params keep the historical full scoped list.
 * Dates are inclusive school-calendar days (lessons.date), not timestamps.
 */
export class ListLessonsQueryDto {
  @IsOptional()
  @Transform(({ value }) => emptyToUndefined(value))
  @Matches(YMD, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Transform(({ value }) => emptyToUndefined(value))
  @Matches(YMD, { message: 'to must be YYYY-MM-DD' })
  to?: string;

  @IsOptional()
  @Transform(({ value }) => emptyToUndefined(value))
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => emptyToUndefined(value))
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;

  @IsOptional()
  @Transform(({ value, obj }) => emptyToUndefined(value ?? obj?.studentId))
  @IsUUID()
  student_id?: string;
}
