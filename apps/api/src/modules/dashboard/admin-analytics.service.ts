import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { calendarMonthBounds } from '../../common/time/calendar-month-bounds';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';

export type AdminAnalyticsSummary = {
  totalRevenue: number;
  monthRevenue: number;
  activeStudents: number;
  completedLessons: number;
  lowBalanceStudents: number;
  currentMonth: string;
  previousMonth: string;
  monthlyRevenue: Array<{ month: string; revenue: number }>;
  teacherStats: Array<{
    id: string;
    name: string;
    completed: number;
    planned: number;
    total: number;
  }>;
  thisMonthLessonsCount: number;
  thisMonthByStatus: Record<string, number>;
  lowBalanceStudentRows: Array<{ id: string; name: string; lessonBalance: number }>;
};

/**
 * Canonical Admin Analytics SSOT — SQL aggregates, never truncated FE lists.
 */
@Injectable()
export class AdminAnalyticsService {
  constructor(
    @InjectRepository(PaymentEntity)
    private readonly paymentRepo: Repository<PaymentEntity>,
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
  ) {}

  async getSummary(now: Date = new Date()): Promise<AdminAnalyticsSummary> {
    const bounds = calendarMonthBounds(now);

    const revenueRow = await this.paymentRepo
      .createQueryBuilder('p')
      .select(
        `COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'paid'), 0)`,
        'total_revenue',
      )
      .addSelect(
        `COALESCE(SUM(p.amount) FILTER (
          WHERE p.status = 'paid'
            AND p.payment_date >= :currentStart
            AND p.payment_date < :currentEnd
        ), 0)`,
        'month_revenue',
      )
      .setParameters({
        currentStart: bounds.currentStart,
        currentEnd: bounds.currentEndExclusive,
      })
      .getRawOne<{ total_revenue: string; month_revenue: string }>();

    const studentRow = await this.studentRepo
      .createQueryBuilder('s')
      .select(
        `COUNT(*) FILTER (WHERE s.status = 'active')`,
        'active_students',
      )
      .addSelect(
        `COUNT(*) FILTER (
          WHERE s.status = 'active' AND COALESCE(s.lesson_balance, 0) <= 1
        )`,
        'low_balance',
      )
      .getRawOne<{ active_students: string; low_balance: string }>();

    const lessonRow = await this.lessonRepo
      .createQueryBuilder('l')
      .select(
        `COUNT(*) FILTER (WHERE l.status = 'completed')`,
        'completed_lessons',
      )
      .addSelect(
        `COUNT(*) FILTER (
          WHERE l.date >= :currentStart AND l.date < :currentEnd
        )`,
        'this_month_lessons',
      )
      .setParameters({
        currentStart: bounds.currentStart,
        currentEnd: bounds.currentEndExclusive,
      })
      .getRawOne<{ completed_lessons: string; this_month_lessons: string }>();

    const monthlyRaw = await this.paymentRepo.query(
      `
      SELECT to_char(date_trunc('month', p.payment_date::timestamp), 'YYYY-MM') AS month_key,
             COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'paid'), 0)::float AS revenue
      FROM payments p
      WHERE p.payment_date >= ($1::date - INTERVAL '5 months')
        AND p.payment_date < $2::date
      GROUP BY 1
      ORDER BY 1
      `,
      [bounds.currentStart, bounds.currentEndExclusive],
    ) as Array<{ month_key: string; revenue: number }>;

    const monthlyMap = new Map(
      monthlyRaw.map((row) => [row.month_key, Number(row.revenue) || 0]),
    );
    const monthlyRevenue: Array<{ month: string; revenue: number }> = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('ru-RU', { month: 'short', year: '2-digit' });
      monthlyRevenue.push({ month: label, revenue: monthlyMap.get(key) ?? 0 });
    }

    const teacherRaw = await this.lessonRepo.query(
      `
      SELECT t.id,
             t.name,
             COUNT(*) FILTER (WHERE l.status = 'completed' OR l.status = 'missed_no_notice')::int AS completed,
             COUNT(*) FILTER (WHERE l.status = 'planned')::int AS planned,
             COUNT(l.id)::int AS total
      FROM teachers t
      LEFT JOIN lessons l ON l.teacher_id = t.id
      WHERE t.status = 'active'
      GROUP BY t.id, t.name
      ORDER BY total DESC, t.name ASC
      `,
    ) as Array<{
      id: string;
      name: string;
      completed: number;
      planned: number;
      total: number;
    }>;

    const statusRaw = await this.lessonRepo.query(
      `
      SELECT l.status, COUNT(*)::int AS cnt
      FROM lessons l
      WHERE l.date >= $1 AND l.date < $2
      GROUP BY l.status
      `,
      [bounds.currentStart, bounds.currentEndExclusive],
    ) as Array<{ status: string; cnt: number }>;

    const thisMonthByStatus: Record<string, number> = {};
    for (const row of statusRaw) {
      thisMonthByStatus[row.status] = Number(row.cnt) || 0;
    }

    const lowBalanceStudentRows = await this.studentRepo
      .createQueryBuilder('s')
      .select(['s.id', 's.name', 's.lessonBalance'])
      .where('s.status = :status', { status: 'active' })
      .andWhere('COALESCE(s.lesson_balance, 0) <= 1')
      .orderBy('s.name', 'ASC')
      .getMany();

    return {
      totalRevenue: Number(revenueRow?.total_revenue) || 0,
      monthRevenue: Number(revenueRow?.month_revenue) || 0,
      activeStudents: Number(studentRow?.active_students) || 0,
      completedLessons: Number(lessonRow?.completed_lessons) || 0,
      lowBalanceStudents: Number(studentRow?.low_balance) || 0,
      currentMonth: bounds.currentMonth,
      previousMonth: bounds.previousMonth,
      monthlyRevenue,
      teacherStats: teacherRaw.map((row) => ({
        id: row.id,
        name: row.name,
        completed: Number(row.completed) || 0,
        planned: Number(row.planned) || 0,
        total: Number(row.total) || 0,
      })),
      thisMonthLessonsCount: Number(lessonRow?.this_month_lessons) || 0,
      thisMonthByStatus,
      lowBalanceStudentRows: lowBalanceStudentRows.map((row) => ({
        id: row.id,
        name: row.name,
        lessonBalance: Number(row.lessonBalance) || 0,
      })),
    };
  }
}
