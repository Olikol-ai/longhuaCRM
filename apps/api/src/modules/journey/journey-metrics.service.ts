import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import {
  calendarMonthBounds,
  calendarMonthBoundsFromCivilDate,
} from '../../common/time/calendar-month-bounds';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { AttendanceEntity } from '../lessons/entities/attendance.entity';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TeacherMonthlyPayoutEntity } from '../teacher-payments/entities/teacher-monthly-payout.entity';
import { AssessmentResultEntity } from '../assessment/entities';
import { HomeworkAssignmentEntity } from '../homework/entities/homework-assignment.entity';
import { HomeworkAssignmentStatus } from '../homework/enums';
import {
  JourneyOfficeVisitEntity,
  JourneyStreakEntity,
  LessonScheduleEventEntity,
  JOURNEY_STUDENT_PERIOD,
  JOURNEY_TEACHER_PERIOD,
} from './entities';
import type { JourneyMetricKind } from './entities';

/** Homework is overdue 7 days after assigned_at if still not submitted. */
export const JOURNEY_HOMEWORK_OVERDUE_DAYS = 7;

@Injectable()
export class JourneyMetricsService {
  constructor(
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    @InjectRepository(AttendanceEntity)
    private readonly attendanceRepo: Repository<AttendanceEntity>,
    @InjectRepository(PaymentEntity)
    private readonly paymentRepo: Repository<PaymentEntity>,
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(TeacherMonthlyPayoutEntity)
    private readonly monthlyPayoutRepo: Repository<TeacherMonthlyPayoutEntity>,
    @InjectRepository(AssessmentResultEntity)
    private readonly assessmentResultRepo: Repository<AssessmentResultEntity>,
    @InjectRepository(HomeworkAssignmentEntity)
    private readonly homeworkAssignmentRepo: Repository<HomeworkAssignmentEntity>,
    @InjectRepository(JourneyOfficeVisitEntity)
    private readonly officeVisitRepo: Repository<JourneyOfficeVisitEntity>,
    @InjectRepository(JourneyStreakEntity)
    private readonly streakRepo: Repository<JourneyStreakEntity>,
    @InjectRepository(LessonScheduleEventEntity)
    private readonly scheduleEventRepo: Repository<LessonScheduleEventEntity>,
  ) {}

  periodKeyFromCivilDate(civilDate: string): string {
    return civilDate.slice(0, 7);
  }

  currentPeriodKey(now = new Date()): string {
    return calendarMonthBounds(now).currentMonth;
  }

  boundsForPeriodKey(periodKey: string): {
    start: string;
    endExclusive: string;
  } {
    const match = /^(\d{4})-(\d{2})$/.exec(periodKey.trim());
    if (!match) {
      throw new Error(`Invalid period key: ${periodKey}`);
    }
    const bounds = calendarMonthBoundsFromCivilDate(`${match[1]}-${match[2]}-01`);
    return {
      start: bounds.currentStart,
      endExclusive: bounds.currentEndExclusive,
    };
  }

  async countTeacherCompletedLifetime(teacherId: string): Promise<number> {
    const raw = await this.lessonRepo
      .createQueryBuilder('l')
      .select('COUNT(*)', 'cnt')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async countTeacherCompleted(
    teacherId: string,
    periodKey: string,
  ): Promise<number> {
    if (periodKey === JOURNEY_TEACHER_PERIOD || periodKey === 'lifetime') {
      return this.countTeacherCompletedLifetime(teacherId);
    }
    const { start, endExclusive } = this.boundsForPeriodKey(periodKey);
    const raw = await this.lessonRepo
      .createQueryBuilder('l')
      .select('COUNT(*)', 'cnt')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .andWhere('l.date >= :start AND l.date < :endExclusive', {
        start,
        endExclusive,
      })
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async listTeacherCompletedMonths(
    teacherId: string,
  ): Promise<Array<{ periodKey: string; count: number }>> {
    const rows = await this.lessonRepo
      .createQueryBuilder('l')
      .select(`substring(l.date::text from 1 for 7)`, 'period_key')
      .addSelect('COUNT(*)', 'cnt')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .groupBy(`substring(l.date::text from 1 for 7)`)
      .orderBy(`substring(l.date::text from 1 for 7)`, 'DESC')
      .getRawMany<{ period_key: string; cnt: string }>();

    return rows.map((row) => ({
      periodKey: row.period_key,
      count: Number(row.cnt) || 0,
    }));
  }

  async countStudentAttendedLifetime(studentId: string): Promise<number> {
    const raw = await this.attendanceRepo
      .createQueryBuilder('a')
      .innerJoin('a.lesson', 'l')
      .select('COUNT(DISTINCT a.lesson_id)', 'cnt')
      .where('a.student_id = :studentId', { studentId })
      .andWhere(`a.attendance_status IN ('attended', 'late')`)
      .andWhere(`l.status = 'completed'`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async countPaidPackages(studentId: string, lessonsCount?: number): Promise<number> {
    const qb = this.paymentRepo
      .createQueryBuilder('p')
      .select('COUNT(*)', 'cnt')
      .where('p.student_id = :studentId', { studentId })
      .andWhere(`p.status = 'paid'`)
      .andWhere('p.lessons_added > 0');
    if (lessonsCount != null) {
      qb.andWhere('p.lessons_added = :lessonsCount', { lessonsCount });
    }
    const raw = await qb.getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  /**
   * Top-up / package purchase streak.
   *
   * Production purchase gaps (median ~20d, p90 ~61d, none >90d) do not justify
   * an invented time-gap break. Until a break rule is agreed, streak = lifetime
   * count of paid package/top-up payments (lessons_added > 0), persisted on
   * journey_streaks for UI.
   */
  async refreshTopupStreak(studentId: string): Promise<number> {
    const rows = await this.paymentRepo.find({
      where: { studentId, status: 'paid' },
      order: { paidAt: 'ASC', createdAt: 'ASC' },
    });
    const paidRows = rows.filter((row) => Number(row.lessonsAdded) > 0);
    const current = paidRows.length;
    const first = paidRows[0];
    const last = paidRows[paidRows.length - 1];
    const startedAt = first
      ? new Date(first.paidAt || first.createdAt)
      : null;
    const lastEventAt = last
      ? new Date(last.paidAt || last.createdAt)
      : null;

    await this.upsertStreak({
      subjectType: 'student',
      subjectId: studentId,
      streakKind: 'topup',
      currentCount: current,
      bestCount: current,
      startedAt,
      lastEventAt,
      brokenAt: null,
    });
    return current;
  }

  private async upsertStreak(params: {
    subjectType: 'teacher' | 'student';
    subjectId: string;
    streakKind: string;
    currentCount: number;
    bestCount: number;
    startedAt?: Date | null;
    lastEventAt?: Date | null;
    brokenAt?: Date | null;
  }): Promise<void> {
    let streak = await this.streakRepo.findOne({
      where: {
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        streakKind: params.streakKind,
      },
    });
    if (!streak) {
      streak = this.streakRepo.create({
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        streakKind: params.streakKind,
        currentCount: 0,
        bestCount: 0,
      });
    }
    streak.currentCount = params.currentCount;
    streak.bestCount = Math.max(streak.bestCount || 0, params.bestCount);
    if (params.startedAt !== undefined) streak.startedAt = params.startedAt;
    if (params.lastEventAt !== undefined) streak.lastEventAt = params.lastEventAt;
    if (params.brokenAt !== undefined) streak.brokenAt = params.brokenAt;
    try {
      await this.streakRepo.save(streak);
    } catch {
      const existing = await this.streakRepo.findOne({
        where: {
          subjectType: params.subjectType,
          subjectId: params.subjectId,
          streakKind: params.streakKind,
        },
      });
      if (!existing) throw new Error('Failed to upsert journey streak');
      existing.currentCount = params.currentCount;
      existing.bestCount = Math.max(existing.bestCount || 0, params.bestCount);
      if (params.startedAt !== undefined) existing.startedAt = params.startedAt;
      if (params.lastEventAt !== undefined) {
        existing.lastEventAt = params.lastEventAt;
      }
      if (params.brokenAt !== undefined) existing.brokenAt = params.brokenAt;
      await this.streakRepo.save(existing);
    }
  }

  async countUniqueStudentsTaught(teacherId: string): Promise<number> {
    const raw = await this.attendanceRepo
      .createQueryBuilder('a')
      .innerJoin('a.lesson', 'l')
      .select('COUNT(DISTINCT a.student_id)', 'cnt')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .andWhere(`a.attendance_status IN ('attended', 'late')`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async countStudentRebuysForTeacher(teacherId: string): Promise<number> {
    const raw = await this.paymentRepo.query(
      `
      SELECT COUNT(*)::int AS cnt FROM (
        SELECT p.student_id
        FROM payments p
        WHERE p.status = 'paid'
          AND p.lessons_added > 0
          AND EXISTS (
            SELECT 1
            FROM attendance_records a
            INNER JOIN lessons l ON l.id = a.lesson_id
            WHERE a.student_id = p.student_id
              AND l.teacher_id = $1
              AND l.status = 'completed'
              AND a.attendance_status IN ('attended', 'late')
          )
        GROUP BY p.student_id
        HAVING COUNT(*) >= 2
      ) t
      `,
      [teacherId],
    );
    return Number(raw?.[0]?.cnt) || 0;
  }

  /**
   * Paid BYN SSOT = teacher_monthly_payouts (status=paid).
   * Do not sum teacher_payments (lesson accruals) — that would double-count
   * the same money once a monthly payout exists.
   */
  async sumTeacherPaidByn(teacherId: string): Promise<number> {
    const monthly = await this.monthlyPayoutRepo
      .createQueryBuilder('m')
      .select('COALESCE(SUM(m.amount), 0)', 'sum')
      .where('m.teacher_id = :teacherId', { teacherId })
      .andWhere(`m.status = 'paid'`)
      .getRawOne<{ sum: string }>();
    return Math.floor(Number(monthly?.sum) || 0);
  }

  async countTeacherPaidPayouts(teacherId: string): Promise<number> {
    const raw = await this.monthlyPayoutRepo
      .createQueryBuilder('m')
      .select('COUNT(*)', 'cnt')
      .where('m.teacher_id = :teacherId', { teacherId })
      .andWhere(`m.status = 'paid'`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async studentTenureMonths(studentId: string): Promise<number> {
    const student = await this.studentRepo.findOne({ where: { id: studentId } });
    if (!student) return 0;
    const start =
      (student as { startDate?: string | Date | null }).startDate ||
      student.createdAt;
    if (!start) return 0;
    return this.monthsBetween(new Date(start), new Date());
  }

  /**
   * Teacher tenure starts at platform registration (`users.created_date`).
   * Teachers without a linked user account have no measurable tenure (0).
   * `teachers.hire_date` is unused legacy — do not read it.
   */
  async teacherRegistrationAt(teacherId: string): Promise<Date | null> {
    const teacher = await this.teacherRepo.findOne({
      where: { id: teacherId },
      select: ['id', 'userId'],
    });
    if (!teacher?.userId) return null;
    const user = await this.userRepo.findOne({
      where: { id: teacher.userId },
      select: ['id', 'createdDate'],
    });
    if (!user?.createdDate) return null;
    const at = new Date(user.createdDate);
    return Number.isNaN(at.getTime()) ? null : at;
  }

  async teacherTenureMonths(teacherId: string): Promise<number> {
    const registeredAt = await this.teacherRegistrationAt(teacherId);
    if (!registeredAt) return 0;
    return this.monthsBetween(registeredAt, new Date());
  }

  /** Calendar moment when tenure threshold (months) was crossed, or null. */
  async teacherTenureReachedAt(
    teacherId: string,
    thresholdMonths: number,
  ): Promise<Date | null> {
    if (thresholdMonths < 1) return null;
    const registeredAt = await this.teacherRegistrationAt(teacherId);
    if (!registeredAt) return null;
    const reached = new Date(registeredAt);
    reached.setMonth(reached.getMonth() + thresholdMonths);
    if (Number.isNaN(reached.getTime())) return null;
    if (reached.getTime() > Date.now()) return null;
    return reached;
  }

  async countExamPasses(studentId: string): Promise<number> {
    const raw = await this.assessmentResultRepo
      .createQueryBuilder('r')
      .innerJoin('r.attempt', 'a')
      .select('COUNT(*)', 'cnt')
      .where('a.student_id = :studentId', { studentId })
      .andWhere(`(r.status = 'passed' OR r.passed = true)`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async countExamScoreAtLeast(studentId: string, minPercent: number): Promise<number> {
    const raw = await this.assessmentResultRepo
      .createQueryBuilder('r')
      .innerJoin('r.attempt', 'a')
      .select('COUNT(*)', 'cnt')
      .where('a.student_id = :studentId', { studentId })
      .andWhere('r.percent::numeric >= :minPercent', { minPercent })
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async countExamFailed(studentId: string): Promise<number> {
    const raw = await this.assessmentResultRepo
      .createQueryBuilder('r')
      .innerJoin('r.attempt', 'a')
      .select('COUNT(*)', 'cnt')
      .where('a.student_id = :studentId', { studentId })
      .andWhere(`(r.status = 'failed' OR (r.passed = false AND r.status <> 'pending_review' AND r.status <> 'processing'))`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async countExamPerfect(studentId: string): Promise<number> {
    return this.countExamScoreAtLeast(studentId, 100);
  }

  async countHomeworkDone(studentId: string): Promise<number> {
    await this.stampHomeworkOverdue(studentId);
    const raw = await this.homeworkAssignmentRepo
      .createQueryBuilder('h')
      .select('COUNT(*)', 'cnt')
      .where('h.student_id = :studentId', { studentId })
      .andWhere(`h.status IN ('submitted', 'checked')`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  /**
   * Consecutive completed homework streak (newest backwards by submitted_at).
   * An assignment stamped overdue breaks the streak even if later submitted.
   */
  async countHomeworkStreak(studentId: string): Promise<number> {
    await this.stampHomeworkOverdue(studentId);
    const rows = await this.homeworkAssignmentRepo.find({
      where: { studentId },
      order: { assignedAt: 'ASC' },
    });
    let streak = 0;
    let best = 0;
    for (const row of rows) {
      const done =
        row.status === HomeworkAssignmentStatus.Submitted ||
        row.status === HomeworkAssignmentStatus.Checked ||
        Boolean(row.submittedAt);
      if (row.becameOverdueAt) {
        streak = 0;
        continue;
      }
      if (done) {
        streak += 1;
        best = Math.max(best, streak);
      }
    }

    await this.upsertStreak({
      subjectType: 'student',
      subjectId: studentId,
      streakKind: 'homework',
      currentCount: streak,
      bestCount: best,
      lastEventAt: new Date(),
    });
    return streak;
  }

  async countOverdueHomework(studentId: string): Promise<number> {
    await this.stampHomeworkOverdue(studentId);
    return this.homeworkAssignmentRepo
      .createQueryBuilder('h')
      .where('h.student_id = :studentId', { studentId })
      .andWhere('h.became_overdue_at IS NOT NULL')
      .getCount();
  }

  /**
   * Composite: ≥3 exams with 60%+ and zero overdue homework stamps → 1 else 0.
   */
  async studentPawsMetric(studentId: string): Promise<number> {
    const exams = await this.countExamScoreAtLeast(studentId, 60);
    const overdue = await this.countOverdueHomework(studentId);
    return exams >= 3 && overdue === 0 ? 1 : 0;
  }

  /**
   * Stamp became_overdue_at once for assignments older than 7 days without submit.
   * Never clears an existing stamp.
   */
  async stampHomeworkOverdue(studentId: string): Promise<number> {
    const cutoff = new Date(
      Date.now() - JOURNEY_HOMEWORK_OVERDUE_DAYS * 24 * 60 * 60 * 1000,
    );
    const open = await this.homeworkAssignmentRepo.find({
      where: {
        studentId,
        becameOverdueAt: IsNull(),
      },
    });
    let n = 0;
    const now = new Date();
    for (const row of open) {
      if (row.submittedAt) continue;
      if (
        row.status === HomeworkAssignmentStatus.Submitted ||
        row.status === HomeworkAssignmentStatus.Checked
      ) {
        continue;
      }
      const assigned = new Date(row.assignedAt);
      if (assigned.getTime() > cutoff.getTime()) continue;
      row.becameOverdueAt = now;
      await this.homeworkAssignmentRepo.save(row);
      n += 1;
    }
    return n;
  }

  async countOfficeVisits(userId: string): Promise<number> {
    return this.officeVisitRepo.count({ where: { userId } });
  }

  /**
   * Timely cancel: cancel event occurred before scheduled lesson start.
   * Existing rule: free cancel of planned lessons (no balance deduct) —
   * we require occurred_at < scheduled_start_at when start is known.
   */
  async countTimelyCancels(studentId: string): Promise<number> {
    const raw = await this.scheduleEventRepo
      .createQueryBuilder('e')
      .select('COUNT(*)', 'cnt')
      .where('e.student_id = :studentId', { studentId })
      .andWhere(`e.event_type = 'cancel'`)
      .andWhere(
        `(e.scheduled_start_at IS NULL OR e.occurred_at < e.scheduled_start_at)`,
      )
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  async countReschedules(studentId: string): Promise<number> {
    return this.scheduleEventRepo.count({
      where: { studentId, eventType: 'reschedule' },
    });
  }

  /**
   * Longest current streak of consecutive calendar days with ≥1 completed lesson.
   * Planned-only days do not count.
   */
  async teacherLessonDayStreak(teacherId: string): Promise<number> {
    const rows = await this.lessonRepo
      .createQueryBuilder('l')
      .select('DISTINCT l.date', 'd')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .orderBy('l.date', 'ASC')
      .getRawMany<{ d: string }>();
    const days = rows.map((r) => r.d).filter(Boolean);
    if (days.length === 0) return 0;

    let best = 1;
    let cur = 1;
    for (let i = 1; i < days.length; i += 1) {
      const prev = new Date(`${days[i - 1]}T12:00:00Z`);
      const next = new Date(`${days[i]}T12:00:00Z`);
      const diffDays = Math.round(
        (next.getTime() - prev.getTime()) / (24 * 60 * 60 * 1000),
      );
      if (diffDays === 1) {
        cur += 1;
        best = Math.max(best, cur);
      } else {
        cur = 1;
      }
    }

    // Current streak ending at the latest completed day (if contiguous to today or last day).
    let currentEnding = 1;
    for (let i = days.length - 1; i > 0; i -= 1) {
      const prev = new Date(`${days[i - 1]}T12:00:00Z`);
      const next = new Date(`${days[i]}T12:00:00Z`);
      const diffDays = Math.round(
        (next.getTime() - prev.getTime()) / (24 * 60 * 60 * 1000),
      );
      if (diffDays === 1) currentEnding += 1;
      else break;
    }

    await this.upsertStreak({
      subjectType: 'teacher',
      subjectId: teacherId,
      streakKind: 'lesson_days',
      currentCount: currentEnding,
      bestCount: Math.max(best, currentEnding),
      lastEventAt: new Date(),
    });
    return Math.max(best, currentEnding);
  }

  /**
   * Resolve distinct metric_kind values used by the given titles.
   */
  async resolveAllMetricsForTitles(
    audience: 'teacher' | 'student',
    subjectId: string,
    titles: Array<{ metricKind: JourneyMetricKind }>,
    userId?: string | null,
  ): Promise<Partial<Record<JourneyMetricKind, number>>> {
    const kinds = [
      ...new Set(
        titles
          .map((t) => t.metricKind)
          .filter((k) => k && k !== 'manual_only'),
      ),
    ];
    const params =
      audience === 'teacher'
        ? { teacherId: subjectId, userId: userId ?? undefined }
        : { studentId: subjectId, userId: userId ?? undefined };
    const out: Partial<Record<JourneyMetricKind, number>> = {};
    for (const kind of kinds) {
      out[kind] = await this.resolveMetric(kind, params);
    }
    return out;
  }

  async listStreaksForSubject(
    subjectType: 'teacher' | 'student',
    subjectId: string,
  ): Promise<
    Array<{
      streakKind: string;
      currentCount: number;
      bestCount: number;
      startedAt: Date | null;
      lastEventAt: Date | null;
      brokenAt: Date | null;
    }>
  > {
    const rows = await this.streakRepo.find({
      where: { subjectType, subjectId },
      order: { streakKind: 'ASC' },
    });
    return rows.map((r) => ({
      streakKind: r.streakKind,
      currentCount: r.currentCount,
      bestCount: r.bestCount,
      startedAt: r.startedAt,
      lastEventAt: r.lastEventAt,
      brokenAt: r.brokenAt,
    }));
  }

  async resolveMetric(
    kind: JourneyMetricKind,
    params: { teacherId?: string; studentId?: string; userId?: string },
  ): Promise<number> {
    switch (kind) {
      case 'teacher_lessons':
        return params.teacherId
          ? this.countTeacherCompletedLifetime(params.teacherId)
          : 0;
      case 'student_visits':
        return params.studentId
          ? this.countStudentAttendedLifetime(params.studentId)
          : 0;
      case 'package_count':
        return params.studentId ? this.countPaidPackages(params.studentId) : 0;
      case 'package_first_4':
        return params.studentId
          ? this.countPaidPackages(params.studentId, 4)
          : 0;
      case 'package_first_8':
        return params.studentId
          ? this.countPaidPackages(params.studentId, 8)
          : 0;
      case 'package_first_12':
        return params.studentId
          ? this.countPaidPackages(params.studentId, 12)
          : 0;
      case 'topup_streak':
        return params.studentId ? this.refreshTopupStreak(params.studentId) : 0;
      case 'unique_students':
        return params.teacherId
          ? this.countUniqueStudentsTaught(params.teacherId)
          : 0;
      case 'student_rebuy':
        return params.teacherId
          ? this.countStudentRebuysForTeacher(params.teacherId)
          : 0;
      case 'payout_byn':
        return params.teacherId ? this.sumTeacherPaidByn(params.teacherId) : 0;
      case 'student_tenure_months':
        return params.studentId ? this.studentTenureMonths(params.studentId) : 0;
      case 'teacher_tenure_months':
        return params.teacherId ? this.teacherTenureMonths(params.teacherId) : 0;
      case 'exam_passes':
        return params.studentId ? this.countExamPasses(params.studentId) : 0;
      case 'exam_score_ge_70':
        return params.studentId
          ? this.countExamScoreAtLeast(params.studentId, 70)
          : 0;
      case 'exam_failed':
        return params.studentId ? this.countExamFailed(params.studentId) : 0;
      case 'exam_perfect':
      case 'exam_perfect_count':
        return params.studentId ? this.countExamPerfect(params.studentId) : 0;
      case 'homework_done':
        return params.studentId ? this.countHomeworkDone(params.studentId) : 0;
      case 'homework_streak':
        return params.studentId ? this.countHomeworkStreak(params.studentId) : 0;
      case 'student_paws':
        return params.studentId ? this.studentPawsMetric(params.studentId) : 0;
      case 'timely_cancels':
        return params.studentId ? this.countTimelyCancels(params.studentId) : 0;
      case 'reschedule_count':
        return params.studentId ? this.countReschedules(params.studentId) : 0;
      case 'teacher_lesson_day_streak':
        return params.teacherId
          ? this.teacherLessonDayStreak(params.teacherId)
          : 0;
      case 'office_visits':
        return params.userId ? this.countOfficeVisits(params.userId) : 0;
      case 'manual_only':
        return 0;
      default:
        return 0;
    }
  }

  private monthsBetween(from: Date, to: Date): number {
    const years = to.getFullYear() - from.getFullYear();
    const months = to.getMonth() - from.getMonth();
    let total = years * 12 + months;
    if (to.getDate() < from.getDate()) total -= 1;
    return Math.max(0, total);
  }

  studentPeriodKey(): string {
    return JOURNEY_STUDENT_PERIOD;
  }

  teacherPeriodKey(): string {
    return JOURNEY_TEACHER_PERIOD;
  }
}
