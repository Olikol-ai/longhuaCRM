/** Internal CRM source label (not shown as bot display name). */
export const RECEPTION_SOURCE_DEFAULT = 'Telegram LONGHUA';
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

/** Public Telegram profile fields (Bot API setMy*). */
export const RECEPTION_BOT_DISPLAY_NAME = 'Языковая студия LONGHUA';
export const RECEPTION_BOT_DESCRIPTION =
  'Официальный бот языковой студии LONGHUA. Оставьте заявку на обучение китайскому языку, расскажите о своих пожеланиях и свяжитесь с администратором студии.';
export const RECEPTION_BOT_SHORT_DESCRIPTION =
  'Официальный бот языковой студии LONGHUA — заявки и связь с администратором.';

export const RECEPTION_WELCOME = [
  'Здравствуйте! Это официальный бот языковой студии LONGHUA 🇨🇳',
  '',
  'Оставьте заявку на обучение китайскому языку, расскажите о своих пожеланиях — мы передадим её администратору студии.',
].join('\n');

export const RECEPTION_FORM_SUCCESS = [
  '✅ Спасибо! Заявка получена.',
  'Администратор языковой студии LONGHUA свяжется с вами.',
].join('\n');

export const RECEPTION_MENU_CLIENT = {
  startForm: '📝 Оставить заявку',
  contactAdmin: '💬 Связаться с администратором',
  cancel: '✖ Отменить',
  back: '← Назад',
  skipComment: 'Пропустить комментарий',
} as const;
