import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { JourneySubjectType } from './journey-award.entity';

@Entity('journey_streaks')
@Index('UQ_journey_streaks_subject_kind', ['subjectType', 'subjectId', 'streakKind'], {
  unique: true,
})
export class JourneyStreakEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_journey_streaks_subject')
  @Column({ name: 'subject_type', type: 'varchar', length: 32 })
  subjectType!: JourneySubjectType;

  @Column({ name: 'subject_id', type: 'uuid' })
  subjectId!: string;

  @Column({ name: 'streak_kind', type: 'varchar', length: 64 })
  streakKind!: string;

  @Column({ name: 'current_count', type: 'int', default: 0 })
  currentCount!: number;

  @Column({ name: 'best_count', type: 'int', default: 0 })
  bestCount!: number;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ name: 'last_event_at', type: 'timestamptz', nullable: true })
  lastEventAt!: Date | null;

  @Column({ name: 'broken_at', type: 'timestamptz', nullable: true })
  brokenAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
