import { readFileSync } from 'fs';
import { join } from 'path';

describe('Journey studio office visits', () => {
  const sync = readFileSync(
    join(__dirname, 'journey-sync.service.ts'),
    'utf8',
  );
  const catalog = readFileSync(join(__dirname, 'journey-catalog.ts'), 'utf8');
  const backfill = readFileSync(
    join(__dirname, 'journey-backfill.service.ts'),
    'utf8',
  );
  const migration = readFileSync(
    join(
      __dirname,
      '../../database/migrations/1748600000000-JourneyOfficeVisitSources.ts',
    ),
    'utf8',
  );

  it('uses offline completed lessons and attended/late attendance only', () => {
    expect(sync).toContain("lesson.lessonFormat !== 'offline'");
    expect(sync).toContain("lesson.status !== 'completed'");
    expect(sync).toContain("In(['attended', 'late'])");
    expect(sync).toContain("source: 'lesson'");
    expect(sync).toContain('materializeHistoricalLessonOfficeVisits');
  });

  it('keeps manual admin visits as source=manual', () => {
    const service = readFileSync(join(__dirname, 'journey.service.ts'), 'utf8');
    expect(service).toContain("source: 'manual'");
    expect(service).toContain('syncOfficeVisitsForUser');
  });

  it('catalog office titles are human Russian without tech jargon', () => {
    const officeBlock = catalog.slice(
      catalog.indexOf("code: 'life_office_1'"),
      catalog.indexOf("code: 'special_dragon_approves'"),
    );
    expect(officeBlock).toContain('Я видел офис. Он существует!');
    expect(officeBlock).toContain('Я прописался в офисе');
    expect(officeBlock).not.toMatch(/hire_date/);
    expect(officeBlock).toMatch(/студию LONGHUA/);
  });

  it('backfill materializes offline visits and reports award counts', () => {
    expect(backfill).toContain('materializeHistoricalLessonOfficeVisits');
    expect(backfill).toContain('officeVisitsCreated');
    expect(backfill).toContain('officeLessonsScanned');
    expect(backfill).toContain('teacherAwardsGranted');
  });

  it('migration is additive only', () => {
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS');
    expect(migration).not.toMatch(/\bDROP TABLE\b|\bDELETE FROM\b|\bTRUNCATE\b/);
    expect(migration).toContain('UQ_journey_office_visits_user_lesson');
  });
});
