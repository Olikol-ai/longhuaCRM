import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pickHighestEarnedAchievement } from './journey-highest-earned.js';

describe('pickHighestEarnedAchievement', () => {
  it('returns null when nothing earned', () => {
    assert.equal(
      pickHighestEarnedAchievement([
        { status: 'locked', title: { code: 'a', threshold: 10, sortOrder: 10 } },
      ]),
      null,
    );
    assert.equal(pickHighestEarnedAchievement([]), null);
    assert.equal(pickHighestEarnedAchievement(null), null);
  });

  it('picks single earned achievement', () => {
    const row = {
      status: 'earned',
      code: 'panda',
      title: { code: 'panda', title: 'Панда', threshold: 10, sortOrder: 10 },
    };
    assert.equal(pickHighestEarnedAchievement([row]), row);
  });

  it('prefers higher threshold over newer award date', () => {
    const low = {
      status: 'earned',
      code: 'low',
      awardedAt: '2026-12-01T00:00:00.000Z',
      title: { code: 'low', threshold: 10, sortOrder: 10 },
    };
    const high = {
      status: 'earned',
      code: 'high',
      awardedAt: '2020-01-01T00:00:00.000Z',
      title: { code: 'high', threshold: 1000, sortOrder: 70 },
    };
    assert.equal(
      pickHighestEarnedAchievement([low, high])?.code,
      'high',
    );
  });

  it('uses sortOrder when thresholds tie', () => {
    const a = {
      status: 'earned',
      code: 'a',
      title: { code: 'a', threshold: 100, sortOrder: 20 },
    };
    const b = {
      status: 'earned',
      code: 'b',
      title: { code: 'b', threshold: 100, sortOrder: 40 },
    };
    assert.equal(pickHighestEarnedAchievement([a, b])?.code, 'b');
  });

  it('ignores locked titles even with higher threshold', () => {
    const earned = {
      status: 'earned',
      code: 'mid',
      title: { code: 'mid', threshold: 100, sortOrder: 30 },
    };
    const locked = {
      status: 'locked',
      code: 'top',
      title: { code: 'top', threshold: 5000, sortOrder: 90 },
    };
    assert.equal(pickHighestEarnedAchievement([earned, locked])?.code, 'mid');
  });
});
