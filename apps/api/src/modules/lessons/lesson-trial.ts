/**
 * School trial lesson (пробное занятие).
 *
 * Teacher pay uses teachers.hourly_rate × duration_minutes / 60 when the rate is
 * set. TRIAL_LESSON_TEACHER_PAYMENT_BYN remains the fallback when hourly_rate is
 * unset (legacy / incomplete teacher profile).
 */
export const TRIAL_LESSON_TYPE = 'trial' as const;

/** Fallback teacher accrual for a completed trial when hourly_rate is unset (BYN). */
export const TRIAL_LESSON_TEACHER_PAYMENT_BYN = 10;

export function isTrialLessonType(
  lessonType: string | null | undefined,
): boolean {
  return lessonType === TRIAL_LESSON_TYPE;
}
