export type JourneyCatalogSeed = {
  code: string;
  audience: 'teacher' | 'student' | 'special';
  threshold: number | null;
  sortOrder: number;
  iconKey: string;
  title: string;
  description: string;
};

/**
 * Former monthly teacher titles — kept in DB for historical awards,
 * deactivated so they no longer drive current progress.
 */
export const LEGACY_MONTHLY_TEACHER_TITLE_CODES = [
  'teacher_first_steps',
  'teacher_junior_mentor',
  'teacher_jade_master',
  'teacher_great_dragon',
  'teacher_jade_god',
] as const;

/** Canonical LONGHUA Journey title catalog (migration + runtime ensure). */
export const JOURNEY_TITLE_SEEDS: JourneyCatalogSeed[] = [
  {
    code: 'teacher_panda_novice',
    audience: 'teacher',
    threshold: 10,
    sortOrder: 10,
    iconKey: 'panda_novice',
    title: '🐼 Панда-новичок',
    description: '10 проведённых занятий за всё время работы',
  },
  {
    code: 'teacher_brush_tamer',
    audience: 'teacher',
    threshold: 100,
    sortOrder: 20,
    iconKey: 'brush_tamer',
    title: '🥢 Укротитель кисточки',
    description: '100 проведённых занятий за всё время работы',
  },
  {
    code: 'teacher_dragon_trainer',
    audience: 'teacher',
    threshold: 250,
    sortOrder: 30,
    iconKey: 'dragon_trainer',
    title: '🐉 Дрессировщик драконов',
    description: '250 проведённых занятий за всё время работы',
  },
  {
    code: 'teacher_bamboo_keeper',
    audience: 'teacher',
    threshold: 500,
    sortOrder: 40,
    iconKey: 'bamboo_keeper',
    title: '🏮 Хранитель мудрого бамбука',
    description: '500 проведённых занятий за всё время работы',
  },
  {
    code: 'teacher_five_tones',
    audience: 'teacher',
    threshold: 1000,
    sortOrder: 50,
    iconKey: 'five_tones',
    title: '🥋 Мастер пяти тонов',
    description: '1 000 проведённых занятий за всё время работы',
  },
  {
    code: 'teacher_sky_dragon',
    audience: 'teacher',
    threshold: 5000,
    sortOrder: 60,
    iconKey: 'sky_dragon',
    title: '🐲 Повелитель небесного дракона',
    description: '5 000 проведённых занятий за всё время работы',
  },
  {
    code: 'teacher_longhua_legend',
    audience: 'teacher',
    threshold: 10000,
    sortOrder: 70,
    iconKey: 'longhua_legend',
    title: '👑 Легенда LONGHUA',
    description: '10 000 проведённых занятий за всё время работы',
  },
  {
    code: 'student_first_step',
    audience: 'student',
    threshold: 4,
    sortOrder: 10,
    iconKey: 'panda',
    title: 'Первый шаг',
    description: '4 посещённых занятия за всё время',
  },
  {
    code: 'student_bamboo_path',
    audience: 'student',
    threshold: 8,
    sortOrder: 20,
    iconKey: 'bamboo',
    title: 'Путь бамбука',
    description: '8 посещённых занятий за всё время',
  },
  {
    code: 'student_dragon_disciple',
    audience: 'student',
    threshold: 12,
    sortOrder: 30,
    iconKey: 'dragon_disciple',
    title: 'Ученик дракона',
    description: '12 посещённых занятий за всё время',
  },
  {
    code: 'student_jade_sage',
    audience: 'student',
    threshold: 20,
    sortOrder: 40,
    iconKey: 'jade_sage',
    title: 'Нефритовый мудрец',
    description: '20 посещённых занятий за всё время',
  },
  {
    code: 'student_ascended_dragon',
    audience: 'student',
    threshold: 50,
    sortOrder: 50,
    iconKey: 'ascended_dragon',
    title: 'Вознесённый дракон',
    description: '50 посещённых занятий за всё время',
  },
  {
    code: 'student_legend',
    audience: 'student',
    threshold: 100,
    sortOrder: 60,
    iconKey: 'legend',
    title: 'Легенда LONGHUA',
    description: '100 посещённых занятий за всё время',
  },
];
