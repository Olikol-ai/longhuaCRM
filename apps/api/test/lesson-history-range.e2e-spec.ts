import { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { LessonEntity } from '../src/modules/lessons/entities/lesson.entity';
import { UserEntity } from '../src/modules/users/entities/user.entity';
import {
  adminLogin,
  api,
  authHeader,
  createTeacherUser,
  createTestApp,
  ensureDatabaseReady,
  login,
} from './e2e-helpers';

const hasDatabase = Boolean(process.env.DATABASE_URL || process.env.DB_PASSWORD);
const describeE2E = hasDatabase ? describe : describe.skip;

type LessonRow = { id: string; date: string; teacher_id?: string; teacherId?: string };

function ymd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(base: string, days: number): string {
  const date = new Date(`${base}T12:00:00`);
  date.setDate(date.getDate() + days);
  return ymd(date);
}

function lessonDate(row: LessonRow): string {
  return String(row.date).slice(0, 10);
}

async function collectPaged(
  app: INestApplication,
  token: string,
  query: Record<string, string>,
  pageSize = 500,
): Promise<LessonRow[]> {
  const seen = new Set<string>();
  const rows: LessonRow[] = [];
  let offset = 0;
  for (let page = 0; page < 50; page += 1) {
    const params = new URLSearchParams({
      ...query,
      limit: String(pageSize),
      offset: String(offset),
    });
    const res = await api(app)
      .get(`/api/lessons?${params.toString()}`)
      .set(authHeader(token))
      .expect(200);
    const list = Array.isArray(res.body) ? (res.body as LessonRow[]) : [];
    if (list.length > pageSize) {
      return list;
    }
    for (const row of list) {
      if (!row?.id || seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push(row);
    }
    if (list.length < pageSize) {
      return rows;
    }
    offset += pageSize;
  }
  throw new Error('pagination did not finish');
}

describeE2E('Lesson history range and pagination (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;
  let ds: DataSource;
  let teacherA: { teacherId: string; token: string };
  let teacherB: { teacherId: string; token: string };
  let student: { studentId: string; token: string };
  let tutor: { tutorId: string; token: string };
  const markerDates = ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18'];

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
    ds = app.get(DataSource);
    const admin = await adminLogin(app);
    adminToken = admin.token;

    teacherA = await createTeacherUser(app, adminToken, {
      email: `hist-teacher-a-${randomUUID()}@test.local`,
      password: 'TestTeacher123!',
      name: 'History Teacher A',
    });
    teacherB = await createTeacherUser(app, adminToken, {
      email: `hist-teacher-b-${randomUUID()}@test.local`,
      password: 'TestTeacher123!',
      name: 'History Teacher B',
    });

    const studentUserId = randomUUID();
    const studentEmail = `hist-student-${randomUUID().slice(0, 8)}@test.local`;
    const studentPassword = 'TestStudent123!';
    const now = new Date();
    await ds.getRepository(UserEntity).save({
      id: studentUserId,
      email: studentEmail,
      passwordHash: bcrypt.hashSync(studentPassword, 10),
      role: 'student',
      status: 'active',
      emailVerified: true,
      verificationCode: null,
      verificationCodeExpiresAt: null,
      verificationCodeSentAt: null,
      verificationAttempts: 0,
      firstName: 'History',
      lastName: 'Student',
      phone: '',
      telegramId: '',
      telegramUsername: '',
      telegramConnectedAt: null,
      telegramLinkToken: null,
      telegramLinkExpires: null,
      createdDate: now,
      updatedDate: now,
    });
    const studentRes = await api(app)
      .post('/api/students')
      .set(authHeader(adminToken))
      .send({
        name: 'History Student',
        status: 'active',
        lessonBalance: 40,
        userId: studentUserId,
        assignedTeacherId: teacherA.teacherId,
      })
      .expect(201);
    const studentSession = await login(app, studentEmail, studentPassword);
    student = { studentId: studentRes.body.id, token: studentSession.token };

    const tutorUserId = randomUUID();
    const tutorEmail = `hist-tutor-${randomUUID().slice(0, 8)}@test.local`;
    const tutorPassword = 'TestTutor123!';
    await ds.getRepository(UserEntity).save({
      id: tutorUserId,
      email: tutorEmail,
      passwordHash: bcrypt.hashSync(tutorPassword, 10),
      role: 'tutor',
      status: 'active',
      emailVerified: true,
      verificationCode: null,
      verificationCodeExpiresAt: null,
      verificationCodeSentAt: null,
      verificationAttempts: 0,
      firstName: 'History',
      lastName: 'Tutor',
      phone: '',
      telegramId: '',
      telegramUsername: '',
      telegramConnectedAt: null,
      telegramLinkToken: null,
      telegramLinkExpires: null,
      createdDate: now,
      updatedDate: now,
    });
    const tutorRes = await api(app)
      .post('/api/tutors')
      .set(authHeader(adminToken))
      .send({
        displayName: 'History Tutor',
        email: tutorEmail,
        userId: tutorUserId,
        status: 'active',
      })
      .expect(201);
    const tutorSession = await login(app, tutorEmail, tutorPassword);
    tutor = { tutorId: tutorRes.body.id, token: tutorSession.token };

    const repo = ds.getRepository(LessonEntity);
    const rows: Partial<LessonEntity>[] = [];

    const pushLesson = (
      teacherId: string | null,
      studentId: string | null,
      date: string,
      startTime: string,
      tutorId: string | null = null,
    ) => {
      rows.push({
        teacherId,
        tutorId,
        primaryStudentId: studentId,
        date,
        startTime,
        duration: 45,
        status: 'completed',
        lessonType: 'individual',
        lessonFormat: 'online',
        isRecurring: false,
      });
    };

    for (const date of markerDates) {
      pushLesson(teacherA.teacherId, student.studentId, date, '09:00:00');
      pushLesson(teacherA.teacherId, student.studentId, date, '11:00:00');
      pushLesson(teacherB.teacherId, null, date, '13:00:00');
    }
    pushLesson(teacherA.teacherId, student.studentId, '2026-10-26', '08:00:00');
    pushLesson(teacherA.teacherId, student.studentId, '2026-12-06', '08:30:00');
    pushLesson(null, null, '2026-11-16', '15:00:00', tutor.tutorId);

    // Fill past 2000 rows so a newest-N cap would hide November markers
    // if the client still sliced by recency.
    for (let i = 0; i < 2100; i += 1) {
      const date = addDays('2024-01-01', Math.floor(i / 16));
      const slot = i % 16;
      const hour = String(6 + Math.floor(slot / 2)).padStart(2, '0');
      const minute = slot % 2 === 0 ? '00' : '30';
      pushLesson(
        teacherA.teacherId,
        student.studentId,
        date,
        `${hour}:${minute}:00`,
      );
    }

    const chunk = 200;
    for (let i = 0; i < rows.length; i += chunk) {
      await repo.save(rows.slice(i, i + chunk));
    }
  }, 180000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('keeps GET /lessons compatible and returns the full scoped history', async () => {
    const res = await api(app).get('/api/lessons').set(authHeader(adminToken)).expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThan(2000);
    const dates = new Set((res.body as LessonRow[]).map(lessonDate));
    for (const date of markerDates) {
      expect(dates.has(date)).toBe(true);
    }
  });

  it('returns November 15-18 lessons even when the school has more than 2000 lessons', async () => {
    const res = await api(app)
      .get('/api/lessons?from=2026-11-15&to=2026-11-18')
      .set(authHeader(adminToken))
      .expect(200);
    const rows = res.body as LessonRow[];
    const dates = new Set(rows.map(lessonDate));
    expect(dates.has('2026-11-15')).toBe(true);
    expect(dates.has('2026-11-16')).toBe(true);
    expect(dates.has('2026-11-17')).toBe(true);
    expect(dates.has('2026-11-18')).toBe(true);
    expect(rows.every((row) => {
      const date = lessonDate(row);
      return date >= '2026-11-15' && date <= '2026-11-18';
    })).toBe(true);
    expect(rows.filter((row) => lessonDate(row) === '2026-11-18').length).toBeGreaterThanOrEqual(3);
  });

  it('loads month padding days and does not drop week boundaries', async () => {
    const november = await api(app)
      .get('/api/lessons?from=2026-10-26&to=2026-12-06')
      .set(authHeader(adminToken))
      .expect(200);
    const novemberDates = new Set((november.body as LessonRow[]).map(lessonDate));
    expect(novemberDates.has('2026-10-26')).toBe(true);
    expect(novemberDates.has('2026-12-06')).toBe(true);
    expect(novemberDates.has('2026-11-15')).toBe(true);

    const week = await api(app)
      .get('/api/lessons?from=2026-11-16&to=2026-11-22')
      .set(authHeader(adminToken))
      .expect(200);
    const weekDates = new Set((week.body as LessonRow[]).map(lessonDate));
    expect(weekDates.has('2026-11-16')).toBe(true);
    expect(weekDates.has('2026-11-18')).toBe(true);
    expect(weekDates.has('2026-11-15')).toBe(false);
  });

  it('pages without duplicates or gaps at 500/1000/2000 volumes', async () => {
    const full = await api(app).get('/api/lessons').set(authHeader(adminToken)).expect(200);
    const fullIds = new Set((full.body as LessonRow[]).map((row) => row.id));

    for (const pageSize of [500, 1000]) {
      const paged = await collectPaged(app, adminToken, {}, pageSize);
      const pagedIds = paged.map((row) => row.id);
      expect(new Set(pagedIds).size).toBe(pagedIds.length);
      expect(pagedIds.length).toBe(fullIds.size);
      expect(pagedIds.every((id) => fullIds.has(id))).toBe(true);
    }

    const over2000 = await collectPaged(app, adminToken, {}, 500);
    expect(over2000.length).toBeGreaterThan(2000);
  });

  it('keeps teacher, tutor and student ACL on ranged history', async () => {
    const teacherRows = await collectPaged(app, teacherA.token, {
      from: '2026-11-15',
      to: '2026-11-18',
    });
    expect(teacherRows.length).toBeGreaterThan(0);
    expect(
      teacherRows.every((row) => (row.teacher_id ?? row.teacherId) === teacherA.teacherId),
    ).toBe(true);

    const otherTeacher = await api(app)
      .get('/api/lessons?from=2026-11-15&to=2026-11-18')
      .set(authHeader(teacherB.token))
      .expect(200);
    expect(
      (otherTeacher.body as LessonRow[]).every(
        (row) => (row.teacher_id ?? row.teacherId) === teacherB.teacherId,
      ),
    ).toBe(true);

    const tutorRows = await api(app)
      .get('/api/lessons?from=2026-11-15&to=2026-11-18')
      .set(authHeader(tutor.token))
      .expect(200);
    expect((tutorRows.body as LessonRow[]).length).toBeGreaterThan(0);
    expect(
      (tutorRows.body as LessonRow[]).every((row) => {
        const tutorId =
          (row as { tutor_id?: string; tutorId?: string }).tutor_id
          ?? (row as { tutorId?: string }).tutorId;
        return tutorId === tutor.tutorId;
      }),
    ).toBe(true);

    const studentRows = await api(app)
      .get(`/api/lessons?student_id=${student.studentId}&from=2026-11-15&to=2026-11-18`)
      .set(authHeader(adminToken))
      .expect(200);
    expect((studentRows.body as LessonRow[]).length).toBeGreaterThanOrEqual(8);

    const studentOwn = await api(app)
      .get('/api/lessons?from=2026-11-15&to=2026-11-18')
      .set(authHeader(student.token))
      .expect(200);
    expect((studentOwn.body as LessonRow[]).length).toBeGreaterThan(0);
  });

  it('rejects an inverted date range', async () => {
    await api(app)
      .get('/api/lessons?from=2026-11-18&to=2026-11-15')
      .set(authHeader(adminToken))
      .expect(400);
  });
});
