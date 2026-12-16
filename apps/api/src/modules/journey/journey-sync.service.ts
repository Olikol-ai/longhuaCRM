import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StudentEntity } from '../students/entities/student.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyMetricsService } from './journey-metrics.service';
import { JourneyNotifyService } from './journey-notify.service';
import type { JourneyMetricKind, LessonScheduleEventType } from './entities';
import { LessonScheduleEventEntity } from './entities';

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
  ) {}

  private async grantAndNotify(params: {
    subjectType: 'teacher' | 'student';
    subjectId: string;
    audience: 'teacher' | 'student';
    metricKind: JourneyMetricKind;
    metricValue: number;
  }): Promise<void> {
    const { granted } = await this.awards.syncThresholdAwards({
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

  async syncOfficeVisitsForUser(userId: string): Promise<void> {
    const count = await this.metrics.countOfficeVisits(userId);
    const student = await this.studentRepo.findOne({ where: { userId } });
    const teacher = await this.teacherRepo.findOne({ where: { userId } });
    if (student) {
      await this.grantAndNotify({
        subjectType: 'student',
        subjectId: student.id,
        audience: 'student',
        metricKind: 'office_visits',
        metricValue: count,
      });
    }
    if (teacher) {
      await this.grantAndNotify({
        subjectType: 'teacher',
        subjectId: teacher.id,
        audience: 'teacher',
        metricKind: 'office_visits',
        metricValue: count,
      });
    }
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
  }): Promise<void> {
    try {
      if (params.teacherId) {
        await this.syncTeacherLifetime(params.teacherId);
      }
      const studentIds = [...new Set((params.studentIds ?? []).filter(Boolean))];
      for (const studentId of studentIds) {
        await this.syncStudentLifetime(studentId);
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
