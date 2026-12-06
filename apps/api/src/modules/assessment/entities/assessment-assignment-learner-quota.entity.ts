import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { AssessmentExamAssignmentEntity } from './assessment-exam-assignment.entity';

/**
 * Extra attempt slots granted to one learner inside one assignment.
 * Group/course assignments share one assignment row but never share these quotas.
 */
@Entity('assessment_assignment_learner_quotas')
@Unique('UQ_ASSESSMENT_ASSIGNMENT_LEARNER_QUOTA', ['assignmentId', 'userId'])
export class AssessmentAssignmentLearnerQuotaEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_ASSESSMENT_ASSIGNMENT_LEARNER_QUOTA_ASSIGNMENT')
  @Column({ name: 'assignment_id', type: 'uuid' })
  assignmentId: string;

  @ManyToOne(() => AssessmentExamAssignmentEntity, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'assignment_id' })
  assignment?: AssessmentExamAssignmentEntity;

  @Index('IDX_ASSESSMENT_ASSIGNMENT_LEARNER_QUOTA_USER')
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'extra_attempts', type: 'int', default: 0 })
  extraAttempts: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
