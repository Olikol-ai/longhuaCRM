import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import { AttendanceEntity } from '../lessons/entities/attendance.entity';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyMetricsService } from './journey-metrics.service';
import { JourneyNotifyService } from './journey-notify.service';
import type { JourneyMetricKind, LessonScheduleEventType } from './entities';
import {
  JourneyOfficeVisitEntity,
  LessonScheduleEventEntity,
} from './entities';

@Injectable()
export class JourneySyncService {
  private readonly logger = new Logger(JourneySyncService.name);

  constructor(
    private readonly metrics: JourneyMetricsService,
    private readonly awards: JourneyAwardsService,
    private readonly notify: JourneyNotifyService,
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
    @InjectRepository(LessonScheduleEventEntity)
    private readonly scheduleEventRepo: Repository<LessonScheduleEventEntity>,
    @InjectRepository(JourneyOfficeVisitEntity)
    private readonly officeVisitRepo: Repository<JourneyOfficeVisitEntity>,
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    @InjectRepository(AttendanceEntity)
    private readonly attendanceRepo: Repository<AttendanceEntity>,
  ) {}

  private async grantAndNotify(params: {
    subjectType: 'teacher' | 'student';
    subjectId: string;
    audience: 'teacher' | 'student';
    metricKind: JourneyMetricKind;
    metricValue: number;
  }): Promise<{ granted: number; skipped: number }> {
    const { granted, skipped } = await this.awards.syncThresholdAwards({
      subjectType: params.subjectType,
      subjectId: params.subjectId,
      audience: params.audience,
      periodKey:
        params.subjectType === 'teacher'
          ? this.metrics.teacherPeriodKey()
          : this.metrics.studentPeriodKey(),
      metricValue: params.metricValue,
      metricKind: params.metricKind,
    });
    if (granted.length) {
      await this.notify.enqueueAwards(granted.map((g) => g.id));
      void this.notify.processPending().catch((err) => {
        this.logger.warn(`Journey notify flush failed: ${(err as Error).message}`);
      });
    }
    return { granted: granted.length, skipped };
  }

  async syncTeacherLifetime(teacherId: string): Promise<void> {
    const metricValue = await this.metrics.countTeacherCompletedLifetime(teacherId);
    await this.grantAndNotify({
      subjectType: 'teacher',
      subjectId: teacherId,
      audience: 'teacher',
      metricKind: 'teacher_lessons',
      metricValue,
    });
    const unique = await this.metrics.countUniqueStudentsTaught(teacherId);
    await this.grantAndNotify({
      subjectType: 'teacher',
      subjectId: teacherId,
      audience: 'teacher',
      metricKind: 'unique_students',
      metricValue: unique,
    });
    const rebuy = await this.metrics.countStudentRebuysForTeacher(teacherId);
    await this.grantAndNotify({
      subjectType: 'teacher',
      subjectId: teacherId,
      audience: 'teacher',
      metricKind: 'student_rebuy',
      metricValue: rebuy,
    });
    const tenure = await this.metrics.teacherTenureMonths(teacherId);
    if (tenure > 0) {
      await this.grantAndNotify({
        subjectType: 'teacher',
        subjectId: teacherId,
        audience: 'teacher',
        metricKind: 'teacher_tenure_months',
        metricValue: tenure,
      });
    }
    const dayStreak = await this.metrics.teacherLessonDayStreak(teacherId);
    await this.grantAndNotify({
      subjectType: 'teacher',
      subjectId: teacherId,
      audience: 'teacher',
      metricKind: 'teacher_lesson_day_streak',
      metricValue: dayStreak,
    });
  }

  async syncTeacherPeriod(teacherId: string, _periodKey: string): Promise<void> {
    await this.syncTeacherLifetime(teacherId);
  }

  async syncStudentLifetime(studentId: string): Promise<void> {
    const metricValue = await this.metrics.countStudentAttendedLifetime(studentId);
    await this.grantAndNotify({
      subjectType: 'student',
      subjectId: studentId,
      audience: 'student',
      metricKind: 'student_visits',
      metricValue,
    });
    const tenure = await this.metrics.studentTenureMonths(studentId);
    await this.grantAndNotify({
      subjectType: 'student',
      subjectId: studentId,
      audience: 'student',
      metricKind: 'student_tenure_months',
      metricValue: tenure,
    });
    const timely = await this.metrics.countTimelyCancels(studentId);
    await this.grantAndNotify({
      subjectType: 'student',
      subjectId: studentId,
      audience: 'student',
      metricKind: 'timely_cancels',
      metricValue: timely,
    });
    const reschedules = await this.metrics.countReschedules(studentId);
    await this.grantAndNotify({
      subjectType: 'student',
      subjectId: studentId,
      audience: 'student',
      metricKind: 'reschedule_count',
      metricValue: reschedules,
    });
  }

  async syncStudentPayments(studentId: string): Promise<void> {
    const kinds: JourneyMetricKind[] = [
      'package_count',
      'package_first_4',
      'package_first_8',
      'package_first_12',
      'topup_streak',
    ];
    for (const metricKind of kinds) {
      const metricValue = await this.metrics.resolveMetric(metricKind, {
        studentId,
      });
      await this.grantAndNotify({
        subjectType: 'student',
        subjectId: studentId,
        audience: 'student',
        metricKind,
        metricValue,
      });
    }
  }

  async syncTeacherPayouts(teacherId: string): Promise<void> {
    const sum = await this.metrics.sumTeacherPaidByn(teacherId);
    await this.grantAndNotify({
      subjectType: 'teacher',
      subjectId: teacherId,
      audience: 'teacher',
      metricKind: 'payout_byn',
      metricValue: sum,
    });
  }

  async syncStudentLearning(studentId: string): Promise<void> {
    const learningKinds: JourneyMetricKind[] = [
      'exam_passes',
      'exam_score_ge_70',
      'exam_failed',
      'exam_perfect',
      'exam_perfect_count',
      'homework_done',
      'homework_streak',
      'student_paws',
    ];
    for (const metricKind of learningKinds) {
      const metricValue = await this.metrics.resolveMetric(metricKind, {
        studentId,
      });
      await this.grantAndNotify({
        subjectType: 'student',
        subjectId: studentId,
        audience: 'student',
        metricKind,
        metricValue,
      });
    }
  }

  async syncOfficeVisitsForUser(userId: string): Promise<{
    granted: number;
    skipped: number;
    visitCount: number;
  }> {
    const count = await this.metrics.countOfficeVisits(userId);
    let granted = 0;
    let skipped = 0;
    const student = await this.studentRepo.findOne({ where: { userId } });
    const teacher = await this.teacherRepo.findOne({ where: { userId } });
    if (student) {
      const result = await this.grantAndNotify({
        subjectType: 'student',
        subjectId: student.id,
        audience: 'student',
        metricKind: 'office_visits',
        metricValue: count,
      });
      granted += result.granted;
      skipped += result.skipped;
    }
    if (teacher) {
      const result = await this.grantAndNotify({
        subjectType: 'teacher',
        subjectId: teacher.id,
        audience: 'teacher',
        metricKind: 'office_visits',
        metricValue: count,
      });
      granted += result.granted;
      skipped += result.skipped;
    }
    return { granted, skipped, visitCount: count };
  }

  /**
   * Offline completed lesson in the LONGHUA studio → one office visit per
   * present CRM account (teacher who taught + students with attended/late).
   * Idempotent on (user_id, lesson_id). Online / cancelled / absent → no visit.
   */
  async ensureOfficeVisitsForLesson(
    lessonId: string,
    options?: { syncAwards?: boolean },
  ): Promise<{
    created: number;
    userIds: string[];
  }> {
    const syncAwards = options?.syncAwards !== false;
    const lesson = await this.lessonRepo.findOne({ where: { id: lessonId } });
    if (!lesson) {
      return { created: 0, userIds: [] };
    }
    if (lesson.lessonFormat !== 'offline' || lesson.status !== 'completed') {
      return { created: 0, userIds: [] };
    }

    const visitedAt = this.lessonVisitedAt(lesson);
    const candidates: Array<{ userId: string; comment: string }> = [];

    if (lesson.teacherId) {
      const teacher = await this.teacherRepo.findOne({
        where: { id: lesson.teacherId },
        select: ['id', 'userId'],
      });
      if (teacher?.userId) {
        candidates.push({
          userId: teacher.userId,
          comment: 'Очное занятие в студии LONGHUA (преподаватель)',
        });
      }
    }

    const attendance = await this.attendanceRepo.find({
      where: {
        lessonId,
        attendanceStatus: In(['attended', 'late']),
        studentId: Not(IsNull()),
      },
    });
    const studentIds = [
      ...new Set(
        attendance
          .map((row) => row.studentId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (studentIds.length) {
      const students = await this.studentRepo.find({
        where: { id: In(studentIds) },
        select: ['id', 'userId'],
      });
      for (const student of students) {
        if (!student.userId) continue;
        candidates.push({
          userId: student.userId,
          comment: 'Очное занятие в студии LONGHUA (ученик)',
        });
      }
    }

    const createdUserIds: string[] = [];
    const allCandidateUserIds = [
      ...new Set(candidates.map((c) => c.userId)),
    ];
    for (const candidate of candidates) {
      const existing = await this.officeVisitRepo.findOne({
        where: { userId: candidate.userId, lessonId },
      });
      if (existing) continue;
      try {
        await this.officeVisitRepo.save(
          this.officeVisitRepo.create({
            userId: candidate.userId,
            visitedAt,
            confirmedByUserId: null,
            comment: candidate.comment,
            source: 'lesson',
            lessonId,
          }),
        );
        createdUserIds.push(candidate.userId);
      } catch (error) {
        // Unique (user_id, lesson_id) race — treat as already recorded.
        this.logger.debug(
          `Office visit for lesson ${lessonId} user ${candidate.userId}: ${(error as Error).message}`,
        );
      }
    }

    const uniqueCreated = [...new Set(createdUserIds)];
    if (syncAwards) {
      for (const userId of allCandidateUserIds) {
        await this.syncOfficeVisitsForUser(userId);
      }
    }

    return { created: uniqueCreated.length, userIds: uniqueCreated };
  }

  /**
   * Materialize studio visits from historically confirmed offline completed lessons.
   * Does not invent visits: only lesson_format=offline AND status=completed.
   * Awards are left to the caller (backfill uses markNotified grants).
   */
  async materializeHistoricalLessonOfficeVisits(): Promise<{
    lessonsScanned: number;
    visitsCreated: number;
    usersTouched: number;
  }> {
    const lessons = await this.lessonRepo.find({
      where: { lessonFormat: 'offline', status: 'completed' },
      select: ['id'],
      order: { date: 'ASC', startTime: 'ASC' },
    });
    let visitsCreated = 0;
    const touched = new Set<string>();
    for (const lesson of lessons) {
      const result = await this.ensureOfficeVisitsForLesson(lesson.id, {
        syncAwards: false,
      });
      visitsCreated += result.created;
      for (const userId of result.userIds) touched.add(userId);
    }
    return {
      lessonsScanned: lessons.length,
      visitsCreated,
      usersTouched: touched.size,
    };
  }

  private lessonVisitedAt(lesson: LessonEntity): Date {
    const day = String(lesson.date || '').slice(0, 10);
    const rawTime = String(lesson.startTime || '12:00:00');
    const match = rawTime.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    const hh = match ? String(Math.min(23, Number(match[1]))).padStart(2, '0') : '12';
    const mm = match ? match[2] : '00';
    const ss = match?.[3] || '00';
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      const d = new Date(`${day}T${hh}:${mm}:${ss}`);
      if (!Number.isNaN(d.getTime())) return d;
    }
    return new Date();
  }

  /**
   * Persist cancel or reschedule for each participant student.
   * No initiator_role — achievements do not depend on who clicked.
   */
  async recordScheduleEvent(params: {
    lessonId: string;
    eventType: LessonScheduleEventType;
    occurredAt?: Date;
    scheduledStartAt?: Date | null;
    studentIds?: string[];
  }): Promise<void> {
    try {
      const occurredAt = params.occurredAt ?? new Date();
      const studentIds = [...new Set((params.studentIds ?? []).filter(Boolean))];
      if (studentIds.length === 0) {
        await this.scheduleEventRepo.save(
          this.scheduleEventRepo.create({
            lessonId: params.lessonId,
            eventType: params.eventType,
            occurredAt,
            scheduledStartAt: params.scheduledStartAt ?? null,
            studentId: null,
          }),
        );
        return;
      }
      for (const studentId of studentIds) {
        await this.scheduleEventRepo.save(
          this.scheduleEventRepo.create({
            lessonId: params.lessonId,
            eventType: params.eventType,
            occurredAt,
            scheduledStartAt: params.scheduledStartAt ?? null,
            studentId,
          }),
        );
        if (params.eventType === 'cancel') {
          await this.syncStudentLifetime(studentId);
        } else {
          const reschedules = await this.metrics.countReschedules(studentId);
          await this.grantAndNotify({
            subjectType: 'student',
            subjectId: studentId,
            audience: 'student',
            metricKind: 'reschedule_count',
            metricValue: reschedules,
          });
        }
      }
    } catch (error) {
      this.logger.warn(
        `Schedule event save failed: ${(error as Error).message}`,
      );
    }
  }

  async afterLessonChange(params: {
    teacherId?: string | null;
    lessonDate?: string | null;
    studentIds?: string[];
    lessonId?: string | null;
  }): Promise<void> {
    try {
      if (params.lessonId) {
        await this.ensureOfficeVisitsForLesson(params.lessonId);
      }
      if (params.teacherId) {
        await this.syncTeacherLifetime(params.teacherId);
        const teacher = await this.teacherRepo.findOne({
          where: { id: params.teacherId },
          select: ['id', 'userId'],
        });
        if (teacher?.userId) {
          await this.syncOfficeVisitsForUser(teacher.userId);
        }
      }
      const studentIds = [...new Set((params.studentIds ?? []).filter(Boolean))];
      for (const studentId of studentIds) {
        await this.syncStudentLifetime(studentId);
        const student = await this.studentRepo.findOne({
          where: { id: studentId },
          select: ['id', 'userId'],
        });
        if (student?.userId) {
          await this.syncOfficeVisitsForUser(student.userId);
        }
      }
    } catch (error) {
      this.logger.warn(`Journey sync failed: ${(error as Error).message}`);
    }
  }

  async afterPaymentPaid(studentId: string): Promise<void> {
    try {
      await this.syncStudentPayments(studentId);
    } catch (error) {
      this.logger.warn(
        `Journey payment sync failed: ${(error as Error).message}`,
      );
    }
  }

  async afterTeacherPayoutPaid(teacherId: string): Promise<void> {
    try {
      await this.syncTeacherPayouts(teacherId);
    } catch (error) {
      this.logger.warn(
        `Journey payout sync failed: ${(error as Error).message}`,
      );
    }
  }

  async afterLearningProgress(studentId: string): Promise<void> {
    try {
      await this.syncStudentLearning(studentId);
    } catch (error) {
      this.logger.warn(
        `Journey learning sync failed: ${(error as Error).message}`,
      );
    }
  }
}
