import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { ReceptionDialogEntity } from './reception-dialog.entity';

@Entity('reception_admin_message_refs')
@Unique('UQ_reception_admin_msg_refs', ['adminTelegramId', 'telegramMessageId'])
export class ReceptionAdminMessageRefEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'admin_telegram_id', type: 'varchar', length: 64 })
  adminTelegramId!: string;

  @Column({ name: 'telegram_message_id', type: 'bigint' })
  telegramMessageId!: string;

  @Index('IDX_reception_admin_msg_refs_dialog')
  @Column({ name: 'dialog_id', type: 'uuid' })
  dialogId!: string;

  @ManyToOne(() => ReceptionDialogEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'dialog_id' })
  dialog?: ReceptionDialogEntity;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
