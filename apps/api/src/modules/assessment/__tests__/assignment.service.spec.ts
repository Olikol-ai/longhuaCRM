import { ConflictException } from '@nestjs/common';
import { AssignmentService } from '../services/assignment.service';
import { AssessmentContentGuard } from '../services/assessment-content.guard';
import { AssignmentStatus } from '../enums';
import {
  AssessmentAssignmentRepository,
  AssessmentExamRepository,
} from '../repositories';

describe('AssignmentService', () => {
  const assignments = {
    findById: jest.fn(),
    update: jest.fn(),
    countStartedAttemptsForAssignment: jest.fn(),
    countAttemptsForAssignment: jest.fn(),
    save: jest.fn(),
    findAll: jest.fn(),
    filterByExamId: jest.fn(),
  } as unknown as jest.Mocked<AssessmentAssignmentRepository>;

  const exams = {
    findById: jest.fn(),
    findRuleByExamId: jest.fn(),
  } as unknown as jest.Mocked<AssessmentExamRepository>;

  const attemptQuotas = {
    grantExtraAttempt: jest.fn(),
    listSnapshotsForAssignment: jest.fn(),
    getSnapshotForLearner: jest.fn(),
  };

  const service = new AssignmentService(
    assignments,
    exams,
    new AssessmentContentGuard(),
    {
      assertCanCreateAssignment: jest.fn().mockResolvedValue(undefined),
      assertCanManageAssignment: jest.fn().mockResolvedValue(undefined),
      assertCanReadAssignment: jest.fn(async (_a, id) =>
        assignments.findById(id),
      ),
      filterReadableAssignments: jest.fn(async (_a, rows) => rows),
    } as never,
    attemptQuotas as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('assignment cannot cancel with started attempt', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-1',
      status: AssignmentStatus.Active,
    } as never);
    assignments.countStartedAttemptsForAssignment.mockResolvedValue(1);

    await expect(service.cancel('asg-1', {
      sub: 'admin',
      role: 'admin',
      email: 'a@t.com',
    })).rejects.toBeInstanceOf(ConflictException);
    await expect(service.cancel('asg-1', {
      sub: 'admin',
      role: 'admin',
      email: 'a@t.com',
    })).rejects.toThrow(
      /cannot be cancelled while an Attempt is in started state/,
    );
    expect(assignments.update).not.toHaveBeenCalled();
  });

  it('delegates extra-attempt grants to the per-learner quota service', async () => {
    attemptQuotas.grantExtraAttempt.mockResolvedValue({
      granted: true,
      attemptsUsed: 2,
      attemptsAllowed: 3,
      extraAttempts: 1,
      userId: 'user-1',
      studentId: 'stu-1',
    });

    const result = await service.grantExtraAttempt(
      'asg-1',
      { sub: 'teacher-1', role: 'teacher', email: 't@test.local' },
      { studentId: 'stu-1' },
    );

    expect(attemptQuotas.grantExtraAttempt).toHaveBeenCalledWith(
      'asg-1',
      expect.objectContaining({ role: 'teacher' }),
      { studentId: 'stu-1' },
    );
    expect(result.granted).toBe(true);
    expect(result.userId).toBe('user-1');
  });

  it('keeps duplicate assignment protection but explains remaining attempts', async () => {
    exams.findById.mockResolvedValue({
      id: 'exam-1',
      status: 'published',
    } as never);
    assignments.filterByExamId.mockResolvedValue([
      {
        id: 'asg-existing',
        examId: 'exam-1',
        targetType: 'student',
        targetId: 'stu-1',
        status: AssignmentStatus.Active,
      },
    ] as never);
    attemptQuotas.listSnapshotsForAssignment.mockResolvedValue([
      {
        attemptsUsed: 1,
        attemptsAllowed: 2,
        canStartAnother: true,
        extraAttempts: 0,
      },
    ]);

    await expect(
      service.create(
        {
          examId: 'exam-1',
          targetType: 'student' as never,
          targetId: 'stu-1',
        },
        { sub: 'teacher-1', role: 'teacher', email: 't@test.local' },
      ),
    ).rejects.toThrow(/Пройти ещё раз|Осталось попыток/);
    expect(assignments.save).not.toHaveBeenCalled();
  });
});
