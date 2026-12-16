/** @jest-environment node */
import { readFileSync } from 'fs';
import { join } from 'path';

describe('Journey teacher tenure from user registration', () => {
  it('metrics use users.created_date and never hire_date', () => {
    const source = readFileSync(
      join(__dirname, 'journey-metrics.service.ts'),
      'utf8',
    );
    expect(source).toContain('teacherRegistrationAt');
    expect(source).toContain('createdDate');
    expect(source).toContain('teacherTenureReachedAt');
    expect(source).not.toMatch(/teacher\?\.hireDate|hireDate\)/);
    expect(source).not.toContain('teacher.hireDate');
  });

  it('catalog tenure descriptions reference registration, not hire_date', () => {
    const catalog = readFileSync(join(__dirname, 'journey-catalog.ts'), 'utf8');
    expect(catalog).toContain('Один год с момента регистрации в LONGHUA');
    expect(catalog).toContain('Два года вместе с LONGHUA');
    expect(catalog).not.toMatch(/hire_date/);
    expect(catalog).not.toMatch(/только completed/i);
  });

  it('backfill resolves tenure awardedAt from registration', () => {
    const source = readFileSync(
      join(__dirname, 'journey-backfill.service.ts'),
      'utf8',
    );
    expect(source).toContain('teacherTenureReachedAt');
    expect(source).toContain('users.created_date');
    expect(source).not.toContain('hireDate');
  });

  it('monthsBetween clamps and respects day-of-month boundary', () => {
    // Pure calendar math mirror of JourneyMetricsService.monthsBetween
    const monthsBetween = (from: Date, to: Date): number => {
      const years = to.getFullYear() - from.getFullYear();
      const months = to.getMonth() - from.getMonth();
      let total = years * 12 + months;
      if (to.getDate() < from.getDate()) total -= 1;
      return Math.max(0, total);
    };

    expect(
      monthsBetween(new Date('2026-01-15T12:00:00'), new Date('2026-02-14T12:00:00')),
    ).toBe(0);
    expect(
      monthsBetween(new Date('2026-01-15T12:00:00'), new Date('2026-02-15T12:00:00')),
    ).toBe(1);
    expect(
      monthsBetween(new Date('2026-01-15T12:00:00'), new Date('2026-07-15T12:00:00')),
    ).toBe(6);
  });
});
