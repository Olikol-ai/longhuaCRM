import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ReceptionInquiryEntity } from './reception-inquiry.entity';
import { ReceptionMessageEntity } from './reception-message.entity';

@Entity('reception_dialogs')
export class ReceptionDialogEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_reception_dialogs_inquiry')
  @Column({ name: 'inquiry_id', type: 'uuid' })
  inquiryId!: string;

  @ManyToOne(() => ReceptionInquiryEntity, (inquiry) => inquiry.dialogs, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'inquiry_id' })
  inquiry?: ReceptionInquiryEntity;

  @Column({ name: 'telegram_user_id', type: 'varchar', length: 64 })
  telegramUserId!: string;

  @Column({ name: 'telegram_chat_id', type: 'varchar', length: 64 })
  telegramChatId!: string;

  @Column({ type: 'varchar', length: 32, default: 'open' })
  status!: 'open' | 'closed';

  @OneToMany(() => ReceptionMessageEntity, (message) => message.dialog)
  messages?: ReceptionMessageEntity[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
