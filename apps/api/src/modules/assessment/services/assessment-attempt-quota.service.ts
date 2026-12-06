import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { DomainAccessActor } from '../../../common/access/domain-access.types';
import { EnrollmentEntity } from '../../courses/entities/enrollment.entity';
import { GroupMemberEntity } from '../../groups/entities/group-member.entity';
import { StudentEntity } from '../../students/entities/student.entity';
import {
  AssessmentAssignmentLearnerQuotaEntity,
  AssessmentAttemptEntity,
  AssessmentExamAssignmentEntity,
} from '../entities';
import { AssignmentStatus, AssignmentTargetType, AttemptStatus } from '../enums';
import {
  AssessmentAssignmentRepository,
  AssessmentExamRepository,
} from '../repositories';
import { AssessmentContentGuard } from './assessment-content.guard';
import { AssessmentAccessService } from '../../../common/access/assessment-access.service';

export type LearnerAttemptQuotaSnapshot = {
  assignmentId: string;
  userId: string;
  studentId: string | null;
  attemptsUsed: number;
  attemptsAllowed: number;
  extraAttempts: number;
  baseAttempts: number;
  canStartAnother: boolean;
  hasLiveAttempt: boolean;
};

@Injectable()
export class AssessmentAttemptQuotaService {
  constructor(
    private readonly assignments: AssessmentAssignmentRepository,
    private readonly exams: AssessmentExamRepository,
    private readonly guard: AssessmentContentGuard,
    private readonly access: AssessmentAccessService,
    @InjectRepository(AssessmentAssignmentLearnerQuotaEntity)
    private readonly quotas: Repository<AssessmentAssignmentLearnerQuotaEntity>,
    @InjectRepository(AssessmentAttemptEntity)
    private readonly attempts: Repository<AssessmentAttemptEntity>,
    @InjectRepository(StudentEntity)
    private readonly students: Repository<StudentEntity>,
    @InjectRepository(GroupMemberEntity)
    private readonly groupMembers: Repository<GroupMemberEntity>,
    @InjectRepository(EnrollmentEntity)
    private readonly enrollments: Repository<EnrollmentEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async getExtraAttempts(
    assignmentId: string,
    userId: string,
    manager?: EntityManager,
  ): Promise<number> {
    const repo = manager
      ? manager.getRepository(AssessmentAssignmentLearnerQuotaEntity)
      : this.quotas;
    const row = await repo.findOne({ where: { assignmentId, userId } });
    return Math.max(0, Number(row?.extraAttempts) || 0);
  }

  async countUsedAttempts(
    assignmentId: string,
    userId: string,
    manager?: EntityManager,
  ): Promise<number> {
    const repo = manager
      ? manager.getRepository(AssessmentAttemptEntity)
      : this.attempts;
    return repo.count({ where: { assignmentId, userId } });
  }

  async hasLiveAttempt(
    assignmentId: string,
    userId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const repo = manager
      ? manager.getRepository(AssessmentAttemptEntity)
      : this.attempts;
    const live = await repo.count({
      where: {
        assignmentId,
        userId,
        status: AttemptStatus.Started,
      },
    });
    return live > 0;
  }

  async resolveBaseAttempts(examId: string): Promise<number> {
    const rule = await this.exams.findRuleByExamId(examId);
    return Math.max(1, Number(rule?.maxAttempts) || 1);
  }

  async getSnapshotForLearner(
    assignmentId: string,
    userId: string,
    studentId: string | null = null,
  ): Promise<LearnerAttemptQuotaSnapshot> {
    const assignment = this.guard.requireFound(
      await this.assignments.findById(assignmentId),
      'Assignment',
    );
    const base = await this.resolveBaseAttempts(assignment.examId);
    const extra = await this.getExtraAttempts(assignmentId, userId);
    const used = await this.countUsedAttempts(assignmentId, userId);
    const hasLive = await this.hasLiveAttempt(assignmentId, userId);
    const allowed = base + extra;
    return {
      assignmentId,
      userId,
      studentId,
      attemptsUsed: used,
      attemptsAllowed: allowed,
      extraAttempts: extra,
      baseAttempts: base,
      canStartAnother: !hasLive && used < allowed,
      hasLiveAttempt: hasLive,
    };
  }

  /**
   * Authoritative quota check used when starting an attempt.
   * Locks the learner quota row so concurrent starts cannot overshoot.
   */
  async assertLearnerMayStart(
    assignment: AssessmentExamAssignmentEntity,
    userId: string,
    manager: EntityManager,
  ): Promise<{ priorCount: number; allowed: number }> {
    const base = await this.resolveBaseAttempts(assignment.examId);
    await this.lockOrCreateQuotaRow(assignment.id, userId, manager);
    if (await this.hasLiveAttempt(assignment.id, userId, manager)) {
      throw new ConflictException(
        'A started Attempt already exists for this Exam',
      );
    }
    const extra = await this.getExtraAttempts(assignment.id, userId, manager);
    const allowed = base + extra;
    const priorCount = await this.countUsedAttempts(
      assignment.id,
      userId,
      manager,
    );
    if (priorCount >= allowed) {
      throw new ConflictException('Maximum attempts reached');
    }
    return { priorCount, allowed };
  }

  async grantExtraAttempt(
    assignmentId: string,
    actor: DomainAccessActor,
    input: { userId?: string | null; studentId?: string | null },
  ): Promise<{
    granted: boolean;
    attemptsUsed: number;
    attemptsAllowed: number;
    extraAttempts: number;
    userId: string;
    studentId: string | null;
    assignment: AssessmentExamAssignmentEntity;
  }> {
    await this.access.assertCanManageAssignment(actor, assignmentId);

    const assignment = this.guard.requireFound(
      await this.assignments.findById(assignmentId),
      'Assignment',
    );
    if (
      assignment.status === AssignmentStatus.Cancelled ||
      assignment.status === AssignmentStatus.Completed
    ) {
      throw new ConflictException('Assignment is already terminal');
    }

    const resolved = await this.resolveLearnerTarget(assignment, input);
    if (resolved.userId === actor.sub) {
      throw new ForbiddenException(
        'Cannot grant an extra attempt to yourself',
      );
    }
    await this.assertLearnerBelongsToAssignment(assignment, resolved.studentId);

    return this.dataSource.transaction(async (manager) => {
      const quota = await this.lockOrCreateQuotaRow(
        assignment.id,
        resolved.userId,
        manager,
      );
      const base = await this.resolveBaseAttempts(assignment.examId);
      const used = await this.countUsedAttempts(
        assignment.id,
        resolved.userId,
        manager,
      );
      const extra = Math.max(0, Number(quota.extraAttempts) || 0);
      const allowed = base + extra;

      if (used < allowed) {
        return {
          granted: false,
          attemptsUsed: used,
          attemptsAllowed: allowed,
          extraAttempts: extra,
          userId: resolved.userId,
          studentId: resolved.studentId,
          assignment,
        };
      }

      quota.extraAttempts = extra + 1;
      await manager
        .getRepository(AssessmentAssignmentLearnerQuotaEntity)
        .save(quota);

      return {
        granted: true,
        attemptsUsed: used,
        attemptsAllowed: allowed + 1,
        extraAttempts: extra + 1,
        userId: resolved.userId,
        studentId: resolved.studentId,
        assignment,
      };
    });
  }

  async listSnapshotsForAssignment(
    assignmentId: string,
  ): Promise<LearnerAttemptQuotaSnapshot[]> {
    const assignment = this.guard.requireFound(
      await this.assignments.findById(assignmentId),
      'Assignment',
    );
    const learners = await this.listLearnerTargets(assignment);
    const base = await this.resolveBaseAttempts(assignment.examId);
    const snapshots: LearnerAttemptQuotaSnapshot[] = [];
    for (const learner of learners) {
      const extra = await this.getExtraAttempts(assignmentId, learner.userId);
      const used = await this.countUsedAttempts(assignmentId, learner.userId);
      const hasLive = await this.hasLiveAttempt(assignmentId, learner.userId);
      const allowed = base + extra;
      snapshots.push({
        assignmentId,
        userId: learner.userId,
        studentId: learner.studentId,
        attemptsUsed: used,
        attemptsAllowed: allowed,
        extraAttempts: extra,
        baseAttempts: base,
        canStartAnother: !hasLive && used < allowed,
        hasLiveAttempt: hasLive,
      });
    }
    return snapshots;
  }

  private async lockOrCreateQuotaRow(
    assignmentId: string,
    userId: string,
    manager: EntityManager,
  ): Promise<AssessmentAssignmentLearnerQuotaEntity> {
    const repo = manager.getRepository(AssessmentAssignmentLearnerQuotaEntity);
    let row = await repo
      .createQueryBuilder('quota')
      .setLock('pessimistic_write')
      .where('quota.assignment_id = :assignmentId', { assignmentId })
      .andWhere('quota.user_id = :userId', { userId })
      .getOne();
    if (row) {
      return row;
    }
    try {
      row = await repo.save(
        repo.create({
          assignmentId,
          userId,
          extraAttempts: 0,
        }),
      );
    } catch {
      row = await repo
        .createQueryBuilder('quota')
        .setLock('pessimistic_write')
        .where('quota.assignment_id = :assignmentId', { assignmentId })
        .andWhere('quota.user_id = :userId', { userId })
        .getOne();
    }
    if (!row) {
      throw new ConflictException('Unable to lock learner attempt quota');
    }
    return row;
  }

  private async resolveLearnerTarget(
    assignment: AssessmentExamAssignmentEntity,
    input: { userId?: string | null; studentId?: string | null },
  ): Promise<{ userId: string; studentId: string | null }> {
    if (input.userId) {
      const student = await this.students.findOne({
        where: { userId: input.userId },
      });
      return { userId: input.userId, studentId: student?.id ?? null };
    }
    if (input.studentId) {
      const student = await this.students.findOne({
        where: { id: input.studentId },
      });
      if (!student?.userId) {
        throw new BadRequestException(
          'Student has no linked user account for attempts',
        );
      }
      return { userId: student.userId, studentId: student.id };
    }
    if (assignment.targetType === AssignmentTargetType.Student) {
      const student = await this.students.findOne({
        where: { id: assignment.targetId },
      });
      if (!student?.userId) {
        throw new BadRequestException(
          'Assignment target student has no linked user account',
        );
      }
      return { userId: student.userId, studentId: student.id };
    }
    throw new BadRequestException(
      'user_id or student_id is required for group and course assignments',
    );
  }

  private async assertLearnerBelongsToAssignment(
    assignment: AssessmentExamAssignmentEntity,
    studentId: string | null,
  ): Promise<void> {
    if (!studentId) {
      if (assignment.targetType === AssignmentTargetType.Public) {
        return;
      }
      throw new ForbiddenException('Learner is not part of this assignment');
    }
    switch (assignment.targetType) {
      case AssignmentTargetType.Student:
        if (assignment.targetId !== studentId) {
          throw new ForbiddenException('Learner is not part of this assignment');
        }
        return;
      case AssignmentTargetType.Group:
      case AssignmentTargetType.CorporateGroup: {
        const member = await this.groupMembers.findOne({
          where: { groupId: assignment.targetId, studentId },
        });
        if (!member) {
          throw new ForbiddenException('Learner is not part of this assignment');
        }
        return;
      }
      case AssignmentTargetType.Course: {
        const enrollment = await this.enrollments.findOne({
          where: { courseTemplateId: assignment.targetId, studentId },
        });
        if (!enrollment) {
          throw new ForbiddenException('Learner is not part of this assignment');
        }
        return;
      }
      default:
        throw new ForbiddenException('Learner is not part of this assignment');
    }
  }

  private async listLearnerTargets(
    assignment: AssessmentExamAssignmentEntity,
  ): Promise<Array<{ userId: string; studentId: string | null }>> {
    if (assignment.targetType === AssignmentTargetType.Student) {
      const student = await this.students.findOne({
        where: { id: assignment.targetId },
      });
      if (!student?.userId) return [];
      return [{ userId: student.userId, studentId: student.id }];
    }
    if (
      assignment.targetType === AssignmentTargetType.Group ||
      assignment.targetType === AssignmentTargetType.CorporateGroup
    ) {
      const members = await this.groupMembers.find({
        where: { groupId: assignment.targetId },
      });
      const out: Array<{ userId: string; studentId: string | null }> = [];
      for (const member of members) {
        const student = await this.students.findOne({
          where: { id: member.studentId },
        });
        if (student?.userId) {
          out.push({ userId: student.userId, studentId: student.id });
        }
      }
      return out;
    }
    if (assignment.targetType === AssignmentTargetType.Course) {
      const enrollments = await this.enrollments.find({
        where: { courseTemplateId: assignment.targetId },
      });
      const out: Array<{ userId: string; studentId: string | null }> = [];
      for (const enrollment of enrollments) {
        if (!enrollment.studentId) continue;
        const student = await this.students.findOne({
          where: { id: enrollment.studentId },
        });
        if (student?.userId) {
          out.push({ userId: student.userId, studentId: student.id });
        }
      }
      return out;
    }
    return [];
  }
}
