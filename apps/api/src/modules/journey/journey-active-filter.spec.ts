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

  it('backfill processes all teachers in CRM (including inactive) and filters students', () => {
    const source = readFileSync(
      join(__dirname, 'journey-backfill.service.ts'),
      'utf8',
    );
    expect(source).toContain('teacherRepo.find');
    expect(source).toContain("status: Not('inactive')");
    expect(source).toContain('isArchived: false');
    expect(source).toContain('teachersWithHistory');
    // Must not be limited to active directory only.
    expect(source).not.toContain('teachersService.findActive()');
  });
});
