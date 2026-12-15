import { Module, OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JOURNEY_ENTITIES } from './entities';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { AttendanceEntity } from '../lessons/entities/attendance.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { TeachersModule } from '../teachers/teachers.module';
import { JourneyAwardsService } from './journey-awards.service';
import { JourneyBackfillService } from './journey-backfill.service';
import { JourneyMetricsService } from './journey-metrics.service';
import { JourneySyncService } from './journey-sync.service';
import { JourneyService } from './journey.service';
import { JourneyMeController } from './journey-me.controller';
import { JourneyAdminController } from './journey-admin.controller';

@Module({
  imports: [
    TeachersModule,
    TypeOrmModule.forFeature([
      ...JOURNEY_ENTITIES,
      LessonEntity,
      AttendanceEntity,
      TeacherEntity,
      StudentEntity,
    ]),
  ],
  controllers: [JourneyMeController, JourneyAdminController],
  providers: [
    JourneyMetricsService,
    JourneyAwardsService,
    JourneySyncService,
    JourneyBackfillService,
    JourneyService,
  ],
  exports: [JourneySyncService, JourneyService],
})
export class JourneyModule implements OnModuleInit {
  constructor(private readonly awards: JourneyAwardsService) {}

  async onModuleInit(): Promise<void> {
    await this.awards.ensureCatalog();
  }
}
