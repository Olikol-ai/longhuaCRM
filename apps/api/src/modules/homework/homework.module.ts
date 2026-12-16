import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AssessmentModule } from '../assessment/assessment.module';
import { JourneyModule } from '../journey/journey.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { StudentEntity } from '../students/entities/student.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { TelegramModule } from '../telegram/telegram.module';
import { TutorEntity } from '../tutors/entities/tutor.entity';
import { TutorStudentEntity } from '../tutors/entities/tutor-student.entity';
import { UserEntity } from '../users/entities/user.entity';
import { HomeworkController } from './controllers/homework.controller';
import { HOMEWORK_ENTITIES } from './entities';
import { AssessmentListeningQuestionEntity } from '../assessment/entities/assessment-listening-question.entity';
import { AssessmentListeningTaskEntity } from '../assessment/entities/assessment-listening-task.entity';
import { AssessmentQuestionEntity } from '../assessment/entities/assessment-question.entity';
import { AssessmentReadingQuestionEntity } from '../assessment/entities/assessment-reading-question.entity';
import { AssessmentReadingTaskEntity } from '../assessment/entities/assessment-reading-task.entity';
import { HomeworkNotifierService } from './services/homework-notifier.service';
import { HomeworkService } from './services/homework.service';
import { DomainAccessModule } from '../../common/access/domain-access.module';

/**
 * Homework bounded context.
 * Owns homework_* tables; supports homework_tasks (shared library) and inline homework_items.
 * Reuses AssessmentScoringService for attempt scoring.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ...HOMEWORK_ENTITIES,
      AssessmentQuestionEntity,
      AssessmentReadingTaskEntity,
      AssessmentReadingQuestionEntity,
      AssessmentListeningTaskEntity,
      AssessmentListeningQuestionEntity,
      StudentEntity,
      TeacherEntity,
      TutorEntity,
      TutorStudentEntity,
      UserEntity,
    ]),
    AssessmentModule,
    DomainAccessModule,
    NotificationsModule,
    TelegramModule,
    forwardRef(() => JourneyModule),
  ],
  controllers: [HomeworkController],
  providers: [HomeworkService, HomeworkNotifierService],
  exports: [HomeworkService],
})
export class HomeworkModule {}
