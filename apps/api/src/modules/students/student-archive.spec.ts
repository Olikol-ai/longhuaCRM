import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { StudentsService } from './students.service';
import { StudentEntity } from './entities/student.entity';

function actor(role: string, sub = 'admin-user') {
  return { sub, role, email: `${role}@test.local` } as never;
}

function buildService(row: Partial<StudentEntity>) {
  const stored: StudentEntity = {
    id: 'student-1',
    name: 'Тестов Ученик',
    firstName: 'Ученик',
    lastName: 'Тестов',
    email: null,
    phone: null,
    telegramId: null,
    telegramUsername: null,
    telegramConnectedAt: null,
    assignedTeacherId: 'teacher-1',
    assignedTutorId: null,
    lessonBalance: 3,
    startDate: null,
    birthday: null,
    notes: null,
    status: 'active',
    isArchived: false,
    userId: null,
    mergedIntoStudentId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...row,
  } as StudentEntity;

  const repository = {
    findById: jest.fn(async (id: string) => (id === stored.id ? { ...stored } : null)),
    update: jest.fn(async (_id: string, data: Partial<StudentEntity>) => {
      Object.assign(stored, data);
      return { ...stored };
    }),
    filter: jest.fn(async () => []),
  };

  const studentAccess = {
    isAdmin: jest.fn((a: { role: string }) => a.role === 'admin'),
    scopeStudentFilter: jest.fn(async (_a: unknown, where: Record<string, unknown>) => where),
    assertCanUpdateStudent: jest.fn(async (_a: unknown, _id: string, dto: unknown) => dto),
    assertCanReadStudent: jest.fn(async () => undefined),
    listStudentsForPayments: jest.fn(async () => []),
  };

  const service = new StudentsService(
    repository as never,
    studentAccess as never,
    {} as never,
    { findById: jest.fn(async () => null) } as never,
    {} as never,
    {} as never,
    {} as never,
    { findOne: jest.fn() } as never,
    { findOne: jest.fn() } as never,
  );

  return { service, repository, stored };
}

describe('StudentsService.setArchived', () => {
  it('archives a no-account student without clearing lesson balance or teacher', async () => {
    const { service, repository, stored } = buildService({
      lessonBalance: 5,
      assignedTeacherId: 'teacher-1',
      userId: null,
      isArchived: false,
    });

    const result = await service.setArchived(actor('admin'), 'student-1', true);

    expect(repository.update).toHaveBeenCalledWith('student-1', { isArchived: true });
    expect(result.isArchived).toBe(true);
    expect(result.lessonBalance).toBe(5);
    expect(result.assignedTeacherId).toBe('teacher-1');
    expect(stored.lessonBalance).toBe(5);
  });

  it('restores an archived no-account student', async () => {
    const { service, repository } = buildService({ isArchived: true, userId: null });

    const result = await service.setArchived(actor('admin'), 'student-1', false);

    expect(repository.update).toHaveBeenCalledWith('student-1', { isArchived: false });
    expect(result.isArchived).toBe(false);
  });

  it('refuses archive when the student has a linked user account', async () => {
    const { service, repository } = buildService({
      userId: 'user-1',
      isArchived: false,
    });

    await expect(
      service.setArchived(actor('admin'), 'student-1', true),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.update).not.toHaveBeenCalled();
  });

  it('forbids non-admin actors', async () => {
    const { service, repository } = buildService({ userId: null });

    await expect(
      service.setArchived(actor('teacher', 'teacher-user'), 'student-1', true),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.update).not.toHaveBeenCalled();
  });
});

describe('student archive source contracts', () => {
  it('exposes admin-only PATCH :id/archive on the students controller', () => {
    const src = require('fs').readFileSync(
      require('path').join(__dirname, 'students.controller.ts'),
      'utf8',
    );
    expect(src).toMatch(/@Patch\(':id\/archive'\)/);
    expect(src).toMatch(/@Roles\('admin'\)/);
    expect(src).toMatch(/setArchived/);
  });

  it('keeps registered account deactivation on users.status (not is_archived)', () => {
    const usersSrc = require('fs').readFileSync(
      require('path').join(__dirname, '../users/users.service.ts'),
      'utf8',
    );
    expect(usersSrc).toMatch(/status_change/);
    expect(usersSrc).toMatch(/row\.status = String\(dto\.status\)/);
  });
});
