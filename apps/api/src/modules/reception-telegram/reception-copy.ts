export const RECEPTION_SOURCE_DEFAULT = 'Telegram Reception';
export const RECEPTION_SOURCE_YANDEX = 'Yandex Maps';

export const LEVEL_OPTIONS = [
  { id: 'beginner', label: 'Начинающий, с нуля' },
  { id: 'basic', label: 'Есть базовые знания' },
  { id: 'continuing', label: 'Продолжаю обучение' },
  { id: 'advanced', label: 'Продвинутый' },
  { id: 'consult', label: 'Не знаю / нужна консультация' },
] as const;

export const FORMAT_OPTIONS = [
  { id: 'offline_vitebsk', label: 'Очно в Витебске' },
  { id: 'online', label: 'Онлайн' },
] as const;

export const TYPE_OPTIONS = [
  { id: 'individual', label: 'Индивидуально' },
  { id: 'group', label: 'В группе' },
  { id: 'undecided', label: 'Пока не определился' },
] as const;

export function labelFor(
  options: ReadonlyArray<{ id: string; label: string }>,
  id: string | null | undefined,
): string {
  return options.find((row) => row.id === id)?.label ?? id ?? '—';
}

export const RECEPTION_WELCOME = [
  'Здравствуйте! Это Longhua Reception 🇨🇳',
  '',
  'Мы поможем подобрать формат изучения китайского языка.',
  'Ответьте на несколько коротких вопросов — заявка попадёт к администратору.',
].join('\n');

export const RECEPTION_MENU_CLIENT = {
  startForm: '📝 Оставить заявку',
  contactAdmin: '💬 Связаться с администратором',
  cancel: '✖ Отменить',
  back: '← Назад',
  skipComment: 'Пропустить комментарий',
} as const;
