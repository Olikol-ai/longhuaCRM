/**
 * Civil calendar month bounds for date columns (YYYY-MM-DD), using a fixed
 * school timezone so UTC midnight does not shift the month near month edges.
 */

export const SCHOOL_TIME_ZONE = 'Europe/Moscow';

export type CalendarMonthBounds = {
  /** YYYY-MM-DD inclusive start of current month */
  currentStart: string;
  /** YYYY-MM-DD exclusive end of current month (= start of next) */
  currentEndExclusive: string;
  /** YYYY-MM-DD inclusive start of previous month */
  previousStart: string;
  /** YYYY-MM-DD exclusive end of previous month (= currentStart) */
  previousEndExclusive: string;
  /** YYYY-MM */
  currentMonth: string;
  /** YYYY-MM */
  previousMonth: string;
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Today as YYYY-MM-DD in the given IANA zone. */
export function civilTodayInTimeZone(
  now: Date = new Date(),
  timeZone: string = SCHOOL_TIME_ZONE,
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function calendarMonthBoundsFromCivilDate(
  civilDate: string,
): CalendarMonthBounds {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(civilDate).trim());
  if (!match) {
    throw new Error(`Invalid civil date: ${civilDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]); // 1-12

  const currentStart = `${year}-${pad2(month)}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const currentEndExclusive = `${nextYear}-${pad2(nextMonth)}-01`;

  const prevMonth = month === 1 ? 12 : month - 1;
  const prevYear = month === 1 ? year - 1 : year;
  const previousStart = `${prevYear}-${pad2(prevMonth)}-01`;

  return {
    currentStart,
    currentEndExclusive,
    previousStart,
    previousEndExclusive: currentStart,
    currentMonth: `${year}-${pad2(month)}`,
    previousMonth: `${prevYear}-${pad2(prevMonth)}`,
  };
}

export function calendarMonthBounds(
  now: Date = new Date(),
  timeZone: string = SCHOOL_TIME_ZONE,
): CalendarMonthBounds {
  return calendarMonthBoundsFromCivilDate(civilTodayInTimeZone(now, timeZone));
}
