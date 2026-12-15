import { readFileSync } from 'fs';
import { join } from 'path';

describe('Journey active-subject filtering', () => {
  it('admin overview uses TeachersService.findActive and excludes inactive/archived students', () => {
    const source = readFileSync(
      join(__dirname, 'journey.service.ts'),
      'utf8',
    );
    expect(source).toContain('teachersService.findActive()');
    expect(source).toContain("status: Not('inactive')");
    expect(source).toContain('isArchived: false');
    expect(source).not.toMatch(
      /adminOverview[\s\S]*teacherRepo\.find\(\{\s*select:\s*\['id',\s*'name'\]\s*\}\)/,
    );
  });

  it('backfill processes only active teachers via findActive', () => {
    const source = readFileSync(
      join(__dirname, 'journey-backfill.service.ts'),
      'utf8',
    );
    expect(source).toContain('teachersService.findActive()');
    expect(source).toContain("status: Not('inactive')");
    expect(source).toContain('isArchived: false');
    expect(source).not.toContain("teacherRepo.find({ select: ['id', 'name'] })");
  });
});
