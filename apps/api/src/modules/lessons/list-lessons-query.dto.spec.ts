import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListLessonsQueryDto } from './dto/list-lessons-query.dto';

async function validateQuery(input: Record<string, unknown>) {
  const dto = plainToInstance(ListLessonsQueryDto, input);
  return { dto, errors: await validate(dto) };
}

describe('ListLessonsQueryDto', () => {
  it('accepts an empty query so existing clients keep the full scoped list', async () => {
    const { dto, errors } = await validateQuery({});
    expect(errors).toHaveLength(0);
    expect(dto.from).toBeUndefined();
    expect(dto.limit).toBeUndefined();
  });

  it('accepts inclusive YYYY-MM-DD bounds and pagination', async () => {
    const { dto, errors } = await validateQuery({
      from: '2026-11-15',
      to: '2026-11-18',
      limit: '500',
      offset: '0',
    });
    expect(errors).toHaveLength(0);
    expect(dto.from).toBe('2026-11-15');
    expect(dto.to).toBe('2026-11-18');
    expect(dto.limit).toBe(500);
    expect(dto.offset).toBe(0);
  });

  it('rejects inverted or malformed dates', async () => {
    const badDate = await validateQuery({ from: '15.11.2026' });
    expect(badDate.errors.length).toBeGreaterThan(0);
  });

  it('rejects a limit above the page cap', async () => {
    const { errors } = await validateQuery({ limit: 1001 });
    expect(errors.length).toBeGreaterThan(0);
  });
});
