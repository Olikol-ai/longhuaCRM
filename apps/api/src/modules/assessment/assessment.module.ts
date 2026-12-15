import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecureFilesModule } from '../files/secure-files.module';
import { EnrollmentEntity } from '../courses/entities/enrollment.entity';
import { GroupMemberEntity } from '../groups/entities/group-member.entity';
import { NotificationsModule } from '../notifications/notifications.module';
import { StudentEntity } from '../students/entities/student.entity';
import { StudentsModule } from '../students/students.module';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { TeachersModule } from '../teachers/teachers.module';
import { TelegramModule } from '../telegram/telegram.module';
import { UserEntity } from '../users/entities/user.entity';
import { AssessmentAssignmentsController } from './controllers/assessment-assignments.controller';
import { AssessmentAttemptsController } from './controllers/assessment-attempts.controller';
import { AssessmentAttachmentsController } from './controllers/assessment-attachments.controller';
import { AssessmentReadingTasksController } from './controllers/assessment-reading-tasks.controller';
import { AssessmentListeningTasksController } from './controllers/assessment-listening-tasks.controller';
import { AssessmentExamBlocksController } from './controllers/assessment-exam-blocks.controller';
import { AssessmentExamsController } from './controllers/assessment-exams.controller';
import { AssessmentQuestionsController } from './controllers/assessment-questions.controller';
import { AssessmentResultsController } from './controllers/assessment-results.controller';
import { AssessmentAdminController } from './controllers/assessment-admin.controller';
import { AssessmentController } from './controllers/assessment.controller';
import { AssessmentExamTxtImportController } from './controllers/assessment-exam-txt-import.controller';
import { ASSESSMENT_ENTITIES } from './entities';
import { ASSESSMENT_REPOSITORIES } from './repositories';
import { ASSESSMENT_SERVICES } from './services';
import { ExamTxtImportService } from './txt-import/exam-txt-import.service';

/**
 * LongHua Assessment bounded context.
 *
 * Hierarchy: TestQuestion / ReadingTask / ListeningTask → Exam parts → Attempt.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ...ASSESSMENT_ENTITIES,
      StudentEntity,
      TeacherEntity,
      UserEntity,
      GroupMemberEntity,
      EnrollmentEntity,
    ]),
    StudentsModule,
    TeachersModule,
    SecureFilesModule,
    NotificationsModule,
    TelegramModule,
  ],
  controllers: [
    AssessmentController,
    AssessmentQuestionsController,
    AssessmentReadingTasksController,
    AssessmentListeningTasksController,
    AssessmentExamBlocksController,
    AssessmentExamsController,
    AssessmentAssignmentsController,
    AssessmentAttemptsController,
    AssessmentAttachmentsController,
    AssessmentResultsController,
    AssessmentAdminController,
    AssessmentExamTxtImportController,
  ],
  providers: [
    ...ASSESSMENT_REPOSITORIES,
    ...ASSESSMENT_SERVICES,
    ExamTxtImportService,
  ],
  exports: [...ASSESSMENT_SERVICES, ...ASSESSMENT_REPOSITORIES, TypeOrmModule],
})
export class AssessmentModule {}
