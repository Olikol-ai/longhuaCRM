import { ConflictException } from '@nestjs/common';
import { TeacherPaymentsService } from './teacher-payments.service';

describe('TeacherPaymentsService accrual sync', () => {
  const repository = {
    findByLessonId: jest.fn(),
    save: jest.fn(),
    saveWithManager: jest.fn(),
  };
  const teacherAccess = {};
  const teacherRepo = {
    findOne: jest.fn(),
  };
  const lessonRepo = {};
  const monthlyPayoutRepo = {
    findOne: jest.fn(),
  };

  const service = new TeacherPaymentsService(
    repository as never,
    teacherAccess as never,
    teacherRepo as never,
    lessonRepo as never,
    monthlyPayoutRepo as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('updates existing accrual when trial duration grows 30 → 60 at rate 20', async () => {
    monthlyPayoutRepo.findOne.mockResolvedValue(null);
    teacherRepo.findOne.mockResolvedValue({ id: 't1', hourlyRate: 20 });
    repository.findByLessonId.mockResolvedValue({
      id: 'pay1',
      lessonId: 'l1',
      teacherId: 't1',
      amount: 10,
      status: 'pending',
    });
    repository.save.mockImplementation(async (row) => row);

    const result = await service.syncAccrualForCompletedLesson({
      id: 'l1',
      status: 'completed',
      teacherId: 't1',
      primaryTeacherStudentContactId: null,
      lessonType: 'trial',
      duration: 60,
      date: '2026-11-15',
    } as never);

    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pay1', amount: 20, teacherId: 't1' }),
    );
    expect(result?.amount).toBe(20);
  });

  it('updates existing accrual when trial duration shrinks 60 → 30', async () => {
    monthlyPayoutRepo.findOne.mockResolvedValue(null);
    teacherRepo.findOne.mockResolvedValue({ id: 't1', hourlyRate: 20 });
    repository.findByLessonId.mockResolvedValue({
      id: 'pay1',
      lessonId: 'l1',
      teacherId: 't1',
      amount: 20,
      status: 'pending',
    });
    repository.save.mockImplementation(async (row) => row);

    const result = await service.syncAccrualForCompletedLesson({
      id: 'l1',
      status: 'completed',
      teacherId: 't1',
      primaryTeacherStudentContactId: null,
      lessonType: 'trial',
      duration: 30,
      date: '2026-11-15',
    } as never);

    expect(result?.amount).toBe(10);
  });

  it('recalculates regular lesson 60 → 90 minutes', async () => {
    monthlyPayoutRepo.findOne.mockResolvedValue(null);
    teacherRepo.findOne.mockResolvedValue({ id: 't1', hourlyRate: 20 });
    repository.findByLessonId.mockResolvedValue({
      id: 'pay1',
      lessonId: 'l1',
      teacherId: 't1',
      amount: 20,
      status: 'pending',
    });
    repository.save.mockImplementation(async (row) => row);

    const result = await service.syncAccrualForCompletedLesson({
      id: 'l1',
      status: 'completed',
      teacherId: 't1',
      primaryTeacherStudentContactId: null,
      lessonType: 'individual',
      duration: 90,
      date: '2026-11-15',
    } as never);

    expect(result?.amount).toBe(30);
  });

  it('does not create a second accrual row on repeat sync', async () => {
    monthlyPayoutRepo.findOne.mockResolvedValue(null);
    teacherRepo.findOne.mockResolvedValue({ id: 't1', hourlyRate: 20 });
    repository.findByLessonId.mockResolvedValue({
      id: 'pay1',
      lessonId: 'l1',
      teacherId: 't1',
      amount: 20,
      status: 'pending',
    });
    repository.save.mockImplementation(async (row) => row);

    await service.syncAccrualForCompletedLesson({
      id: 'l1',
      status: 'completed',
      teacherId: 't1',
      primaryTeacherStudentContactId: null,
      lessonType: 'individual',
      duration: 60,
      date: '2026-11-15',
    } as never);

    expect(repository.save).not.toHaveBeenCalled();
  });

  it('skips non-completed and contact lessons', async () => {
    await expect(
      service.syncAccrualForCompletedLesson({
        id: 'l1',
        status: 'planned',
        teacherId: 't1',
        duration: 60,
        lessonType: 'individual',
        date: '2026-11-15',
      } as never),
    ).resolves.toBeNull();

    await expect(
      service.syncAccrualForCompletedLesson({
        id: 'l2',
        status: 'completed',
        teacherId: 't1',
        primaryTeacherStudentContactId: 'c1',
        duration: 60,
        lessonType: 'individual',
        date: '2026-11-15',
      } as never),
    ).resolves.toBeNull();

    expect(repository.findByLessonId).not.toHaveBeenCalled();
  });

  it('blocks recalculation when month payout is already paid', async () => {
    monthlyPayoutRepo.findOne.mockResolvedValue({
      id: 'payout1',
      teacherId: 't1',
      month: '2026-11',
      status: 'paid',
    });

    await expect(
      service.assertCanRecalculateLessonAccrual({
        teacherId: 't1',
        date: '2026-11-15',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
