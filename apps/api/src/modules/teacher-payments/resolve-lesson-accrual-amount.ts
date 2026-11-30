import {
  isTrialLessonType,
  TRIAL_LESSON_TEACHER_PAYMENT_BYN,
} from '../lessons/lesson-trial';

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function safeDurationMinutes(durationMinutes: number | null | undefined): number {
  const duration = Number(durationMinutes ?? 60);
  return Number.isFinite(duration) && duration > 0 ? duration : 60;
}

function amountFromHourlyRate(
  hourlyRate: number | null | undefined,
  durationMinutes: number,
): number {
  const rate = Number(hourlyRate ?? 0);
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 0;
  return roundMoney(safeRate * (durationMinutes / 60));
}

/**
 * Resolve teacher pay for one completed lesson.
 *
 * Architecture:
 * - Preferred SSOT = teacher_payments.amount captured at completion (positive snapshot),
 *   until an admin edits a completed lesson's duration/type/teacher and we sync the row.
 * - Regular lessons: hourly_rate × duration_minutes / 60.
 * - Trial lessons: same proportional formula when hourly_rate is set (so extending a
 *   30‑minute trial to 60 minutes doubles pay). Fallback to the historic fixed
 *   trial payout when the teacher rate is unset.
 * - Legacy / broken zero snapshots fall back to the live proportional formula.
 */
export function resolveLessonTeacherAmount(params: {
  accruedAmount: number | null | undefined;
  lessonType: string | null | undefined;
  hourlyRate: number | null | undefined;
  durationMinutes: number | null | undefined;
}): number {
  const duration = safeDurationMinutes(params.durationMinutes);

  if (isTrialLessonType(params.lessonType)) {
    const proportional = amountFromHourlyRate(params.hourlyRate, duration);
    if (proportional > 0) {
      return proportional;
    }
    return TRIAL_LESSON_TEACHER_PAYMENT_BYN;
  }

  const accruedRaw = params.accruedAmount;
  if (accruedRaw != null && Number.isFinite(Number(accruedRaw))) {
    const accrued = roundMoney(Number(accruedRaw));
    // Positive historical snapshot wins (rate changes later must not rewrite history).
    if (accrued > 0) {
      return accrued;
    }
    // accrued === 0 is a legacy gap from completing lessons while hourly_rate was 0/null.
  }

  return amountFromHourlyRate(params.hourlyRate, duration);
}

/**
 * Fresh accrual for a completed lesson (ignores any stored snapshot).
 * Used when creating or syncing teacher_payments after duration edits.
 */
export function computeFreshLessonTeacherAmount(params: {
  lessonType: string | null | undefined;
  hourlyRate: number | null | undefined;
  durationMinutes: number | null | undefined;
}): number {
  return resolveLessonTeacherAmount({
    accruedAmount: null,
    lessonType: params.lessonType,
    hourlyRate: params.hourlyRate,
    durationMinutes: params.durationMinutes,
  });
}

/**
 * Whether createForCompletedLesson should persist a row.
 * Zero non-trial accruals must not be stored — they poison later summary reads
 * (0 is treated as a real snapshot and blocks fallback to current hourly_rate).
 */
export function shouldPersistLessonTeacherAccrual(params: {
  lessonType: string | null | undefined;
  hourlyRate: number | null | undefined;
}): boolean {
  if (isTrialLessonType(params.lessonType)) {
    return true;
  }
  const hourlyRate = Number(params.hourlyRate ?? 0);
  return Number.isFinite(hourlyRate) && hourlyRate > 0;
}
