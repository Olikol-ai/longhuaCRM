import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LessonEntity } from '../lessons/entities/lesson.entity';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { JourneyModule } from '../journey/journey.module';
import { TeacherMonthlyPayoutEntity } from './entities/teacher-monthly-payout.entity';
import { TeacherPaymentEntity } from './entities/teacher-payment.entity';
import { TeacherPaymentsController } from './teacher-payments.controller';
import { TeacherPaymentsRepository } from './teacher-payments.repository';
import { TeacherPaymentsService } from './teacher-payments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      TeacherPaymentEntity,
      TeacherMonthlyPayoutEntity,
      TeacherEntity,
      LessonEntity,
    ]),
    forwardRef(() => JourneyModule),
  ],
  controllers: [TeacherPaymentsController],
  providers: [TeacherPaymentsRepository, TeacherPaymentsService],
  exports: [TeacherPaymentsRepository, TeacherPaymentsService, TypeOrmModule],
})
export class TeacherPaymentsModule {}
