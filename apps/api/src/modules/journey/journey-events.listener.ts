import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ASSESSMENT_RESULT_PASSED,
} from '../assessment/events/assessment-result.events';
import { AssessmentResultEntity } from '../assessment/entities';
import { AssessmentAttemptEntity } from '../assessment/entities';
import { JourneySyncService } from './journey-sync.service';

@Injectable()
export class JourneyEventsListener {
  private readonly logger = new Logger(JourneyEventsListener.name);

  constructor(
    private readonly journeySync: JourneySyncService,
    @InjectRepository(AssessmentAttemptEntity)
    private readonly attemptRepo: Repository<AssessmentAttemptEntity>,
  ) {}

  @OnEvent(ASSESSMENT_RESULT_PASSED)
  async onAssessmentPassed(result: AssessmentResultEntity): Promise<void> {
    try {
      if (!result?.attemptId) return;
      const attempt = await this.attemptRepo.findOne({
        where: { id: result.attemptId },
        select: ['id', 'studentId'],
      });
      if (!attempt?.studentId) return;
      await this.journeySync.afterLearningProgress(attempt.studentId);
    } catch (error) {
      this.logger.warn(
        `Journey exam sync failed: ${(error as Error).message}`,
      );
    }
  }
}
