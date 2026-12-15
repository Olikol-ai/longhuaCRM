import {
  calendarMonthBounds,
  calendarMonthBoundsFromCivilDate,
  civilTodayInTimeZone,
} from './calendar-month-bounds';

describe('calendarMonthBounds', () => {
  it('builds half-open intervals for mid-month', () => {
    const b = calendarMonthBoundsFromCivilDate('2026-12-15');
    expect(b).toEqual({
      currentStart: '2026-12-01',
      currentEndExclusive: '2027-01-01',
      previousStart: '2026-11-01',
      previousEndExclusive: '2026-12-01',
      currentMonth: '2026-12',
      previousMonth: '2026-11',
    });
  });

  it('handles January → previous December', () => {
    const b = calendarMonthBoundsFromCivilDate('2027-01-01');
    expect(b.currentStart).toBe('2027-01-01');
    expect(b.previousStart).toBe('2026-12-01');
    expect(b.previousMonth).toBe('2026-12');
  });

  it('uses Europe/Moscow civil date near UTC midnight', () => {
    // 2026-12-01 00:30 UTC = still 2026-12-01 03:30 Moscow
    const moscowDay = civilTodayInTimeZone(
      new Date('2026-12-01T00:30:00.000Z'),
      'Europe/Moscow',
    );
    expect(moscowDay).toBe('2026-12-01');

    // 2026-11-30 22:00 UTC = 2026-12-01 01:00 Moscow
    const rolled = civilTodayInTimeZone(
      new Date('2026-11-30T22:00:00.000Z'),
      'Europe/Moscow',
    );
    expect(rolled).toBe('2026-12-01');

    const bounds = calendarMonthBounds(
      new Date('2026-11-30T22:00:00.000Z'),
      'Europe/Moscow',
    );
    expect(bounds.currentMonth).toBe('2026-12');
    expect(bounds.previousMonth).toBe('2026-11');
  });
});
