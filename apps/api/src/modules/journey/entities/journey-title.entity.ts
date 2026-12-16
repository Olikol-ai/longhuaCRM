import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type JourneyAudience = 'teacher' | 'student' | 'special';

export type JourneyCategory =
  | 'students'
  | 'teachers'
  | 'streaks'
  | 'packages'
  | 'finance'
  | 'life'
  | 'special'
  | 'secret';

export type JourneyRarity = 'common' | 'rare' | 'epic' | 'legendary';

export type JourneyMetricKind =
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

@Entity('journey_titles')
export class JourneyTitleEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('UQ_journey_titles_code', { unique: true })
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Index('IDX_journey_titles_audience_sort')
  @Column({ type: 'varchar', length: 32 })
  audience!: JourneyAudience;

  @Column({ type: 'int', nullable: true })
  threshold!: number | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'icon_key', type: 'varchar', length: 64, nullable: true })
  iconKey!: string | null;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 32, default: 'teachers' })
  category!: JourneyCategory;

  @Column({ type: 'varchar', length: 16, default: 'common' })
  rarity!: JourneyRarity;

  @Column({ name: 'is_secret', type: 'boolean', default: false })
  isSecret!: boolean;

  @Column({ name: 'metric_kind', type: 'varchar', length: 64, default: 'teacher_lessons' })
  metricKind!: JourneyMetricKind;

  @Column({ name: 'display_priority', type: 'int', default: 0 })
  displayPriority!: number;

  @Column({ name: 'is_finance_private', type: 'boolean', default: false })
  isFinancePrivate!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
