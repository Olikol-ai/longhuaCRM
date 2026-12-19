import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calendarVisibleRange, lessonRangeCacheKey } from './lessonCalendarRange.js';

describe('calendarVisibleRange', () => {
  it('week range is Monday-Sunday and includes both ends', () => {
    const range = calendarVisibleRange(new Date('2026-11-18T12:00:00'), 'week');
    assert.equal(range.from, '2026-11-16');
    assert.equal(range.to, '2026-11-22');
  });

  it('month range includes padding days from adjacent months', () => {
    const range = calendarVisibleRange(new Date('2026-11-18T12:00:00'), 'month');
    assert.equal(range.from, '2026-10-26');
    assert.equal(range.to, '2026-12-06');
  });

  it('November month range includes 15-18 November', () => {
    const range = calendarVisibleRange(new Date('2026-11-01T12:00:00'), 'month');
    assert.ok(range.from <= '2026-11-15');
    assert.ok(range.to >= '2026-11-18');
  });

  it('list view does not clamp to the current month', () => {
    const range = calendarVisibleRange(new Date('2026-11-18T12:00:00'), 'list');
    assert.equal(range.from, null);
    assert.equal(range.to, null);
    assert.equal(lessonRangeCacheKey('admin', range), 'admin:list');
  });
});
