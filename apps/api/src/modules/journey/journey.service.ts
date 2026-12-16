import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { normalizeRole } from '../../common/constants/roles';
import { JwtPayload } from '../auth/auth.service';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { TeachersService } from '../teachers/teachers.service';
import { StudentEntity } from '../students/entities/student.entity';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyBackfillService } from './journey-backfill.service';
import { JOURNEY_CATEGORY_META } from './journey-catalog';
import { JourneyMetricsService } from './journey-metrics.service';
import { JourneyNotifyService } from './journey-notify.service';
import { JourneySyncService } from './journey-sync.service';
import {
  JourneyOfficeVisitEntity,
  JourneyTitleEntity,
} from './entities';

@Injectable()
export class JourneyService {
  constructor(
    private readonly metrics: JourneyMetricsService,
    private readonly awards: JourneyAwardsService,
    private readonly sync: JourneySyncService,
    private readonly backfill: JourneyBackfillService,
    private readonly notify: JourneyNotifyService,
    private readonly teachersService: TeachersService,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
    @InjectRepository(JourneyOfficeVisitEntity)
    private readonly officeVisitRepo: Repository<JourneyOfficeVisitEntity>,
  ) {}

  private async resolveTeacherId(actor: JwtPayload, teacherId?: string): Promise<string> {
    const role = normalizeRole(actor.role);
    if (teacherId) {
      if (role !== 'admin' && role !== 'teacher') {
        throw new ForbiddenException();
      }
      if (role === 'teacher') {
        const self = await this.teacherRepo.findOne({ where: { userId: actor.sub } });
        if (!self || self.id !== teacherId) {
          throw new ForbiddenException('Cannot view another teacher journey');
        }
      }
      return teacherId;
    }
    if (role !== 'teacher') {
      throw new ForbiddenException('teacherId required');
    }
    const self = await this.teacherRepo.findOne({ where: { userId: actor.sub } });
    if (!self) throw new NotFoundException('Teacher profile not found');
    return self.id;
  }

  private async resolveStudentId(actor: JwtPayload, studentId?: string): Promise<string> {
    const role = normalizeRole(actor.role);
    if (studentId) {
      if (role !== 'admin' && role !== 'student') {
        throw new ForbiddenException();
      }
      if (role === 'student') {
        const self = await this.studentRepo.findOne({ where: { userId: actor.sub } });
        if (!self || self.id !== studentId) {
          throw new ForbiddenException('Cannot view another student journey');
        }
      }
      return studentId;
    }
    if (role !== 'student') {
      throw new ForbiddenException('studentId required');
    }
    const self = await this.studentRepo.findOne({ where: { userId: actor.sub } });
    if (!self) throw new NotFoundException('Student profile not found');
    return self.id;
  }

  private serializeTitle(
    title: JourneyTitleEntity | null,
    opts?: { maskSecret?: boolean; includeFinance?: boolean },
  ) {
    if (!title) return null;
    if (title.isFinancePrivate && opts?.includeFinance === false) {
      return null;
    }
    if (opts?.maskSecret) {
      return {
        code: title.code,
        title: '???',
        description: 'Секретное достижение. Условие откроется после получения.',
        threshold: null,
        iconKey: 'panda',
        sortOrder: title.sortOrder,
        category: title.category || 'secret',
        rarity: title.rarity || 'common',
        isSecret: true,
        metricKind: title.metricKind,
        displayPriority: title.displayPriority ?? 0,
        isFinancePrivate: Boolean(title.isFinancePrivate),
      };
    }
    return {
      code: title.code,
      title: title.title,
      description: title.description,
      threshold: title.threshold,
      iconKey: title.iconKey,
      sortOrder: title.sortOrder,
      category: title.category || 'teachers',
      rarity: title.rarity || 'common',
      isSecret: Boolean(title.isSecret),
      metricKind: title.metricKind,
      displayPriority: title.displayPriority ?? 0,
      isFinancePrivate: Boolean(title.isFinancePrivate),
    };
  }

  private unitForMetric(kind: string | undefined, audience: 'teacher' | 'student') {
    switch (kind) {
      case 'teacher_lessons':
        return 'занятий';
      case 'student_visits':
        return 'посещений';
      case 'package_count':
      case 'package_first_4':
      case 'package_first_8':
      case 'package_first_12':
        return 'покупок';
      case 'topup_streak':
        return 'пополнений подряд';
      case 'unique_students':
      case 'student_rebuy':
        return 'учеников';
      case 'payout_byn':
        return 'бел. руб.';
      case 'student_tenure_months':
      case 'teacher_tenure_months':
        return 'мес.';
      case 'exam_passes':
      case 'exam_score_ge_70':
      case 'exam_failed':
      case 'exam_perfect':
      case 'exam_perfect_count':
        return 'контрольных';
      case 'homework_done':
      case 'homework_streak':
        return 'заданий';
      case 'student_paws':
        return 'условий';
      case 'timely_cancels':
        return 'отмен';
      case 'reschedule_count':
        return 'переносов';
      case 'teacher_lesson_day_streak':
        return 'дней подряд';
      case 'office_visits':
        return 'визитов';
      default:
        return audience === 'teacher' ? 'занятий' : 'посещений';
    }
  }

  /**
   * Full achievement collection for UI: every active title (earned + locked),
   * category progress, summary counts, and recent awards. Does not mutate history.
   */
  private buildCollection(params: {
    audience: 'teacher' | 'student';
    titles: JourneyTitleEntity[];
    lifetimeAwards: Array<{
      id: string;
      titleCode: string;
      source: string;
      metricValue: number;
      awardedAt: Date;
      title?: JourneyTitleEntity | null;
    }>;
    metricValue: number;
    metricsByKind?: Partial<Record<string, number>>;
    includeFinance?: boolean;
  }) {
    const awardByCode = new Map(
      params.lifetimeAwards.map((award) => [award.titleCode, award]),
    );
    const includeFinance = params.includeFinance !== false;

    const visibleTitles = params.titles.filter((title) => {
      if (title.isFinancePrivate && !includeFinance) return false;
      return true;
    });

    const achievements = visibleTitles.map((title) => {
      const award = awardByCode.get(title.code);
      const earned = Boolean(award);
      const secretLocked = Boolean(title.isSecret) && !earned;
      const target = title.threshold;
      const currentMetric =
        params.metricsByKind?.[title.metricKind] ??
        (title.metricKind === 'teacher_lessons' ||
        title.metricKind === 'student_visits'
          ? params.metricValue
          : award?.metricValue ?? 0);
      let progress: {
        current: number;
        target: number;
        percent: number;
        unit: string;
      } | null = null;
      if (target != null && !secretLocked) {
        const rawPct = Math.round((currentMetric / Math.max(target, 1)) * 100);
        progress = {
          current: currentMetric,
          target,
          percent: earned ? 100 : Math.min(100, Math.max(0, rawPct)),
          unit: this.unitForMetric(title.metricKind, params.audience),
        };
      }
      return {
        code: title.code,
        categoryId: title.category || 'teachers',
        rarity: title.rarity || 'common',
        isSecret: Boolean(title.isSecret),
        status: earned ? ('earned' as const) : ('locked' as const),
        title: this.serializeTitle(title, { maskSecret: secretLocked }),
        awardedAt: award?.awardedAt ?? null,
        awardId: award?.id ?? null,
        source: award?.source ?? null,
        metricValueAtAward: award?.metricValue ?? null,
        progress,
      };
    });

    const earnedCount = achievements.filter((row) => row.status === 'earned')
      .length;
    const total = achievements.length;
    const percent = total ? Math.round((earnedCount / total) * 100) : 0;

    const categoryIds = [
      ...new Set(achievements.map((row) => row.categoryId)),
    ];
    const categories = categoryIds.map((id) => {
      const meta = JOURNEY_CATEGORY_META[id as keyof typeof JOURNEY_CATEGORY_META] || {
        id,
        name: id,
        description: '',
      };
      const rows = achievements.filter((a) => a.categoryId === id);
      const earned = rows.filter((a) => a.status === 'earned').length;
      const catTotal = rows.length;
      return {
        id: meta.id,
        name: meta.name,
        description: meta.description,
        earned,
        total: catTotal,
        percent: catTotal ? Math.round((earned / catTotal) * 100) : 0,
      };
    });

    const recentAwards = [...params.lifetimeAwards]
      .sort(
        (a, b) =>
          new Date(b.awardedAt).getTime() - new Date(a.awardedAt).getTime(),
      )
      .slice(0, 5)
      .map((award) => ({
        id: award.id,
        titleCode: award.titleCode,
        title:
          award.title
            ? this.serializeTitle(award.title)
            : this.serializeTitle(
                params.titles.find((t) => t.code === award.titleCode) || null,
              ),
        awardedAt: award.awardedAt,
        source: award.source,
        metricValue: award.metricValue,
      }));

    return {
      summary: { earned: earnedCount, total, percent },
      categories,
      achievements,
      recentAwards,
    };
  }

  async getMyProgress(actor: JwtPayload) {
    const role = normalizeRole(actor.role);
    if (role === 'teacher') {
      return this.getTeacherProgress(actor);
    }
    if (role === 'student') {
      return this.getStudentProgress(actor);
    }
    throw new ForbiddenException('Journey /me is for teachers and students');
  }

  async getTeacherProgress(actor: JwtPayload, teacherId?: string) {
    const id = await this.resolveTeacherId(actor, teacherId);
    const periodKey = this.metrics.teacherPeriodKey();
    const metricValue = await this.metrics.countTeacherCompletedLifetime(id);
    // Self-heal: if metric crossed thresholds but awards are missing (pre-expansion history),
    // grant them idempotently before building the collection.
    if (metricValue > 0) {
      await this.awards.syncThresholdAwards({
        subjectType: 'teacher',
        subjectId: id,
        audience: 'teacher',
        periodKey,
        metricValue,
        metricKind: 'teacher_lessons',
        markNotified: true,
      });
    }
    // Heal office-visit ladder if visits already exist but awards were missed.
    {
      const teacherRowEarly = await this.teacherRepo.findOne({
        where: { id },
        select: ['id', 'userId'],
      });
      if (teacherRowEarly?.userId) {
        await this.sync.syncOfficeVisitsForUser(teacherRowEarly.userId);
      }
    }
    const titles = await this.awards.listActiveTitles('teacher');
    const progress = this.awards.resolveProgress(titles, metricValue);
    const careerAwards = await this.awards.listAwards({
      subjectType: 'teacher',
      subjectId: id,
      periodKey,
    });
    const allAwards = await this.awards.listAwards({
      subjectType: 'teacher',
      subjectId: id,
    });
    await this.awards.ackStaleUnacked({
      subjectType: 'teacher',
      subjectId: id,
    });
    const unacked = await this.awards.listUnacked({
      subjectType: 'teacher',
      subjectId: id,
    });
    // Informational only — career progress is lifetime, not monthly.
    const months = await this.metrics.listTeacherCompletedMonths(id);
    const role = normalizeRole(actor.role);
    const selfTeacher =
      role === 'teacher'
        ? await this.teacherRepo.findOne({ where: { userId: actor.sub } })
        : null;
    const includeFinance =
      role === 'admin' || (role === 'teacher' && selfTeacher?.id === id);
    const teacherRow = await this.teacherRepo.findOne({ where: { id } });
    const metricsByKind = await this.metrics.resolveAllMetricsForTitles(
      'teacher',
      id,
      titles,
      teacherRow?.userId,
    );
    const streaks = await this.metrics.listStreaksForSubject('teacher', id);
    const earnedCodes = new Set(careerAwards.map((a) => a.titleCode));

    const collection = this.buildCollection({
      audience: 'teacher',
      titles,
      lifetimeAwards: careerAwards,
      metricValue,
      metricsByKind,
      includeFinance,
    });

    const serOpts = { includeFinance };
    return {
      subjectType: 'teacher' as const,
      subjectId: id,
      periodKey,
      metricValue,
      metricLabel: 'проведённых занятий за всё время',
      currentTitle: this.serializeTitle(progress.currentTitle, serOpts),
      nextTitle: this.serializeTitle(progress.nextTitle, serOpts),
      remaining: progress.remaining,
      titles: titles
        .map((t) =>
          this.serializeTitle(t, {
            ...serOpts,
            maskSecret: Boolean(t.isSecret) && !earnedCodes.has(t.code),
          }),
        )
        .filter(Boolean),
      ...collection,
      streaks,
      periodAwards: careerAwards.map((a) => ({
        id: a.id,
        titleCode: a.titleCode,
        title: a.title ? this.serializeTitle(a.title, serOpts) : null,
        periodKey: a.periodKey,
        source: a.source,
        metricValue: a.metricValue,
        awardedAt: a.awardedAt,
        reason: a.reason,
      })),
      awards: allAwards
        .filter((a) => includeFinance || !a.title?.isFinancePrivate)
        .map((a) => ({
          id: a.id,
          titleCode: a.titleCode,
          title: a.title ? this.serializeTitle(a.title, serOpts) : null,
          periodKey: a.periodKey,
          source: a.source,
          metricValue: a.metricValue,
          awardedAt: a.awardedAt,
          reason: a.reason,
        })),
      historyMonths: months,
      congratulations: unacked
        .filter((a) => a.periodKey === periodKey)
        .map((a) => ({
          id: a.id,
          titleCode: a.titleCode,
          title: a.title ? this.serializeTitle(a.title, serOpts) : null,
          periodKey: a.periodKey,
          metricValue: a.metricValue,
          awardedAt: a.awardedAt,
        })),
    };
  }

  async getStudentProgress(actor: JwtPayload, studentId?: string) {
    const id = await this.resolveStudentId(actor, studentId);
    const metricValue = await this.metrics.countStudentAttendedLifetime(id);
    if (metricValue > 0) {
      await this.awards.syncThresholdAwards({
        subjectType: 'student',
        subjectId: id,
        audience: 'student',
        periodKey: this.metrics.studentPeriodKey(),
        metricValue,
        metricKind: 'student_visits',
        markNotified: true,
      });
    }
    {
      const studentRowEarly = await this.studentRepo.findOne({
        where: { id },
        select: ['id', 'userId'],
      });
      if (studentRowEarly?.userId) {
        await this.sync.syncOfficeVisitsForUser(studentRowEarly.userId);
      }
    }
    const titles = await this.awards.listActiveTitles('student');
    const progress = this.awards.resolveProgress(titles, metricValue);
    const allAwards = await this.awards.listAwards({
      subjectType: 'student',
      subjectId: id,
    });
    await this.awards.ackStaleUnacked({
      subjectType: 'student',
      subjectId: id,
    });
    const unacked = await this.awards.listUnacked({
      subjectType: 'student',
      subjectId: id,
    });

    const lifetimeAwards = allAwards.filter(
      (a) => a.periodKey === this.metrics.studentPeriodKey(),
    );
    const role = normalizeRole(actor.role);
    const selfStudent =
      role === 'student'
        ? await this.studentRepo.findOne({ where: { userId: actor.sub } })
        : null;
    const includeFinance =
      role === 'admin' || (role === 'student' && selfStudent?.id === id);
    const studentRow = await this.studentRepo.findOne({ where: { id } });
    const metricsByKind = await this.metrics.resolveAllMetricsForTitles(
      'student',
      id,
      titles,
      studentRow?.userId,
    );
    const streaks = await this.metrics.listStreaksForSubject('student', id);
    const earnedCodes = new Set(lifetimeAwards.map((a) => a.titleCode));

    const collection = this.buildCollection({
      audience: 'student',
      titles,
      lifetimeAwards,
      metricValue,
      metricsByKind,
      includeFinance,
    });

    const serOpts = { includeFinance };
    return {
      subjectType: 'student' as const,
      subjectId: id,
      periodKey: this.metrics.studentPeriodKey(),
      metricValue,
      metricLabel: 'посещённых занятий за всё время',
      currentTitle: this.serializeTitle(progress.currentTitle, serOpts),
      nextTitle: this.serializeTitle(progress.nextTitle, serOpts),
      remaining: progress.remaining,
      titles: titles
        .map((t) =>
          this.serializeTitle(t, {
            ...serOpts,
            maskSecret: Boolean(t.isSecret) && !earnedCodes.has(t.code),
          }),
        )
        .filter(Boolean),
      ...collection,
      streaks,
      periodAwards: lifetimeAwards.map((a) => ({
        id: a.id,
        titleCode: a.titleCode,
        title: a.title ? this.serializeTitle(a.title, serOpts) : null,
        periodKey: a.periodKey,
        source: a.source,
        metricValue: a.metricValue,
        awardedAt: a.awardedAt,
        reason: a.reason,
      })),
      awards: allAwards
        .filter((a) => includeFinance || !a.title?.isFinancePrivate)
        .map((a) => ({
          id: a.id,
          titleCode: a.titleCode,
          title: a.title ? this.serializeTitle(a.title, serOpts) : null,
          periodKey: a.periodKey,
          source: a.source,
          metricValue: a.metricValue,
          awardedAt: a.awardedAt,
          reason: a.reason,
        })),
      congratulations: unacked.map((a) => ({
        id: a.id,
        titleCode: a.titleCode,
        title: a.title ? this.serializeTitle(a.title, serOpts) : null,
        periodKey: a.periodKey,
        metricValue: a.metricValue,
        awardedAt: a.awardedAt,
      })),
    };
  }

  async ackMyNotifications(actor: JwtPayload, awardIds?: string[]) {
    const role = normalizeRole(actor.role);
    if (role === 'teacher') {
      const id = await this.resolveTeacherId(actor);
      const affected = await this.awards.ackNotifications({
        subjectType: 'teacher',
        subjectId: id,
        awardIds,
      });
      return { affected };
    }
    if (role === 'student') {
      const id = await this.resolveStudentId(actor);
      const affected = await this.awards.ackNotifications({
        subjectType: 'student',
        subjectId: id,
        awardIds,
      });
      return { affected };
    }
    throw new ForbiddenException();
  }

  async adminOverview() {
    const teacherTitles = await this.awards.listActiveTitles('teacher');
    const studentTitles = await this.awards.listActiveTitles('student');
    // Same SSOT as CRM teacher directories — inactive / unlinked / non-teacher roles excluded.
    const teachers = await this.teachersService.findActive();
    const periodKey = this.metrics.teacherPeriodKey();
    type OverviewTitle = ReturnType<JourneyService['serializeTitle']>;
    const teacherRows: Array<{
      teacherId: string;
      name: string;
      periodKey: string;
      metricValue: number;
      currentTitle: OverviewTitle;
      nextTitle: OverviewTitle;
      remaining: number | null;
    }> = [];
    for (const t of teachers) {
      const metricValue = await this.metrics.countTeacherCompletedLifetime(t.id);
      const progress = this.awards.resolveProgress(teacherTitles, metricValue);
      teacherRows.push({
        teacherId: t.id,
        name: t.name,
        periodKey,
        metricValue,
        currentTitle: this.serializeTitle(progress.currentTitle),
        nextTitle: this.serializeTitle(progress.nextTitle),
        remaining: progress.remaining,
      });
    }
    teacherRows.sort((a, b) => b.metricValue - a.metricValue);

    // Active (non-inactive) and non-archived students only — history retained in DB.
    const students = await this.studentRepo.find({
      select: ['id', 'name'],
      where: { status: Not('inactive'), isArchived: false },
      take: 500,
      order: { name: 'ASC' },
    });
    const studentRows: Array<{
      studentId: string;
      name: string;
      metricValue: number;
      currentTitle: OverviewTitle;
    }> = [];
    for (const s of students) {
      const metricValue = await this.metrics.countStudentAttendedLifetime(s.id);
      if (metricValue <= 0) continue;
      const progress = this.awards.resolveProgress(studentTitles, metricValue);
      studentRows.push({
        studentId: s.id,
        name: s.name,
        metricValue,
        currentTitle: this.serializeTitle(progress.currentTitle),
      });
    }
    studentRows.sort((a, b) => b.metricValue - a.metricValue);

    return {
      periodKey,
      teachers: teacherRows,
      students: studentRows.slice(0, 200),
      titles: {
        teacher: teacherTitles.map((t) => this.serializeTitle(t)),
        student: studentTitles.map((t) => this.serializeTitle(t)),
      },
    };
  }

  async grantManual(
    actor: JwtPayload,
    body: {
      subjectType: 'teacher' | 'student';
      subjectId: string;
      titleCode: string;
      periodKey?: string;
      metricValue?: number;
      reason: string;
    },
  ) {
    const award = await this.awards.grantManual({
      ...body,
      awardedByUserId: actor.sub,
    });
    await this.notify.enqueueAwards([award.id]);
    void this.notify.processPending().catch(() => undefined);
    return award;
  }

  listTitles() {
    return this.awards.listAllTitles();
  }

  updateTitle(
    code: string,
    body: {
      threshold?: number | null;
      isActive?: boolean;
      title?: string;
      description?: string | null;
      sortOrder?: number;
      category?: JourneyTitleEntity['category'];
      rarity?: JourneyTitleEntity['rarity'];
      isSecret?: boolean;
      metricKind?: JourneyTitleEntity['metricKind'];
      displayPriority?: number;
      isFinancePrivate?: boolean;
      iconKey?: string | null;
    },
  ) {
    return this.awards.updateTitle({ code, ...body });
  }

  runBackfill(dryRun: boolean) {
    return this.backfill.run({ dryRun });
  }

  async recordOfficeVisit(
    actor: JwtPayload,
    body: { userId: string; visitedAt?: string; comment?: string | null },
  ) {
    const visitedAt = body.visitedAt ? new Date(body.visitedAt) : new Date();
    const row = await this.officeVisitRepo.save(
      this.officeVisitRepo.create({
        userId: body.userId,
        visitedAt,
        confirmedByUserId: actor.sub,
        comment: body.comment?.trim() || null,
        source: 'manual',
        lessonId: null,
      }),
    );
    await this.sync.syncOfficeVisitsForUser(body.userId);
    return row;
  }

  listOfficeVisits(limit = 50) {
    return this.officeVisitRepo.find({
      order: { visitedAt: 'DESC' },
      take: Math.min(200, Math.max(1, limit)),
    });
  }

  listOutbox(limit = 50) {
    return this.notify.listOutbox(limit);
  }

  async processOutbox(limit = 20) {
    const settled = await this.notify.settleHistoricalPending(limit);
    const processed = await this.notify.processPending(limit);
    return { processed, settled };
  }

  /** Exposed for LessonsService hook */
  getSync(): JourneySyncService {
    return this.sync;
  }
}
