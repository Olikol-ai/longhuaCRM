import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { assertSafeTestDatabase } from './database-guard';
import {
  adminLogin,
  api,
  authHeader,
  closeTestApp,
  createTeacherUser,
  createTestApp,
  ensureDatabaseReady,
  futureLessonDate,
} from './e2e-helpers';

describe('Admin lesson cancel from any status (e2e, longhua_e2e only)', () => {
  let app: INestApplication;
  let adminToken: string;
  let ds: DataSource;

  beforeAll(async () => {
    assertSafeTestDatabase();
    await ensureDatabaseReady();
    assertSafeTestDatabase();
    app = await createTestApp();
    ds = app.get(DataSource);
    const admin = await adminLogin(app);
    adminToken = admin.token;
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  async function createStudent(name: string, teacherId: string): Promise<string> {
    const res = await api(app)
      .post('/api/students')
      .set(authHeader(adminToken))
      .send({
        name,
        status: 'active',
        lessonBalance: 40,
        assignedTeacherId: teacherId,
      })
      .expect(201);
    return res.body.id as string;
  }

  async function createPlannedLesson(params: {
    teacherId: string;
    studentId: string;
    date: string;
    startTime: string;
  }): Promise<string> {
    const lesson = await api(app)
      .post('/api/lessons')
      .set(authHeader(adminToken))
      .send({
        teacherId: params.teacherId,
        primaryStudentId: params.studentId,
        lessonType: 'individual',
        date: params.date,
        startTime: params.startTime,
        duration: 60,
        status: 'planned',
      });
    if (lesson.status !== 201) {
      throw new Error(`create lesson failed: ${JSON.stringify(lesson.body)}`);
    }
    return lesson.body.id as string;
  }

  it('admin: planned → cancelled', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `cancel-planned-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Cancel Planned',
    });
    const studentId = await createStudent('Cancel Planned S', teacher.teacherId);
    const lessonId = await createPlannedLesson({
      teacherId: teacher.teacherId,
      studentId,
      date: futureLessonDate(30),
      startTime: '10:00',
    });

    const cancelled = await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
  });

  it('admin: completed → cancelled; stats drop; awards kept; not timely cancel', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `cancel-done-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Cancel Done',
    });
    const studentId = await createStudent('Cancel Done S', teacher.teacherId);
    const lessonId = await createPlannedLesson({
      teacherId: teacher.teacherId,
      studentId,
      date: futureLessonDate(31),
      startTime: '11:00',
    });

    await api(app)
      .patch(`/api/lessons/${lessonId}/complete`)
      .set(authHeader(adminToken))
      .expect(200);

    const beforeJourney = await api(app)
      .get(`/api/journey/admin/teachers/${teacher.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);
    const awardsBefore = (beforeJourney.body.awards as unknown[])?.length ?? 0;
    expect(beforeJourney.body.metric_value).toBeGreaterThanOrEqual(1);

    const cancelled = await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');

    const afterLesson = await api(app)
      .get(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(afterLesson.body.status).toBe('cancelled');

    const afterJourney = await api(app)
      .get(`/api/journey/admin/teachers/${teacher.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(afterJourney.body.metric_value).toBe(0);
    expect((afterJourney.body.awards as unknown[]).length).toBeGreaterThanOrEqual(
      awardsBefore,
    );
  });

  it('admin: completed past lesson cancel is not a timely student cancel', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `cancel-past-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Cancel Past',
    });
    const studentId = await createStudent('Cancel Past S', teacher.teacherId);

    // Insert a completed lesson in the past directly (safe on longhua_e2e only).
    const lessonId = randomUUID();
    await ds.query(
      `INSERT INTO lessons (
         id, teacher_id, primary_student_id, lesson_type, date, start_time, duration, status, created_at, updated_at
       ) VALUES (
         $1, $2, $3, 'individual', CURRENT_DATE - 3, '10:00:00', 60, 'completed', NOW(), NOW()
       )`,
      [lessonId, teacher.teacherId, studentId],
    );

    const cancelled = await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');

    const timely = await ds.query(
      `SELECT COUNT(*)::int AS cnt
       FROM lesson_schedule_events e
       WHERE e.lesson_id = $1
         AND e.event_type = 'cancel'
         AND e.student_id = $2
         AND e.scheduled_start_at IS NOT NULL
         AND e.occurred_at < e.scheduled_start_at`,
      [lessonId, studentId],
    );
    expect(Number(timely[0]?.cnt || 0)).toBe(0);
  });

  it('admin: rescheduled → cancelled', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `cancel-resched-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Cancel Resched',
    });
    const studentId = await createStudent('Cancel Resched S', teacher.teacherId);
    const lessonId = await createPlannedLesson({
      teacherId: teacher.teacherId,
      studentId,
      date: futureLessonDate(32),
      startTime: '12:00',
    });

    await ds.query(`UPDATE lessons SET status = 'rescheduled' WHERE id = $1`, [
      lessonId,
    ]);

    const cancelled = await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
  });

  it('repeat cancel of already cancelled is idempotent', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `cancel-idem-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Cancel Idem',
    });
    const studentId = await createStudent('Cancel Idem S', teacher.teacherId);
    const lessonId = await createPlannedLesson({
      teacherId: teacher.teacherId,
      studentId,
      date: futureLessonDate(33),
      startTime: '13:00',
    });

    await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .send({ status: 'cancelled' })
      .expect(200);

    const again = await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(again.body.status).toBe('cancelled');

    const events = await ds.query(
      `SELECT COUNT(*)::int AS cnt FROM lesson_schedule_events WHERE lesson_id = $1 AND event_type = 'cancel'`,
      [lessonId],
    );
    expect(Number(events[0]?.cnt || 0)).toBe(1);
  });

  it('teacher cannot cancel completed school lesson', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `cancel-teacher-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Cancel Teacher Block',
    });
    const studentId = await createStudent('Cancel Teacher S', teacher.teacherId);
    const lessonId = await createPlannedLesson({
      teacherId: teacher.teacherId,
      studentId,
      date: futureLessonDate(34),
      startTime: '14:00',
    });
    await api(app)
      .patch(`/api/lessons/${lessonId}/complete`)
      .set(authHeader(adminToken))
      .expect(200);

    const denied = await api(app)
      .patch(`/api/lessons/${lessonId}`)
      .set(authHeader(teacher.token))
      .send({ status: 'cancelled' });
    expect(denied.status).toBeGreaterThanOrEqual(400);
    expect(denied.status).toBeLessThan(500);

    const still = await api(app)
      .get(`/api/lessons/${lessonId}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(still.body.status).toBe('completed');
  });
});
