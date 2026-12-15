import { Injectable, Logger } from '@nestjs/common';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyMetricsService } from './journey-metrics.service';

@Injectable()
export class JourneySyncService {
  private readonly logger = new Logger(JourneySyncService.name);

  constructor(
    private readonly metrics: JourneyMetricsService,
    private readonly awards: JourneyAwardsService,
  ) {}

  async syncTeacherLifetime(teacherId: string): Promise<void> {
    const metricValue = await this.metrics.countTeacherCompletedLifetime(teacherId);
    await this.awards.syncThresholdAwards({
      subjectType: 'teacher',
      subjectId: teacherId,
      audience: 'teacher',
      periodKey: this.metrics.teacherPeriodKey(),
      metricValue,
    });
  }

  /** @deprecated Monthly teacher sync — use syncTeacherLifetime. */
  async syncTeacherPeriod(teacherId: string, _periodKey: string): Promise<void> {
    await this.syncTeacherLifetime(teacherId);
  }

  async syncStudentLifetime(studentId: string): Promise<void> {
    const metricValue = await this.metrics.countStudentAttendedLifetime(studentId);
    await this.awards.syncThresholdAwards({
      subjectType: 'student',
      subjectId: studentId,
      audience: 'student',
      periodKey: this.metrics.studentPeriodKey(),
      metricValue,
    });
  }

  /**
   * Best-effort after lesson completion / attendance change.
   * Never throws to caller — lesson transaction must not roll back.
   */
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
      this.logger.warn(
        `Journey sync failed: ${(error as Error).message}`,
      );
    }
  }
}
