import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, In } from 'typeorm';
import { LessonAccessService } from '../../common/access/lesson-access.service';
import { StudentAccessService } from '../../common/access/student-access.service';
import { NO_ACCESS_UUID } from '../../common/access/access.constants';
import { TeacherAccessService } from '../../common/access/teacher-access.service';
import { TutorAccessService } from '../../common/access/tutor-access.service';
import { normalizeRole } from '../../common/constants/roles';
import { JwtPayload } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { EnrollmentProgressService } from '../courses/enrollment-progress.service';
import { GroupEntity } from '../groups/entities/group.entity';
import { GroupMemberEntity } from '../groups/entities/group-member.entity';
import { LessonConfirmationService } from '../lesson-confirmations/lesson-confirmation.service';
import { AvailabilityBookingEntity } from '../schedule/entities/availability-booking.entity';
import { ScheduleService } from '../schedule/schedule.service';
import { StudentEntity } from '../students/entities/student.entity';
import { StudentBalanceService } from '../students/student-balance.service';
import { TeacherEntity } from '../teachers/entities/teacher.entity';
import { TeacherPaymentsService } from '../teacher-payments/teacher-payments.service';
import { TutorEntity } from '../tutors/entities/tutor.entity';
import { TutorStudentEntity } from '../tutors/entities/tutor-student.entity';
import { TeacherStudentContactEntity } from '../teacher-student-contacts/entities/teacher-student-contact.entity';
import { TeacherStudentContactBalanceService } from '../teacher-student-contacts/teacher-student-contact-balance.service';
import { AttendanceEntity } from './entities/attendance.entity';
import { shouldResyncGroupAttendanceFromMembership } from './lesson-group-attendance';
import {
  isScheduleOccupyingLessonStatus,
  LessonEntity,
} from './entities/lesson.entity';
import {
  LessonStudentChangeHistoryEntity,
  LessonStudentTargetType,
} from './entities/lesson-student-change-history.entity';
import { CreateAttendanceDto } from './dto/create-attendance.dto';
import { CreateLessonDto } from './dto/create-lesson.dto';
import { UpdateAttendanceDto } from './dto/update-attendance.dto';
import { UpdateLessonDto } from './dto/update-lesson.dto';
import { UpdateLessonStudentsDto } from './dto/update-lesson-students.dto';
import {
  assertContactOwnedByInstructor,
  assertLessonParticipant,
} from './lesson-participant';
import {
  isLessonCreateTooSoon,
  LESSON_CREATE_LEAD_TIME_MESSAGE,
  shouldEnforceLessonCreateLeadTime,
} from './lesson-create-lead-time';
import {
  LESSON_RESCHEDULED,
  LESSON_UPDATED,
  LessonRescheduledPayload,
  LessonUpdatedChangedField,
  LessonUpdatedPayload,
} from './events/lesson.events';
import { formatStudentProfileDisplayName } from '../users/display-name.util';
import { LessonsRepository } from './lessons.repository';
import { ListLessonsQueryDto } from './dto/list-lessons-query.dto';
import { LessonRecurrenceExceptionsService } from './lesson-recurrence-exceptions.service';
import { LessonRecurrenceSeriesEntity } from './entities/lesson-recurrence-series.entity';
import {
  LessonRecurrenceApplyScope,
  normalizeLessonRecurrenceApplyScope,
} from './dto/lesson-recurrence.dto';
import { JourneySyncService } from '../journey/journey-sync.service';

import {
  shouldDeductLessonBalance,
} from '../student-balances/student-balance-math';

/** Terminal lesson statuses a teacher cannot change again after confirming. */
const TEACHER_LOCKED_LESSON_STATUSES = new Set([
  'completed',
  'cancelled',
  'missed',
  'missed_no_notice',
  'rescheduled',
]);

/**
 * Statuses that already ran financial side-effects (balance + TeacherPayment).
 * Leaving these via PATCH/cancel without a compensating reverse would corrupt money state.
 * We forbid the transition rather than auto-mutating historical balances.
 */
const FINANCIALLY_FINALIZED_LESSON_STATUSES = new Set(['completed']);

/** Attendance statuses a teacher cannot overwrite after confirmation. */
const TEACHER_LOCKED_ATTENDANCE_STATUSES = new Set([
  'attended',
  'late',
  'missed',
  'missed_no_notice',
  'excused',
  'cancelled',
]);

type StudentLessonParticipant =
  | { kind: 'student'; id: string }
  | { kind: 'tutor_student', id: string }
  | { kind: 'contact'; id: string };

@Injectable()
export class LessonsService {
  private readonly logger = new Logger(LessonsService.name);

  constructor(
    private readonly repository: LessonsRepository,
    private readonly studentBalanceService: StudentBalanceService,
    private readonly lessonAccess: LessonAccessService,
    private readonly studentAccess: StudentAccessService,
    private readonly teacherAccess: TeacherAccessService,
    private readonly tutorAccess: TutorAccessService,
    private readonly scheduleService: ScheduleService,
    private readonly teacherPaymentsService: TeacherPaymentsService,
    private readonly enrollmentProgress: EnrollmentProgressService,
    private readonly lessonConfirmations: LessonConfirmationService,
    private readonly audit: AuditService,
    private readonly events: EventEmitter2,
    private readonly contactBalanceService: TeacherStudentContactBalanceService,
    private readonly recurrenceExceptions: LessonRecurrenceExceptionsService,
    private readonly journeySync: JourneySyncService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  private async notifyJourney(lesson: LessonEntity): Promise<void> {
    const attendanceRows = await this.dataSource.getRepository(AttendanceEntity).find({
      where: { lessonId: lesson.id },
    });
    const studentIds = attendanceRows
      .map((row) => row.studentId)
      .filter((id): id is string => Boolean(id));
    if (lesson.primaryStudentId) {
      studentIds.push(lesson.primaryStudentId);
    }
    await this.journeySync.afterLessonChange({
      teacherId: lesson.teacherId,
      lessonDate: lesson.date,
      studentIds,
      lessonId: lesson.id,
    });
  }

  async findAll(
    actor: JwtPayload,
    query: ListLessonsQueryDto = {},
  ): Promise<LessonEntity[]> {
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('from must be on or before to');
    }

    let where = (await this.lessonAccess.scopeLessonFilter(
      actor,
      {},
    )) as FindOptionsWhere<LessonEntity>;

    const studentId = query.student_id?.trim();
    if (studentId) {
      where = await this.intersectWhereWithStudentLessons(actor, where, studentId);
    }

    const hasListOptions = Boolean(
      query.from
      || query.to
      || query.limit != null
      || query.offset != null
      || studentId,
    );
    const rows = hasListOptions
      ? await this.repository.findListed(where, {
          from: query.from,
          to: query.to,
          limit: query.limit,
          offset: query.offset,
        })
      : await this.repository.filter(where);
    return this.attachDisplayNames(rows);
  }

  private async intersectWhereWithStudentLessons(
    actor: JwtPayload,
    where: FindOptionsWhere<LessonEntity>,
    studentId: string,
  ): Promise<FindOptionsWhere<LessonEntity>> {
    if (normalizeRole(actor.role) === 'student') {
      const ownId = await this.studentAccess.resolveStudentId(actor);
      if (!ownId || ownId !== studentId) {
        throw new ForbiddenException('Cannot access another student lesson');
      }
    } else {
      await this.studentAccess.assertCanReadStudent(actor, studentId);
    }

    const lessonIds = await this.lessonAccess.listLessonIdsForStudent(studentId);
    if (lessonIds.length === 0) {
      return { id: NO_ACCESS_UUID };
    }

    const existing = where.id;
    if (!existing) {
      return { ...where, id: In(lessonIds) };
    }
    if (typeof existing === 'string') {
      return lessonIds.includes(existing) ? where : { id: NO_ACCESS_UUID };
    }

    const current = this.readFindOperatorIds(existing);
    if (!current) {
      return { ...where, id: In(lessonIds) };
    }
    const allowed = new Set(lessonIds);
    const next = current.filter((id) => allowed.has(id));
    if (next.length === 0) {
      return { id: NO_ACCESS_UUID };
    }
    return { ...where, id: In(next) };
  }

  private readFindOperatorIds(value: unknown): string[] | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    const operator = value as { value?: unknown; _value?: unknown };
    const raw = operator.value ?? operator._value;
    if (!Array.isArray(raw)) {
      return null;
    }
    return raw.map((id) => String(id));
  }

  /**
   * Canonical day lists for Admin Dashboard (same school calendar as Schedule digests).
   * Counts and rows share this query — no client-side slice of a capped list.
   */
  async listNonCancelledByDatesForAdmin(
    actor: JwtPayload,
    dates: string[],
  ): Promise<LessonEntity[]> {
    if (normalizeRole(actor.role) !== 'admin') {
      throw new ForbiddenException('Admin only');
    }
    const rows = await this.repository.findNonCancelledByDates(dates);
    return this.attachDisplayNames(rows);
  }

  async countNonCancelledByDateForAdmin(actor: JwtPayload, date: string): Promise<number> {
    if (normalizeRole(actor.role) !== 'admin') {
      throw new ForbiddenException('Admin only');
    }
    return this.repository.countNonCancelledByDate(date);
  }

  async findById(actor: JwtPayload, id: string): Promise<LessonEntity> {
    await this.lessonAccess.assertCanReadLesson(actor, id);
    const row = await this.repository.findById(id);
    if (!row) {
      throw new NotFoundException('Lesson not found');
    }
    return (await this.attachDisplayNames([row]))[0];
  }

  /**
   * Change the primary student target on an individual / contact / tutor_student lesson.
   * Group composition is not editable here.
   */
  async updateStudents(
    actor: JwtPayload,
    id: string,
    dto: UpdateLessonStudentsDto,
  ): Promise<LessonEntity> {
    const before = await this.repository.findById(id);
    if (!before) {
      throw new NotFoundException('Lesson not found');
    }

    await this.lessonAccess.assertCanChangeLessonStudents(actor, before);

    if (before.groupId || before.lessonType === 'group') {
      throw new BadRequestException(
        'Состав группового урока меняется через группу, а не через эту кнопку',
      );
    }

    const newTarget = this.resolveUpdateStudentsTarget(dto);
    await this.assertLessonStudentTargetAllowed(before, newTarget);

    const oldTarget = this.resolveCurrentLessonTarget(before);
    if (
      oldTarget &&
      oldTarget.type === newTarget.type &&
      oldTarget.id === newTarget.id
    ) {
      return (await this.attachDisplayNames([before]))[0];
    }

    const needsBalanceOps = shouldDeductLessonBalance(before.status);

    const updated = await this.dataSource.transaction(async (manager) => {
      const lessonRepo = manager.getRepository(LessonEntity);
      const locked = await lessonRepo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) {
        throw new NotFoundException('Lesson not found');
      }

      let balanceRestored = false;
      if (needsBalanceOps && oldTarget) {
        balanceRestored = await this.restoreBalanceForLessonTarget(
          locked,
          oldTarget,
          manager,
          actor.sub,
        );
      }

      locked.primaryStudentId =
        newTarget.type === 'student' ? newTarget.id : null;
      locked.primaryTutorStudentId =
        newTarget.type === 'tutor_student' ? newTarget.id : null;
      locked.primaryTeacherStudentContactId =
        newTarget.type === 'teacher_student_contact' ? newTarget.id : null;
      await lessonRepo.save(locked);

      await this.syncAttendanceForLessonTarget(locked, newTarget, manager);

      let balanceDeducted = false;
      if (needsBalanceOps) {
        balanceDeducted = await this.deductBalanceForLessonTarget(
          locked,
          newTarget,
          manager,
          actor.sub,
        );
      }

      const oldDisplayName = await this.resolveTargetDisplayName(
        oldTarget,
        manager,
      );
      const newDisplayName =
        (await this.resolveTargetDisplayName(newTarget, manager)) ||
        'Без имени';

      await manager.getRepository(LessonStudentChangeHistoryEntity).save(
        manager.getRepository(LessonStudentChangeHistoryEntity).create({
          lessonId: locked.id,
          actorUserId: actor.sub || null,
          actorRole: normalizeRole(actor.role),
          oldTargetType: oldTarget?.type ?? null,
          oldTargetId: oldTarget?.id ?? null,
          oldDisplayName: oldDisplayName,
          newTargetType: newTarget.type,
          newTargetId: newTarget.id,
          newDisplayName,
          balanceRestored,
          balanceDeducted,
        }),
      );

      return locked;
    });

    await this.audit.log({
      actorUserId: actor.sub,
      action: 'lesson_student_changed',
      entityType: 'Lesson',
      entityId: id,
      summary: [
        `Смена ученика урока.`,
        oldTarget
          ? `Было: ${oldTarget.type}:${oldTarget.id}`
          : 'Было: (пусто)',
        `Стало: ${newTarget.type}:${newTarget.id}`,
        needsBalanceOps ? 'Баланс пересчитан.' : 'Без операций с балансом.',
      ].join(' '),
    });

    const withNames = await this.repository.findById(updated.id);
    return (await this.attachDisplayNames([withNames ?? updated]))[0];
  }

  async listStudentChanges(
    actor: JwtPayload,
    lessonId: string,
    limit = 20,
  ): Promise<LessonStudentChangeHistoryEntity[]> {
    await this.lessonAccess.assertCanReadLesson(actor, lessonId);
    const take = Math.min(Math.max(Number(limit) || 20, 1), 50);
    return this.dataSource.getRepository(LessonStudentChangeHistoryEntity).find({
      where: { lessonId },
      order: { createdAt: 'DESC' },
      take,
    });
  }

  private resolveUpdateStudentsTarget(
    dto: UpdateLessonStudentsDto,
  ): { type: LessonStudentTargetType; id: string } {
    const targets: Array<{ type: LessonStudentTargetType; id: string }> = [];
    if (dto.student_id) {
      targets.push({ type: 'student', id: dto.student_id });
    }
    if (dto.tutor_student_id) {
      targets.push({ type: 'tutor_student', id: dto.tutor_student_id });
    }
    if (dto.teacher_student_contact_id) {
      targets.push({
        type: 'teacher_student_contact',
        id: dto.teacher_student_contact_id,
      });
    }
    if (targets.length !== 1) {
      throw new BadRequestException(
        'Укажите ровно одного ученика (student_id, tutor_student_id или teacher_student_contact_id)',
      );
    }
    return targets[0];
  }

  private resolveCurrentLessonTarget(
    lesson: LessonEntity,
  ): { type: LessonStudentTargetType; id: string } | null {
    if (lesson.primaryStudentId) {
      return { type: 'student', id: lesson.primaryStudentId };
    }
    if (lesson.primaryTutorStudentId) {
      return { type: 'tutor_student', id: lesson.primaryTutorStudentId };
    }
    if (lesson.primaryTeacherStudentContactId) {
      return {
        type: 'teacher_student_contact',
        id: lesson.primaryTeacherStudentContactId,
      };
    }
    return null;
  }

  private async assertLessonStudentTargetAllowed(
    lesson: LessonEntity,
    target: { type: LessonStudentTargetType; id: string },
  ): Promise<void> {
    if (lesson.tutorId && !lesson.teacherId) {
      if (target.type === 'student') {
        throw new BadRequestException(
          'Для урока репетитора выберите ученика из блокнота',
        );
      }
      if (target.type === 'tutor_student') {
        const tutorStudent = await this.dataSource
          .getRepository(TutorStudentEntity)
          .findOne({ where: { id: target.id } });
        if (!tutorStudent) {
          throw new NotFoundException('Ученик репетитора не найден');
        }
        if (tutorStudent.tutorId !== lesson.tutorId) {
          throw new BadRequestException(
            'Ученик не принадлежит репетитору этого урока',
          );
        }
        return;
      }
      const contact = await this.dataSource
        .getRepository(TeacherStudentContactEntity)
        .findOne({ where: { id: target.id } });
      if (!contact || contact.status === 'inactive') {
        throw new NotFoundException('Личный ученик не найден');
      }
      if (contact.ownerType !== 'tutor' || contact.ownerId !== lesson.tutorId) {
        throw new BadRequestException(
          'Личный ученик не принадлежит репетитору этого урока',
        );
      }
      return;
    }

    if (!lesson.teacherId) {
      throw new BadRequestException('У урока не указан преподаватель');
    }

    if (target.type === 'tutor_student') {
      throw new BadRequestException(
        'Для урока преподавателя выберите CRM-ученика или личного контакта',
      );
    }

    if (target.type === 'student') {
      const student = await this.dataSource
        .getRepository(StudentEntity)
        .findOne({ where: { id: target.id } });
      if (!student) {
        throw new NotFoundException('Ученик не найден');
      }
      if (student.assignedTeacherId !== lesson.teacherId) {
        throw new BadRequestException(
          'Ученик не закреплён за преподавателем этого урока',
        );
      }
      return;
    }

    const contact = await this.dataSource
      .getRepository(TeacherStudentContactEntity)
      .findOne({ where: { id: target.id } });
    if (!contact || contact.status === 'inactive') {
      throw new NotFoundException('Личный ученик не найден');
    }
    if (
      contact.ownerType !== 'teacher' ||
      contact.ownerId !== lesson.teacherId
    ) {
      throw new BadRequestException(
        'Личный ученик не принадлежит преподавателю этого урока',
      );
    }
  }

  private async restoreBalanceForLessonTarget(
    lesson: LessonEntity,
    target: { type: LessonStudentTargetType; id: string },
    manager: EntityManager,
    actorUserId: string | null,
  ): Promise<boolean> {
    if (target.type === 'student') {
      return this.studentBalanceService.restoreBalanceForReassignment(
        lesson.id,
        target.id,
        manager,
      );
    }
    if (target.type === 'teacher_student_contact') {
      // Contact restore reads primaryTeacherStudentContactId from the lesson —
      // call only while the old contact FK is still set.
      return this.contactBalanceService.restoreForCancelledLesson(
        lesson.id,
        manager,
        actorUserId,
      );
    }
    // TutorStudent notebook without contact balance: no balance ops.
    return false;
  }

  private async deductBalanceForLessonTarget(
    lesson: LessonEntity,
    target: { type: LessonStudentTargetType; id: string },
    manager: EntityManager,
    actorUserId: string | null,
  ): Promise<boolean> {
    if (target.type === 'student') {
      await this.studentBalanceService.handleLessonStatusUpdate(
        lesson.id,
        lesson.status,
        manager,
      );
      const attendance = await manager.getRepository(AttendanceEntity).findOne({
        where: { lessonId: lesson.id, studentId: target.id },
      });
      return Boolean(attendance?.balanceDeducted);
    }
    if (target.type === 'teacher_student_contact') {
      await this.contactBalanceService.deductForCompletedLesson(
        lesson.id,
        manager,
        actorUserId,
      );
      const attendance = await manager.getRepository(AttendanceEntity).findOne({
        where: {
          lessonId: lesson.id,
          teacherStudentContactId: target.id,
        },
      });
      return Boolean(attendance?.balanceDeducted);
    }
    // TutorStudent without contact balance: no balance ops.
    return false;
  }

  private async syncAttendanceForLessonTarget(
    lesson: LessonEntity,
    target: { type: LessonStudentTargetType; id: string },
    manager: EntityManager,
  ): Promise<void> {
    const attendanceRepo = manager.getRepository(AttendanceEntity);
    const rows = await attendanceRepo.find({ where: { lessonId: lesson.id } });

    const desiredStudentId = target.type === 'student' ? target.id : null;
    const desiredTutorStudentId =
      target.type === 'tutor_student' ? target.id : null;
    const desiredContactId =
      target.type === 'teacher_student_contact' ? target.id : null;

    const matching = rows.find((row) => {
      if (target.type === 'student') {
        return row.studentId === target.id;
      }
      if (target.type === 'tutor_student') {
        return row.tutorStudentId === target.id;
      }
      return row.teacherStudentContactId === target.id;
    });

    const applyTarget = (row: AttendanceEntity) => {
      row.studentId = desiredStudentId;
      row.tutorStudentId = desiredTutorStudentId;
      row.teacherStudentContactId = desiredContactId;
    };

    if (matching) {
      applyTarget(matching);
      await attendanceRepo.save(matching);
      for (const row of rows) {
        if (row.id !== matching.id) {
          await attendanceRepo.delete({ id: row.id });
        }
      }
      return;
    }

    if (rows.length >= 1) {
      const [keep, ...rest] = rows;
      applyTarget(keep);
      await attendanceRepo.save(keep);
      for (const row of rest) {
        await attendanceRepo.delete({ id: row.id });
      }
      return;
    }

    await attendanceRepo.save(
      attendanceRepo.create({
        lessonId: lesson.id,
        studentId: desiredStudentId,
        tutorStudentId: desiredTutorStudentId,
        teacherStudentContactId: desiredContactId,
        attendanceStatus:
          lesson.status === 'completed' ? 'attended' : 'enrolled',
        balanceDeducted: false,
      }),
    );
  }

  private async resolveTargetDisplayName(
    target: { type: LessonStudentTargetType; id: string } | null,
    manager: EntityManager,
  ): Promise<string | null> {
    if (!target) {
      return null;
    }
    if (target.type === 'student') {
      const student = await manager.getRepository(StudentEntity).findOne({
        where: { id: target.id },
        select: ['id', 'name', 'firstName', 'lastName'],
      });
      return student ? formatStudentProfileDisplayName(student) : target.id;
    }
    if (target.type === 'tutor_student') {
      const tutorStudent = await manager
        .getRepository(TutorStudentEntity)
        .findOne({ where: { id: target.id }, select: ['id', 'name'] });
      return tutorStudent?.name?.trim() || target.id;
    }
    const contact = await manager
      .getRepository(TeacherStudentContactEntity)
      .findOne({ where: { id: target.id }, select: ['id', 'name'] });
    return contact?.name?.trim() || target.id;
  }

  /**
   * @param actor Authenticated user for HTTP create. Pass null for trusted internal callers
   *              (e.g. lesson-series generator already authorized at the series endpoint).
   */
  async create(actor: JwtPayload | null, dto: CreateLessonDto): Promise<LessonEntity> {
    const normalized = this.normalizeCreateLessonDto(dto);

    if (normalized.lessonType === 'trial' && normalized.tutorId) {
      throw new BadRequestException(
        'Пробные занятия доступны только преподавателям школы',
      );
    }

    if (actor) {
      await this.assertCanCreateLesson(actor, normalized);
      this.assertLessonCreateLeadTime(actor, normalized.date, normalized.startTime);
    }

    if (normalized.tutorId) {
      return this.createTutorLesson(normalized);
    }

    if (!normalized.teacherId) {
      throw new BadRequestException(
        'Укажите преподавателя (teacherId) или репетитора (tutorId)',
      );
    }

    const duration = normalized.duration ?? 60;
    const participant = assertLessonParticipant(normalized);
    const isTrial = participant.kind === 'trial' || normalized.lessonType === 'trial';
    const lessonType: LessonEntity['lessonType'] = isTrial
      ? 'trial'
      : (normalized.lessonType ??
        (participant.kind === 'group' ? 'group' : 'individual'));
    const contactId = isTrial ? undefined : participant.primaryTeacherStudentContactId;

    await this.scheduleService.assertAvailableForLesson(
      normalized.teacherId,
      normalized.date,
      normalized.startTime,
      duration,
      { enforce: this.shouldEnforceTeacherAvailability(actor) },
    );
    await this.scheduleService.assertNoScheduleConflicts(
      normalized.teacherId,
      normalized.date,
      normalized.startTime,
      duration,
    );

    const createStudentIds = isTrial
      ? []
      : await this.resolveCreateStudentIdsForConflict(normalized);
    if (!isTrial) {
      await this.scheduleService.assertNoStudentScheduleConflicts(
        createStudentIds,
        normalized.date,
        normalized.startTime,
        duration,
      );
    }

    const created = await this.dataSource.transaction(async (manager) => {
      const teacher = await manager.getRepository(TeacherEntity).findOne({
        where: { id: normalized.teacherId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!teacher) {
        throw new NotFoundException('Преподаватель не найден');
      }

      // Serialize overlapping creates for the same teacher/students, then re-check.
      await this.scheduleService.assertNoScheduleConflicts(
        normalized.teacherId as string,
        normalized.date,
        normalized.startTime,
        duration,
      );
      for (const studentId of createStudentIds) {
        await manager.getRepository(StudentEntity).findOne({
          where: { id: studentId },
          lock: { mode: 'pessimistic_write' },
        });
      }
      if (!isTrial) {
        await this.scheduleService.assertNoStudentScheduleConflicts(
          createStudentIds,
          normalized.date,
          normalized.startTime,
          duration,
        );
      }

      if (!isTrial && normalized.groupId) {
        const group = await manager.getRepository(GroupEntity).findOne({
          where: { id: normalized.groupId },
        });
        if (!group) {
          throw new NotFoundException('Группа не найдена');
        }
        if (group.teacherId !== normalized.teacherId) {
          throw new BadRequestException(
            'Группа не принадлежит выбранному преподавателю',
          );
        }
      }

      if (!isTrial && normalized.primaryStudentId && !normalized.groupId) {
        const student = await manager.getRepository(StudentEntity).findOne({
          where: { id: normalized.primaryStudentId },
        });
        if (!student) {
          throw new NotFoundException('Ученик не найден');
        }
        if (student.isArchived) {
          throw new BadRequestException(
            'Ученик в архиве. Восстановите профиль, чтобы назначить новое занятие.',
          );
        }
        if (student.assignedTeacherId !== normalized.teacherId) {
          throw new BadRequestException(
            'Ученик не закреплён за выбранным преподавателем',
          );
        }
      }

      if (!isTrial && contactId && !normalized.groupId) {
        const contact = await manager
          .getRepository(TeacherStudentContactEntity)
          .findOne({ where: { id: contactId } });
        assertContactOwnedByInstructor(contact, {
          teacherId: normalized.teacherId,
        });
      }

      const lessonRepo = manager.getRepository(LessonEntity);
      const lesson = await lessonRepo.save(
        lessonRepo.create({
          teacherId: normalized.teacherId as string,
          tutorId: null,
          seriesId: normalized.seriesId ?? null,
          groupId: isTrial ? null : (normalized.groupId ?? null),
          primaryStudentId: isTrial || normalized.groupId
            ? null
            : (normalized.primaryStudentId ?? null),
          primaryTutorStudentId: null,
          primaryTeacherStudentContactId: isTrial || normalized.groupId
            ? null
            : (contactId ?? null),
          date: normalized.date,
          startTime: normalized.startTime,
          duration,
          status: normalized.status ?? 'planned',
          lessonType,
          lessonFormat: normalized.lessonFormat ?? 'online',
          meetingLink: normalized.meetingLink ?? null,
          room: normalized.room ?? null,
          notes: normalized.notes ?? null,
        }),
      );

      const studentIds = await this.resolveLessonStudentIds(normalized, manager);
      const attendanceRepo = manager.getRepository(AttendanceEntity);
      for (const studentId of studentIds) {
        await attendanceRepo.save(
          attendanceRepo.create({
            lessonId: lesson.id,
            studentId,
            attendanceStatus: 'enrolled',
          }),
        );
      }

      if (contactId && !normalized.groupId) {
        await attendanceRepo.save(
          attendanceRepo.create({
            lessonId: lesson.id,
            studentId: null,
            tutorStudentId: null,
            teacherStudentContactId: contactId,
            attendanceStatus: 'enrolled',
            balanceDeducted: false,
          }),
        );
      }

      const timeFrom = this.scheduleService.normalizeTime(normalized.startTime);
      const timeTo = this.scheduleService.addMinutesToTime(timeFrom, duration);
      await manager.getRepository(AvailabilityBookingEntity).save({
        teacherId: normalized.teacherId as string,
        lessonId: lesson.id,
        date: normalized.date,
        timeFrom,
        timeTo,
        status: 'active',
      });

      return lesson;
    });

    const withNames = await this.repository.findById(created.id);
    return (await this.attachDisplayNames([withNames ?? created]))[0];
  }

  /**
   * Tutor-owned individual lessons: no school availability slots, no teacher payroll.
   * Target: TutorStudent notebook OR TeacherStudentContact (private balance).
   */
  private async createTutorLesson(dto: CreateLessonDto): Promise<LessonEntity> {
    const tutorId = dto.tutorId as string;
    const duration = dto.duration ?? 60;
    const participant = assertLessonParticipant({
      ...dto,
      tutorId,
      lessonType: dto.lessonType ?? 'individual',
    });
    const primaryTutorStudentId = participant.primaryTutorStudentId;
    const contactId = participant.primaryTeacherStudentContactId;

    await this.scheduleService.assertNoTutorScheduleConflicts(
      tutorId,
      dto.date,
      dto.startTime,
      duration,
    );
    if (primaryTutorStudentId) {
      await this.scheduleService.assertNoTutorStudentScheduleConflicts(
        [primaryTutorStudentId],
        dto.date,
        dto.startTime,
        duration,
      );
    }

    const created = await this.dataSource.transaction(async (manager) => {
      const tutor = await manager.getRepository(TutorEntity).findOne({
        where: { id: tutorId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!tutor) {
        throw new NotFoundException('Репетитор не найден');
      }

      await this.scheduleService.assertNoTutorScheduleConflicts(
        tutorId,
        dto.date,
        dto.startTime,
        duration,
      );

      if (primaryTutorStudentId) {
        const tutorStudent = await manager.getRepository(TutorStudentEntity).findOne({
          where: { id: primaryTutorStudentId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!tutorStudent) {
          throw new NotFoundException('Ученик репетитора не найден');
        }
        if (tutorStudent.tutorId !== tutorId) {
          throw new BadRequestException(
            'Ученик не закреплён за этим репетитором',
          );
        }
        await this.scheduleService.assertNoTutorStudentScheduleConflicts(
          [primaryTutorStudentId],
          dto.date,
          dto.startTime,
          duration,
        );
      }

      if (contactId) {
        const contact = await manager
          .getRepository(TeacherStudentContactEntity)
          .findOne({ where: { id: contactId } });
        assertContactOwnedByInstructor(contact, { tutorId });
      }

      const lessonRepo = manager.getRepository(LessonEntity);
      const lesson = await lessonRepo.save(
        lessonRepo.create({
          teacherId: null,
          tutorId,
          seriesId: null,
          groupId: null,
          primaryStudentId: null,
          primaryTutorStudentId: primaryTutorStudentId ?? null,
          primaryTeacherStudentContactId: contactId ?? null,
          date: dto.date,
          startTime: dto.startTime,
          duration,
          status: dto.status ?? 'planned',
          lessonType: 'individual',
          lessonFormat: dto.lessonFormat ?? 'online',
          meetingLink: dto.meetingLink ?? null,
          room: dto.room ?? null,
          notes: dto.notes ?? null,
        }),
      );

      if (primaryTutorStudentId) {
        await manager.getRepository(AttendanceEntity).save(
          manager.getRepository(AttendanceEntity).create({
            lessonId: lesson.id,
            studentId: null,
            tutorStudentId: primaryTutorStudentId,
            attendanceStatus: 'enrolled',
          }),
        );
      }
      if (contactId) {
        await manager.getRepository(AttendanceEntity).save(
          manager.getRepository(AttendanceEntity).create({
            lessonId: lesson.id,
            studentId: null,
            tutorStudentId: null,
            teacherStudentContactId: contactId,
            attendanceStatus: 'enrolled',
            balanceDeducted: false,
          }),
        );
      }

      return lesson;
    });

    const withNames = await this.repository.findById(created.id);
    return (await this.attachDisplayNames([withNames ?? created]))[0];
  }

  private normalizeCreateLessonDto(dto: CreateLessonDto): CreateLessonDto {
    const primaryStudentId = dto.primaryStudentId || dto.studentId || undefined;
    const primaryTutorStudentId =
      dto.primaryTutorStudentId || dto.tutorStudentId || undefined;
    const primaryTeacherStudentContactId =
      dto.primaryTeacherStudentContactId ||
      dto.teacherStudentContactId ||
      undefined;

    // Trial is typed explicitly — strip any accidental student/group binding.
    if (dto.lessonType === 'trial') {
      return {
        ...dto,
        groupId: undefined,
        primaryStudentId: undefined,
        primaryTutorStudentId: undefined,
        primaryTeacherStudentContactId: undefined,
        studentId: undefined,
        tutorStudentId: undefined,
        teacherStudentContactId: undefined,
        lessonType: 'trial',
      };
    }

    return {
      ...dto,
      primaryStudentId,
      primaryTutorStudentId,
      primaryTeacherStudentContactId,
      studentId: undefined,
      tutorStudentId: undefined,
      teacherStudentContactId: undefined,
      lessonType:
        dto.lessonType ??
        (dto.groupId
          ? 'group'
          : primaryStudentId ||
              primaryTutorStudentId ||
              primaryTeacherStudentContactId
            ? 'individual'
            : undefined),
    };
  }

  private async assertCanCreateLesson(
    actor: JwtPayload,
    dto: CreateLessonDto,
  ): Promise<void> {
    if (normalizeRole(actor.role) === 'admin') {
      return;
    }

    if (normalizeRole(actor.role) === 'teacher') {
      const teacherId = await this.teacherAccess.resolveTeacherId(actor);
      if (!teacherId || dto.teacherId !== teacherId || dto.tutorId) {
        throw new ForbiddenException('Можно создавать уроки только для себя');
      }
      return;
    }

    if (normalizeRole(actor.role) === 'tutor') {
      const tutorId = await this.tutorAccess.resolveTutorId(actor);
      if (!tutorId || dto.tutorId !== tutorId || dto.teacherId) {
        throw new ForbiddenException('Можно создавать уроки только для себя');
      }
      return;
    }

    throw new ForbiddenException('Forbidden');
  }

  /**
   * Teacher/Tutor: must create at least 2 hours before start.
   * Admin and system callers (actor=null, e.g. series generation) are unrestricted.
   */
  private assertLessonCreateLeadTime(
    actor: JwtPayload,
    date: string,
    startTime: string,
  ): void {
    if (!shouldEnforceLessonCreateLeadTime(actor.role)) {
      return;
    }
    if (isLessonCreateTooSoon(date, startTime)) {
      throw new BadRequestException(LESSON_CREATE_LEAD_TIME_MESSAGE);
    }
  }

  /**
   * Declared teacher availability is a planning hint for admins / system series fill.
   * Teachers creating for themselves still must stay within their preferred schedule.
   * Overlapping lessons remain blocked for everyone via assertNoScheduleConflicts.
   */
  private shouldEnforceTeacherAvailability(actor: JwtPayload | null): boolean {
    if (!actor) {
      return false;
    }
    return normalizeRole(actor.role) !== 'admin';
  }

  /**
   * Preflight schedule slot for bulk series date moves (following / all).
   * Does not mutate — callers run this before any occurrence UPDATE.
   */
  async assertOccurrenceRescheduleSlot(
    lessonId: string,
    newDate: string,
    startTime: string,
    duration: number,
    options?: { enforceAvailability?: boolean },
  ): Promise<void> {
    const before = await this.repository.findById(lessonId);
    if (!before) {
      throw new NotFoundException('Lesson not found');
    }
    if (before.status === 'cancelled') {
      return;
    }

    const normalizedStart = this.scheduleService.normalizeTime(startTime).slice(0, 5);
    const normalizedDuration = duration ?? before.duration ?? 60;

    if (before.tutorId && !before.teacherId) {
      await this.scheduleService.assertNoTutorScheduleConflicts(
        before.tutorId,
        newDate,
        normalizedStart,
        normalizedDuration,
        lessonId,
      );
    } else if (before.teacherId) {
      await this.scheduleService.assertAvailableForLesson(
        before.teacherId,
        newDate,
        normalizedStart,
        normalizedDuration,
        { enforce: options?.enforceAvailability !== false },
      );
      await this.scheduleService.assertNoScheduleConflicts(
        before.teacherId,
        newDate,
        normalizedStart,
        normalizedDuration,
        lessonId,
      );
    }

    const participantLesson = {
      ...before,
      date: newDate,
      startTime: normalizedStart,
      duration: normalizedDuration,
    };
    const studentIds =
      await this.lessonConfirmations.resolveParticipantStudentIds(participantLesson);
    await this.scheduleService.assertNoStudentScheduleConflicts(
      studentIds,
      newDate,
      normalizedStart,
      normalizedDuration,
      lessonId,
    );
  }

  async update(actor: JwtPayload, id: string, dto: UpdateLessonDto): Promise<LessonEntity> {
    const before = await this.repository.findById(id);
    if (!before) {
      throw new NotFoundException('Lesson not found');
    }

    const normalizedDto: UpdateLessonDto = {
      ...dto,
      primaryStudentId: dto.primaryStudentId || dto.studentId,
      studentId: undefined,
    };

    const payload = await this.lessonAccess.assertCanWriteLesson(
      actor,
      id,
      normalizedDto as Record<string, unknown>,
    );

    if (
      typeof payload.status === 'string' &&
      payload.status !== before.status &&
      FINANCIALLY_FINALIZED_LESSON_STATUSES.has(before.status)
    ) {
      const allowingContactCancel =
        Boolean(before.primaryTeacherStudentContactId) &&
        payload.status === 'cancelled';
      const allowingAdminCancel =
        normalizeRole(actor.role) === 'admin' &&
        payload.status === 'cancelled';
      if (!allowingContactCancel && !allowingAdminCancel) {
        throw new ConflictException(
          'Нельзя изменить статус завершённого занятия: баланс и начисления уже зафиксированы',
        );
      }
    }

    // UI cancels via PATCH { status: 'cancelled' }. Route through cancel() so we
    // take the same pessimistic lock as cron completion.
    // Admin may cancel from any non-cancelled status; teachers: planned (+ completed private-contact).
    // Already-cancelled is handled idempotently inside cancel().
    if (typeof payload.status === 'string' && payload.status === 'cancelled') {
      return this.cancel(actor, id);
    }

    const completing =
      payload.status &&
      typeof payload.status === 'string' &&
      payload.status === 'completed' &&
      before.status !== 'completed';

    const completionAttendance: 'attended' | 'missed' =
      payload.completionAttendance === 'missed' ? 'missed' : 'attended';

    if (
      normalizeRole(actor.role) === 'teacher' &&
      TEACHER_LOCKED_LESSON_STATUSES.has(before.status) &&
      typeof payload.status === 'string' &&
      payload.status !== before.status
    ) {
      const allowingContactCancel =
        Boolean(before.primaryTeacherStudentContactId) &&
        payload.status === 'cancelled';
      if (!allowingContactCancel) {
        throw new ForbiddenException(
          'Статус занятия уже зафиксирован и не может быть изменён',
        );
      }
    }

    if (completing) {
      const completed = await this.finalizeLessonCompletion(id, {
        attendanceStatus: completionAttendance,
      });
      if (completed) {
        await this.notifyJourney(completed);
        const withNames = await this.repository.findById(completed.id);
        return (await this.attachDisplayNames([withNames ?? completed]))[0];
      }
      throw new NotFoundException('Lesson not found');
    }

    const teacherId = (payload.teacherId as string | undefined) ?? before.teacherId;
    const tutorId = (payload.tutorId as string | undefined) ?? before.tutorId;
    const date = (payload.date as string | undefined) ?? before.date;
    const startTime = (payload.startTime as string | undefined) ?? before.startTime;
    const duration = (payload.duration as number | undefined) ?? before.duration ?? 60;
    const nextStatus = (payload.status as string | undefined) ?? before.status;
    const nextLessonTypeForPay =
      (payload.lessonType as LessonEntity['lessonType'] | undefined) ?? before.lessonType;
    const payRelevantChanged =
      duration !== (before.duration ?? 60) ||
      nextLessonTypeForPay !== before.lessonType ||
      teacherId !== before.teacherId;

    // Recalculate teacher accrual when a completed school lesson's duration/type/teacher
    // changes — but never rewrite months that already have a payout.
    if (
      before.status === 'completed' &&
      payRelevantChanged &&
      before.teacherId &&
      !before.primaryTeacherStudentContactId
    ) {
      await this.teacherPaymentsService.assertCanRecalculateLessonAccrual(before);
      if (teacherId && teacherId !== before.teacherId) {
        await this.teacherPaymentsService.assertCanRecalculateLessonAccrual({
          teacherId,
          date,
        });
      }
    }

    const timeRescheduled =
      date !== before.date ||
      this.scheduleService.normalizeTime(startTime).slice(0, 5) !==
        this.scheduleService.normalizeTime(before.startTime).slice(0, 5) ||
      duration !== (before.duration ?? 60);

    const scheduleSlotChanged =
      timeRescheduled ||
      teacherId !== before.teacherId ||
      tutorId !== before.tutorId;

    const infoChanges = this.collectLessonInfoChanges(before, payload);

    if (
      scheduleSlotChanged &&
      before.status !== 'cancelled' &&
      nextStatus !== 'cancelled'
    ) {
      if (tutorId && !teacherId) {
        await this.scheduleService.assertNoTutorScheduleConflicts(
          tutorId,
          date,
          startTime,
          duration,
          id,
        );
      } else if (teacherId) {
        await this.scheduleService.assertAvailableForLesson(
          teacherId,
          date,
          startTime,
          duration,
          { enforce: this.shouldEnforceTeacherAvailability(actor) },
        );
        await this.scheduleService.assertNoScheduleConflicts(
          teacherId,
          date,
          startTime,
          duration,
          id,
        );
      }
    }

    if (
      timeRescheduled &&
      before.status !== 'cancelled' &&
      nextStatus !== 'cancelled'
    ) {
      const participantLesson = {
        ...before,
        primaryStudentId:
          (payload.primaryStudentId as string | undefined) ?? before.primaryStudentId,
        groupId: (payload.groupId as string | undefined) ?? before.groupId,
        lessonType:
          (payload.lessonType as LessonEntity['lessonType'] | undefined) ??
          before.lessonType,
      };
      const studentIds =
        await this.lessonConfirmations.resolveParticipantStudentIds(participantLesson);
      await this.scheduleService.assertNoStudentScheduleConflicts(
        studentIds,
        date,
        startTime,
        duration,
        id,
      );
    }

    const confirmedStudentIds = timeRescheduled
      ? await this.lessonConfirmations.findConfirmedStudentIdsForLesson(id)
      : [];

    if (timeRescheduled) {
      // Reminder jobs key off lesson.date/startTime + reminder24hSent.
      (payload as UpdateLessonDto & {
        reminder24hSent?: boolean;
        reminder15mSent?: boolean;
      }).reminder24hSent = false;
      (payload as UpdateLessonDto & {
        reminder24hSent?: boolean;
        reminder15mSent?: boolean;
      }).reminder15mSent = false;
    }

    // completionAttendance is only a completion hint — not a lessons column.
    const { completionAttendance: _completionAttendance, ...lessonFields } =
      payload as UpdateLessonDto & { completionAttendance?: 'attended' | 'missed' };

    const nextLessonType =
      (lessonFields.lessonType as LessonEntity['lessonType'] | undefined) ??
      before.lessonType;
    if (nextLessonType === 'trial') {
      Object.assign(lessonFields, {
        lessonType: 'trial',
        groupId: null,
        primaryStudentId: null,
        primaryTutorStudentId: null,
        primaryTeacherStudentContactId: null,
      });
    }

    // Rolling weekly series: moving one occurrence must leave an exception on the
    // original series weekday so cron never recreates that date.
    // Exception + date UPDATE commit together under the series advisory lock so
    // concurrent fillHorizon cannot observe a gap and insert a ghost planned row.
    const statusReleasedSlot =
      typeof payload.status === 'string' &&
      payload.status !== before.status &&
      !isScheduleOccupyingLessonStatus(payload.status);

    const shouldSyncBooking =
      statusReleasedSlot || (scheduleSlotChanged && Boolean(teacherId) && !tutorId);

    const syncBookingInManager = async (manager: EntityManager) => {
      if (!shouldSyncBooking) return;
      await this.scheduleService.syncLessonAvailabilityBooking(
        {
          lessonId: id,
          teacherId,
          date,
          startTime,
          duration,
          occupying:
            !statusReleasedSlot && isScheduleOccupyingLessonStatus(nextStatus),
        },
        manager,
      );
    };

    let row: LessonEntity | null = null;
    if (
      before.recurrenceSeriesId &&
      date !== before.date &&
      nextStatus !== 'cancelled'
    ) {
      // Exception + lesson date + booking must commit together so a stale
      // Thursday lock cannot survive a move to Saturday.
      await this.recurrenceExceptions.recordExceptionThen(
        before.recurrenceSeriesId,
        before.date,
        'rescheduled',
        before.id,
        async (manager) => {
          await manager.getRepository(LessonEntity).update(
            { id },
            lessonFields as Partial<LessonEntity>,
          );
          await syncBookingInManager(manager);
        },
      );
      row = await this.repository.findById(id);
    } else if (shouldSyncBooking) {
      await this.dataSource.transaction(async (manager) => {
        await manager.getRepository(LessonEntity).update(
          { id },
          lessonFields as Partial<LessonEntity>,
        );
        await syncBookingInManager(manager);
      });
      row = await this.repository.findById(id);
    } else {
      row = await this.repository.update(id, lessonFields as UpdateLessonDto);
    }
    if (!row) {
      throw new NotFoundException('Lesson not found');
    }

    if (
      row.status === 'completed' &&
      payRelevantChanged &&
      row.teacherId &&
      !row.primaryTeacherStudentContactId
    ) {
      await this.teacherPaymentsService.syncAccrualForCompletedLesson(row);
    }

    const nextPrimaryStudentId =
      (payload.primaryStudentId as string | undefined) ?? before.primaryStudentId;
    const primaryReassigned =
      Boolean(nextPrimaryStudentId) &&
      nextPrimaryStudentId !== before.primaryStudentId &&
      !row.groupId &&
      (row.lessonType === 'individual' || !row.groupId);
    if (primaryReassigned && nextPrimaryStudentId) {
      await this.syncIndividualLessonAttendance(row.id, nextPrimaryStudentId);
    }

    let teacherName: string | null = null;
    const resolvedTeacherId = teacherId ?? before.teacherId;
    if (resolvedTeacherId && (timeRescheduled || infoChanges.length > 0)) {
      teacherName =
        (
          await this.dataSource.getRepository(TeacherEntity).findOne({
            where: { id: resolvedTeacherId },
            select: ['id', 'name'],
          })
        )?.name?.trim() || null;
    }
    const actorLabel = teacherName || actor.email || 'Преподаватель';

    if (timeRescheduled) {
      if (confirmedStudentIds.length > 0) {
        await this.lessonConfirmations.resetConfirmedAndRerequest(
          row,
          confirmedStudentIds,
        );
      }

      await this.audit.log({
        actorUserId: actor.sub,
        action: 'lesson_rescheduled',
        entityType: 'Lesson',
        entityId: id,
        summary: [
          `Преподаватель ${actorLabel} перенёс занятие.`,
          `Было: ${before.date} ${this.scheduleService.normalizeTime(before.startTime).slice(0, 5)} (${before.duration ?? 60} мин)`,
          `Стало: ${date} ${this.scheduleService.normalizeTime(startTime).slice(0, 5)} (${duration} мин)`,
        ].join(' '),
      });

      const scheduledStartAt = date
        ? new Date(
            `${date}T${this.scheduleService.normalizeTime(startTime)}`,
          )
        : null;
      const rescheduleStudentIds =
        confirmedStudentIds.length > 0
          ? confirmedStudentIds
          : await this.lessonConfirmations.resolveParticipantStudentIds(row);
      void this.journeySync.recordScheduleEvent({
        lessonId: id,
        eventType: 'reschedule',
        scheduledStartAt,
        studentIds: rescheduleStudentIds,
      });

      if (confirmedStudentIds.length > 0) {
        const eventPayload: LessonRescheduledPayload = {
          lessonId: id,
          teacherId: resolvedTeacherId,
          actorUserId: actor.sub,
          teacherDisplayName: teacherName ?? actorLabel,
          previous: {
            date: before.date,
            startTime: before.startTime,
            duration: before.duration ?? 60,
          },
          next: {
            date,
            startTime,
            duration,
          },
          confirmedStudentIds,
        };
        this.events.emit(LESSON_RESCHEDULED, eventPayload);
      }
    } else if (infoChanges.length > 0) {
      const studentIds = await this.lessonConfirmations.resolveParticipantStudentIds(row);

      await this.audit.log({
        actorUserId: actor.sub,
        action: 'lesson_updated',
        entityType: 'Lesson',
        entityId: id,
        summary: [
          `Преподаватель ${actorLabel} обновил информацию о занятии.`,
          ...infoChanges.map(
            (change) =>
              `${change.label}: «${change.previous ?? '—'}» → «${change.next ?? '—'}»`,
          ),
        ].join(' '),
      });

      this.events.emit(LESSON_UPDATED, {
        lessonId: id,
        teacherId: resolvedTeacherId,
        actorUserId: actor.sub,
        teacherDisplayName: teacherName ?? actorLabel,
        changedFields: infoChanges,
        studentIds,
      } satisfies LessonUpdatedPayload);
    }

    if (
      payload.status &&
      typeof payload.status === 'string' &&
      payload.status !== before.status
    ) {
      // cancelled never debits (cancel() path). Only chargeable statuses debit.
      if (shouldDeductLessonBalance(payload.status)) {
        await this.studentBalanceService.handleLessonStatusUpdate(id, payload.status);
        await this.contactBalanceService.deductForCompletedLesson(id, undefined, actor.sub);
      }
    }
    return (await this.attachDisplayNames([row]))[0];
  }

  private collectLessonInfoChanges(
    before: LessonEntity,
    payload: Record<string, unknown>,
  ): LessonUpdatedChangedField[] {
    const changes: LessonUpdatedChangedField[] = [];
    const normalize = (value: unknown): string | null => {
      if (value == null) return null;
      const text = String(value).trim();
      return text.length ? text : null;
    };

    if (payload.notes !== undefined) {
      const previous = normalize(before.notes);
      const next = normalize(payload.notes);
      if (previous !== next) {
        changes.push({
          field: 'notes',
          label: 'комментарий',
          previous,
          next,
        });
      }
    }

    if (payload.meetingLink !== undefined) {
      const previous = normalize(before.meetingLink);
      const next = normalize(payload.meetingLink);
      if (previous !== next) {
        changes.push({
          field: 'meetingLink',
          label: 'ссылка',
          previous,
          next,
        });
      }
    }

    if (payload.room !== undefined) {
      const previous = normalize(before.room);
      const next = normalize(payload.room);
      if (previous !== next) {
        changes.push({
          field: 'room',
          label: 'кабинет',
          previous,
          next,
        });
      }
    }

    return changes;
  }

  private async resolveCreateStudentIdsForConflict(
    dto: CreateLessonDto,
  ): Promise<string[]> {
    if (dto.primaryStudentId && !dto.groupId) {
      return [dto.primaryStudentId];
    }
    if (dto.groupId) {
      const members = await this.dataSource.getRepository(GroupMemberEntity).find({
        where: { groupId: dto.groupId },
        select: ['studentId'],
      });
      return [...new Set(members.map((row) => row.studentId).filter(Boolean))];
    }
    return [];
  }

  async delete(
    id: string,
    options?: { skipRecurrenceException?: boolean },
  ): Promise<void> {
    const row = await this.repository.findById(id);
    if (!row) {
      throw new NotFoundException('Lesson not found');
    }
    if (row.recurrenceSeriesId && !options?.skipRecurrenceException) {
      await this.recurrenceExceptions.recordExceptionThen(
        row.recurrenceSeriesId,
        row.date,
        'deleted',
        row.id,
        async (manager) => {
          await this.studentBalanceService.restoreBalancesForDeletedLesson(id, manager);
          await this.contactBalanceService.restoreForCancelledLesson(id, manager);
          await manager.getRepository(LessonEntity).delete({ id });
        },
      );
      return;
    }
    await this.dataSource.transaction(async (manager) => {
      await this.studentBalanceService.restoreBalancesForDeletedLesson(id, manager);
      await this.contactBalanceService.restoreForCancelledLesson(id, manager);
      await manager.getRepository(LessonEntity).delete({ id });
    });
  }

  /**
   * Delete one lesson or every occurrence in its weekly series.
   * Scope `this` (default) deletes only the anchor. `following` / `all` / `series`
   * delete matching siblings in one transaction under the series advisory lock.
   * ACL is checked for every targeted lesson — access to the anchor alone is not enough.
   */
  async deleteWithScope(
    actor: JwtPayload,
    id: string,
    applyScope?: LessonRecurrenceApplyScope | string | null,
  ): Promise<{ deletedCount: number; deletedIds: string[] }> {
    const scope = normalizeLessonRecurrenceApplyScope(applyScope);
    if (typeof id !== 'string' || !id.trim()) {
      throw new BadRequestException('lessonId is required for delete');
    }
    const anchorId = id.trim();
    await this.lessonAccess.assertCanWriteLesson(actor, anchorId);

    const anchor = await this.repository.findById(anchorId);
    if (!anchor) {
      throw new NotFoundException('Lesson not found');
    }

    if (scope === 'this' || !anchor.recurrenceSeriesId) {
      await this.delete(anchorId);
      return { deletedCount: 1, deletedIds: [anchorId] };
    }

    const seriesId = anchor.recurrenceSeriesId;
    const fromDate = scope === 'following' ? anchor.date : null;

    const runBulk = async () =>
      this.dataSource.transaction(async (manager) => {
        const lessonRepo = manager.getRepository(LessonEntity);
        const seriesRepo = manager.getRepository(LessonRecurrenceSeriesEntity);

        const lockedAnchor = await lessonRepo.findOne({
          where: { id: anchorId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!lockedAnchor) {
          throw new NotFoundException('Lesson not found');
        }
        if (!lockedAnchor.recurrenceSeriesId) {
          throw new ConflictException(
            'Урок больше не входит в серию — обновите расписание',
          );
        }

        const candidates = await lessonRepo.find({
          where: { recurrenceSeriesId: seriesId },
          order: { date: 'ASC' },
          lock: { mode: 'pessimistic_write' },
        });

        // Never wipe completed/missed history — remove open schedule slots
        // (planned) and cancelled/rescheduled placeholders from the cutoff.
        const removable = new Set(['planned', 'cancelled', 'rescheduled']);
        const targets = candidates.filter((row) => {
          if (row.id === anchorId) return true;
          if (!removable.has(row.status)) return false;
          if (fromDate && row.date < fromDate) return false;
          return true;
        });

        if (targets.length === 0) {
          throw new ConflictException(
            'В серии нет занятий для удаления',
          );
        }

        for (const row of targets) {
          await this.lessonAccess.assertCanWriteLesson(actor, row.id);
        }

        const deletedIds: string[] = [];
        for (const row of targets) {
          if (
            row.status === 'planned' ||
            row.status === 'cancelled' ||
            row.status === 'rescheduled'
          ) {
            await this.recurrenceExceptions.markSkipped(
              seriesId,
              row.date,
              'deleted',
              row.id,
              manager,
            );
          }
          await this.studentBalanceService.restoreBalancesForDeletedLesson(
            row.id,
            manager,
          );
          await this.contactBalanceService.restoreForCancelledLesson(
            row.id,
            manager,
          );
          const deleteResult = await lessonRepo.delete({ id: row.id });
          const affectedRows = deleteResult.affected ?? 0;
          if (affectedRows !== 1) {
            throw new ConflictException(
              `lesson.delete.series aborted: expected 1 row for ${row.id}, got ${affectedRows}`,
            );
          }
          deletedIds.push(row.id);
        }

        const untilDate =
          scope === 'following' && fromDate
            ? this.dayBeforeIsoDate(fromDate)
            : null;
        await seriesRepo.update(
          { id: seriesId },
          { status: 'stopped', untilDate },
        );

        const leftoverRows = await lessonRepo.find({
          where: { recurrenceSeriesId: seriesId, status: 'planned' },
        });
        const leftoverPlanned = leftoverRows.filter((row) => {
          if (!fromDate) return true;
          return row.date >= fromDate;
        }).length;
        if (leftoverPlanned > 0) {
          throw new ConflictException(
            `После удаления осталось ${leftoverPlanned} planned занятий этой серии — операция прервана`,
          );
        }

        return {
          deletedCount: deletedIds.length,
          deletedIds,
        };
      });

    let bulkResult: { deletedCount: number; deletedIds: string[] };
    try {
      bulkResult = await this.recurrenceExceptions.withSeriesLock(
        seriesId,
        runBulk,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        JSON.stringify({
          event: 'lesson.delete.series.rejected',
          lessonId: anchorId,
          seriesId,
          scope,
          actorUserId: actor.sub,
          reason: message,
        }),
      );
      await this.audit.log({
        actorUserId: actor.sub,
        action: 'lesson.delete.series.rejected',
        entityType: 'LessonRecurrenceSeries',
        entityId: seriesId,
        summary: `lesson.delete.series.rejected lessonId=${anchorId} scope=${scope} reason=${message}`,
      });
      throw error;
    }

    this.logger.log(
      JSON.stringify({
        event: 'lesson.delete.series.completed',
        lessonId: anchorId,
        seriesId,
        scope,
        actorUserId: actor.sub,
        deletedCount: bulkResult.deletedCount,
      }),
    );
    await this.audit.log({
      actorUserId: actor.sub,
      action: 'lesson.delete.series.completed',
      entityType: 'LessonRecurrenceSeries',
      entityId: seriesId,
      summary: `lesson.delete.series.completed lessonId=${anchorId} scope=${scope} deletedCount=${bulkResult.deletedCount}`,
    });

    return bulkResult;
  }

  /**
   * Preview how many planned lessons would be removed by
   * {@link deleteStudentFutureFrom} (this recurrence series from the anchor,
   * or one-off pupil lessons when the anchor is not in a series).
   */
  async previewStudentFutureDelete(
    actor: JwtPayload,
    id: string,
  ): Promise<{
    count: number;
    fromDate: string;
    fromTime: string;
    lessonIds: string[];
    seriesId: string | null;
    seriesStopped: boolean;
  }> {
    const plan = await this.planSeriesOrPupilFutureDelete(actor, id, 'following');
    return {
      count: plan.targets.length,
      fromDate: plan.anchor.date,
      fromTime: this.normalizeLessonClock(plan.anchor.startTime),
      lessonIds: plan.targets.map((row) => row.id),
      seriesId: plan.seriesId,
      seriesStopped: Boolean(plan.seriesId),
    };
  }

  /**
   * Preview DELETE /lessons/:id/series — all planned rows of the recurrence series.
   */
  async previewSeriesDelete(
    actor: JwtPayload,
    id: string,
  ): Promise<{
    count: number;
    fromDate: string;
    fromTime: string;
    lessonIds: string[];
    seriesId: string;
    seriesStopped: boolean;
  }> {
    const plan = await this.planSeriesOrPupilFutureDelete(actor, id, 'all');
    if (!plan.seriesId) {
      throw new BadRequestException(
        'Удаление всей серии доступно только для занятий из повторяющейся серии',
      );
    }
    return {
      count: plan.targets.length,
      fromDate: plan.anchor.date,
      fromTime: this.normalizeLessonClock(plan.anchor.startTime),
      lessonIds: plan.targets.map((row) => row.id),
      seriesId: plan.seriesId,
      seriesStopped: true,
    };
  }

  /**
   * Delete the selected lesson and every later **planned** occurrence of the
   * same recurrence series. Stops the series under the advisory lock so cron
   * fillHorizon cannot recreate weekly slots after the cutoff.
   *
   * When the lesson is not in a series, falls back to deleting this lesson and
   * later planned one-offs of the same pupil (no other series touched unless
   * they share the same pupil and are stopped explicitly).
   */
  async deleteStudentFutureFrom(
    actor: JwtPayload,
    id: string,
  ): Promise<{
    deletedCount: number;
    deletedIds: string[];
    fromDate: string;
    seriesId: string | null;
    seriesStopped: boolean;
  }> {
    return this.executeSeriesOrPupilDelete(actor, id, 'following');
  }

  /**
   * Delete every **planned** lesson of the recurrence series (any date) and
   * stop the series. Completed / missed / cancelled history is preserved.
   */
  async deleteSeriesPlannedFrom(
    actor: JwtPayload,
    id: string,
  ): Promise<{
    deletedCount: number;
    deletedIds: string[];
    fromDate: string;
    seriesId: string;
    seriesStopped: boolean;
  }> {
    const result = await this.executeSeriesOrPupilDelete(actor, id, 'all');
    if (!result.seriesId) {
      throw new BadRequestException(
        'Удаление всей серии доступно только для занятий из повторяющейся серии',
      );
    }
    return {
      deletedCount: result.deletedCount,
      deletedIds: result.deletedIds,
      fromDate: result.fromDate,
      seriesId: result.seriesId,
      seriesStopped: true,
    };
  }

  private async executeSeriesOrPupilDelete(
    actor: JwtPayload,
    id: string,
    mode: 'following' | 'all',
  ): Promise<{
    deletedCount: number;
    deletedIds: string[];
    fromDate: string;
    seriesId: string | null;
    seriesStopped: boolean;
  }> {
    const plan = await this.planSeriesOrPupilFutureDelete(actor, id, mode);

    if (plan.seriesId) {
      const seriesId = plan.seriesId;
      const deletedIds = await this.recurrenceExceptions.withSeriesLock(
        seriesId,
        async () =>
          this.dataSource.transaction(async (manager) => {
            const lessonRepo = manager.getRepository(LessonEntity);
            const seriesRepo = manager.getRepository(LessonRecurrenceSeriesEntity);

            const lockedSeries = await seriesRepo.findOne({
              where: { id: seriesId },
              lock: { mode: 'pessimistic_write' },
            });
            if (!lockedSeries) {
              throw new NotFoundException('Серия занятий не найдена');
            }

            // Re-collect under lock so concurrent fillHorizon gaps are visible.
            const candidates = await lessonRepo.find({
              where: { recurrenceSeriesId: seriesId },
              order: { date: 'ASC', startTime: 'ASC' },
              lock: { mode: 'pessimistic_write' },
            });
            const targets = this.filterSeriesDeleteTargets(
              candidates,
              plan.anchor,
              mode,
            );

            for (const row of targets) {
              await this.lessonAccess.assertCanWriteLesson(actor, row.id);
            }

            const removed: string[] = [];
            for (const row of targets) {
              if (
                row.status === 'planned' ||
                row.status === 'cancelled' ||
                row.status === 'rescheduled'
              ) {
                await this.recurrenceExceptions.markSkipped(
                  seriesId,
                  row.date,
                  'deleted',
                  row.id,
                  manager,
                );
              }
              const deleteResult = await lessonRepo.delete({ id: row.id });
              if ((deleteResult.affected ?? 0) !== 1) {
                throw new ConflictException(
                  `lesson.delete.future aborted: expected 1 row for ${row.id}`,
                );
              }
              removed.push(row.id);
            }

            lockedSeries.status = 'stopped';
            lockedSeries.untilDate =
              mode === 'following'
                ? this.dayBeforeIsoDate(plan.anchor.date)
                : null;
            await seriesRepo.save(lockedSeries);

            // Hard success criterion: no planned leftovers on/after cutoff.
            const remainingRows = await lessonRepo.find({
              where: { recurrenceSeriesId: seriesId, status: 'planned' },
            });
            const leftoverPlanned = remainingRows.filter((row) => {
              if (mode === 'all') return true;
              if (row.date > plan.anchor.date) return true;
              if (row.date < plan.anchor.date) return false;
              return (
                this.normalizeLessonClock(row.startTime) >=
                this.normalizeLessonClock(plan.anchor.startTime)
              );
            }).length;
            if (leftoverPlanned > 0) {
              throw new ConflictException(
                `После удаления осталось ${leftoverPlanned} planned занятий этой серии — операция прервана`,
              );
            }

            return removed;
          }),
      );

      this.logger.log(
        JSON.stringify({
          event:
            mode === 'all'
              ? 'lesson.delete.series-planned.completed'
              : 'lesson.delete.future.completed',
          lessonId: plan.anchor.id,
          seriesId,
          actorUserId: actor.sub,
          deletedCount: deletedIds.length,
          fromDate: plan.anchor.date,
        }),
      );
      await this.audit.log({
        actorUserId: actor.sub,
        action:
          mode === 'all'
            ? 'lesson.delete.series-planned.completed'
            : 'lesson.delete.future.completed',
        entityType: 'LessonRecurrenceSeries',
        entityId: seriesId,
        summary: `mode=${mode} from=${plan.anchor.date} deletedCount=${deletedIds.length}`,
      });

      return {
        deletedCount: deletedIds.length,
        deletedIds,
        fromDate: plan.anchor.date,
        seriesId,
        seriesStopped: true,
      };
    }

    // One-off (no recurrence): delete the planned pupil targets in a plain txn.
    const deletedIds = await this.dataSource.transaction(async (manager) => {
      const lessonRepo = manager.getRepository(LessonEntity);
      const removed: string[] = [];
      for (const row of plan.targets) {
        await this.lessonAccess.assertCanWriteLesson(actor, row.id);
        const deleteResult = await lessonRepo.delete({ id: row.id });
        if ((deleteResult.affected ?? 0) !== 1) {
          throw new ConflictException(
            `lesson.delete.future aborted: expected 1 row for ${row.id}`,
          );
        }
        removed.push(row.id);
      }
      return removed;
    });

    return {
      deletedCount: deletedIds.length,
      deletedIds,
      fromDate: plan.anchor.date,
      seriesId: null,
      seriesStopped: false,
    };
  }

  private async planSeriesOrPupilFutureDelete(
    actor: JwtPayload,
    id: string,
    mode: 'following' | 'all',
  ): Promise<{
    anchor: LessonEntity;
    seriesId: string | null;
    targets: LessonEntity[];
  }> {
    if (typeof id !== 'string' || !id.trim()) {
      throw new BadRequestException('lessonId is required');
    }
    const anchorId = id.trim();
    await this.lessonAccess.assertCanWriteLesson(actor, anchorId);

    const anchor = await this.repository.findById(anchorId);
    if (!anchor) {
      throw new NotFoundException('Lesson not found');
    }

    if (anchor.recurrenceSeriesId) {
      const siblings = await this.dataSource.getRepository(LessonEntity).find({
        where: { recurrenceSeriesId: anchor.recurrenceSeriesId },
        order: { date: 'ASC', startTime: 'ASC' },
      });
      return {
        anchor,
        seriesId: anchor.recurrenceSeriesId,
        targets: this.filterSeriesDeleteTargets(siblings, anchor, mode),
      };
    }

    if (mode === 'all') {
      throw new BadRequestException(
        'Удаление всей серии доступно только для занятий из повторяющейся серии',
      );
    }

    // Non-series: this lesson + later planned of the same individual pupil.
    const participant = this.resolveIndividualParticipant(anchor);
    const futurePlanned = await this.findPlannedLessonsFromParticipant(
      participant,
      anchor.date,
      anchor.startTime,
    );
    const byId = new Map<string, LessonEntity>();
    for (const row of futurePlanned) {
      // Skip rows that belong to a recurrence series — those must be stopped
      // via their own series path so cron cannot recreate them.
      if (row.recurrenceSeriesId) continue;
      byId.set(row.id, row);
    }
    byId.set(anchor.id, anchor);
    return {
      anchor,
      seriesId: null,
      targets: [...byId.values()].sort((a, b) => {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return this.normalizeLessonClock(a.startTime).localeCompare(
          this.normalizeLessonClock(b.startTime),
        );
      }),
    };
  }

  private filterSeriesDeleteTargets(
    candidates: LessonEntity[],
    anchor: LessonEntity,
    mode: 'following' | 'all',
  ): LessonEntity[] {
    // planned = open schedule slots. cancelled/rescheduled often remain visible
    // after a prior "cancel series" and must leave the calendar on future/series
    // delete — otherwise admins see "future lessons still there" with deletedCount=1.
    const removable = new Set(['planned', 'cancelled', 'rescheduled']);
    return candidates.filter((row) => {
      if (row.id === anchor.id) return true;
      if (!removable.has(row.status)) return false;
      if (mode === 'all') return true;
      if (row.date > anchor.date) return true;
      if (row.date < anchor.date) return false;
      return (
        this.normalizeLessonClock(row.startTime) >=
        this.normalizeLessonClock(anchor.startTime)
      );
    });
  }

  private resolveIndividualParticipant(
    lesson: LessonEntity,
  ): StudentLessonParticipant {
    if (lesson.primaryStudentId) {
      return { kind: 'student', id: lesson.primaryStudentId };
    }
    if (lesson.primaryTutorStudentId) {
      return { kind: 'tutor_student', id: lesson.primaryTutorStudentId };
    }
    if (lesson.primaryTeacherStudentContactId) {
      return { kind: 'contact', id: lesson.primaryTeacherStudentContactId };
    }
    throw new BadRequestException(
      'Удаление «это и все последующие» доступно только для индивидуальных занятий с учеником',
    );
  }

  private async findPlannedLessonsFromParticipant(
    participant: StudentLessonParticipant,
    fromDate: string,
    fromTime: string,
  ): Promise<LessonEntity[]> {
    const clock = this.normalizeLessonClock(fromTime);
    const qb = this.dataSource
      .getRepository(LessonEntity)
      .createQueryBuilder('l')
      .where('l.status = :status', { status: 'planned' })
      .andWhere(
        '(l.date > :fromDate OR (l.date = :fromDate AND l.start_time >= CAST(:fromTime AS time)))',
        { fromDate, fromTime: clock },
      );

    if (participant.kind === 'student') {
      qb.andWhere('l.primary_student_id = :pid', { pid: participant.id });
    } else if (participant.kind === 'tutor_student') {
      qb.andWhere('l.primary_tutor_student_id = :pid', { pid: participant.id });
    } else {
      qb.andWhere('l.primary_teacher_student_contact_id = :pid', {
        pid: participant.id,
      });
    }

    return qb.orderBy('l.date', 'ASC').addOrderBy('l.start_time', 'ASC').getMany();
  }

  private normalizeLessonClock(value: string | null | undefined): string {
    const raw = String(value ?? '').trim();
    const match = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!match) {
      return '00:00:00';
    }
    const hh = match[1].padStart(2, '0');
    const mm = match[2];
    const ss = match[3] ?? '00';
    return `${hh}:${mm}:${ss}`;
  }

  /** Calendar day before YYYY-MM-DD (UTC date arithmetic; dates are civil). */
  private dayBeforeIsoDate(isoDate: string): string {
    const raw = String(isoDate).slice(0, 10);
    const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) {
      return raw;
    }
    const dt = new Date(
      Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])),
    );
    dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  }

  async filter(actor: JwtPayload, where: Record<string, unknown>): Promise<LessonEntity[]> {
    const normalized = this.normalizeLessonFilterWhere(where);
    const scoped = await this.lessonAccess.scopeLessonFilter(actor, normalized);
    const rows = await this.repository.filter(scoped as FindOptionsWhere<LessonEntity>);
    return this.attachDisplayNames(rows);
  }

  /** Map legacy student_id filters onto primary_student_id for lessons. */
  private normalizeLessonFilterWhere(
    where: Record<string, unknown>,
  ): Record<string, unknown> {
    const next = { ...where };
    if (next.student_id != null && next.primary_student_id == null) {
      next.primary_student_id = next.student_id;
      delete next.student_id;
    }
    if (next.studentId != null && next.primaryStudentId == null) {
      next.primaryStudentId = next.studentId;
      delete next.studentId;
    }
    return next;
  }

  /**
   * Attach teacher/student display fields for FE.
   * student_ids / student_names come from attendance (LessonStudent link),
   * with individual primaryStudent as fallback when attendance is empty.
   */
  private async attachDisplayNames(lessons: LessonEntity[]): Promise<LessonEntity[]> {
    if (lessons.length === 0) {
      return lessons;
    }

    const lessonIds = lessons.map((lesson) => lesson.id);
    const attendanceRows = await this.dataSource.getRepository(AttendanceEntity).find({
      where: { lessonId: In(lessonIds) },
    });

    const studentIdsByLesson = new Map<string, string[]>();
    for (const row of attendanceRows) {
      if (!row.studentId) continue;
      const list = studentIdsByLesson.get(row.lessonId) ?? [];
      if (!list.includes(row.studentId)) {
        list.push(row.studentId);
      }
      studentIdsByLesson.set(row.lessonId, list);
    }

    const allStudentIds = [
      ...new Set([
        ...attendanceRows.map((row) => row.studentId).filter((id): id is string => Boolean(id)),
        ...lessons
          .map((lesson) => lesson.primaryStudentId)
          .filter((id): id is string => Boolean(id)),
      ]),
    ];
    const students =
      allStudentIds.length > 0
        ? await this.dataSource.getRepository(StudentEntity).find({
            where: { id: In(allStudentIds) },
            select: ['id', 'name', 'firstName', 'lastName'],
          })
        : [];
    const studentNameById = new Map(
      students.map((student) => {
        const label = formatStudentProfileDisplayName(student);
        return [student.id, label] as const;
      }),
    );

    const tutorStudentIdsByLesson = new Map<string, string[]>();
    for (const row of attendanceRows) {
      if (!row.tutorStudentId) continue;
      const list = tutorStudentIdsByLesson.get(row.lessonId) ?? [];
      if (!list.includes(row.tutorStudentId)) {
        list.push(row.tutorStudentId);
      }
      tutorStudentIdsByLesson.set(row.lessonId, list);
    }

    const allTutorStudentIds = [
      ...new Set([
        ...attendanceRows
          .map((row) => row.tutorStudentId)
          .filter((id): id is string => Boolean(id)),
        ...lessons
          .map((lesson) => lesson.primaryTutorStudentId)
          .filter((id): id is string => Boolean(id)),
      ]),
    ];
    const tutorStudents =
      allTutorStudentIds.length > 0
        ? await this.dataSource.getRepository(TutorStudentEntity).find({
            where: { id: In(allTutorStudentIds) },
            select: ['id', 'name', 'firstName', 'lastName'],
          })
        : [];
    const tutorStudentNameById = new Map(
      tutorStudents.map((row) => {
        const label = formatStudentProfileDisplayName(row);
        return [row.id, label] as const;
      }),
    );

    const allContactIds = [
      ...new Set(
        lessons
          .map((lesson) => lesson.primaryTeacherStudentContactId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const contacts =
      allContactIds.length > 0
        ? await this.dataSource.getRepository(TeacherStudentContactEntity).find({
            where: { id: In(allContactIds) },
            select: ['id', 'name'],
          })
        : [];
    const contactNameById = new Map(
      contacts.map((row) => [row.id, row.name?.trim() || ''] as const),
    );

    return lessons.map((lesson) => {
      const teacherName = lesson.teacher?.name?.trim() || null;
      let participantIds = studentIdsByLesson.get(lesson.id) ?? [];
      if (
        participantIds.length === 0 &&
        lesson.primaryStudentId &&
        !lesson.groupId
      ) {
        participantIds = [lesson.primaryStudentId];
      }

      let tutorParticipantIds = tutorStudentIdsByLesson.get(lesson.id) ?? [];
      if (
        tutorParticipantIds.length === 0 &&
        lesson.primaryTutorStudentId &&
        !lesson.groupId
      ) {
        tutorParticipantIds = [lesson.primaryTutorStudentId];
      }

      const contactId = lesson.primaryTeacherStudentContactId;
      const contactName = contactId ? contactNameById.get(contactId) || '' : '';

      const studentNames = [
        ...participantIds.map((id) => studentNameById.get(id) || ''),
        ...tutorParticipantIds.map((id) => tutorStudentNameById.get(id) || ''),
        ...(contactName ? [contactName] : []),
      ].filter(Boolean);
      const studentName =
        studentNames.length > 0
          ? studentNames.join(', ')
          : lesson.primaryStudent?.name?.trim() ||
            lesson.primaryTutorStudent?.name?.trim() ||
            lesson.primaryTeacherStudentContact?.name?.trim() ||
            lesson.group?.name?.trim() ||
            null;

      delete lesson.teacher;
      delete lesson.primaryStudent;
      delete lesson.primaryTutorStudent;
      delete lesson.primaryTeacherStudentContact;
      delete lesson.group;
      delete lesson.series;

      Object.assign(lesson, {
        teacherName,
        studentName,
        studentIds: participantIds.length > 0 ? participantIds : tutorParticipantIds,
        studentNames,
        tutorStudentIds: tutorParticipantIds,
        teacherStudentContactId: contactId ?? null,
      });
      return lesson;
    });
  }

  async complete(actor: JwtPayload, id: string): Promise<LessonEntity> {
    await this.lessonAccess.assertCanWriteLesson(actor, id);
    const completed = await this.finalizeLessonCompletion(id, {
      attendanceStatus: 'attended',
    });
    if (!completed) {
      throw new NotFoundException('Lesson not found');
    }
    await this.notifyJourney(completed);
    const withNames = await this.repository.findById(completed.id);
    return (await this.attachDisplayNames([withNames ?? completed]))[0];
  }

  /**
   * Cron/system completion path — no actor ACL.
   * Reuses finalizeLessonCompletion (balance, TeacherPayment, attendance).
   * Returns null when the lesson is missing, already finalized, or ineligible.
   */
  async completeExpiredBySystem(id: string): Promise<LessonEntity | null> {
    const lesson = await this.repository.findById(id);
    if (!lesson || lesson.status !== 'planned') {
      return null;
    }

    // School teacher lessons and teacher-owned private contacts (not tutor-only).
    // Tutor lessons are completed manually outside school cron payroll.
    if (!lesson.teacherId) {
      return null;
    }

    const isCrmIndividual =
      lesson.lessonType === 'individual' &&
      !lesson.groupId &&
      !!lesson.primaryStudentId;
    const isContactIndividual =
      lesson.lessonType === 'individual' &&
      !lesson.groupId &&
      !!lesson.primaryTeacherStudentContactId;
    const isGroup = !!lesson.groupId;
    const isTrial = lesson.lessonType === 'trial';

    if (!isCrmIndividual && !isContactIndividual && !isGroup && !isTrial) {
      return null;
    }

    if (isGroup) {
      const memberCount = await this.dataSource
        .getRepository(GroupMemberEntity)
        .count({ where: { groupId: lesson.groupId as string } });
      if (memberCount === 0) {
        return null;
      }
    }

    try {
      const completed = await this.finalizeLessonCompletion(id, {
        attendanceStatus: 'attended',
      });
      if (completed) {
        await this.notifyJourney(completed);
      }
      return completed;
    } catch (error) {
      if (error instanceof ConflictException) {
        return null;
      }
      throw error;
    }
  }

  /**
   * Keep attendance.student_id aligned with primaryStudentId for individual lessons.
   * Prevents stale "wrong student" rows after reassignment (balance + UI labels).
   */
  private async syncIndividualLessonAttendance(
    lessonId: string,
    primaryStudentId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const run = async (em: EntityManager) => {
      const attendanceRepo = em.getRepository(AttendanceEntity);
      const rows = await attendanceRepo.find({ where: { lessonId } });
      const matching = rows.find((row) => row.studentId === primaryStudentId);

      if (matching) {
        for (const row of rows) {
          if (row.id !== matching.id) {
            await attendanceRepo.delete({ id: row.id });
          }
        }
        return;
      }

      if (rows.length === 1) {
        rows[0].studentId = primaryStudentId;
        await attendanceRepo.save(rows[0]);
        return;
      }

      if (rows.length > 1) {
        const [keep, ...rest] = rows;
        keep.studentId = primaryStudentId;
        await attendanceRepo.save(keep);
        for (const row of rest) {
          await attendanceRepo.delete({ id: row.id });
        }
        return;
      }

      await attendanceRepo.save(
        attendanceRepo.create({
          lessonId,
          studentId: primaryStudentId,
          attendanceStatus: 'enrolled',
        }),
      );
    };

    if (manager) {
      await run(manager);
      return;
    }
    await this.dataSource.transaction(run);
  }

  /**
   * Single lesson-completion pipeline.
   * Only the enrolled → attended|missed attendance outcome differs by option.
   */
  private async finalizeLessonCompletion(
    lessonId: string,
    options?: { attendanceStatus?: 'attended' | 'missed' },
  ): Promise<LessonEntity | null> {
    // `completionAttendance` is a completion hint for *group* lessons.
    // For individual lessons, attendance must always be treated as present.
    const attendanceStatusHint =
      options?.attendanceStatus === 'missed' ? 'missed' : 'attended';

    return this.dataSource.transaction(async (manager) => {
      const lessonRepo = manager.getRepository(LessonEntity);
      const lesson = await lessonRepo.findOne({
        where: { id: lessonId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!lesson) {
        return null;
      }

      // Only planned lessons may enter the completion pipeline (balance + TeacherPayment).
      if (lesson.status !== 'planned') {
        throw new ConflictException('Lesson is already finalized');
      }

      const isIndividual =
        lesson.lessonType === 'individual' && !lesson.groupId && !!lesson.primaryStudentId;

      if (isIndividual) {
        const primaryStudentId = lesson.primaryStudentId as string;
        await this.syncIndividualLessonAttendance(
          lesson.id,
          primaryStudentId,
          manager,
        );
      } else if (lesson.groupId) {
        await this.syncGroupLessonAttendance(lesson.id, lesson.groupId, manager);
      }

      lesson.status = 'completed';
      await lessonRepo.save(lesson);

      const attendanceRepo = manager.getRepository(AttendanceEntity);
      const finalAttendanceStatus = isIndividual ? 'attended' : attendanceStatusHint;

      if (isIndividual && lesson.primaryStudentId) {
        await attendanceRepo.update(
          { lessonId, studentId: lesson.primaryStudentId },
          { attendanceStatus: 'attended' },
        );
      } else if (isIndividual && lesson.primaryTeacherStudentContactId) {
        await attendanceRepo.update(
          {
            lessonId,
            teacherStudentContactId: lesson.primaryTeacherStudentContactId,
          },
          { attendanceStatus: 'attended' },
        );
      } else {
        await attendanceRepo.update(
          { lessonId, attendanceStatus: 'enrolled' },
          { attendanceStatus: finalAttendanceStatus },
        );
      }

      await this.studentBalanceService.handleLessonStatusUpdate(lessonId, 'completed', manager);
      await this.contactBalanceService.deductForCompletedLesson(lessonId, manager);
      // Tutor lessons and private-contact notebook lessons are outside school payroll.
      if (lesson.teacherId && !lesson.primaryTeacherStudentContactId) {
        await this.teacherPaymentsService.createForCompletedLesson(lesson, manager);
      }

      if (finalAttendanceStatus === 'missed') {
        const rows = await attendanceRepo.find({ where: { lessonId } });
        for (const row of rows) {
          if (row.studentId && row.attendanceStatus === 'missed') {
            await this.enrollmentProgress.handleLessonMissed(
              lessonId,
              row.studentId,
              manager,
            );
          }
        }
      } else {
        await this.enrollmentProgress.handleLessonCompleted(lessonId, manager);
      }

      return lesson;
    });
  }

  async cancel(actor: JwtPayload, id: string): Promise<LessonEntity> {
    if (typeof id !== 'string' || !id.trim()) {
      this.logger.warn(
        JSON.stringify({
          event: 'lesson.cancel.rejected',
          reason: 'empty_lesson_id',
          actorUserId: actor.sub,
        }),
      );
      await this.audit.log({
        actorUserId: actor.sub,
        action: 'lesson.cancel.rejected',
        entityType: 'Lesson',
        entityId: null,
        summary: 'lesson.cancel.rejected empty_lesson_id affectedRows=0',
      });
      throw new BadRequestException('lessonId is required for cancel');
    }

    const lessonId = id.trim();
    await this.lessonAccess.assertCanWriteLesson(actor, lessonId);

    const preview = await this.repository.findById(lessonId);
    if (!preview) {
      this.logger.warn(
        JSON.stringify({
          event: 'lesson.cancel.rejected',
          reason: 'not_found',
          lessonId,
          actorUserId: actor.sub,
        }),
      );
      await this.audit.log({
        actorUserId: actor.sub,
        action: 'lesson.cancel.rejected',
        entityType: 'Lesson',
        entityId: lessonId,
        summary: `lesson.cancel.rejected not_found lessonId=${lessonId} affectedRows=0`,
      });
      throw new NotFoundException('Lesson not found');
    }

    const previousStatus = preview.status;
    this.logger.log(
      JSON.stringify({
        event: 'lesson.cancel.requested',
        lessonId,
        actorUserId: actor.sub,
        previousStatus,
      }),
    );
    await this.audit.log({
      actorUserId: actor.sub,
      action: 'lesson.cancel.requested',
      entityType: 'Lesson',
      entityId: lessonId,
      summary: `lesson.cancel.requested lessonId=${lessonId} previousStatus=${previousStatus}`,
    });

    const runCancel = async () =>
      this.dataSource.transaction(async (manager) => {
        const lessonRepo = manager.getRepository(LessonEntity);
        const lesson = await lessonRepo.findOne({
          where: { id: lessonId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!lesson) {
          throw new NotFoundException('Lesson not found');
        }

        const isAdmin = normalizeRole(actor.role) === 'admin';
        const isContactLesson = Boolean(lesson.primaryTeacherStudentContactId);
        const previousLessonStatus = lesson.status;

        // Idempotent: already cancelled → return as-is (no balance / booking side-effects).
        if (lesson.status === 'cancelled') {
          return {
            lesson,
            affectedRows: 0,
            idempotent: true as const,
            previousLessonStatus,
          };
        }

        // Admin: cancel from any current status.
        // Teacher/other: planned, or completed private-contact lesson only.
        const canCancelCompletedContact =
          lesson.status === 'completed' && isContactLesson;
        const canCancel =
          isAdmin ||
          lesson.status === 'planned' ||
          canCancelCompletedContact;
        if (!canCancel) {
          throw new ConflictException(
            'Отменить можно только запланированное занятие',
          );
        }

        // Reverse financial side-effects of a completed lesson (admin correction
        // or private-contact cancel). Awards are never revoked.
        if (previousLessonStatus === 'completed') {
          await this.studentBalanceService.restoreBalancesForDeletedLesson(
            lessonId,
            manager,
          );
          if (isContactLesson) {
            await this.contactBalanceService.restoreForCancelledLesson(
              lessonId,
              manager,
              actor.sub,
            );
          }
          // Soft-void pending teacher accrual (no DELETE). Paid accruals left intact.
          await manager.query(
            `UPDATE teacher_payments
             SET amount = 0
             WHERE lesson_id = $1 AND status = 'pending'`,
            [lessonId],
          );
        }

        // Exact-id UPDATE with affected-row guard (never criteria by date/teacher/group).
        const updateResult = await lessonRepo.update(
          { id: lessonId },
          { status: 'cancelled' },
        );
        const affectedRows = updateResult.affected ?? 0;
        if (affectedRows !== 1) {
          throw new ConflictException(
            `lesson.cancel aborted: expected exactly 1 affected row, got ${affectedRows}`,
          );
        }
        lesson.status = 'cancelled';

        if (lesson.recurrenceSeriesId) {
          await this.recurrenceExceptions.markSkipped(
            lesson.recurrenceSeriesId,
            lesson.date,
            'cancelled',
            lesson.id,
            manager,
          );
        }

        await manager.getRepository(AvailabilityBookingEntity).update(
          { lessonId },
          { status: 'cancelled' },
        );

        await manager.getRepository(AttendanceEntity).update(
          { lessonId },
          { attendanceStatus: 'cancelled' },
        );

        return {
          lesson,
          affectedRows,
          idempotent: false as const,
          previousLessonStatus,
        };
      });

    let outcome: {
      lesson: LessonEntity;
      affectedRows: number;
      idempotent: boolean;
      previousLessonStatus: string;
    };
    try {
      outcome = preview.recurrenceSeriesId
        ? await this.recurrenceExceptions.withSeriesLock(
            preview.recurrenceSeriesId,
            runCancel,
          )
        : await runCancel();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        JSON.stringify({
          event: 'lesson.cancel.rejected',
          lessonId,
          actorUserId: actor.sub,
          previousStatus,
          reason: message,
        }),
      );
      await this.audit.log({
        actorUserId: actor.sub,
        action: 'lesson.cancel.rejected',
        entityType: 'Lesson',
        entityId: lessonId,
        summary: `lesson.cancel.rejected lessonId=${lessonId} previousStatus=${previousStatus} reason=${message}`,
      });
      throw error;
    }

    this.logger.log(
      JSON.stringify({
        event: 'lesson.cancel.completed',
        lessonId,
        actorUserId: actor.sub,
        previousStatus: outcome.previousLessonStatus || previousStatus,
        newStatus: 'cancelled',
        affectedRows: outcome.affectedRows,
        idempotent: outcome.idempotent,
        actorRole: normalizeRole(actor.role),
      }),
    );
    await this.audit.log({
      actorUserId: actor.sub,
      action: 'lesson.cancel.completed',
      entityType: 'Lesson',
      entityId: lessonId,
      summary: `lesson.cancel.completed lessonId=${lessonId} previousStatus=${outcome.previousLessonStatus || previousStatus} newStatus=cancelled affectedRows=${outcome.affectedRows}${outcome.idempotent ? ' idempotent=1' : ''}`,
    });

    if (!outcome.idempotent) {
      const lesson = outcome.lesson;
      const scheduledStartAt = lesson.date
        ? new Date(
            `${lesson.date}T${this.scheduleService.normalizeTime(lesson.startTime)}`,
          )
        : null;
      const studentIds =
        await this.lessonConfirmations.resolveParticipantStudentIds(lesson);
      // Timely-cancel Journey metric requires occurred_at < scheduled_start_at;
      // admin cancel of an already-completed (past) lesson is therefore not timely.
      void this.journeySync.recordScheduleEvent({
        lessonId,
        eventType: 'cancel',
        scheduledStartAt,
        studentIds,
      });
      void this.journeySync.afterLessonChange({
        teacherId: lesson.teacherId,
        lessonDate: lesson.date,
        studentIds,
        lessonId,
      });
    }

    const withNames = await this.repository.findById(outcome.lesson.id);
    return (await this.attachDisplayNames([withNames ?? outcome.lesson]))[0];
  }

  /**
   * Cancel one planned lesson or every planned occurrence in its series.
   * Scope `this` delegates to {@link cancel}. `following` / `all` / `series`
   * cancel matching planned siblings in a single transaction under the series lock.
   */
  async cancelWithScope(
    actor: JwtPayload,
    id: string,
    applyScope?: LessonRecurrenceApplyScope | string | null,
  ): Promise<LessonEntity> {
    const scope = normalizeLessonRecurrenceApplyScope(applyScope);
    if (scope === 'this') {
      return this.cancel(actor, id);
    }

    if (typeof id !== 'string' || !id.trim()) {
      throw new BadRequestException('lessonId is required for cancel');
    }
    const anchorId = id.trim();
    await this.lessonAccess.assertCanWriteLesson(actor, anchorId);

    const anchor = await this.repository.findById(anchorId);
    if (!anchor) {
      throw new NotFoundException('Lesson not found');
    }
    if (!anchor.recurrenceSeriesId) {
      return this.cancel(actor, anchorId);
    }

    const seriesId = anchor.recurrenceSeriesId;
    const fromDate = scope === 'following' ? anchor.date : null;

    const runBulk = async () =>
      this.dataSource.transaction(async (manager) => {
        const lessonRepo = manager.getRepository(LessonEntity);
        const seriesRepo = manager.getRepository(LessonRecurrenceSeriesEntity);

        const lockedAnchor = await lessonRepo.findOne({
          where: { id: anchorId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!lockedAnchor) {
          throw new NotFoundException('Lesson not found');
        }
        if (!lockedAnchor.recurrenceSeriesId) {
          throw new ConflictException(
            'Урок больше не входит в серию — обновите расписание',
          );
        }

        const candidates = await lessonRepo.find({
          where: {
            recurrenceSeriesId: seriesId,
            status: 'planned',
          },
          order: { date: 'ASC' },
          lock: { mode: 'pessimistic_write' },
        });

        const targets = candidates.filter((row) => {
          if (fromDate && row.date < fromDate) return false;
          return true;
        });

        if (targets.length === 0) {
          throw new ConflictException(
            'В серии нет запланированных занятий для отмены',
          );
        }

        for (const row of targets) {
          await this.lessonAccess.assertCanWriteLesson(actor, row.id);
        }

        for (const row of targets) {
          const updateResult = await lessonRepo.update(
            { id: row.id, status: 'planned' },
            { status: 'cancelled' },
          );
          const affectedRows = updateResult.affected ?? 0;
          if (affectedRows !== 1) {
            throw new ConflictException(
              `lesson.cancel.series aborted: expected 1 row for ${row.id}, got ${affectedRows}`,
            );
          }

          await this.recurrenceExceptions.markSkipped(
            seriesId,
            row.date,
            'cancelled',
            row.id,
            manager,
          );

          await manager.getRepository(AvailabilityBookingEntity).update(
            { lessonId: row.id },
            { status: 'cancelled' },
          );
          await manager.getRepository(AttendanceEntity).update(
            { lessonId: row.id },
            { attendanceStatus: 'cancelled' },
          );
        }

        // Stop generating new occurrences for cancelled horizon.
        await seriesRepo.update(
          { id: seriesId },
          { status: 'stopped' },
        );

        return {
          cancelledCount: targets.length,
          cancelledIds: targets.map((row) => row.id),
        };
      });

    let bulkResult: { cancelledCount: number; cancelledIds: string[] };
    try {
      bulkResult = await this.recurrenceExceptions.withSeriesLock(
        seriesId,
        runBulk,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        JSON.stringify({
          event: 'lesson.cancel.series.rejected',
          lessonId: anchorId,
          seriesId,
          scope,
          actorUserId: actor.sub,
          reason: message,
        }),
      );
      await this.audit.log({
        actorUserId: actor.sub,
        action: 'lesson.cancel.series.rejected',
        entityType: 'LessonRecurrenceSeries',
        entityId: seriesId,
        summary: `lesson.cancel.series.rejected lessonId=${anchorId} scope=${scope} reason=${message}`,
      });
      throw error;
    }

    this.logger.log(
      JSON.stringify({
        event: 'lesson.cancel.series.completed',
        lessonId: anchorId,
        seriesId,
        scope,
        actorUserId: actor.sub,
        cancelledCount: bulkResult.cancelledCount,
      }),
    );
    await this.audit.log({
      actorUserId: actor.sub,
      action: 'lesson.cancel.series.completed',
      entityType: 'LessonRecurrenceSeries',
      entityId: seriesId,
      summary: `lesson.cancel.series.completed lessonId=${anchorId} scope=${scope} cancelledCount=${bulkResult.cancelledCount}`,
    });

    const withNames = await this.repository.findById(anchorId);
    if (!withNames) {
      throw new NotFoundException('Lesson not found');
    }
    return (await this.attachDisplayNames([withNames]))[0];
  }

  async findAllAttendance(actor: JwtPayload): Promise<AttendanceEntity[]> {
    const where = await this.lessonAccess.scopeAttendanceFilter(actor, {});
    return this.repository.filterAttendance(where as FindOptionsWhere<AttendanceEntity>);
  }

  async findAttendanceById(actor: JwtPayload, id: string): Promise<AttendanceEntity> {
    const row = await this.repository.findAttendanceById(id);
    if (!row) {
      throw new NotFoundException('Attendance record not found');
    }
    await this.lessonAccess.assertCanReadLesson(actor, row.lessonId);
    return row;
  }

  createAttendance(dto: CreateAttendanceDto): Promise<AttendanceEntity> {
    return this.repository.saveAttendance({
      lessonId: dto.lessonId,
      studentId: dto.studentId,
      attendanceStatus: dto.attendanceStatus ?? 'enrolled',
      balanceDeducted: false,
    });
  }

  async updateAttendance(
    actor: JwtPayload,
    id: string,
    dto: UpdateAttendanceDto,
  ): Promise<AttendanceEntity> {
    return this.dataSource.transaction(async (manager) => {
      const attendanceRepo = manager.getRepository(AttendanceEntity);
      const existing = await attendanceRepo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!existing) {
        throw new NotFoundException('Attendance record not found');
      }
      await this.lessonAccess.assertCanWriteLesson(actor, existing.lessonId);

      const previousStatus = existing.attendanceStatus;
      if (
        normalizeRole(actor.role) === 'teacher' &&
        TEACHER_LOCKED_ATTENDANCE_STATUSES.has(previousStatus) &&
        dto.attendanceStatus !== undefined &&
        dto.attendanceStatus !== previousStatus
      ) {
        throw new ForbiddenException(
          'Посещаемость уже подтверждена и не может быть изменена',
        );
      }

      if (dto.attendanceStatus !== undefined) {
        existing.attendanceStatus = dto.attendanceStatus;
      }
      // balanceDeducted is never taken from the client — only StudentBalanceService.
      const row = await attendanceRepo.save(existing);

      if (
        existing.studentId &&
        (dto.attendanceStatus === 'missed' || dto.attendanceStatus === 'missed_no_notice') &&
        previousStatus !== 'missed' &&
        previousStatus !== 'missed_no_notice'
      ) {
        await this.enrollmentProgress.handleLessonMissed(existing.lessonId, existing.studentId);
      }

      if (dto.attendanceStatus === 'missed_no_notice') {
        const lesson = await manager.getRepository(LessonEntity).findOne({
          where: { id: existing.lessonId },
        });
        if (lesson?.status === 'completed' && !row.balanceDeducted) {
          await this.studentBalanceService.handleLessonStatusUpdate(
            existing.lessonId,
            'completed',
            manager,
          );
        }
      }

      const lesson = await manager.getRepository(LessonEntity).findOne({
        where: { id: existing.lessonId },
      });
      if (lesson) {
        // Fire-and-forget outside TX would be ideal; sync is idempotent and best-effort.
        void this.journeySync.afterLessonChange({
          teacherId: lesson.teacherId,
          lessonDate: lesson.date,
          studentIds: existing.studentId ? [existing.studentId] : [],
          lessonId: lesson.id,
        });
      }

      return row;
    });
  }

  async markPresent(actor: JwtPayload, id: string): Promise<AttendanceEntity> {
    return this.updateAttendance(actor, id, { attendanceStatus: 'attended' });
  }

  async markAbsent(actor: JwtPayload, id: string): Promise<AttendanceEntity> {
    return this.updateAttendance(actor, id, { attendanceStatus: 'missed' });
  }

  async markLate(actor: JwtPayload, id: string): Promise<AttendanceEntity> {
    return this.updateAttendance(actor, id, { attendanceStatus: 'late' });
  }

  async markExcused(actor: JwtPayload, id: string): Promise<AttendanceEntity> {
    return this.updateAttendance(actor, id, { attendanceStatus: 'excused' });
  }

  async deleteAttendance(id: string): Promise<void> {
    const row = await this.repository.findAttendanceById(id);
    if (!row) {
      throw new NotFoundException('Attendance record not found');
    }
    await this.repository.deleteAttendance(id);
  }

  async filterAttendance(
    actor: JwtPayload,
    where: Record<string, unknown>,
  ): Promise<AttendanceEntity[]> {
    const scoped = await this.lessonAccess.scopeAttendanceFilter(actor, where);
    const lessonId = this.extractScopedLessonId(scoped);
    if (lessonId) {
      await this.reconcileLessonAttendanceParticipants(lessonId);
    }
    const rows = await this.repository.filterAttendance(
      scoped as FindOptionsWhere<AttendanceEntity>,
    );
    return this.attachAttendanceStudentNames(rows);
  }

  /** Attach studentName from live Student.name (SSOT) for FE attendance panel. */
  private async attachAttendanceStudentNames(
    rows: AttendanceEntity[],
  ): Promise<AttendanceEntity[]> {
    if (rows.length === 0) {
      return rows;
    }
    const ids = [
      ...new Set(
        rows.map((row) => row.studentId).filter((id): id is string => Boolean(id)),
      ),
    ];
    if (ids.length === 0) {
      return rows;
    }
    const students = await this.dataSource.getRepository(StudentEntity).find({
      where: { id: In(ids) },
      select: ['id', 'name', 'firstName', 'lastName'],
    });
    const labelById = new Map(
      students.map((student) => [
        student.id,
        formatStudentProfileDisplayName(student),
      ]),
    );
    for (const row of rows) {
      const label = row.studentId ? labelById.get(row.studentId) || '' : '';
      Object.assign(row, { studentName: label || null });
    }
    return rows;
  }

  /**
   * Align attendance rows with canonical lesson participants before UI/API reads.
   * Individual: primaryStudentId. Group: frozen at create — no live roster rewrite.
   */
  private async reconcileLessonAttendanceParticipants(lessonId: string): Promise<void> {
    const lesson = await this.dataSource.getRepository(LessonEntity).findOne({
      where: { id: lessonId },
    });
    if (!lesson) {
      return;
    }

    if (lesson.lessonType === 'individual' && !lesson.groupId && lesson.primaryStudentId) {
      await this.syncIndividualLessonAttendance(lesson.id, lesson.primaryStudentId);
      return;
    }

    if (lesson.groupId) {
      await this.syncGroupLessonAttendance(lesson.id, lesson.groupId);
    }
  }

  private extractScopedLessonId(scoped: Record<string, unknown>): string | null {
    const raw = scoped.lessonId ?? scoped.lesson_id;
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
    return null;
  }

  private async syncGroupLessonAttendance(
    lessonId: string,
    groupId: string,
    manager?: EntityManager,
  ): Promise<void> {
    const run = async (em: EntityManager) => {
      const lesson = await em.getRepository(LessonEntity).findOne({
        where: { id: lessonId },
        select: ['id', 'status'],
      });
      // Group lessons: attendance is snapshotted at create. Do not rewrite from
      // live group_members (status check is always false by design).
      if (!shouldResyncGroupAttendanceFromMembership(lesson?.status)) {
        return;
      }

      const memberIds = [
        ...new Set(
          (
            await em.getRepository(GroupMemberEntity).find({
              where: { groupId },
              select: ['studentId'],
            })
          )
            .map((row) => row.studentId)
            .filter(Boolean),
        ),
      ];
      if (memberIds.length === 0) {
        return;
      }

      const attendanceRepo = em.getRepository(AttendanceEntity);
      const rows = await attendanceRepo.find({ where: { lessonId } });
      const byStudent = new Map(
        rows
          .filter((row) => row.studentId)
          .map((row) => [row.studentId as string, row] as const),
      );

      for (const studentId of memberIds) {
        if (!byStudent.has(studentId)) {
          await attendanceRepo.save(
            attendanceRepo.create({
              lessonId,
              studentId,
              attendanceStatus: 'enrolled',
            }),
          );
        }
      }

      for (const row of rows) {
        if (row.studentId && !memberIds.includes(row.studentId)) {
          // Drop stale non-members that are still only enrolled.
          if (row.attendanceStatus === 'enrolled' && !row.balanceDeducted) {
            await attendanceRepo.delete({ id: row.id });
          }
        }
      }
    };

    if (manager) {
      await run(manager);
      return;
    }
    await this.dataSource.transaction(run);
  }

  /**
   * CRM Student ids for school attendance rows only.
   * Contact / tutor_student lessons return [] — their attendance uses
   * teacherStudentContactId / tutorStudentId columns instead.
   */
  private async resolveLessonStudentIds(
    dto: CreateLessonDto,
    manager: EntityManager,
  ): Promise<string[]> {
    if (dto.lessonType === 'trial') {
      return [];
    }

    if (dto.groupId) {
      const members = await manager.getRepository(GroupMemberEntity).find({
        where: { groupId: dto.groupId },
      });
      if (members.length === 0) {
        throw new BadRequestException('В группе нет учеников');
      }
      return members.map((member) => member.studentId);
    }

    if (dto.primaryStudentId) {
      return [dto.primaryStudentId];
    }

    // Local contact or tutor-student targets: no CRM student attendance rows here.
    if (
      dto.primaryTeacherStudentContactId ||
      dto.teacherStudentContactId ||
      dto.primaryTutorStudentId ||
      dto.tutorStudentId
    ) {
      return [];
    }

    throw new BadRequestException(
      'Выберите ученика для индивидуального урока или группу для группового',
    );
  }
}
