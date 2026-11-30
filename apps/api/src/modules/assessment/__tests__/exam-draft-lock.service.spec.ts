import { BadRequestException, ConflictException } from '@nestjs/common';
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

  it('rejects structural update of published exam', async () => {
    exams.findById.mockResolvedValue({
      id: 'e1',
      name: 'Pub',
      description: 'Old',
      status: ContentLifecycleStatus.Published,
    });
    await expect(
      service.update(
        'e1',
        { name: 'Still Pub', parts: [{ partKind: 'test', selectCount: 1, pool: [] }] },
        actor,
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.update('e1', { name: 'Still Pub', rule: { durationMinutes: 90 } }, actor),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(exams.update).not.toHaveBeenCalled();
  });

  it('allows renaming a published exam without touching structure', async () => {
    exams.findById.mockResolvedValue({
      id: 'e1',
      name: 'Old title',
      description: 'Keep me',
      status: ContentLifecycleStatus.Published,
    });
    exams.findWithStructure
      .mockResolvedValueOnce({
        id: 'e1',
        name: 'Old title',
        description: 'Keep me',
        status: ContentLifecycleStatus.Published,
        parts: [{ id: 'p1' }],
        rule: { durationMinutes: 30 },
      })
      .mockResolvedValueOnce({
        id: 'e1',
        name: 'New title',
        description: 'Keep me',
        status: ContentLifecycleStatus.Published,
        parts: [{ id: 'p1' }],
        rule: { durationMinutes: 30 },
      });
    exams.update.mockResolvedValue(undefined);

    const updated = await service.update('e1', { name: '  New title  ' }, actor);

    expect(access.assertCanManageExam).toHaveBeenCalledWith(actor, 'e1');
    expect(exams.update).toHaveBeenCalledWith('e1', { name: 'New title' });
    expect(exams.saveRule).not.toHaveBeenCalled();
    expect(parts.delete).not.toHaveBeenCalled();
    expect(updated.name).toBe('New title');
    expect(journal.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'update',
        summary: expect.stringContaining('Updated published exam meta'),
      }),
    );
  });

  it('allows updating published exam description (including clearing it)', async () => {
    exams.findById.mockResolvedValue({
      id: 'e1',
      name: 'Pub',
      description: 'Old desc',
      status: ContentLifecycleStatus.Published,
    });
    exams.findWithStructure
      .mockResolvedValueOnce({
        id: 'e1',
        name: 'Pub',
        description: 'Old desc',
        status: ContentLifecycleStatus.Published,
      })
      .mockResolvedValueOnce({
        id: 'e1',
        name: 'Pub',
        description: null,
        status: ContentLifecycleStatus.Published,
      });
    exams.update.mockResolvedValue(undefined);

    const updated = await service.update('e1', { description: '   ' }, actor);
    expect(exams.update).toHaveBeenCalledWith('e1', { description: null });
    expect(updated.description).toBeNull();
  });

  it('allows updating published exam name and description together', async () => {
    exams.findById.mockResolvedValue({
      id: 'e1',
      name: 'Old',
      description: null,
      status: ContentLifecycleStatus.Published,
    });
    exams.findWithStructure
      .mockResolvedValueOnce({
        id: 'e1',
        name: 'Old',
        description: null,
        status: ContentLifecycleStatus.Published,
      })
      .mockResolvedValueOnce({
        id: 'e1',
        name: 'New',
        description: 'Hello',
        status: ContentLifecycleStatus.Published,
      });
    exams.update.mockResolvedValue(undefined);

    const updated = await service.update(
      'e1',
      { name: 'New', description: 'Hello' },
      actor,
    );
    expect(exams.update).toHaveBeenCalledWith('e1', {
      name: 'New',
      description: 'Hello',
    });
    expect(updated.name).toBe('New');
    expect(updated.description).toBe('Hello');
  });

  it('rejects empty rename of published exam', async () => {
    exams.findById.mockResolvedValue({
      id: 'e1',
      name: 'Pub',
      description: null,
      status: ContentLifecycleStatus.Published,
    });
    await expect(service.update('e1', { name: '   ' }, actor)).rejects.toBeInstanceOf(
      BadRequestException,
    );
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
