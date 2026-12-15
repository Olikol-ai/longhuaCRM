import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { TeachersService } from '../teachers/teachers.service';
import { StudentEntity } from '../students/entities/student.entity';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyMetricsService } from './journey-metrics.service';

export type JourneyBackfillReport = {
  dryRun: boolean;
  teachersProcessed: number;
  teacherMonthsProcessed: number;
  teacherAwardsGranted: number;
  studentsProcessed: number;
  studentAwardsGranted: number;
  ambiguities: string[];
};

@Injectable()
export class JourneyBackfillService {
  private readonly logger = new Logger(JourneyBackfillService.name);

  constructor(
    @InjectRepository(StudentEntity)
    private readonly studentRepo: Repository<StudentEntity>,
    private readonly teachersService: TeachersService,
    private readonly metrics: JourneyMetricsService,
    private readonly awards: JourneyAwardsService,
  ) {}

  async run(options?: { dryRun?: boolean }): Promise<JourneyBackfillReport> {
    const dryRun = options?.dryRun === true;
    const report: JourneyBackfillReport = {
      dryRun,
      teachersProcessed: 0,
      teacherMonthsProcessed: 0,
      teacherAwardsGranted: 0,
      studentsProcessed: 0,
      studentAwardsGranted: 0,
      ambiguities: [],
    };

    await this.awards.ensureCatalog();

    // Only CRM-active teachers (status + linked active teacher user).
    const teachers = await this.teachersService.findActive();
    const teacherTitles = await this.awards.listActiveTitles('teacher');
    for (const teacher of teachers) {
      report.teachersProcessed += 1;
      const count = await this.metrics.countTeacherCompletedLifetime(teacher.id);
      // Keep month breakdown for diagnostics only — awards use lifetime.
      const months = await this.metrics.listTeacherCompletedMonths(teacher.id);
      report.teacherMonthsProcessed += months.length;

      if (dryRun) {
        report.teacherAwardsGranted += teacherTitles.filter(
          (t) => t.threshold != null && t.threshold <= count,
        ).length;
        continue;
      }
      const { granted } = await this.awards.syncThresholdAwards({
        subjectType: 'teacher',
        subjectId: teacher.id,
        audience: 'teacher',
        periodKey: this.metrics.teacherPeriodKey(),
        metricValue: count,
      });
      report.teacherAwardsGranted += granted.length;
    }

    // Non-inactive, non-archived students only — do not invent visits or touch history.
    const students = await this.studentRepo.find({
      select: ['id', 'name'],
      where: { status: Not('inactive'), isArchived: false },
    });
    for (const student of students) {
      report.studentsProcessed += 1;
      const count = await this.metrics.countStudentAttendedLifetime(student.id);
      if (dryRun) {
        const titles = await this.awards.listActiveTitles('student');
        report.studentAwardsGranted += titles.filter(
          (t) => t.threshold != null && t.threshold <= count,
        ).length;
        continue;
      }
      const { granted } = await this.awards.syncThresholdAwards({
        subjectType: 'student',
        subjectId: student.id,
        audience: 'student',
        periodKey: this.metrics.studentPeriodKey(),
        metricValue: count,
      });
      report.studentAwardsGranted += granted.length;
    }

    this.logger.log(
      `Journey backfill ${dryRun ? 'dry-run' : 'apply'}: teachers=${report.teachersProcessed} lifetimeAwards≈${report.teacherAwardsGranted} students=${report.studentsProcessed}`,
    );
    return report;
  }
}
