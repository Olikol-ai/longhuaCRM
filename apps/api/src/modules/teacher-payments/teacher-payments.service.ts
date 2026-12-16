import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, EntityManager, FindOptionsWhere, In, Repository } from 'typeorm';
import { filterToEntityWhere } from '../../common/utils/api-record.util';
import { JwtPayload } from '../auth/auth.service';
import { TeacherAccessService } from '../../common/access/teacher-access.service';
import { JourneySyncService } from '../journey/journey-sync.service';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { UserEntity } from '../users/entities/user.entity';
import { TeacherMonthlyPayoutEntity } from './entities/teacher-monthly-payout.entity';
import { TeacherPaymentEntity } from './entities/teacher-payment.entity';
import { UpdateTeacherPaymentDto } from './dto/update-teacher-payment.dto';
import {
  computeFreshLessonTeacherAmount,
  resolveLessonTeacherAmount,
  shouldPersistLessonTeacherAccrual,
} from './resolve-lesson-accrual-amount';
import { TeacherPaymentsRepository } from './teacher-payments.repository';
import {
  getTeacherPayPeriodForDate,
  TeacherPayPeriodTotal,
} from './teacher-pay-periods';

export type TeacherMonthlySummaryRow = {
  teacherId: string;
  teacherName: string;
  lessonsCount: number;
  totalMinutes: number;
  totalHours: number;
  amount: number;
  paymentStatus: 'unpaid' | 'paid';
  payoutId: string | null;
  paidAt: Date | null;
};

export type TeacherMonthlyLessonDetail = {
  lessonId: string;
  date: string;
  startTime: string;
  duration: number;
  amount: number;
};

@Injectable()
export class TeacherPaymentsService {
  constructor(
    private readonly repository: TeacherPaymentsRepository,
    private readonly teacherAccess: TeacherAccessService,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    @InjectRepository(TeacherMonthlyPayoutEntity)
    private readonly monthlyPayoutRepo: Repository<TeacherMonthlyPayoutEntity>,
    @Optional() private readonly journeySync?: JourneySyncService,
  ) {}

  findAll(): Promise<TeacherPaymentEntity[]> {
    return this.repository.findAll();
  }

  async findById(id: string): Promise<TeacherPaymentEntity> {
    const row = await this.repository.findById(id);
    if (!row) {
      throw new NotFoundException('Teacher payment not found');
    }
    return row;
  }

  filter(where: Record<string, unknown>): Promise<TeacherPaymentEntity[]> {
    return this.repository.filter(
      filterToEntityWhere(where) as FindOptionsWhere<TeacherPaymentEntity>,
    );
  }

  async findMyPayments(actor: JwtPayload): Promise<TeacherPaymentEntity[]> {
    const teacherId = await this.teacherAccess.resolveTeacherId(actor);
    if (!teacherId) {
      return [];
    }
    return this.repository.filter({ teacherId } as FindOptionsWhere<TeacherPaymentEntity>);
  }

  /**
   * Calendar-month payroll totals for the authenticated teacher.
   *
   * Canonical source = same as admin getMonthlySummary / getMonthlyLessonDetails
   * (completed lessons + resolveLessonTeacherAmount). Must NOT sum raw
   * teacher_payments rows alone — zero legacy accruals would diverge from admin.
   */
  async findMyPeriods(actor: JwtPayload): Promise<TeacherPayPeriodTotal[]> {
    const teacherId = await this.teacherAccess.resolveTeacherId(actor);
    if (!teacherId) {
      return [];
    }

    const completedLessons = await this.lessonRepo.find({
      where: {
        teacherId,
        status: 'completed',
      },
      select: ['date'],
    });

    const months = [
      ...new Set(
        completedLessons
          .map((lesson) => String(lesson.date ?? '').slice(0, 7))
          .filter((month) => /^\d{4}-\d{2}$/.test(month)),
      ),
    ].sort((a, b) => b.localeCompare(a));

    const periods: TeacherPayPeriodTotal[] = [];
    for (const month of months) {
      const details = await this.getMonthlyLessonDetails(month, teacherId);
      if (details.length === 0) continue;

      const periodMeta = getTeacherPayPeriodForDate(`${month}-01`);
      if (!periodMeta) continue;

      const amount = details.reduce(
        (sum, lesson) => Math.round((sum + Number(lesson.amount || 0)) * 100) / 100,
        0,
      );

      periods.push({
        ...periodMeta,
        amount,
        paymentCount: details.length,
      });
    }

    return periods;
  }

  async update(id: string, dto: UpdateTeacherPaymentDto): Promise<TeacherPaymentEntity> {
    const payload: Partial<TeacherPaymentEntity> = {
      status: dto.status,
    };
    if (dto.paidAt) {
      payload.paidAt = new Date(dto.paidAt);
    } else if (dto.status === 'paid') {
      payload.paidAt = new Date();
    }
    const row = await this.repository.update(id, payload);
    if (!row) {
      throw new NotFoundException('Teacher payment not found');
    }
    return row;
  }

  /**
   * Monthly salary summary.
   * Accrual amount SSOT = teacher_payments.amount captured at lesson completion
   * when the amount is a positive snapshot.
   * Zero accruals (legacy: rate unset at completion) fall back to current hourlyRate.
   * Payout status comes from teacher_monthly_payouts (teacher_id + month).
   */
  async getMonthlySummary(month: string): Promise<TeacherMonthlySummaryRow[]> {
    this.assertMonthFormat(month);
    const { startDate, endDate } = this.monthBounds(month);

    const lessons = await this.lessonRepo.find({
      where: {
        status: 'completed',
        date: Between(startDate, endDate),
      },
      select: ['id', 'teacherId', 'date', 'duration', 'startTime', 'lessonType'],
    });

    const teacherIds = [
      ...new Set(
        lessons
          .map((lesson) => lesson.teacherId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    if (teacherIds.length === 0) {
      return [];
    }

    // Only canonical active teachers (linked active User with role=teacher).
    const teachers = await this.teacherRepo
      .createQueryBuilder('t')
      .innerJoin(UserEntity, 'u', 'u.id = t.user_id')
      .where('t.id IN (:...teacherIds)', { teacherIds })
      .andWhere('t.status = :teacherStatus', { teacherStatus: 'active' })
      .andWhere('u.role = :role', { role: 'teacher' })
      .andWhere('u.status = :userStatus', { userStatus: 'active' })
      .select(['t.id', 't.name', 't.hourlyRate'])
      .getMany();
    const teacherById = new Map(teachers.map((t) => [t.id, t]));
    const activeTeacherIds = teachers.map((t) => t.id);
    if (activeTeacherIds.length === 0) {
      return [];
    }

    const payouts = await this.monthlyPayoutRepo.find({
      where: { month, teacherId: In(activeTeacherIds) },
    });
    const payoutByTeacher = new Map(
      payouts
        .filter((p): p is TeacherMonthlyPayoutEntity & { teacherId: string } =>
          Boolean(p.teacherId),
        )
        .map((p) => [p.teacherId, p]),
    );

    const lessonIds = lessons.map((lesson) => lesson.id);
    const accruals =
      lessonIds.length > 0
        ? await this.repository.filter({
            lessonId: In(lessonIds),
          } as FindOptionsWhere<TeacherPaymentEntity>)
        : [];
    const amountByLessonId = new Map(
      accruals.map((row) => [row.lessonId, Number(row.amount)]),
    );

    const byTeacher = new Map<
      string,
      { lessonsCount: number; totalMinutes: number; amount: number }
    >();

    for (const lesson of lessons) {
      if (!lesson.teacherId) continue;
      const teacher = teacherById.get(lesson.teacherId);
      if (!teacher) continue;

      const duration = Number(lesson.duration ?? 60);
      const lessonAmount = resolveLessonTeacherAmount({
        accruedAmount: amountByLessonId.get(lesson.id),
        lessonType: lesson.lessonType,
        hourlyRate: teacher.hourlyRate,
        durationMinutes: duration,
      });

      const current = byTeacher.get(lesson.teacherId) ?? {
        lessonsCount: 0,
        totalMinutes: 0,
        amount: 0,
      };
      current.lessonsCount += 1;
      current.totalMinutes += duration;
      current.amount = Math.round((current.amount + lessonAmount) * 100) / 100;
      byTeacher.set(lesson.teacherId, current);
    }

    const rows: TeacherMonthlySummaryRow[] = [];
    for (const [teacherId, stats] of byTeacher) {
      const teacher = teacherById.get(teacherId);
      if (!teacher) continue;
      const payout = payoutByTeacher.get(teacherId) ?? null;
      const totalHours = Math.round((stats.totalMinutes / 60) * 100) / 100;
      rows.push({
        teacherId,
        teacherName: teacher.name?.trim() || '',
        lessonsCount: stats.lessonsCount,
        totalMinutes: stats.totalMinutes,
        totalHours,
        amount: stats.amount,
        paymentStatus: payout?.status === 'paid' ? 'paid' : 'unpaid',
        payoutId: payout?.id ?? null,
        paidAt: payout?.paidAt ?? null,
      });
    }

    return rows.sort((a, b) =>
      a.teacherName.localeCompare(b.teacherName, 'ru', { sensitivity: 'base' }),
    );
  }

  async getMonthlyLessonDetails(
    month: string,
    teacherId: string,
  ): Promise<TeacherMonthlyLessonDetail[]> {
    this.assertMonthFormat(month);
    const teacher = await this.teacherRepo.findOne({ where: { id: teacherId } });
    if (!teacher) {
      throw new NotFoundException('Teacher not found');
    }

    const { startDate, endDate } = this.monthBounds(month);
    const lessons = await this.lessonRepo.find({
      where: {
        teacherId,
        status: 'completed',
        date: Between(startDate, endDate),
      },
      select: ['id', 'date', 'startTime', 'duration', 'lessonType'],
      order: { date: 'ASC', startTime: 'ASC' },
    });

    const lessonIds = lessons.map((lesson) => lesson.id);
    const accruals =
      lessonIds.length > 0
        ? await this.repository.filter({
            lessonId: In(lessonIds),
          } as FindOptionsWhere<TeacherPaymentEntity>)
        : [];
    const amountByLessonId = new Map(
      accruals.map((row) => [row.lessonId, Number(row.amount)]),
    );

    return lessons.map((lesson) => {
      const duration = Number(lesson.duration ?? 60);
      const amount = resolveLessonTeacherAmount({
        accruedAmount: amountByLessonId.get(lesson.id),
        lessonType: lesson.lessonType,
        hourlyRate: teacher.hourlyRate,
        durationMinutes: duration,
      });
      return {
        lessonId: lesson.id,
        date: lesson.date,
        startTime: lesson.startTime,
        duration,
        amount,
      };
    });
  }

  /**
   * Create a month-level payout (once per teacher + month).
   * Does not mutate per-lesson TeacherPayment audit rows.
   */
  async markMonthPaid(
    teacherId: string,
    month: string,
    amountOverride?: number,
  ): Promise<TeacherMonthlyPayoutEntity> {
    this.assertMonthFormat(month);

    const teacher = await this.teacherRepo.findOne({ where: { id: teacherId } });
    if (!teacher) {
      throw new NotFoundException('Teacher not found');
    }

    const existing = await this.monthlyPayoutRepo.findOne({
      where: { teacherId, month },
    });
    if (existing) {
      throw new ConflictException(
        'Выплата за этот месяц для преподавателя уже создана',
      );
    }

    const summary = await this.getMonthlySummary(month);
    const row = summary.find((item) => item.teacherId === teacherId);
    if (!row || row.lessonsCount === 0) {
      throw new BadRequestException(
        'Нет завершённых занятий для выплаты за этот месяц',
      );
    }

    const amount =
      amountOverride != null && Number.isFinite(amountOverride)
        ? Math.round(Number(amountOverride) * 100) / 100
        : row.amount;

    const payout = await this.monthlyPayoutRepo.save(
      this.monthlyPayoutRepo.create({
        teacherId,
        month,
        amount,
        status: 'paid',
        paidAt: new Date(),
      }),
    );
    void this.journeySync?.afterTeacherPayoutPaid(teacherId);
    return payout;
  }

  async createForCompletedLesson(
    lesson: LessonEntity,
    manager?: EntityManager,
  ): Promise<TeacherPaymentEntity | null> {
    const existing = manager
      ? await manager.getRepository(TeacherPaymentEntity).findOne({ where: { lessonId: lesson.id } })
      : await this.repository.findByLessonId(lesson.id);

    if (existing) {
      return existing;
    }

    if (!lesson.teacherId) {
      return null;
    }

    const resolvedTeacher = manager
      ? await manager.getRepository(TeacherEntity).findOne({ where: { id: lesson.teacherId } })
      : await this.teacherRepo.findOne({ where: { id: lesson.teacherId } });

    if (!resolvedTeacher) {
      return null;
    }

    // Do not persist amount=0 for non-trial lessons — that freezes a broken
    // "rate was unset" snapshot and blocks later fallback to current hourly_rate.
    if (
      !shouldPersistLessonTeacherAccrual({
        lessonType: lesson.lessonType,
        hourlyRate: resolvedTeacher.hourlyRate,
      })
    ) {
      return null;
    }

    const amount = computeFreshLessonTeacherAmount({
      lessonType: lesson.lessonType,
      hourlyRate: resolvedTeacher.hourlyRate,
      durationMinutes: lesson.duration,
    });

    const payload = {
      teacherId: lesson.teacherId,
      lessonId: lesson.id,
      amount,
      status: 'pending' as const,
    };

    if (manager) {
      return this.repository.saveWithManager(manager, payload);
    }

    return this.repository.save(payload);
  }

  /**
   * Block payroll-affecting edits of completed lessons once the month payout exists.
   * Paid teacher_monthly_payouts.amount must not be rewritten by schedule edits.
   */
  async assertCanRecalculateLessonAccrual(lesson: {
    teacherId: string | null | undefined;
    date: string;
  }): Promise<void> {
    if (!lesson.teacherId) {
      return;
    }
    const month = String(lesson.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return;
    }
    const payout = await this.monthlyPayoutRepo.findOne({
      where: { teacherId: lesson.teacherId, month },
    });
    if (payout?.status === 'paid') {
      throw new ConflictException(
        'Нельзя изменить продолжительность или тип завершённого занятия: за этот месяц уже создана выплата преподавателю',
      );
    }
  }

  /**
   * Create or update the single teacher_payments row for a completed school lesson.
   * Updates amount in place (unique lesson_id) — never inserts a second accrual.
   */
  async syncAccrualForCompletedLesson(
    lesson: LessonEntity,
    manager?: EntityManager,
  ): Promise<TeacherPaymentEntity | null> {
    if (lesson.status !== 'completed' || !lesson.teacherId) {
      return null;
    }
    if (lesson.primaryTeacherStudentContactId) {
      return null;
    }

    await this.assertCanRecalculateLessonAccrual(lesson);

    const paymentRepo = manager
      ? manager.getRepository(TeacherPaymentEntity)
      : null;
    const teacherRepo = manager
      ? manager.getRepository(TeacherEntity)
      : this.teacherRepo;

    const resolvedTeacher = await teacherRepo.findOne({
      where: { id: lesson.teacherId },
    });
    if (!resolvedTeacher) {
      return null;
    }

    const amount = computeFreshLessonTeacherAmount({
      lessonType: lesson.lessonType,
      hourlyRate: resolvedTeacher.hourlyRate,
      durationMinutes: lesson.duration,
    });

    const existing = paymentRepo
      ? await paymentRepo.findOne({ where: { lessonId: lesson.id } })
      : await this.repository.findByLessonId(lesson.id);

    if (!existing) {
      if (
        !shouldPersistLessonTeacherAccrual({
          lessonType: lesson.lessonType,
          hourlyRate: resolvedTeacher.hourlyRate,
        })
      ) {
        return null;
      }
      const payload = {
        teacherId: lesson.teacherId,
        lessonId: lesson.id,
        amount,
        status: 'pending' as const,
      };
      if (manager) {
        return this.repository.saveWithManager(manager, payload);
      }
      return this.repository.save(payload);
    }

    const previousAmount = Math.round(Number(existing.amount) * 100) / 100;
    const teacherChanged = existing.teacherId !== lesson.teacherId;
    if (previousAmount === amount && !teacherChanged) {
      return existing;
    }

    existing.amount = amount;
    existing.teacherId = lesson.teacherId;
    if (manager) {
      return paymentRepo!.save(existing);
    }
    return this.repository.save(existing);
  }

  private assertMonthFormat(month: string): void {
    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new BadRequestException('month must be in yyyy-MM format');
    }
    const monthNum = Number(month.slice(5, 7));
    if (monthNum < 1 || monthNum > 12) {
      throw new BadRequestException('month must be a valid calendar month');
    }
  }

  private monthBounds(month: string): { startDate: string; endDate: string } {
    const [yearStr, monthStr] = month.split('-');
    const year = Number(yearStr);
    const monthIndex = Number(monthStr) - 1;
    const lastDay = new Date(year, monthIndex + 1, 0).getDate();
    const startDate = `${month}-01`;
    const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;
    return { startDate, endDate };
  }
}
