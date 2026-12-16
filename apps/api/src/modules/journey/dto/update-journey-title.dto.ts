import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const CATEGORIES = [
  'students',
  'teachers',
  'streaks',
  'packages',
  'finance',
  'life',
  'special',
  'secret',
] as const;

const RARITIES = ['common', 'rare', 'epic', 'legendary'] as const;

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

  @IsOptional()
  @IsIn([...CATEGORIES])
  category?: (typeof CATEGORIES)[number];

  @IsOptional()
  @IsIn([...RARITIES])
  rarity?: (typeof RARITIES)[number];

  @IsOptional()
  @IsBoolean()
  isSecret?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(1)
  metricKind?:
    | 'teacher_lessons'
    | 'student_visits'
    | 'package_count'
    | 'package_first_4'
    | 'package_first_8'
    | 'package_first_12'
    | 'topup_streak'
    | 'unique_students'
    | 'student_rebuy'
    | 'payout_byn'
    | 'student_tenure_months'
    | 'teacher_tenure_months'
    | 'exam_passes'
    | 'exam_score_ge_70'
    | 'exam_failed'
    | 'exam_perfect'
    | 'exam_perfect_count'
    | 'homework_done'
    | 'homework_streak'
    | 'student_paws'
    | 'timely_cancels'
    | 'reschedule_count'
    | 'teacher_lesson_day_streak'
    | 'office_visits'
    | 'manual_only';

  @IsOptional()
  @IsInt()
  displayPriority?: number;

  @IsOptional()
  @IsBoolean()
  isFinancePrivate?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  iconKey?: string | null;
}
