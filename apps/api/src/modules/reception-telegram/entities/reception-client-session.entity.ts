import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReceptionInquiryEntity } from './reception-inquiry.entity';

@Entity('reception_client_sessions')
export class ReceptionClientSessionEntity {
  @PrimaryColumn({ name: 'telegram_user_id', type: 'varchar', length: 64 })
  telegramUserId!: string;

  @Column({ name: 'telegram_chat_id', type: 'varchar', length: 64 })
  telegramChatId!: string;

  @Column({ name: 'telegram_username', type: 'varchar', length: 128, nullable: true })
  telegramUsername!: string | null;

  @Column({ type: 'varchar', length: 64, default: 'idle' })
  step!: string;

  @Column({ name: 'draft_name', type: 'varchar', length: 255, nullable: true })
  draftName!: string | null;

  @Column({ name: 'draft_phone', type: 'varchar', length: 64, nullable: true })
  draftPhone!: string | null;

  @Column({ name: 'draft_chinese_level', type: 'varchar', length: 64, nullable: true })
  draftChineseLevel!: string | null;

  @Column({ name: 'draft_lesson_format', type: 'varchar', length: 64, nullable: true })
  draftLessonFormat!: string | null;

  @Column({ name: 'draft_lesson_type', type: 'varchar', length: 64, nullable: true })
  draftLessonType!: string | null;

  @Column({ name: 'draft_comment', type: 'text', nullable: true })
  draftComment!: string | null;

  @Column({ name: 'pending_source', type: 'varchar', length: 128, nullable: true })
  pendingSource!: string | null;

  @Column({ name: 'pending_source_ref', type: 'varchar', length: 255, nullable: true })
  pendingSourceRef!: string | null;

  @Column({ name: 'active_inquiry_id', type: 'uuid', nullable: true })
  activeInquiryId!: string | null;

  @ManyToOne(() => ReceptionInquiryEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'active_inquiry_id' })
  activeInquiry?: ReceptionInquiryEntity | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
