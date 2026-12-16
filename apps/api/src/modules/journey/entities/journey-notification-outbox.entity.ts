import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { JourneyAwardEntity } from './journey-award.entity';

export type JourneyOutboxStatus = 'pending' | 'sent' | 'failed' | 'skipped';

@Entity('journey_notification_outbox')
export class JourneyNotificationOutboxEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('UQ_journey_notification_outbox_award', { unique: true })
  @Column({ name: 'award_id', type: 'uuid' })
  awardId!: string;

  @ManyToOne(() => JourneyAwardEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'award_id' })
  award?: JourneyAwardEntity;

  @Index('IDX_journey_notification_outbox_status')
  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status!: JourneyOutboxStatus;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError!: string | null;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', nullable: true })
  nextAttemptAt!: Date | null;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
