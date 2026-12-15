import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReceptionDialogEntity } from './reception-dialog.entity';

@Entity('reception_messages')
export class ReceptionMessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_reception_messages_dialog_created')
  @Column({ name: 'dialog_id', type: 'uuid' })
  dialogId!: string;

  @ManyToOne(() => ReceptionDialogEntity, (dialog) => dialog.messages, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'dialog_id' })
  dialog?: ReceptionDialogEntity;

  /** inbound_client | outbound_admin | system */
  @Column({ type: 'varchar', length: 32 })
  direction!: string;

  @Column({ name: 'content_type', type: 'varchar', length: 32, default: 'text' })
  contentType!: string;

  @Column({ type: 'text', nullable: true })
  text!: string | null;

  @Column({ name: 'file_id', type: 'varchar', length: 255, nullable: true })
  fileId!: string | null;

  @Column({ name: 'telegram_message_id', type: 'bigint', nullable: true })
  telegramMessageId!: string | null;

  @Column({ name: 'sender_telegram_id', type: 'varchar', length: 64, nullable: true })
  senderTelegramId!: string | null;

  @Column({ name: 'delivery_status', type: 'varchar', length: 32, nullable: true })
  deliveryStatus!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
