import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { normalizeRole } from '../../common/constants/roles';
import { JwtPayload } from '../auth/auth.service';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyBackfillService } from './journey-backfill.service';
import { JourneyMetricsService } from './journey-metrics.service';
import { JourneySyncService } from './journey-sync.service';
import { JourneyTitleEntity } from './entities';

@Injectable()
export class JourneyService {
  constructor(
    private readonly metrics: JourneyMetricsService,
    private readonly awards: JourneyAwardsService,
    private readonly sync: JourneySyncService,
    private readonly backfill: JourneyBackfillService,
    @InjectRepository(TeacherEntity)
    private readonly teacherRepo: Repository<TeacherEntity>,
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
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

  private serializeTitle(title: JourneyTitleEntity | null) {
    if (!title) return null;
    return {
      code: title.code,
      title: title.title,
      description: title.description,
      threshold: title.threshold,
      iconKey: title.iconKey,
      sortOrder: title.sortOrder,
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
    const unacked = await this.awards.listUnacked({
      subjectType: 'teacher',
      subjectId: id,
    });
    // Informational only — career progress is lifetime, not monthly.
    const months = await this.metrics.listTeacherCompletedMonths(id);

    return {
      subjectType: 'teacher' as const,
      subjectId: id,
      periodKey,
      metricValue,
      metricLabel: 'проведённых занятий за всё время',
      currentTitle: this.serializeTitle(progress.currentTitle),
      nextTitle: this.serializeTitle(progress.nextTitle),
      remaining: progress.remaining,
      titles: titles.map((t) => this.serializeTitle(t)),
      periodAwards: careerAwards.map((a) => ({
        id: a.id,
        titleCode: a.titleCode,
        title: a.title ? this.serializeTitle(a.title) : null,
        periodKey: a.periodKey,
        source: a.source,
        metricValue: a.metricValue,
        awardedAt: a.awardedAt,
        reason: a.reason,
      })),
      awards: allAwards.map((a) => ({
        id: a.id,
        titleCode: a.titleCode,
        title: a.title ? this.serializeTitle(a.title) : null,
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
          title: a.title ? this.serializeTitle(a.title) : null,
          periodKey: a.periodKey,
          metricValue: a.metricValue,
          awardedAt: a.awardedAt,
        })),
    };
  }

  async getStudentProgress(actor: JwtPayload, studentId?: string) {
    const id = await this.resolveStudentId(actor, studentId);
    const metricValue = await this.metrics.countStudentAttendedLifetime(id);
    const titles = await this.awards.listActiveTitles('student');
    const progress = this.awards.resolveProgress(titles, metricValue);
    const allAwards = await this.awards.listAwards({
      subjectType: 'student',
      subjectId: id,
    });
    const unacked = await this.awards.listUnacked({
      subjectType: 'student',
      subjectId: id,
    });

    return {
      subjectType: 'student' as const,
      subjectId: id,
      periodKey: this.metrics.studentPeriodKey(),
      metricValue,
      metricLabel: 'посещённых занятий за всё время',
      currentTitle: this.serializeTitle(progress.currentTitle),
      nextTitle: this.serializeTitle(progress.nextTitle),
      remaining: progress.remaining,
      titles: titles.map((t) => this.serializeTitle(t)),
      awards: allAwards.map((a) => ({
        id: a.id,
        titleCode: a.titleCode,
        title: a.title ? this.serializeTitle(a.title) : null,
        periodKey: a.periodKey,
        source: a.source,
        metricValue: a.metricValue,
        awardedAt: a.awardedAt,
        reason: a.reason,
      })),
      congratulations: unacked.map((a) => ({
        id: a.id,
        titleCode: a.titleCode,
        title: a.title ? this.serializeTitle(a.title) : null,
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
    const teachers = await this.teacherRepo.find({ select: ['id', 'name'] });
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

    const students = await this.studentRepo.find({
      select: ['id', 'name'],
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

  grantManual(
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
    return this.awards.grantManual({
      ...body,
      awardedByUserId: actor.sub,
    });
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
    },
  ) {
    return this.awards.updateTitle({ code, ...body });
  }

  runBackfill(dryRun: boolean) {
    return this.backfill.run({ dryRun });
  }

  /** Exposed for LessonsService hook */
  getSync(): JourneySyncService {
    return this.sync;
  }
}
