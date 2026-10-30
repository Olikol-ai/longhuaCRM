import {
  LOW_LESSON_BALANCE_THRESHOLD,
  StudentsRepository,
} from './students.repository';
import { StudentEntity } from './entities/student.entity';

type Row = Pick<
  StudentEntity,
  'id' | 'name' | 'status' | 'isArchived' | 'lessonBalance'
>;

/**
 * Applies the same filters StudentsRepository passes to TypeORM for
 * dashboard / low-balance widgets (status + isArchived + balance ≤ threshold).
 */
function applyLowBalanceWhere(
  store: Row[],
  where: {
    status?: string;
    isArchived?: boolean;
    lessonBalance?: { _value?: number; value?: number };
  },
): Row[] {
  const max =
    where.lessonBalance?._value
    ?? where.lessonBalance?.value
    ?? LOW_LESSON_BALANCE_THRESHOLD;
  return store.filter(
    (row) =>
      row.status === where.status
      && row.isArchived === where.isArchived
      && Number(row.lessonBalance) <= Number(max),
  );
}

function buildRepo(rows: Row[]) {
  const store = rows.map((row) => ({ ...row }));
  const typeormRepo = {
    find: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
      applyLowBalanceWhere(store, where as never),
    ),
    count: jest.fn(async ({ where }: { where: Record<string, unknown> }) => {
      const found = applyLowBalanceWhere(store, where as never);
      return found.length;
    }),
  };

  return {
    repository: new StudentsRepository(typeormRepo as never),
    store,
    typeormRepo,
  };
}

describe('Dashboard low-balance excludes archived students (server where)', () => {
  it('findActiveWithLowBalance and count require isArchived:false at the DB where level', async () => {
    const { repository, typeormRepo } = buildRepo([]);

    await repository.findActiveWithLowBalance();
    const findWhere = typeormRepo.find.mock.calls[0][0].where as {
      status: string;
      isArchived: boolean;
    };
    expect(findWhere.status).toBe('active');
    expect(findWhere.isArchived).toBe(false);

    await repository.countActiveWithLowBalance();
    const countWhere = typeormRepo.count.mock.calls[0][0].where as {
      status: string;
      isArchived: boolean;
    };
    expect(countWhere.status).toBe('active');
    expect(countWhere.isArchived).toBe(false);
  });

  it('active with 1 lesson is listed; archived with 1 is not; restore brings them back', async () => {
    const { repository, store } = buildRepo([
      {
        id: 'active-low',
        name: 'Активный',
        status: 'active',
        isArchived: false,
        lessonBalance: 1,
      },
      {
        id: 'archived-low',
        name: 'Архивный',
        status: 'active',
        isArchived: true,
        lessonBalance: 1,
      },
      {
        id: 'active-ok',
        name: 'С запасом',
        status: 'active',
        isArchived: false,
        lessonBalance: 5,
      },
    ]);

    let rows = await repository.findActiveWithLowBalance();
    let ids = rows.map((row) => row.id);
    expect(ids).toEqual(['active-low']);
    expect(await repository.countActiveWithLowBalance()).toBe(1);

    const target = store.find((row) => row.id === 'active-low');
    expect(target).toBeDefined();
    target!.isArchived = true;

    rows = await repository.findActiveWithLowBalance();
    ids = rows.map((row) => row.id);
    expect(ids).toEqual([]);
    expect(await repository.countActiveWithLowBalance()).toBe(0);

    target!.isArchived = false;
    rows = await repository.findActiveWithLowBalance();
    ids = rows.map((row) => row.id);
    expect(ids).toEqual(['active-low']);
    expect(await repository.countActiveWithLowBalance()).toBe(1);
  });
});
