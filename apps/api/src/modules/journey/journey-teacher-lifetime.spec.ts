import {
  JOURNEY_MAIN_TEACHER_LADDER_CODES,
  JOURNEY_TITLE_SEEDS,
  LEGACY_MONTHLY_TEACHER_TITLE_CODES,
} from './journey-catalog';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyTitleEntity } from './entities';

const MAIN = new Set<string>(JOURNEY_MAIN_TEACHER_LADDER_CODES);

function teacherCareerLadderTitles(): JourneyTitleEntity[] {
  return JOURNEY_TITLE_SEEDS.filter(
    (s) => s.audience === 'teacher' && MAIN.has(s.code),
  ).map(
    (seed, idx) =>
      ({
        id: `t-${idx}`,
        code: seed.code,
        audience: seed.audience,
        threshold: seed.threshold,
        sortOrder: seed.sortOrder,
        isActive: true,
        iconKey: seed.iconKey,
        title: seed.title,
        description: seed.description,
        metricKind: seed.metricKind,
      }) as JourneyTitleEntity,
  );
}

describe('Teacher Journey lifetime thresholds', () => {
  const awards = new JourneyAwardsService({} as never, {} as never);
  const titles = teacherCareerLadderTitles();

  const cases: Array<{
    count: number;
    current: string | null;
    next: string | null;
    remaining: number | null;
  }> = [
    { count: 0, current: null, next: 'teacher_panda_novice', remaining: 10 },
    { count: 9, current: null, next: 'teacher_panda_novice', remaining: 1 },
    { count: 10, current: 'teacher_panda_novice', next: 'teacher_brush_tamer', remaining: 90 },
    { count: 99, current: 'teacher_panda_novice', next: 'teacher_brush_tamer', remaining: 1 },
    { count: 100, current: 'teacher_brush_tamer', next: 'teacher_dragon_trainer', remaining: 150 },
    { count: 250, current: 'teacher_dragon_trainer', next: 'teacher_bamboo_keeper', remaining: 250 },
    { count: 500, current: 'teacher_bamboo_keeper', next: 'teacher_five_tones', remaining: 500 },
    { count: 1000, current: 'teacher_five_tones', next: 'teacher_sky_dragon', remaining: 4000 },
    { count: 5000, current: 'teacher_sky_dragon', next: 'teacher_longhua_legend', remaining: 5000 },
    { count: 10000, current: 'teacher_longhua_legend', next: null, remaining: null },
    { count: 12000, current: 'teacher_longhua_legend', next: null, remaining: null },
  ];

  it.each(cases)(
    'metric $count → current=$current next=$next remaining=$remaining',
    ({ count, current, next, remaining }) => {
      const progress = awards.resolveProgress(titles, count);
      expect(progress.currentTitle?.code ?? null).toBe(current);
      expect(progress.nextTitle?.code ?? null).toBe(next);
      expect(progress.remaining).toBe(remaining);
    },
  );

  it('catalog keeps seven unique career-ladder titles and lists legacy monthly codes', () => {
    expect(titles).toHaveLength(7);
    expect(titles.map((t) => t.threshold)).toEqual([
      10, 100, 250, 500, 1000, 5000, 10000,
    ]);
    expect(LEGACY_MONTHLY_TEACHER_TITLE_CODES).toEqual([
      'teacher_first_steps',
      'teacher_junior_mentor',
      'teacher_jade_master',
      'teacher_great_dragon',
      'teacher_jade_god',
    ]);
    expect([...JOURNEY_MAIN_TEACHER_LADDER_CODES]).toEqual(titles.map((t) => t.code));
  });
});
