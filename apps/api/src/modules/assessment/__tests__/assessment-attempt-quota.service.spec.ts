import { ConflictException, ForbiddenException } from '@nestjs/common';
import { AssessmentAttemptQuotaService } from '../services/assessment-attempt-quota.service';
import { AssessmentContentGuard } from '../services/assessment-content.guard';
import { AssignmentStatus, AssignmentTargetType } from '../enums';

describe('AssessmentAttemptQuotaService per-learner quotas', () => {
  const assignments = {
    findById: jest.fn(),
  };
  const exams = {
    findRuleByExamId: jest.fn(),
  };
  const quotas = {
    findOne: jest.fn(),
    create: jest.fn((row) => row),
    save: jest.fn(async (row) => row),
    createQueryBuilder: jest.fn(),
  };
  const attempts = {
    count: jest.fn(),
  };
  const students = {
    findOne: jest.fn(),
  };
  const groupMembers = {
    find: jest.fn(),
    findOne: jest.fn(),
  };
  const enrollments = {
    find: jest.fn(),
    findOne: jest.fn(),
  };
  const access = {
    assertCanManageAssignment: jest.fn(async () => undefined),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (manager: unknown) => Promise<unknown>) => {
      const manager = {
        getRepository: (entity: { name?: string }) => {
          if (entity?.name === 'AssessmentAssignmentLearnerQuotaEntity' || entity === quotas as never) {
            return quotas;
          }
          return attempts;
        },
      };
      // Prefer matching by constructor name used in service.
      manager.getRepository = (entity: { name?: string }) => {
        const name = entity?.name || '';
        if (name.includes('LearnerQuota') || name.includes('Quota')) return quotas;
        if (name.includes('Attempt')) return attempts;
        return quotas;
      };
      return work(manager);
    }),
  };

  const service = new AssessmentAttemptQuotaService(
    assignments as never,
    exams as never,
    new AssessmentContentGuard(),
    access as never,
    quotas as never,
    attempts as never,
    students as never,
    groupMembers as never,
    enrollments as never,
    dataSource as never,
  );

  const teacher = { sub: 'teacher-1', role: 'teacher', email: 't@test.local' };

  beforeEach(() => {
    jest.clearAllMocks();
    exams.findRuleByExamId.mockResolvedValue({ maxAttempts: 2 });
    quotas.createQueryBuilder.mockReturnValue({
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        assignmentId: 'asg-group',
        userId: 'user-a',
        extraAttempts: 0,
      }),
    });
  });

  it('keeps independent remaining attempts for three learners in one group assignment', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-group',
      examId: 'exam-1',
      targetType: AssignmentTargetType.Group,
      targetId: 'group-1',
      status: AssignmentStatus.Active,
    });
    groupMembers.find.mockResolvedValue([
      { studentId: 'stu-a' },
      { studentId: 'stu-b' },
      { studentId: 'stu-c' },
    ]);
    students.findOne
      .mockResolvedValueOnce({ id: 'stu-a', userId: 'user-a' })
      .mockResolvedValueOnce({ id: 'stu-b', userId: 'user-b' })
      .mockResolvedValueOnce({ id: 'stu-c', userId: 'user-c' });
    quotas.findOne
      .mockResolvedValueOnce({ extraAttempts: 0 })
      .mockResolvedValueOnce({ extraAttempts: 0 })
      .mockResolvedValueOnce({ extraAttempts: 0 });
    attempts.count
      // A used + live
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      // B used + live
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(0)
      // C used + live
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);

    const rows = await service.listSnapshotsForAssignment('asg-group');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      userId: 'user-a',
      attemptsUsed: 1,
      attemptsAllowed: 2,
      canStartAnother: true,
    });
    expect(rows[1]).toMatchObject({
      userId: 'user-b',
      attemptsUsed: 2,
      attemptsAllowed: 2,
      canStartAnother: false,
    });
    expect(rows[2]).toMatchObject({
      userId: 'user-c',
      attemptsUsed: 0,
      attemptsAllowed: 2,
      canStartAnother: true,
    });
  });

  it('grants an extra attempt only to the requested learner', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-group',
      examId: 'exam-1',
      targetType: AssignmentTargetType.Group,
      targetId: 'group-1',
      status: AssignmentStatus.Active,
    });
    students.findOne.mockResolvedValue({ id: 'stu-a', userId: 'user-a' });
    groupMembers.findOne.mockResolvedValue({ studentId: 'stu-a', groupId: 'group-1' });
    attempts.count.mockResolvedValue(2);
    quotas.createQueryBuilder.mockReturnValue({
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        assignmentId: 'asg-group',
        userId: 'user-a',
        extraAttempts: 0,
      }),
    });
    quotas.save.mockImplementation(async (row) => row);

    const result = await service.grantExtraAttempt('asg-group', teacher, {
      studentId: 'stu-a',
    });

    expect(result.granted).toBe(true);
    expect(result.userId).toBe('user-a');
    expect(result.attemptsAllowed).toBe(3);
    expect(quotas.save).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-a', extraAttempts: 1 }),
    );
  });

  it('rejects granting to a student outside the assignment group', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-group',
      examId: 'exam-1',
      targetType: AssignmentTargetType.Group,
      targetId: 'group-1',
      status: AssignmentStatus.Active,
    });
    students.findOne.mockResolvedValue({ id: 'stu-x', userId: 'user-x' });
    groupMembers.findOne.mockResolvedValue(null);

    await expect(
      service.grantExtraAttempt('asg-group', teacher, { studentId: 'stu-x' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects self-grant even when the actor manages the assignment', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-1',
      examId: 'exam-1',
      targetType: AssignmentTargetType.Student,
      targetId: 'stu-self',
      status: AssignmentStatus.Active,
    });
    students.findOne.mockResolvedValue({
      id: 'stu-self',
      userId: 'teacher-1',
    });

    await expect(
      service.grantExtraAttempt('asg-1', teacher, { studentId: 'stu-self' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(access.assertCanManageAssignment).toHaveBeenCalled();
  });

  it('does not grant a duplicate when the learner still has unused slots', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-group',
      examId: 'exam-1',
      targetType: AssignmentTargetType.Group,
      targetId: 'group-1',
      status: AssignmentStatus.Active,
    });
    students.findOne.mockResolvedValue({ id: 'stu-a', userId: 'user-a' });
    groupMembers.findOne.mockResolvedValue({
      studentId: 'stu-a',
      groupId: 'group-1',
    });
    attempts.count.mockResolvedValue(1);
    quotas.createQueryBuilder.mockReturnValue({
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        assignmentId: 'asg-group',
        userId: 'user-a',
        extraAttempts: 0,
      }),
    });

    const result = await service.grantExtraAttempt('asg-group', teacher, {
      studentId: 'stu-a',
    });

    expect(result.granted).toBe(false);
    expect(result.extraAttempts).toBe(0);
    expect(quotas.save).not.toHaveBeenCalled();
  });

  it('assertLearnerMayStart rejects when this learner already used all slots', async () => {
    attempts.count
      .mockResolvedValueOnce(0) // no live attempt
      .mockResolvedValueOnce(2); // used slots
    quotas.createQueryBuilder.mockReturnValue({
      setLock: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue({
        assignmentId: 'asg-1',
        userId: 'user-a',
        extraAttempts: 0,
      }),
    });

    const managerWithBoth = {
      getRepository: (entity: { name?: string }) => {
        const name = entity?.name || '';
        if (name.includes('Attempt') && !name.includes('Quota')) return attempts;
        return quotas;
      },
    };

    await expect(
      service.assertLearnerMayStart(
        {
          id: 'asg-1',
          examId: 'exam-1',
        } as never,
        'user-a',
        managerWithBoth as never,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('keeps course enrollment quotas independent per learner', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-course',
      examId: 'exam-1',
      targetType: AssignmentTargetType.Course,
      targetId: 'course-1',
      status: AssignmentStatus.Active,
    });
    enrollments.find.mockResolvedValue([
      { studentId: 'stu-a' },
      { studentId: 'stu-b' },
    ]);
    students.findOne
      .mockResolvedValueOnce({ id: 'stu-a', userId: 'user-a' })
      .mockResolvedValueOnce({ id: 'stu-b', userId: 'user-b' });
    quotas.findOne
      .mockResolvedValueOnce({ extraAttempts: 0 })
      .mockResolvedValueOnce({ extraAttempts: 1 });
    attempts.count
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0);

    const rows = await service.listSnapshotsForAssignment('asg-course');
    expect(rows).toEqual([
      expect.objectContaining({
        userId: 'user-a',
        attemptsUsed: 2,
        attemptsAllowed: 2,
        canStartAnother: false,
      }),
      expect.objectContaining({
        userId: 'user-b',
        attemptsUsed: 0,
        attemptsAllowed: 3,
        canStartAnother: true,
      }),
    ]);
  });
});
