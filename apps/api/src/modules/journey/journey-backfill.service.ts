import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyMetricsService } from './journey-metrics.service';
import { JourneySyncService } from './journey-sync.service';
import type { JourneyMetricKind } from './entities';
import { JourneyTitleEntity } from './entities';

export type JourneyBackfillReport = {
  dryRun: boolean;
  teachersProcessed: number;
  teachersWithHistory: number;
  teacherMonthsProcessed: number;
  teacherAwardsGranted: number;
  studentsProcessed: number;
  studentAwardsGranted: number;
  /** Offline completed lessons scanned for studio visits. */
  officeLessonsScanned: number;
  /** New journey_office_visits rows created from offline lessons. */
  officeVisitsCreated: number;
  ambiguities: string[];
  byMetricKind: Record<string, number>;
};

const TEACHER_HISTORICAL_KINDS: JourneyMetricKind[] = [
  'teacher_lessons',
  'unique_students',
  'student_rebuy',
  'payout_byn',
  'teacher_tenure_months',
  'teacher_lesson_day_streak',
  'office_visits',
];

const STUDENT_HISTORICAL_KINDS: JourneyMetricKind[] = [
  'student_visits',
  'package_count',
  'package_first_4',
  'package_first_8',
  'package_first_12',
  'topup_streak',
  'student_tenure_months',
  'exam_passes',
  'exam_score_ge_70',
  'exam_failed',
  'exam_perfect',
  'exam_perfect_count',
  'homework_done',
  'homework_streak',
  'student_paws',
  'office_visits',
  // timely_cancels / reschedule_count: only post-deploy schedule events — no invented history
];

@Injectable()
export class JourneyBackfillService {
  private readonly logger = new Logger(JourneyBackfillService.name);

  constructor(
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    private readonly metrics: JourneyMetricsService,
    private readonly awards: JourneyAwardsService,
    private readonly sync: JourneySyncService,
  ) {}

  async run(options?: { dryRun?: boolean }): Promise<JourneyBackfillReport> {
    const dryRun = options?.dryRun === true;
    const report: JourneyBackfillReport = {
      dryRun,
      teachersProcessed: 0,
      teachersWithHistory: 0,
      teacherMonthsProcessed: 0,
      teacherAwardsGranted: 0,
      studentsProcessed: 0,
      studentAwardsGranted: 0,
      officeLessonsScanned: 0,
      officeVisitsCreated: 0,
      ambiguities: [],
      byMetricKind: {},
    };

    await this.awards.ensureCatalog();

    report.ambiguities.push(
      'timely_cancels/reschedule_count: история только с момента появления lesson_schedule_events — задним числом не выдумываем',
    );
    report.ambiguities.push(
      'office_visits: ручные отметки администратора + очные (offline) завершённые занятия в студии; онлайн и отсутствие не считаем; IP/GPS не используем',
    );
    report.ambiguities.push(
      'teacher_tenure_months: стаж от users.created_date; без связанного user_id tenure = 0',
    );
    report.ambiguities.push(
      'homework became_overdue_at: штамп просрочки только вперёд; стрик ДЗ считается по текущим данным',
    );

    // Materialize studio visits from confirmed offline completed lessons first,
    // so subsequent award sync sees the full office_visits metric.
    if (!dryRun) {
      const office = await this.sync.materializeHistoricalLessonOfficeVisits();
      report.officeLessonsScanned = office.lessonsScanned;
      report.officeVisitsCreated = office.visitsCreated;
    } else {
      const offlineCompleted = await this.lessonRepo.count({
        where: { lessonFormat: 'offline', status: 'completed' },
      });
      report.officeLessonsScanned = offlineCompleted;
      report.officeVisitsCreated = 0;
      report.ambiguities.push(
        `dry-run: очных завершённых занятий к проверке студии: ${offlineCompleted} (записи не создаём)`,
      );
    }

    // ALL teachers present in CRM (including inactive) — history must not be limited to active directory.
    const teachers = await this.teacherRepo.find({
      select: ['id', 'name', 'status', 'userId'],
      order: { name: 'ASC' },
    });
    const teacherTitles = await this.awards.listActiveTitles('teacher');

    for (const teacher of teachers) {
      report.teachersProcessed += 1;
      const completed = await this.metrics.countTeacherCompletedLifetime(teacher.id);
      const months = await this.metrics.listTeacherCompletedMonths(teacher.id);
      report.teacherMonthsProcessed += months.length;
      if (completed > 0 || months.length > 0) {
        report.teachersWithHistory += 1;
      }

      const granted = await this.syncSubjectMetrics({
        subjectType: 'teacher',
        subjectId: teacher.id,
        audience: 'teacher',
        userId: teacher.userId,
        titles: teacherTitles,
        kinds: TEACHER_HISTORICAL_KINDS,
        dryRun,
        report,
      });
      report.teacherAwardsGranted += granted;
    }

    const students = await this.studentRepo.find({
      select: ['id', 'name', 'userId', 'status', 'isArchived'],
      where: { status: Not('inactive'), isArchived: false },
    });
    const studentTitles = await this.awards.listActiveTitles('student');
    for (const student of students) {
      report.studentsProcessed += 1;
      const granted = await this.syncSubjectMetrics({
        subjectType: 'student',
        subjectId: student.id,
        audience: 'student',
        userId: student.userId,
        titles: studentTitles,
        kinds: STUDENT_HISTORICAL_KINDS,
        dryRun,
        report,
      });
      report.studentAwardsGranted += granted;
    }

    this.logger.log(
      `Journey backfill ${dryRun ? 'dry-run' : 'apply'}: teachers=${report.teachersProcessed} withHistory=${report.teachersWithHistory} teacherAwards=${report.teacherAwardsGranted} students=${report.studentsProcessed} studentAwards=${report.studentAwardsGranted} officeLessons=${report.officeLessonsScanned} officeVisitsCreated=${report.officeVisitsCreated}`,
    );
    return report;
  }

  private async syncSubjectMetrics(params: {
    subjectType: 'teacher' | 'student';
    subjectId: string;
    audience: 'teacher' | 'student';
    userId?: string | null;
    titles: JourneyTitleEntity[];
    kinds: JourneyMetricKind[];
    dryRun: boolean;
    report: JourneyBackfillReport;
  }): Promise<number> {
    let totalGranted = 0;
    const periodKey =
      params.subjectType === 'teacher'
        ? this.metrics.teacherPeriodKey()
        : this.metrics.studentPeriodKey();

    for (const metricKind of params.kinds) {
      if (
        metricKind === 'teacher_tenure_months' &&
        params.subjectType === 'teacher'
      ) {
        const tenure = await this.metrics.teacherTenureMonths(params.subjectId);
        if (tenure <= 0) continue;
      }

      const metricValue = await this.metrics.resolveMetric(metricKind, {
        teacherId:
          params.subjectType === 'teacher' ? params.subjectId : undefined,
        studentId:
          params.subjectType === 'student' ? params.subjectId : undefined,
        userId: params.userId ?? undefined,
      });

      const eligible = params.titles.filter(
        (t) =>
          t.metricKind === metricKind &&
          t.threshold != null &&
          t.threshold <= metricValue,
      );
      if (eligible.length === 0) continue;

      if (params.dryRun) {
        // Count only titles not yet awarded (approximate — unique constraint check).
        const existing = await this.awards.listAwards({
          subjectType: params.subjectType,
          subjectId: params.subjectId,
          periodKey,
        });
        const have = new Set(existing.map((a) => a.titleCode));
        const wouldGrant = eligible.filter((t) => !have.has(t.code)).length;
        totalGranted += wouldGrant;
        params.report.byMetricKind[metricKind] =
          (params.report.byMetricKind[metricKind] || 0) + wouldGrant;
        continue;
      }

      const awardedAtByCode: Record<string, Date | null> = {};
      for (const title of eligible) {
        if (title.threshold == null) continue;
        awardedAtByCode[title.code] = await this.resolveHistoricalAwardedAt({
          subjectType: params.subjectType,
          subjectId: params.subjectId,
          metricKind,
          threshold: title.threshold,
        });
      }

      const { granted } = await this.awards.syncThresholdAwards({
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        audience: params.audience,
        periodKey,
        metricValue,
        metricKind,
        awardedAtByCode,
        markNotified: true,
      });
      totalGranted += granted.length;
      params.report.byMetricKind[metricKind] =
        (params.report.byMetricKind[metricKind] || 0) + granted.length;

      // Correct "awarded now" timestamps from earlier failed parses — only move earlier.
      await this.awards.correctAwardedAtIfEarlier({
        subjectType: params.subjectType,
        subjectId: params.subjectId,
        periodKey,
        awardedAtByCode,
      });

      // Historical grants are markNotified — do not enqueue Telegram (no spam).
    }
    return totalGranted;
  }

  /**
   * Earliest reliably dated moment the threshold was crossed.
   * Returns null when no trustworthy timestamp exists (caller uses now only if needed —
   * we prefer earliest completed lesson / payment / payout date).
   */
  private async resolveHistoricalAwardedAt(params: {
    subjectType: 'teacher' | 'student';
    subjectId: string;
    metricKind: JourneyMetricKind;
    threshold: number;
  }): Promise<Date | null> {
    const { subjectType, subjectId, metricKind, threshold } = params;

    if (metricKind === 'teacher_lessons' && subjectType === 'teacher') {
      return this.nthTeacherCompletedAt(subjectId, threshold);
    }
    if (metricKind === 'student_visits' && subjectType === 'student') {
      return this.nthStudentVisitAt(subjectId, threshold);
    }
    if (
      (metricKind === 'package_count' ||
        metricKind === 'topup_streak' ||
        metricKind === 'package_first_4' ||
        metricKind === 'package_first_8' ||
        metricKind === 'package_first_12') &&
      subjectType === 'student'
    ) {
      return this.nthStudentPackagePaidAt(subjectId, threshold, metricKind);
    }
    if (metricKind === 'payout_byn' && subjectType === 'teacher') {
      return this.teacherPayoutReachedAt(subjectId, threshold);
    }
    if (metricKind === 'teacher_lesson_day_streak' && subjectType === 'teacher') {
      return this.teacherDayStreakReachedAt(subjectId, threshold);
    }
    if (metricKind === 'teacher_tenure_months' && subjectType === 'teacher') {
      return this.metrics.teacherTenureReachedAt(subjectId, threshold);
    }
    if (metricKind === 'office_visits') {
      return this.nthOfficeVisitAt(subjectType, subjectId, threshold);
    }
    // Unique students / rebuy / exams / homework: earliest confirming event is non-trivial;
    // leave null → sync uses "now" only for brand-new grants (idempotent; existing awards untouched).
    return null;
  }

  private async nthOfficeVisitAt(
    subjectType: 'teacher' | 'student',
    subjectId: string,
    n: number,
  ): Promise<Date | null> {
    if (n < 1) return null;
    let userId: string | null = null;
    if (subjectType === 'teacher') {
      const teacher = await this.teacherRepo.findOne({
        where: { id: subjectId },
        select: ['id', 'userId'],
      });
      userId = teacher?.userId ?? null;
    } else {
      const student = await this.studentRepo.findOne({
        where: { id: subjectId },
        select: ['id', 'userId'],
      });
      userId = student?.userId ?? null;
    }
    if (!userId) return null;
    const rows = await this.lessonRepo.query(
      `
      SELECT visited_at AS at
      FROM journey_office_visits
      WHERE user_id = $1
      ORDER BY visited_at ASC
      OFFSET $2 LIMIT 1
      `,
      [userId, n - 1],
    );
    const at = rows?.[0]?.at;
    if (!at) return null;
    const d = at instanceof Date ? at : new Date(at);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  private parseLessonDateTime(
    date: string | Date | null | undefined,
    startTime?: string | Date | null,
  ): Date | null {
    let day = '';
    if (date instanceof Date && !Number.isNaN(date.getTime())) {
      // DATE columns come back as Date at midnight UTC — use UTC Y-M-D.
      day = date.toISOString().slice(0, 10);
    } else {
      const raw = String(date || '').trim();
      const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
      day = iso ? iso[1] : '';
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;

    let rawTime = '12:00:00';
    if (startTime instanceof Date && !Number.isNaN(startTime.getTime())) {
      rawTime = startTime.toISOString().slice(11, 19);
    } else if (startTime != null) {
      rawTime = String(startTime).trim() || '12:00:00';
    }
    const match = rawTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    const hh = match ? String(Math.min(23, Number(match[1]))).padStart(2, '0') : '12';
    const mm = match ? match[2] : '00';
    const ss = match?.[3] || '00';
    const d = new Date(`${day}T${hh}:${mm}:${ss}`);
    if (Number.isNaN(d.getTime())) return null;
    return d;
  }

  private async nthTeacherCompletedAt(
    teacherId: string,
    n: number,
  ): Promise<Date | null> {
    if (n < 1) return null;
    const rows = await this.lessonRepo
      .createQueryBuilder('l')
      .select('l.date', 'date')
      .addSelect('l.start_time', 'start_time')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .orderBy('l.date', 'ASC')
      .addOrderBy('l.start_time', 'ASC')
      .offset(n - 1)
      .limit(1)
      .getRawMany<{ date: string; start_time: string }>();
    const row = rows[0];
    return this.parseLessonDateTime(row?.date, row?.start_time);
  }

  private async nthStudentVisitAt(
    studentId: string,
    n: number,
  ): Promise<Date | null> {
    if (n < 1) return null;
    const raw = await this.lessonRepo.query(
      `
      SELECT l.date AS date, l.start_time AS start_time
      FROM attendance_records a
      INNER JOIN lessons l ON l.id = a.lesson_id
      WHERE a.student_id = $1
        AND a.attendance_status IN ('attended', 'late')
        AND l.status = 'completed'
      ORDER BY l.date ASC, l.start_time ASC
      OFFSET $2 LIMIT 1
      `,
      [studentId, n - 1],
    );
    const row = raw?.[0] as { date?: string; start_time?: string } | undefined;
    return this.parseLessonDateTime(row?.date, row?.start_time);
  }

  private async nthStudentPackagePaidAt(
    studentId: string,
    n: number,
    metricKind: JourneyMetricKind,
  ): Promise<Date | null> {
    let lessonsFilter = 'p.lessons_added > 0';
    if (metricKind === 'package_first_4') lessonsFilter = 'p.lessons_added = 4';
    if (metricKind === 'package_first_8') lessonsFilter = 'p.lessons_added = 8';
    if (metricKind === 'package_first_12') lessonsFilter = 'p.lessons_added = 12';
    const raw = await this.lessonRepo.query(
      `
      SELECT COALESCE(p.paid_at, p.created_at) AS at
      FROM payments p
      WHERE p.student_id = $1
        AND p.status = 'paid'
        AND ${lessonsFilter}
      ORDER BY COALESCE(p.paid_at, p.created_at) ASC
      OFFSET $2 LIMIT 1
      `,
      [studentId, Math.max(0, n - 1)],
    );
    const at = raw?.[0]?.at;
    return at ? new Date(at) : null;
  }

  private async teacherPayoutReachedAt(
    teacherId: string,
    thresholdByn: number,
  ): Promise<Date | null> {
    const raw = await this.lessonRepo.query(
      `
      SELECT paid_at, amount
      FROM teacher_monthly_payouts
      WHERE teacher_id = $1 AND status = 'paid'
      ORDER BY paid_at ASC NULLS LAST, created_at ASC
      `,
      [teacherId],
    );
    let sum = 0;
    for (const row of raw as Array<{ paid_at: string | Date; amount: string }>) {
      sum += Number(row.amount) || 0;
      if (sum >= thresholdByn) {
        return row.paid_at ? new Date(row.paid_at) : null;
      }
    }
    return null;
  }

  private async teacherDayStreakReachedAt(
    teacherId: string,
    thresholdDays: number,
  ): Promise<Date | null> {
    const rows = await this.lessonRepo
      .createQueryBuilder('l')
      .select('DISTINCT l.date', 'd')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .orderBy('l.date', 'ASC')
      .getRawMany<{ d: string }>();
    const days = rows.map((r) => r.d).filter(Boolean);
    let cur = 0;
    let prev: Date | null = null;
    for (const day of days) {
      const next = new Date(`${day}T12:00:00Z`);
      if (prev) {
        const diff = Math.round(
          (next.getTime() - prev.getTime()) / (24 * 60 * 60 * 1000),
        );
        cur = diff === 1 ? cur + 1 : 1;
      } else {
        cur = 1;
      }
      prev = next;
      if (cur >= thresholdDays) {
        return new Date(`${day}T12:00:00`);
      }
    }
    return null;
  }
}
