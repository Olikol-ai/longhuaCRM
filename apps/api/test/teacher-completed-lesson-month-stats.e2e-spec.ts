import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { calendarMonthBounds } from '../src/common/time/calendar-month-bounds';
import {
  adminLogin,
  api,
  authHeader,
  createTeacherUser,
  createTestApp,
  ensureDatabaseReady,
  futureLessonDate,
} from './e2e-helpers';

describe('Teacher completed lesson month stats (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;
  const bounds = calendarMonthBounds();

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
    const admin = await adminLogin(app);
    adminToken = admin.token;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function createStudent(
    label: string,
    teacherId?: string,
  ): Promise<string> {
    const res = await api(app)
      .post('/api/students')
      .set(authHeader(adminToken))
      .send({
        name: label,
        status: 'active',
        lessonBalance: 50,
        ...(teacherId ? { assignedTeacherId: teacherId } : {}),
      })
      .expect(201);
    return res.body.id as string;
  }

  async function createTeacher(label: string): Promise<{
    teacherId: string;
    token: string;
  }> {
    const suffix = randomUUID().slice(0, 8);
    const teacher = await createTeacherUser(app, adminToken, {
      email: `month-stats-${label.toLowerCase()}-${suffix}@test.local`,
      password: 'TestTeacher123!',
      name: `Month Stats ${label} ${suffix}`,
    });
    return { teacherId: teacher.teacherId, token: teacher.token };
  }

  async function createLesson(params: {
    teacherId: string;
    studentId?: string;
    groupId?: string;
    lessonType?: 'individual' | 'group';
    date: string;
    startTime: string;
    status?: string;
  }): Promise<string> {
    const body: Record<string, unknown> = {
      teacherId: params.teacherId,
      lessonType: params.lessonType ?? 'individual',
      date: params.date,
      startTime: params.startTime,
      duration: 60,
      status: params.status ?? 'planned',
    };
    if (params.groupId) {
      body.groupId = params.groupId;
      body.lessonType = 'group';
    } else {
      body.primaryStudentId = params.studentId;
    }

    const lesson = await api(app)
      .post('/api/lessons')
      .set(authHeader(adminToken))
      .send(body);
    if (lesson.status !== 201) {
      // Surface API validation/business errors in the assertion message.
      throw new Error(
        `POST /api/lessons failed (${lesson.status}): ${JSON.stringify(lesson.body)}`,
      );
    }
    return lesson.body.id as string;
  }

  async function completeLesson(lessonId: string): Promise<void> {
    await api(app)
      .patch(`/api/lessons/${lessonId}/complete`)
      .set(authHeader(adminToken))
      .expect(200);
  }

  async function setLessonStatus(lessonId: string, status: string): Promise<void> {
    await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .send({ status })
      .expect(200);
  }

  async function fetchStats(token: string, teacherId?: string) {
    const qs = teacherId ? `?teacherId=${teacherId}` : '';
    const res = await api(app)
      .get(`/api/teachers/me/completed-lesson-month-stats${qs}`)
      .set(authHeader(token))
      .expect(200);
    return res.body as {
      teacher_id: string;
      current_count: number;
      previous_count: number;
      today_count: number;
      upcoming48h_count: number;
      current_month: string;
      previous_month: string;
      current_start: string;
      current_end_exclusive: string;
      previous_start: string;
      previous_end_exclusive: string;
    };
  }

  it('counts completed current/previous months and excludes planned/cancelled/future/other teacher', async () => {
    const teacherA = await createTeacher('A');
    const teacherB = await createTeacher('B');
    const studentId = await createStudent(
      `Stats Student ${randomUUID().slice(0, 8)}`,
      teacherA.teacherId,
    );
    // Shared student for teacher B lessons in this scenario.
    const studentBId = await createStudent(
      `Stats Student B ${randomUUID().slice(0, 8)}`,
      teacherB.teacherId,
    );

    // 1–2: completed current + previous
    const currentCompleted = await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: bounds.currentStart,
      startTime: '10:00',
    });
    await completeLesson(currentCompleted);

    const previousCompleted = await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: bounds.previousStart,
      startTime: '10:00',
    });
    await completeLesson(previousCompleted);

    // 3: planned current — not counted
    await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: bounds.currentStart,
      startTime: '11:00',
      status: 'planned',
    });

    // 4: cancelled current — not counted
    const cancelledId = await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: bounds.currentStart,
      startTime: '12:00',
    });
    await setLessonStatus(cancelledId, 'cancelled');

    // 5: future planned — not counted
    await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: futureLessonDate(14),
      startTime: '09:00',
      status: 'planned',
    });

    // 6: rescheduled (stale) current — not counted; replacement completed on new date
    const rescheduledOld = await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: bounds.previousStart,
      startTime: '14:00',
    });
    await setLessonStatus(rescheduledOld, 'rescheduled');
    const rescheduledNew = await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: `${bounds.currentMonth}-15`,
      startTime: '14:00',
    });
    await completeLesson(rescheduledNew);

    // 8: other teacher's completed current — not in A
    const otherCompleted = await createLesson({
      teacherId: teacherB.teacherId,
      studentId: studentBId,
      date: bounds.currentStart,
      startTime: '16:00',
    });
    await completeLesson(otherCompleted);

    // 9: lesson conducted by B (not A) on previous month
    const transferred = await createLesson({
      teacherId: teacherB.teacherId,
      studentId: studentBId,
      date: `${bounds.previousMonth}-15`,
      startTime: '17:00',
    });
    await completeLesson(transferred);

    // 10: month boundaries
    const lastPrevDay = await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: (() => {
        // day before currentStart
        const [y, m] = bounds.currentStart.split('-').map(Number);
        const d = new Date(Date.UTC(y, m - 1, 0));
        return d.toISOString().slice(0, 10);
      })(),
      startTime: '18:00',
    });
    await completeLesson(lastPrevDay);

    const firstCurrent = await createLesson({
      teacherId: teacherA.teacherId,
      studentId,
      date: bounds.currentStart,
      startTime: '19:00',
    });
    await completeLesson(firstCurrent);

    const statsA = await fetchStats(teacherA.token);
    expect(statsA.teacher_id).toBe(teacherA.teacherId);
    expect(statsA.current_month).toBe(bounds.currentMonth);
    expect(statsA.previous_month).toBe(bounds.previousMonth);
    expect(statsA.current_start).toBe(bounds.currentStart);
    expect(statsA.current_end_exclusive).toBe(bounds.currentEndExclusive);
    // current: currentStart completed + rescheduledNew + firstCurrent = 3
    expect(statsA.current_count).toBe(3);
    // previous: previousStart completed + lastPrevDay = 2
    expect(statsA.previous_count).toBe(2);
    expect(typeof statsA.today_count).toBe('number');
    expect(typeof statsA.upcoming48h_count).toBe('number');

    const statsB = await fetchStats(teacherB.token);
    // B: one current (otherCompleted) + one previous (transferred)
    expect(statsB.current_count).toBe(1);
    expect(statsB.previous_count).toBe(1);

    const adminView = await fetchStats(adminToken, teacherA.teacherId);
    expect(adminView.current_count).toBe(3);
    expect(adminView.previous_count).toBe(2);
  });

  it('counts a group lesson once regardless of member count', async () => {
    const teacher = await createTeacher('Group');
    const suffix = randomUUID().slice(0, 8);
    const studentA = await createStudent(`GroupA ${suffix}`, teacher.teacherId);
    const studentB = await createStudent(`GroupB ${suffix}`, teacher.teacherId);

    const groupRes = await api(app)
      .post('/api/groups')
      .set(authHeader(adminToken))
      .send({
        name: `Stats Group ${suffix}`,
        teacherId: teacher.teacherId,
        status: 'active',
      })
      .expect(201);
    const groupId = groupRes.body.id as string;

    await api(app)
      .post(`/api/groups/${groupId}/members`)
      .set(authHeader(adminToken))
      .send({ studentId: studentA });
    await api(app)
      .post(`/api/groups/${groupId}/members`)
      .set(authHeader(adminToken))
      .send({ studentId: studentB });

    const before = await fetchStats(teacher.token);

    const lessonId = await createLesson({
      teacherId: teacher.teacherId,
      groupId,
      date: `${bounds.currentMonth}-10`,
      startTime: '13:00',
    });
    await completeLesson(lessonId);

    const after = await fetchStats(teacher.token);
    expect(after.current_count).toBe(before.current_count + 1);
    expect(after.previous_count).toBe(before.previous_count);
  });

  it('returns zeros when the teacher has no completed lessons', async () => {
    const teacher = await createTeacher('Empty');
    const studentId = await createStudent(
      `Empty ${randomUUID().slice(0, 8)}`,
      teacher.teacherId,
    );
    await createLesson({
      teacherId: teacher.teacherId,
      studentId,
      date: bounds.currentStart,
      startTime: '08:00',
      status: 'planned',
    });

    const stats = await fetchStats(teacher.token);
    expect(stats.current_count).toBe(0);
    expect(stats.previous_count).toBe(0);
  });
});
