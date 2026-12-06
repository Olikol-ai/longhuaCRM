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

  const service = new AssignmentService(
    assignments,
    exams,
    new AssessmentContentGuard(),
    {
      assertCanCreateAssignment: jest.fn().mockResolvedValue(undefined),
      assertCanManageAssignment: jest.fn().mockResolvedValue(undefined),
      assertCanReadAssignment: jest.fn(),
      filterReadableAssignments: jest.fn(async (_a, rows) => rows),
    } as never,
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

  const teacher = { sub: 'teacher-1', role: 'teacher', email: 't@test.local' };

  it('does not add an extra slot while a second attempt is still unused', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-1',
      examId: 'exam-1',
      status: AssignmentStatus.Active,
      extraAttempts: 0,
    } as never);
    exams.findRuleByExamId.mockResolvedValue({ maxAttempts: 2 } as never);
    assignments.countAttemptsForAssignment.mockResolvedValue(1);

    const result = await service.grantExtraAttempt('asg-1', teacher);

    expect(result.granted).toBe(false);
    expect(result.attemptsAllowed).toBe(2);
    expect(assignments.update).not.toHaveBeenCalled();
  });

  it('grants one extra attempt after both allocated attempts are used', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-1',
      examId: 'exam-1',
      status: AssignmentStatus.Active,
      extraAttempts: 0,
    } as never);
    exams.findRuleByExamId.mockResolvedValue({ maxAttempts: 2 } as never);
    assignments.countAttemptsForAssignment.mockResolvedValue(2);
    assignments.update.mockResolvedValue({
      id: 'asg-1',
      examId: 'exam-1',
      status: AssignmentStatus.Active,
      extraAttempts: 1,
    } as never);

    const result = await service.grantExtraAttempt('asg-1', teacher);

    expect(result.granted).toBe(true);
    expect(result.attemptsUsed).toBe(2);
    expect(result.attemptsAllowed).toBe(3);
    expect(assignments.update).toHaveBeenCalledWith('asg-1', { extraAttempts: 1 });
  });

  it('does not grant a second extra while the previous extra is unused', async () => {
    assignments.findById.mockResolvedValue({
      id: 'asg-1',
      examId: 'exam-1',
      status: AssignmentStatus.Active,
      extraAttempts: 1,
    } as never);
    exams.findRuleByExamId.mockResolvedValue({ maxAttempts: 2 } as never);
    assignments.countAttemptsForAssignment.mockResolvedValue(2);

    const result = await service.grantExtraAttempt('asg-1', teacher);

    expect(result.granted).toBe(false);
    expect(result.attemptsAllowed).toBe(3);
    expect(assignments.update).not.toHaveBeenCalled();
  });
});
