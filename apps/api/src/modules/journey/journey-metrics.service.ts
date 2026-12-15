import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  calendarMonthBounds,
  calendarMonthBoundsFromCivilDate,
} from '../../common/time/calendar-month-bounds';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { AttendanceEntity } from '../lessons/entities/attendance.entity';
import { JOURNEY_STUDENT_PERIOD, JOURNEY_TEACHER_PERIOD } from './entities';

@Injectable()
export class JourneyMetricsService {
  constructor(
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    @InjectRepository(AttendanceEntity)
    private readonly attendanceRepo: Repository<AttendanceEntity>,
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

  /**
   * Lifetime SSOT for teacher Journey: every completed lesson row for this teacher.
   * One group lesson = one row = one count.
   */
  async countTeacherCompletedLifetime(teacherId: string): Promise<number> {
    const raw = await this.lessonRepo
      .createQueryBuilder('l')
      .select('COUNT(*)', 'cnt')
      .where('l.teacher_id = :teacherId', { teacherId })
      .andWhere(`l.status = 'completed'`)
      .getRawOne<{ cnt: string }>();
    return Number(raw?.cnt) || 0;
  }

  /** @deprecated Prefer countTeacherCompletedLifetime — kept for historical month reports. */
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

  studentPeriodKey(): string {
    return JOURNEY_STUDENT_PERIOD;
  }

  teacherPeriodKey(): string {
    return JOURNEY_TEACHER_PERIOD;
  }
}
