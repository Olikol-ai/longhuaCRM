import {
  endOfMonth,
  endOfWeek,
  format,
  startOfMonth,
  startOfWeek,
} from 'date-fns';

const YMD = 'yyyy-MM-dd';

/**
 * Inclusive visible calendar range.
 * Month view includes the leading/trailing days of adjacent months
 * so boundary lessons are not dropped.
 *
 * List view returns null bounds: the work list needs planned lessons
 * outside the current month, including overdue rows.
 */
export function calendarVisibleRange(currentDate, viewMode) {
  const date = currentDate instanceof Date ? currentDate : new Date(currentDate);
  if (viewMode === 'list') {
    return { viewMode, from: null, to: null };
  }

  if (viewMode === 'week') {
    const start = startOfWeek(date, { weekStartsOn: 1 });
    const end = endOfWeek(date, { weekStartsOn: 1 });
    return {
      viewMode,
      from: format(start, YMD),
      to: format(end, YMD),
    };
  }

  const start = startOfWeek(startOfMonth(date), { weekStartsOn: 1 });
  const end = endOfWeek(endOfMonth(date), { weekStartsOn: 1 });
  return {
    viewMode: viewMode || 'month',
    from: format(start, YMD),
    to: format(end, YMD),
  };
}

export function lessonRangeCacheKey(prefix, range) {
  if (!range || range.viewMode === 'list' || !range.from || !range.to) {
    return `${prefix}:list`;
  }
  return `${prefix}:${range.viewMode}:${range.from}:${range.to}`;
}
