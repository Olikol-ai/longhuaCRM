import { Module, OnModuleInit, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JOURNEY_ENTITIES } from './entities';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { AttendanceEntity } from '../lessons/entities/attendance.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { UserEntity } from '../users/entities/user.entity';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { TeacherMonthlyPayoutEntity } from '../teacher-payments/entities/teacher-monthly-payout.entity';
import { AssessmentAttemptEntity, AssessmentResultEntity } from '../assessment/entities';
import { HomeworkAssignmentEntity } from '../homework/entities/homework-assignment.entity';
import { TeachersModule } from '../teachers/teachers.module';
import { TelegramModule } from '../telegram/telegram.module';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyBackfillService } from './journey-backfill.service';
import { JourneyEventsListener } from './journey-events.listener';
import { JourneyMetricsService } from './journey-metrics.service';
import { JourneyNotifyService } from './journey-notify.service';
import { JourneySyncService } from './journey-sync.service';
import { JourneyService } from './journey.service';
import { JourneyMeController } from './journey-me.controller';
import { JourneyAdminController } from './journey-admin.controller';
import { JourneyOutboxJobsService } from './journey-outbox.jobs';

@Module({
  imports: [
    TeachersModule,
    forwardRef(() => TelegramModule),
    TypeOrmModule.forFeature([
      ...JOURNEY_ENTITIES,
      LessonEntity,
      AttendanceEntity,
      TeacherEntity,
      StudentEntity,
      UserEntity,
      PaymentEntity,
      TeacherMonthlyPayoutEntity,
      AssessmentResultEntity,
      AssessmentAttemptEntity,
      HomeworkAssignmentEntity,
    ]),
  ],
  controllers: [JourneyMeController, JourneyAdminController],
  providers: [
    JourneyMetricsService,
    JourneyAwardsService,
    JourneyNotifyService,
    JourneySyncService,
    JourneyBackfillService,
    JourneyEventsListener,
    JourneyOutboxJobsService,
    JourneyService,
  ],
  exports: [JourneySyncService, JourneyService, JourneyNotifyService],
})
export class JourneyModule implements OnModuleInit {
  constructor(
    private readonly awards: JourneyAwardsService,
    private readonly notify: JourneyNotifyService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.awards.ensureCatalog();
    // Settle historical backfill outbox once at boot (idempotent, no deletes).
    try {
      await this.notify.settleHistoricalPending(500);
    } catch {
      // non-fatal
    }
  }
}
