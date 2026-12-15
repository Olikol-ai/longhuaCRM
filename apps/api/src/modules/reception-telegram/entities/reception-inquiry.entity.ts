import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReceptionDialogEntity } from './reception-dialog.entity';

export type ReceptionInquiryStatus =
  | 'new'
  | 'active'
  | 'awaiting_reply'
  | 'closed';

@Entity('reception_inquiries')
export class ReceptionInquiryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'inquiry_number', type: 'int', unique: true })
  inquiryNumber!: number;

  @Index('IDX_reception_inquiries_telegram_user')
  @Column({ name: 'telegram_user_id', type: 'varchar', length: 64 })
  telegramUserId!: string;

  @Column({ name: 'telegram_chat_id', type: 'varchar', length: 64 })
  telegramChatId!: string;

  @Column({ name: 'telegram_username', type: 'varchar', length: 128, nullable: true })
  telegramUsername!: string | null;

  @Column({ name: 'client_name', type: 'varchar', length: 255 })
  clientName!: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  phone!: string | null;

  @Column({ name: 'chinese_level', type: 'varchar', length: 64 })
  chineseLevel!: string;

  @Column({ name: 'lesson_format', type: 'varchar', length: 64 })
  lessonFormat!: string;

  @Column({ name: 'lesson_type', type: 'varchar', length: 64 })
  lessonType!: string;

  @Column({ type: 'text', nullable: true })
  comment!: string | null;

  @Column({ type: 'varchar', length: 128, default: 'Telegram Reception' })
  source!: string;

  @Column({ name: 'source_ref', type: 'varchar', length: 255, nullable: true })
  sourceRef!: string | null;

  @Index('IDX_reception_inquiries_status')
  @Column({ type: 'varchar', length: 32, default: 'new' })
  status!: ReceptionInquiryStatus;

  @OneToMany(() => ReceptionDialogEntity, (dialog) => dialog.inquiry)
  dialogs?: ReceptionDialogEntity[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
