import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('journey_office_visits')
export class JourneyOfficeVisitEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_journey_office_visits_user')
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @Column({ name: 'visited_at', type: 'timestamptz' })
  visitedAt!: Date;

  @Column({ name: 'confirmed_by_user_id', type: 'uuid' })
  confirmedByUserId!: string;

  @Column({ type: 'text', nullable: true })
  comment!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
