import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

export type LessonScheduleEventType = 'cancel' | 'reschedule';

/**
 * Durable cancel/reschedule log going forward.
 * event_type separates cancel vs reschedule; no initiator_role.
 */
@Entity('lesson_schedule_events')
export class LessonScheduleEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_lesson_schedule_events_lesson')
  @Column({ name: 'lesson_id', type: 'uuid' })
  lessonId!: string;

  @Column({ name: 'event_type', type: 'varchar', length: 16 })
  eventType!: LessonScheduleEventType;

  @Column({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;

  /** Lesson wall-clock start at the time of the event (for timeliness). */
  @Column({ name: 'scheduled_start_at', type: 'timestamptz', nullable: true })
  scheduledStartAt!: Date | null;

  /** Participant student (one row per student when several). */
  @Index('IDX_lesson_schedule_events_student_type')
  @Column({ name: 'student_id', type: 'uuid', nullable: true })
  studentId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
