import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { JourneyTitleEntity } from './journey-title.entity';

export type JourneySubjectType = 'teacher' | 'student';
export type JourneyAwardSource = 'auto' | 'manual';

@Entity('journey_awards')
@Index('UQ_journey_awards_subject_title_period', [
  'subjectType',
  'subjectId',
  'titleCode',
  'periodKey',
], { unique: true })
export class JourneyAwardEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_journey_awards_subject')
  @Column({ name: 'subject_type', type: 'varchar', length: 32 })
  subjectType!: JourneySubjectType;

  @Column({ name: 'subject_id', type: 'uuid' })
  subjectId!: string;

  @Column({ name: 'title_code', type: 'varchar', length: 64 })
  titleCode!: string;

  @ManyToOne(() => JourneyTitleEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'title_code', referencedColumnName: 'code' })
  title?: JourneyTitleEntity;

  /** YYYY-MM for teachers; literal "lifetime" for students */
  @Index('IDX_journey_awards_period')
  @Column({ name: 'period_key', type: 'varchar', length: 32 })
  periodKey!: string;

  @Column({ type: 'varchar', length: 32, default: 'auto' })
  source!: JourneyAwardSource;

  @Column({ name: 'metric_value', type: 'int', default: 0 })
  metricValue!: number;

  @Column({ name: 'awarded_at', type: 'timestamptz' })
  awardedAt!: Date;

  @Column({ name: 'awarded_by_user_id', type: 'uuid', nullable: true })
  awardedByUserId!: string | null;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @Column({ name: 'notified_at', type: 'timestamptz', nullable: true })
  notifiedAt!: Date | null;
}
