import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { LessonsModule } from '../lessons/lessons.module';
import { PaymentEntity } from '../payments/entities/payment.entity';
import { StudentEntity } from '../students/entities/student.entity';
import { StudentsModule } from '../students/students.module';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { TeachersModule } from '../teachers/teachers.module';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminDashboardService } from './admin-dashboard.service';
import { DashboardController } from './dashboard.controller';

@Module({
  imports: [
    TeachersModule,
    StudentsModule,
    LessonsModule,
    TypeOrmModule.forFeature([
      PaymentEntity,
      LessonEntity,
      StudentEntity,
      TeacherEntity,
    ]),
  ],
  controllers: [DashboardController],
  providers: [AdminDashboardService, AdminAnalyticsService],
})
export class DashboardModule {}
