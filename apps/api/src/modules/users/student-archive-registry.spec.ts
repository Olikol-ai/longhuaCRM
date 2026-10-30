import { StudentEntity } from '../students/entities/student.entity';
import { studentProfileToRegistryItem } from './student-profile.registry';
import { UserRegistryService } from './user-registry.service';

describe('studentProfileToRegistryItem archive fields', () => {
  it('marks active no-account profiles as profile_active', () => {
    const item = studentProfileToRegistryItem(
      {
        id: 's1',
        name: 'Иванов Иван',
        firstName: 'Иван',
        lastName: 'Иванов',
        email: null,
        phone: null,
        lessonBalance: 2,
        assignedTeacherId: null,
        status: 'active',
        isArchived: false,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      } as StudentEntity,
      null,
    );

    expect(item.account_status).toBe('no_account');
    expect(item.display_status).toBe('profile_active');
    expect(item.is_archived).toBe(false);
  });

  it('marks archived no-account profiles as archived', () => {
    const item = studentProfileToRegistryItem(
      {
        id: 's2',
        name: 'Петров Пётр',
        firstName: 'Пётр',
        lastName: 'Петров',
        email: null,
        phone: null,
        lessonBalance: 0,
        assignedTeacherId: null,
        status: 'active',
        isArchived: true,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      } as StudentEntity,
      null,
    );

    expect(item.display_status).toBe('archived');
    expect(item.is_archived).toBe(true);
    expect(item.account_status).toBe('no_account');
  });
});

describe('UserRegistryService archiveStatus query contract', () => {
  it('applies is_archived filters for active / archived / all', async () => {
    const andWhere = jest.fn().mockReturnThis();
    const where = jest.fn().mockReturnThis();
    const qb: Record<string, jest.Mock> = {
      where,
      andWhere,
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      clone: jest.fn(),
      getCount: jest.fn(async () => 0),
      getMany: jest.fn(async () => []),
    };
    qb.clone.mockReturnValue(qb);

    const studentRepo = {
      createQueryBuilder: jest.fn(() => qb),
      findOne: jest.fn(),
    };

    const service = new UserRegistryService(
      { createQueryBuilder: jest.fn() } as never,
      { createQueryBuilder: jest.fn() } as never,
      studentRepo as never,
      { createQueryBuilder: jest.fn(), findOne: jest.fn() } as never,
    );

    // Force student_profile-only path so user/pending query builders are unused.
    const profileOnly = {
      roles: 'student',
      accountStatuses: 'no_account',
      page: 1,
      limit: 25,
    } as const;

    await service.query({ ...profileOnly, archiveStatus: 'active' });
    expect(andWhere.mock.calls.some((args) => String(args[0]).includes('is_archived = false'))).toBe(
      true,
    );

    andWhere.mockClear();
    await service.query({ ...profileOnly, archiveStatus: 'archived' });
    expect(andWhere.mock.calls.some((args) => String(args[0]).includes('is_archived = true'))).toBe(
      true,
    );

    andWhere.mockClear();
    await service.query({ ...profileOnly, archiveStatus: 'all' });
    expect(
      andWhere.mock.calls.some((args) => String(args[0]).includes('is_archived')),
    ).toBe(false);
  });
});
