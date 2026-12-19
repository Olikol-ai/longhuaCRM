import { LOW_LESSON_BALANCE_THRESHOLD, StudentsRepository } from './students.repository';

type QueryCall = {
  sql: string;
  params?: Record<string, unknown>;
};

function buildRepo() {
  const calls: QueryCall[] = [];
  const qb: {
    leftJoin: jest.Mock;
    where: jest.Mock;
    andWhere: jest.Mock;
    orderBy: jest.Mock;
    addOrderBy: jest.Mock;
    getMany: jest.Mock;
    getCount: jest.Mock;
  } = {
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn((sql: string, params?: Record<string, unknown>) => {
      calls.push({ sql, params });
      return qb;
    }),
    andWhere: jest.fn((sql: unknown, params?: Record<string, unknown>) => {
      calls.push({ sql: String(sql), params });
      return qb;
    }),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn(async () => []),
    getCount: jest.fn(async () => 0),
  };
  const typeormRepo = {
    createQueryBuilder: jest.fn(() => qb),
  };

  return {
    repository: new StudentsRepository(typeormRepo as never),
    qb,
    calls,
  };
}

function joinedSql(calls: QueryCall[]): string {
  return calls.map((call) => call.sql).join('\n');
}

describe('Dashboard low-balance eligibility (server query)', () => {
  it('find and count require active student card, not archived, and active student user', async () => {
    const { repository, qb, calls } = buildRepo();

    await repository.findActiveWithLowBalance();
    await repository.countActiveWithLowBalance();

    expect(qb.leftJoin).toHaveBeenCalled();
    const sql = joinedSql(calls);
    expect(sql).toContain('s.status = :studentStatus');
    expect(sql).toContain('s.is_archived = false');
    expect(sql).toContain('s.merged_into_student_id IS NULL');
    expect(sql).toContain('s.lesson_balance <= :maxBalance');
    expect(sql).toContain('s.user_id IS NULL');
    expect(sql).toContain('u.role = :studentRole AND u.status = :userStatus');

    const params = Object.assign({}, ...calls.map((call) => call.params ?? {}));
    expect(params.studentStatus).toBe('active');
    expect(params.studentRole).toBe('student');
    expect(params.userStatus).toBe('active');
    expect(params.maxBalance).toBe(LOW_LESSON_BALANCE_THRESHOLD);
  });
});
