import { ConflictException } from '@nestjs/common';
import { ExamService } from '../services/exam.service';
import { AssessmentContentGuard } from '../services/assessment-content.guard';
import { ContentLifecycleStatus } from '../enums';

describe('ExamService draft lock', () => {
  const exams = {
    findById: jest.fn(),
    findWithStructure: jest.fn(),
    update: jest.fn(),
    findRuleByExamId: jest.fn(),
    saveRule: jest.fn(),
  };
  const blocks = {};
  const questions = {};
  const assignments = {};
  const parts = { delete: jest.fn(), save: jest.fn(), create: jest.fn() };
  const poolItems = { save: jest.fn(), create: jest.fn() };
  const readingTasks = {};
  const listeningTasks = {};
  const access = {
    assertCanManageExam: jest.fn().mockResolvedValue(undefined),
  };
  const journal = { record: jest.fn().mockResolvedValue(undefined) };

  const service = new ExamService(
    exams as never,
    blocks as never,
    questions as never,
    assignments as never,
    parts as never,
    poolItems as never,
    readingTasks as never,
    listeningTasks as never,
    new AssessmentContentGuard(),
    access as never,
    journal as never,
  );

  const actor = { sub: 't1', role: 'teacher', email: 't@test.local' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects update of published exam', async () => {
    exams.findById.mockResolvedValue({
      id: 'e1',
      name: 'Pub',
      status: ContentLifecycleStatus.Published,
    });
    await expect(
      service.update('e1', { name: 'Nope' }, actor),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(exams.update).not.toHaveBeenCalled();
  });

  it('rejects rebuild of published exam', async () => {
    exams.findWithStructure.mockResolvedValue({
      id: 'e1',
      name: 'Pub',
      status: ContentLifecycleStatus.Published,
      sections: [],
    });
    await expect(service.rebuild('e1', actor)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
