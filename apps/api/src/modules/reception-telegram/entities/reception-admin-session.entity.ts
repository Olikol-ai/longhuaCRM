import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReceptionDialogEntity } from './reception-dialog.entity';

@Entity('reception_admin_sessions')
export class ReceptionAdminSessionEntity {
  @PrimaryColumn({ name: 'admin_telegram_id', type: 'varchar', length: 64 })
  adminTelegramId!: string;

  @Column({ name: 'active_dialog_id', type: 'uuid', nullable: true })
  activeDialogId!: string | null;

  @ManyToOne(() => ReceptionDialogEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'active_dialog_id' })
  activeDialog?: ReceptionDialogEntity | null;

  /** idle | list | dialog | awaiting_reply | awaiting_note | awaiting_search */
  @Column({ type: 'varchar', length: 64, default: 'idle' })
  mode!: string;

  @Column({ name: 'list_filter', type: 'varchar', length: 32, default: 'new' })
  listFilter!: string;

  @Column({ name: 'list_page', type: 'int', default: 0 })
  listPage!: number;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
