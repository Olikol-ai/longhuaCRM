import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { normalizeRole } from '../constants/roles';
import { filterToEntityWhere } from '../utils/api-record.util';
import { GroupMemberEntity } from '../../modules/groups/entities/group-member.entity';
import { AttendanceEntity } from '../../modules/lessons/entities/attendance.entity';
import { LessonEntity } from '../../modules/lessons/entities/lesson.entity';
import { NO_ACCESS_UUID } from './access.constants';
import { DomainAccessActor, TEACHER_LESSON_UPDATE_FIELDS } from './domain-access.types';
import { StudentAccessService } from './student-access.service';
import { TeacherAccessService } from './teacher-access.service';
import { TutorAccessService } from './tutor-access.service';
import { TutorStudentAccessService } from './tutor-student-access.service';

@Injectable()
export class LessonAccessService {
  constructor(
    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
    @InjectRepository(AttendanceEntity)
    private readonly attendanceRepo: Repository<AttendanceEntity>,
    @InjectRepository(GroupMemberEntity)
    private readonly groupMemberRepo: Repository<GroupMemberEntity>,
    private readonly studentAccess: StudentAccessService,
    private readonly teacherAccess: TeacherAccessService,
    private readonly tutorAccess: TutorAccessService,
    private readonly tutorStudentAccess: TutorStudentAccessService,
  ) {}

  isAdmin(actor: DomainAccessActor): boolean {
    return normalizeRole(actor.role) === 'admin';
  }

  async scopeLessonFilter(
    actor: DomainAccessActor,
    where: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (this.isAdmin(actor)) {
      return filterToEntityWhere(where);
    }

    const role = normalizeRole(actor.role);

    if (role === 'teacher') {
      const teacherId = await this.teacherAccess.resolveTeacherId(actor);
      if (!teacherId) {
        return { teacherId: NO_ACCESS_UUID };
      }
      return filterToEntityWhere({ ...where, teacher_id: teacherId });
    }

    if (role === 'tutor') {
      const tutorId = await this.tutorAccess.resolveTutorId(actor);
      if (!tutorId) {
        return { tutorId: NO_ACCESS_UUID };
      }
      return filterToEntityWhere({ ...where, tutor_id: tutorId });
    }

    if (role === 'student') {
      const studentId = await this.studentAccess.resolveStudentId(actor);
      if (!studentId) {
        return { id: NO_ACCESS_UUID };
      }

      const lessonIds = await this.resolveStudentLessonIds(studentId);
      if (lessonIds.length === 0) {
        return { id: NO_ACCESS_UUID };
      }

      const scoped = filterToEntityWhere(where);
      if (scoped.id) {
        const requested = String(scoped.id);
        if (!lessonIds.includes(requested)) {
          return { id: NO_ACCESS_UUID };
        }
        return scoped;
      }

      return { ...scoped, id: In(lessonIds) };
    }

    throw new ForbiddenException('Forbidden');
  }

  /**
   * Video / lesson read ACL.
   * Student may join when they are the individual target, have an attendance row,
   * or are a member of the lesson's group.
   */
  async assertCanReadLesson(actor: DomainAccessActor, lessonId: string): Promise<LessonEntity> {
    const lesson = await this.lessonRepo.findOne({ where: { id: lessonId } });
    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }

    if (this.isAdmin(actor)) {
      return lesson;
    }

    const role = normalizeRole(actor.role);
    if (role === 'teacher') {
      const teacherId = await this.teacherAccess.resolveTeacherId(actor);
      if (!teacherId || lesson.teacherId !== teacherId) {
        throw new ForbiddenException('Cannot access another teacher lesson');
      }
      return lesson;
    }

    if (role === 'tutor') {
      const tutorId = await this.tutorAccess.resolveTutorId(actor);
      if (!tutorId || lesson.tutorId !== tutorId) {
        throw new ForbiddenException('Cannot access another tutor lesson');
      }
      return lesson;
    }

    if (role === 'student') {
      const studentId = await this.studentAccess.resolveStudentId(actor);
      if (!studentId) {
        throw new ForbiddenException('Forbidden');
      }
      if (await this.studentIsLessonParticipant(lesson, studentId)) {
        return lesson;
      }
      throw new ForbiddenException('Cannot access another student lesson');
    }

    if (role === 'tutor_student') {
      const tutorStudentId =
        await this.tutorStudentAccess.resolveTutorStudentId(actor);
      if (!tutorStudentId) {
        throw new ForbiddenException('Forbidden');
      }
      if (lesson.primaryTutorStudentId === tutorStudentId) {
        return lesson;
      }
      const attendance = await this.attendanceRepo.findOne({
        where: { lessonId, tutorStudentId },
      });
      if (!attendance) {
        throw new ForbiddenException('Cannot access another tutor student lesson');
      }
      return lesson;
    }

    throw new ForbiddenException('Forbidden');
  }

  async assertCanWriteLesson<T extends Record<string, unknown>>(
    actor: DomainAccessActor,
    lessonId: string,
    dto?: T,
  ): Promise<Partial<T>> {
    await this.assertCanReadLesson(actor, lessonId);

    if (this.isAdmin(actor)) {
      return dto ?? {};
    }

    if (normalizeRole(actor.role) === 'teacher') {
      if (!dto) {
        return {};
      }
      return this.pickFields(dto, TEACHER_LESSON_UPDATE_FIELDS);
    }

    if (normalizeRole(actor.role) === 'tutor') {
      if (!dto) {
        return {};
      }
      return this.pickFields(dto, TEACHER_LESSON_UPDATE_FIELDS);
    }

    throw new ForbiddenException('Forbidden');
  }

  /**
   * Owner/admin may change individual lesson student targets via dedicated endpoint.
   */
  async assertCanChangeLessonStudents(
    actor: DomainAccessActor,
    lesson: LessonEntity,
  ): Promise<void> {
    if (this.isAdmin(actor)) {
      return;
    }

    const role = normalizeRole(actor.role);
    if (role === 'teacher') {
      const teacherId = await this.teacherAccess.resolveTeacherId(actor);
      if (!teacherId || lesson.teacherId !== teacherId) {
        throw new ForbiddenException('Можно менять учеников только своих уроков');
      }
      return;
    }

    if (role === 'tutor') {
      const tutorId = await this.tutorAccess.resolveTutorId(actor);
      if (!tutorId || lesson.tutorId !== tutorId) {
        throw new ForbiddenException('Можно менять учеников только своих уроков');
      }
      return;
    }

    throw new ForbiddenException('Forbidden');
  }

  async scopeAttendanceFilter(
    actor: DomainAccessActor,
    where: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    if (this.isAdmin(actor)) {
      return filterToEntityWhere(where);
    }

    if (normalizeRole(actor.role) === 'student') {
      const studentId = await this.studentAccess.resolveStudentId(actor);
      if (!studentId) {
        return { studentId: NO_ACCESS_UUID };
      }
      return filterToEntityWhere({ ...where, student_id: studentId });
    }

    if (normalizeRole(actor.role) === 'teacher') {
      const teacherId = await this.teacherAccess.resolveTeacherId(actor);
      if (!teacherId) {
        return { lessonId: NO_ACCESS_UUID };
      }
      const lessons = await this.lessonRepo.find({
        where: { teacherId },
        select: ['id'],
      });
      const lessonIds = lessons.map((row) => row.id);
      if (lessonIds.length === 0) {
        return { lessonId: NO_ACCESS_UUID };
      }
      const owned = new Set(lessonIds);
      const scoped = filterToEntityWhere(where);
      if (scoped.lessonId != null) {
        const allowed = this.intersectOwnedLessonIds(scoped.lessonId, owned);
        if (allowed.length === 0) {
          return { lessonId: NO_ACCESS_UUID };
        }
        return {
          ...scoped,
          lessonId: allowed.length === 1 ? allowed[0] : In(allowed),
        };
      }
      return { ...scoped, lessonId: In(lessonIds) };
    }

    if (normalizeRole(actor.role) === 'tutor') {
      const tutorId = await this.tutorAccess.resolveTutorId(actor);
      if (!tutorId) {
        return { lessonId: NO_ACCESS_UUID };
      }
      const lessons = await this.lessonRepo.find({
        where: { tutorId },
        select: ['id'],
      });
      const lessonIds = lessons.map((row) => row.id);
      if (lessonIds.length === 0) {
        return { lessonId: NO_ACCESS_UUID };
      }
      const owned = new Set(lessonIds);
      const scoped = filterToEntityWhere(where);
      if (scoped.lessonId != null) {
        const allowed = this.intersectOwnedLessonIds(scoped.lessonId, owned);
        if (allowed.length === 0) {
          return { lessonId: NO_ACCESS_UUID };
        }
        return {
          ...scoped,
          lessonId: allowed.length === 1 ? allowed[0] : In(allowed),
        };
      }
      return { ...scoped, lessonId: In(lessonIds) };
    }

    throw new ForbiddenException('Forbidden');
  }

  /**
   * True when the CRM student is a participant of this lesson
   * (individual target, attendance / LessonStudent row, or group member).
   */
  async studentIsLessonParticipant(
    lesson: LessonEntity,
    studentId: string,
  ): Promise<boolean> {
    if (!studentId) return false;
    if (lesson.primaryStudentId === studentId) {
      return true;
    }

    const attendance = await this.attendanceRepo.findOne({
      where: { lessonId: lesson.id, studentId },
    });
    if (attendance) {
      return true;
    }

    if (lesson.groupId) {
      const member = await this.groupMemberRepo.findOne({
        where: { groupId: lesson.groupId, studentId },
      });
      if (member) {
        return true;
      }
    }

    return false;
  }

  async listLessonIdsForStudent(studentId: string): Promise<string[]> {
    return this.resolveStudentLessonIds(studentId);
  }

  private async resolveStudentLessonIds(studentId: string): Promise<string[]> {
    const attendance = await this.attendanceRepo.find({ where: { studentId } });
    const primary = await this.lessonRepo.find({
      where: { primaryStudentId: studentId },
      select: ['id'],
    });

    const memberships = await this.groupMemberRepo.find({
      where: { studentId },
      select: ['groupId'],
    });
    const groupIds = [...new Set(memberships.map((row) => row.groupId).filter(Boolean))];
    const groupLessons =
      groupIds.length > 0
        ? await this.lessonRepo.find({
            where: { groupId: In(groupIds) },
            select: ['id'],
          })
        : [];

    return [
      ...new Set([
        ...attendance.map((row) => row.lessonId),
        ...primary.map((row) => row.id),
        ...groupLessons.map((row) => row.id),
      ]),
    ];
  }

  private intersectOwnedLessonIds(
    requested: unknown,
    owned: Set<string>,
  ): string[] {
    const ids: string[] = [];
    if (typeof requested === 'string') {
      ids.push(requested);
    } else if (Array.isArray(requested)) {
      for (const item of requested) {
        if (typeof item === 'string') ids.push(item);
      }
    } else if (
      requested &&
      typeof requested === 'object' &&
      '_value' in (requested as object)
    ) {
      const value = (requested as { _value?: unknown })._value;
      if (typeof value === 'string') {
        ids.push(value);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string') ids.push(item);
        }
      }
    }
    return ids.filter((id) => owned.has(id));
  }

  private pickFields<T extends Record<string, unknown>>(
    dto: T,
    allowed: readonly string[],
  ): Partial<T> {
    const out: Partial<T> = {};
    for (const key of allowed) {
      if (dto[key as keyof T] !== undefined) {
        out[key as keyof T] = dto[key as keyof T];
      }
    }
    return out;
  }
}
