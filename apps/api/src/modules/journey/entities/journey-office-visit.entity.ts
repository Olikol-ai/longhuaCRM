import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { LessonEntity } from '../../lessons/entities/lesson.entity';

export type JourneyOfficeVisitSource = 'manual' | 'lesson';

@Entity('journey_office_visits')
export class JourneyOfficeVisitEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_journey_office_visits_user')
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'visited_at', type: 'timestamptz' })
  visitedAt!: Date;

  /** Admin who confirmed a manual visit. Null for automatic lesson visits. */
  @Column({ name: 'confirmed_by_user_id', type: 'uuid', nullable: true })
  confirmedByUserId!: string | null;

  @Column({ type: 'text', nullable: true })
  comment!: string | null;

  @Index('IDX_journey_office_visits_source')
  @Column({ name: 'source', type: 'varchar', length: 16, default: 'manual' })
  source!: JourneyOfficeVisitSource;

  /**
   * Offline studio lesson that generated this visit.
   * Unique per (user_id, lesson_id) when set — prevents double-count on re-sync.
   */
  @Index('IDX_journey_office_visits_lesson')
  @Column({ name: 'lesson_id', type: 'uuid', nullable: true })
  lessonId!: string | null;

  @ManyToOne(() => LessonEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'lesson_id' })
  lesson?: LessonEntity | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
