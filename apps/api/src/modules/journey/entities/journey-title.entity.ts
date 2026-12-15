import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type JourneyAudience = 'teacher' | 'student' | 'special';

@Entity('journey_titles')
export class JourneyTitleEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('UQ_journey_titles_code', { unique: true })
  @Column({ type: 'varchar', length: 64 })
  code!: string;

  @Index('IDX_journey_titles_audience_sort')
  @Column({ type: 'varchar', length: 32 })
  audience!: JourneyAudience;

  @Column({ type: 'int', nullable: true })
  threshold!: number | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder!: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'icon_key', type: 'varchar', length: 64, nullable: true })
  iconKey!: string | null;

  @Column({ type: 'varchar', length: 255 })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
