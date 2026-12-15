export type JourneyCatalogSeed = {
  code: string;
  audience: 'teacher' | 'student' | 'special';
  threshold: number | null;
  sortOrder: number;
  iconKey: string;
  title: string;
  description: string;
};

/** Canonical LONGHUA Journey title catalog (migration + runtime ensure). */
export const JOURNEY_TITLE_SEEDS: JourneyCatalogSeed[] = [
  {
    code: 'teacher_first_steps',
    audience: 'teacher',
    threshold: 10,
    sortOrder: 10,
    iconKey: 'seedling',
    title: 'Первые шаги мастера',
    description: '10 проведённых уроков за календарный месяц',
  },
  {
    code: 'teacher_junior_mentor',
    audience: 'teacher',
    threshold: 30,
    sortOrder: 20,
    iconKey: 'mentor',
    title: 'Младший наставник',
    description: '30 проведённых уроков за календарный месяц',
  },
  {
    code: 'teacher_jade_master',
    audience: 'teacher',
    threshold: 60,
    sortOrder: 30,
    iconKey: 'jade_dragon',
    title: 'Нефритовый мастер',
    description: '60 проведённых уроков за календарный месяц',
  },
  {
    code: 'teacher_great_dragon',
    audience: 'teacher',
    threshold: 100,
    sortOrder: 40,
    iconKey: 'great_dragon',
    title: 'Великий драконий наставник',
    description: '100 проведённых уроков за календарный месяц',
  },
  {
    code: 'teacher_jade_god',
    audience: 'teacher',
    threshold: 250,
    sortOrder: 50,
    iconKey: 'jade_god',
    title: 'Нефритовый бог LONGHUA',
    description: '250 проведённых уроков за календарный месяц — легендарное достижение',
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
