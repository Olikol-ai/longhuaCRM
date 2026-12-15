import type { ReceptionInquiryStatus } from './entities/reception-inquiry.entity';

export const ADMIN_STATUS_LABEL: Record<ReceptionInquiryStatus, string> = {
  new: '🆕 Новая',
  active: '👀 В работе',
  awaiting_reply: '⏳ Ждём ответа клиента',
  closed: '✅ Обработана',
};

export function adminStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Не указано';
  return ADMIN_STATUS_LABEL[status as ReceptionInquiryStatus] ?? status;
}

export const RECEPTION_ADMIN_MENU_INTRO = [
  'Здравствуйте! 👋',
  '',
  'Это рабочий кабинет LONGHUA.',
  '',
  'Здесь вы можете просматривать заявки на обучение, отвечать новым клиентам и вести переписку с ними.',
  '',
  'Что хотите сделать?',
].join('\n');

export const RECEPTION_ADMIN_HELP = [
  'Как пользоваться кабинетом LONGHUA',
  '',
  '1. Откройте «Новые заявки», чтобы посмотреть новых клиентов.',
  '2. Нажмите «Открыть заявку», чтобы узнать подробности.',
  '3. Нажмите «Написать клиенту», чтобы ответить.',
  '4. Измените статус, когда начнёте работу с заявкой.',
  '5. Все сообщения и история сохраняются автоматически.',
].join('\n');

export const RECEPTION_ADMIN_EMPTY = {
  new: 'Пока новых заявок нет. Когда кто-нибудь захочет изучать китайский, здесь появится его обращение ❤️',
  awaiting_reply: 'Сейчас никто не ждёт вашего ответа. Отлично!',
  closed: 'Пока нет обработанных заявок.',
  all: 'Пока обращений нет.',
  active: 'Сейчас нет заявок в работе.',
} as const;

export function displayOrDash(value: string | null | undefined): string {
  const trimmed = String(value ?? '').trim();
  return trimmed ? trimmed : 'Не указано';
}
