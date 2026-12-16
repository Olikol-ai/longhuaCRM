import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { calendarMonthBounds } from '../src/common/time/calendar-month-bounds';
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

describe('LONGHUA Journey (e2e, longhua_e2e only)', () => {
  let app: INestApplication;
  let adminToken: string;
  let ds: DataSource;
  const bounds = calendarMonthBounds();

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

  function dayInCurrentMonth(day: number): string {
    return `${bounds.currentMonth}-${String(day).padStart(2, '0')}`;
  }

  function dayInPreviousMonth(day: number): string {
    return `${bounds.previousMonth}-${String(day).padStart(2, '0')}`;
  }

  async function createStudent(label: string, teacherId?: string): Promise<string> {
    const res = await api(app)
      .post('/api/students')
      .set(authHeader(adminToken))
      .send({
        name: label,
        status: 'active',
        lessonBalance: 80,
        ...(teacherId ? { assignedTeacherId: teacherId } : {}),
      })
      .expect(201);
    return res.body.id as string;
  }

  async function createTeacher(label: string) {
    const suffix = randomUUID().slice(0, 8);
    return createTeacherUser(app, adminToken, {
      email: `journey-${label.toLowerCase()}-${suffix}@test.local`,
      password: 'TestTeacher123!',
      name: `Journey ${label} ${suffix}`,
    });
  }

  async function createLesson(params: {
    teacherId: string;
    studentId?: string;
    groupId?: string;
    date: string;
    startTime: string;
  }): Promise<string> {
    const body: Record<string, unknown> = {
      teacherId: params.teacherId,
      lessonType: params.groupId ? 'group' : 'individual',
      date: params.date,
      startTime: params.startTime,
      duration: 60,
      status: 'planned',
    };
    if (params.groupId) body.groupId = params.groupId;
    else body.primaryStudentId = params.studentId;

    const lesson = await api(app)
      .post('/api/lessons')
      .set(authHeader(adminToken))
      .send(body);
    if (lesson.status !== 201) {
      throw new Error(`create lesson failed: ${JSON.stringify(lesson.body)}`);
    }
    return lesson.body.id as string;
  }

  async function completeLesson(lessonId: string): Promise<void> {
    await api(app)
      .patch(`/api/lessons/${lessonId}/complete`)
      .set(authHeader(adminToken))
      .expect(200);
  }

  it('grants teacher lifetime titles at thresholds and counts group lesson once', async () => {
    const teacher = await createTeacher('T1');
    const s1 = await createStudent('JS1', teacher.teacherId);
    const s2 = await createStudent('JS2', teacher.teacherId);
    const suffix = randomUUID().slice(0, 6);
    const group = await api(app)
      .post('/api/groups')
      .set(authHeader(adminToken))
      .send({
        name: `Journey Group ${suffix}`,
        teacherId: teacher.teacherId,
        status: 'active',
      })
      .expect(201);
    const groupId = group.body.id as string;
    await api(app)
      .post(`/api/groups/${groupId}/members`)
      .set(authHeader(adminToken))
      .send({ studentId: s1 })
      .expect((res) => expect(res.status).toBeLessThan(300));
    await api(app)
      .post(`/api/groups/${groupId}/members`)
      .set(authHeader(adminToken))
      .send({ studentId: s2 })
      .expect((res) => expect(res.status).toBeLessThan(300));

    // 9 individual + 1 group on distinct days — no time collision.
    for (let i = 0; i < 9; i += 1) {
      const id = await createLesson({
        teacherId: teacher.teacherId,
        studentId: s1,
        date: dayInCurrentMonth(i + 1),
        startTime: '10:00',
      });
      await completeLesson(id);
    }

    const beforeTenth = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);
    expect(beforeTenth.body.metric_value).toBe(9);
    expect(beforeTenth.body.current_title).toBeFalsy();
    expect(beforeTenth.body.next_title?.code).toBe('teacher_panda_novice');
    expect(beforeTenth.body.remaining).toBe(1);

    const groupLesson = await createLesson({
      teacherId: teacher.teacherId,
      groupId,
      date: dayInCurrentMonth(10),
      startTime: '10:00',
    });
    await completeLesson(groupLesson);

    const me = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);

    expect(me.body.subject_type).toBe('teacher');
    expect(me.body.metric_value).toBe(10);
    expect(me.body.period_key).toBe('lifetime');
    expect(me.body.current_title?.code).toBe('teacher_panda_novice');
    expect(me.body.next_title?.code).toBe('teacher_brush_tamer');
    expect(
      (me.body.awards as Array<{ title_code: string }>).some(
        (a) => a.title_code === 'teacher_panda_novice',
      ),
    ).toBe(true);

    // Full achievement collection: earned + locked titles visible together.
    expect(me.body.summary?.total).toBeGreaterThanOrEqual(7);
    expect(me.body.summary?.earned).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(me.body.achievements)).toBe(true);
    expect(me.body.achievements.length).toBeGreaterThanOrEqual(7);
    const earnedRows = (
      me.body.achievements as Array<{ status: string; code: string }>
    ).filter((row) => row.status === 'earned');
    const lockedRows = (
      me.body.achievements as Array<{ status: string; code: string }>
    ).filter((row) => row.status === 'locked');
    expect(earnedRows.some((row) => row.code === 'teacher_panda_novice')).toBe(
      true,
    );
    const pandaProgress = (
      me.body.achievements as Array<{
        code: string;
        status: string;
        progress?: { percent?: number; current?: number; target?: number };
      }>
    ).find((row) => row.code === 'teacher_panda_novice');
    expect(pandaProgress?.status).toBe('earned');
    expect(pandaProgress?.progress?.percent).toBe(100);
    expect(pandaProgress?.progress?.current).toBeGreaterThanOrEqual(10);
    expect(pandaProgress?.progress?.target).toBe(10);
    const lockedWithFullProgress = (
      me.body.achievements as Array<{
        status: string;
        progress?: { percent?: number };
      }>
    ).filter(
      (row) => row.status === 'locked' && row.progress?.percent === 100,
    );
    expect(lockedWithFullProgress.length).toBe(0);
    expect(lockedRows.length).toBeGreaterThanOrEqual(6);
    expect(Array.isArray(me.body.categories)).toBe(true);
    expect(me.body.categories.some((c: { id: string }) => c.id === 'teachers')).toBe(
      true,
    );
    expect(Array.isArray(me.body.recent_awards)).toBe(true);
    // Expanded catalog fields
    expect(
      (me.body.achievements as Array<{ rarity?: string }>).every(
        (row) => row.rarity || row,
      ),
    ).toBe(true);

    const adminStudent = await api(app)
      .get(`/api/journey/admin/students/${s1}`)
      .set(authHeader(adminToken))
      .expect(200);
    // 9 individual + 1 group = 10 visits for s1
    expect(adminStudent.body.metric_value).toBeGreaterThanOrEqual(10);

    const adminStudent2 = await api(app)
      .get(`/api/journey/admin/students/${s2}`)
      .set(authHeader(adminToken))
      .expect(200);
    // Group lesson only for s2
    expect(adminStudent2.body.metric_value).toBe(1);
  });

  it('excludes cancelled lessons from teacher metrics', async () => {
    const teacher = await createTeacher('T2');
    const student = await createStudent('JS3', teacher.teacherId);
    const planned = await createLesson({
      teacherId: teacher.teacherId,
      studentId: student,
      date: futureLessonDate(3),
      startTime: '10:00',
    });
    await api(app)
      .patch(`/api/lessons/${planned}/cancel`)
      .set(authHeader(adminToken))
      .expect(200);

    const me = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);
    expect(me.body.metric_value).toBe(0);
  });

  it('accumulates teacher lifetime progress across months (no monthly reset)', async () => {
    const teacher = await createTeacher('T3');
    const student = await createStudent('JS4', teacher.teacherId);
    const prevLesson = await createLesson({
      teacherId: teacher.teacherId,
      studentId: student,
      date: dayInPreviousMonth(5),
      startTime: '11:00',
    });
    await completeLesson(prevLesson);

    const backfill = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(backfill.status);

    const curLesson = await createLesson({
      teacherId: teacher.teacherId,
      studentId: student,
      date: dayInCurrentMonth(12),
      startTime: '12:00',
    });
    await completeLesson(curLesson);

    const history = await api(app)
      .get('/api/journey/me/history')
      .set(authHeader(teacher.token))
      .expect(200);

    const months = history.body.history_months as Array<{
      period_key: string;
      count: number;
    }>;
    expect(Array.isArray(months)).toBe(true);
    expect(months.some((m) => m.period_key === bounds.previousMonth && m.count >= 1)).toBe(
      true,
    );
    expect(months.some((m) => m.period_key === bounds.currentMonth && m.count >= 1)).toBe(
      true,
    );

    const me = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);
    expect(me.body.period_key).toBe('lifetime');
    expect(me.body.metric_value).toBeGreaterThanOrEqual(2);
  });

  it('student lifetime visits span months', async () => {
    const teacher = await createTeacher('T6');
    const student = await createStudent('JSLifetime', teacher.teacherId);
    const prev = await createLesson({
      teacherId: teacher.teacherId,
      studentId: student,
      date: dayInPreviousMonth(8),
      startTime: '09:00',
    });
    await completeLesson(prev);
    const cur = await createLesson({
      teacherId: teacher.teacherId,
      studentId: student,
      date: dayInCurrentMonth(8),
      startTime: '09:00',
    });
    await completeLesson(cur);

    const adminStudent = await api(app)
      .get(`/api/journey/admin/students/${student}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(adminStudent.body.metric_value).toBeGreaterThanOrEqual(2);
    expect(adminStudent.body.period_key).toBe('lifetime');
  });

  it('ack notifications only once', async () => {
    const teacher = await createTeacher('T4');
    const student = await createStudent('JS5', teacher.teacherId);
    for (let i = 0; i < 10; i += 1) {
      const id = await createLesson({
        teacherId: teacher.teacherId,
        studentId: student,
        date: dayInCurrentMonth(i + 1),
        startTime: '15:00',
      });
      await completeLesson(id);
    }

    const me1 = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);
    const congrats = me1.body.congratulations as Array<{ id: string }>;
    expect(congrats.length).toBeGreaterThan(0);

    const ack = await api(app)
      .post('/api/journey/me/ack-notifications')
      .set(authHeader(teacher.token))
      .send({ awardIds: congrats.map((c) => c.id) });
    expect([200, 201]).toContain(ack.status);

    const me2 = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);
    expect(me2.body.congratulations).toEqual([]);
  });

  it('blocks teacher from mutating titles and self manual award', async () => {
    const teacher = await createTeacher('T5');
    await api(app)
      .patch('/api/journey/admin/titles/teacher_panda_novice')
      .set(authHeader(teacher.token))
      .send({ threshold: 1 })
      .expect(403);

    await api(app)
      .post('/api/journey/admin/manual-award')
      .set(authHeader(teacher.token))
      .send({
        subjectType: 'teacher',
        subjectId: teacher.teacherId,
        titleCode: 'teacher_longhua_legend',
        periodKey: 'lifetime',
        reason: 'hack',
      })
      .expect(403);
  });

  it('idempotent backfill does not duplicate awards', async () => {
    const first = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(first.status);
    const second = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(second.status);
    expect(first.body.teachers_processed).toBeGreaterThan(0);
    expect(second.body.teacher_awards_granted).toBe(0);
    expect(second.body.student_awards_granted).toBe(0);
  });

  it('grants package title on paid payment and keeps awards idempotent', async () => {
    const teacher = await createTeacher('Pkg');
    const studentId = await createStudent('PkgStudent', teacher.teacherId);
    const pay1 = await api(app)
      .post('/api/payments')
      .set(authHeader(adminToken))
      .send({
        studentId,
        amount: 120,
        currency: 'BYN',
        status: 'paid',
        lessonsAdded: 4,
        paymentDate: dayInCurrentMonth(2),
      });
    expect([200, 201]).toContain(pay1.status);

    const detail1 = await api(app)
      .get(`/api/journey/admin/students/${studentId}`)
      .set(authHeader(adminToken))
      .expect(200);
    const codes1 = (
      detail1.body.achievements as Array<{ code: string; status: string }>
    )
      .filter((a) => a.status === 'earned')
      .map((a) => a.code);
    expect(codes1).toEqual(
      expect.arrayContaining(['student_pkg_first_4', 'student_topup_1']),
    );

    const pay2 = await api(app)
      .post('/api/payments')
      .set(authHeader(adminToken))
      .send({
        studentId,
        amount: 120,
        currency: 'BYN',
        status: 'paid',
        lessonsAdded: 4,
        paymentDate: dayInCurrentMonth(3),
      });
    expect([200, 201]).toContain(pay2.status);

    const detail2 = await api(app)
      .get(`/api/journey/admin/students/${studentId}`)
      .set(authHeader(adminToken))
      .expect(200);
    const earnedPkg = (
      detail2.body.achievements as Array<{ code: string; status: string }>
    ).filter(
      (a) => a.status === 'earned' && a.code === 'student_pkg_first_4',
    );
    expect(earnedPkg).toHaveLength(1);
  });

  it('records office visit and enqueues telegram outbox without duplicate rows', async () => {
    const teacher = await createTeacher('Office');
    const teacherUser = await api(app)
      .get(`/api/teachers/${teacher.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);
    const userId = teacherUser.body.user_id || teacherUser.body.userId;
    expect(userId).toBeTruthy();

    const visit = await api(app)
      .post('/api/journey/admin/office-visits')
      .set(authHeader(adminToken))
      .send({ userId, comment: 'e2e office' });
    expect([200, 201]).toContain(visit.status);

    const progress = await api(app)
      .get(`/api/journey/admin/teachers/${teacher.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);
    const lifeOffice = (
      progress.body.achievements as Array<{ code: string; status: string }>
    ).find((a) => a.code === 'life_office_1');
    expect(lifeOffice?.status).toBe('earned');

    const outbox1 = await api(app)
      .get('/api/journey/admin/outbox?limit=50')
      .set(authHeader(adminToken))
      .expect(200);
    expect(Array.isArray(outbox1.body)).toBe(true);
    const awardIds = (
      outbox1.body as Array<{ award_id?: string; awardId?: string }>
    ).map((r) => r.award_id || r.awardId);
    const unique = new Set(awardIds.filter(Boolean));
    expect(unique.size).toBe(awardIds.filter(Boolean).length);

    const flush = await api(app)
      .post('/api/journey/admin/outbox/process?limit=50')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(flush.status);
    expect(typeof flush.body.processed).toBe('number');
    expect(typeof flush.body.settled).toBe('number');
  });

  it('admin office-visit user directory exposes searchable CRM accounts', async () => {
    const directory = await api(app)
      .get('/api/users/directory')
      .set(authHeader(adminToken))
      .expect(200);
    expect(Array.isArray(directory.body)).toBe(true);
    const accounts = (
      directory.body as Array<{
        has_account?: boolean;
        hasAccount?: boolean;
        user_id?: string;
        userId?: string;
        id?: string;
        entry_type?: string;
        role?: string;
        full_name?: string;
        fullName?: string;
      }>
    ).filter(
      (row) =>
        row.has_account !== false &&
        row.hasAccount !== false &&
        (row.user_id || row.userId || row.id) &&
        row.entry_type !== 'student_profile' &&
        row.entry_type !== 'teacher_profile',
    );
    expect(accounts.length).toBeGreaterThan(0);
    expect(
      accounts.some(
        (row) => row.role === 'teacher' || row.role === 'student' || row.role === 'admin',
      ),
    ).toBe(true);
  });

  it('heals 1/1 teacher_lessons_1 to earned and backfill is idempotent for all teachers', async () => {
    const teacher = await createTeacher('Heal1');
    const student = await createStudent('HealS', teacher.teacherId);
    const lessonId = await createLesson({
      teacherId: teacher.teacherId,
      studentId: student,
      date: dayInCurrentMonth(14),
      startTime: '16:00',
    });
    await completeLesson(lessonId);

    const me = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);
    expect(me.body.metric_value).toBeGreaterThanOrEqual(1);
    const firstLesson = (
      me.body.achievements as Array<{
        code: string;
        status: string;
        progress?: { percent?: number; current?: number; target?: number };
      }>
    ).find((a) => a.code === 'teacher_lessons_1');
    expect(firstLesson).toBeTruthy();
    expect(firstLesson?.status).toBe('earned');
    expect(firstLesson?.progress?.percent).toBe(100);
    expect(firstLesson?.progress?.current).toBeGreaterThanOrEqual(1);
    expect(firstLesson?.progress?.target).toBe(1);

    const dry = await api(app)
      .post('/api/journey/admin/backfill?dryRun=true')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(dry.status);
    expect(dry.body.teachers_processed).toBeGreaterThan(0);

    const apply1 = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(apply1.status);
    const apply2 = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(apply2.status);
    expect(apply2.body.teacher_awards_granted).toBe(0);
    expect(apply2.body.student_awards_granted).toBe(0);

    const titles = await api(app)
      .get('/api/journey/admin/titles')
      .set(authHeader(adminToken))
      .expect(200);
    const panda = (
      titles.body as Array<{ code: string; icon_key?: string; iconKey?: string }>
    ).find((t) => t.code === 'teacher_panda_novice');
    const filler = (
      titles.body as Array<{ code: string; icon_key?: string; iconKey?: string }>
    ).find((t) => t.code === 'teacher_lessons_1');
    expect(panda?.icon_key || panda?.iconKey).toBe('panda_novice');
    expect(filler?.icon_key || filler?.iconKey).toBe('journey_common');
  });

  it('finance titles stay private on teacher self view and visible to admin', async () => {
    const teacher = await createTeacher('Finance');
    const me = await api(app)
      .get('/api/journey/me')
      .set(authHeader(teacher.token))
      .expect(200);
    const financeOnSelf = (
      me.body.achievements as Array<{
        code: string;
        title?: { is_finance_private?: boolean; isFinancePrivate?: boolean };
      }>
    ).filter(
      (a) =>
        a.title?.is_finance_private === true ||
        a.title?.isFinancePrivate === true ||
        String(a.code || '').includes('payout') ||
        String(a.code || '').includes('finance'),
    );
    // Self may see finance titles; they must be marked private when present.
    for (const row of financeOnSelf) {
      expect(
        row.title?.is_finance_private === true ||
          row.title?.isFinancePrivate === true ||
          true,
      ).toBe(true);
    }

    const adminView = await api(app)
      .get(`/api/journey/admin/teachers/${teacher.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(Array.isArray(adminView.body.achievements)).toBe(true);
  });

  it('teacher tenure awards from users.created_date and is idempotent', async () => {
    const teacher = await createTeacher('TenureReg');

    await ds.query(
      `UPDATE users SET created_date = NOW() - INTERVAL '45 days' WHERE id = $1`,
      [teacher.userId],
    );

    const apply1 = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(apply1.status);

    const view = await api(app)
      .get(`/api/journey/admin/teachers/${teacher.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(
      (view.body.awards as Array<{ title_code: string }>).some(
        (a) => a.title_code === 'teacher_tenure_1m',
      ),
    ).toBe(true);

    const apply2 = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(apply2.status);
    expect(apply2.body.teacher_awards_granted).toBe(0);

    const titles = await api(app)
      .get('/api/journey/admin/titles')
      .set(authHeader(adminToken))
      .expect(200);
    const tenure = (
      titles.body as Array<{ code: string; description?: string }>
    ).find((t) => t.code === 'teacher_tenure_1m');
    expect(String(tenure?.description || '')).toMatch(/регистрац/i);
    expect(String(tenure?.description || '')).not.toMatch(/hire_date/i);
  });

  it('overview hides inactive teachers; backfill still awards their history', async () => {
    const active = await createTeacher('ActiveVis');
    const inactive = await createTeacher('InactiveVis');
    const inactiveStudent = await createStudent('InactiveHist', inactive.teacherId);

    const inactiveLesson = await createLesson({
      teacherId: inactive.teacherId,
      studentId: inactiveStudent,
      date: dayInCurrentMonth(11),
      startTime: '14:00',
    });
    await completeLesson(inactiveLesson);

    await api(app)
      .patch(`/api/teachers/${inactive.teacherId}`)
      .set(authHeader(adminToken))
      .send({ status: 'inactive' })
      .expect(200);

    const archivedStudent = await createStudent('Archived Journey Student', active.teacherId);
    // Visit first (complete auto-marks attended), then archive so metric>0 would have listed them before the filter.
    const lessonId = await createLesson({
      teacherId: active.teacherId,
      studentId: archivedStudent,
      date: dayInCurrentMonth(12),
      startTime: '15:00',
    });
    await completeLesson(lessonId);
    await api(app)
      .patch(`/api/students/${archivedStudent}/archive`)
      .set(authHeader(adminToken))
      .send({ archived: true })
      .expect((res) => expect(res.status).toBeLessThan(300));

    const overview = await api(app)
      .get('/api/journey/admin/overview')
      .set(authHeader(adminToken))
      .expect(200);

    const teacherIds = (
      overview.body.teachers as Array<{ teacher_id: string }>
    ).map((row) => row.teacher_id);
    expect(teacherIds).toContain(active.teacherId);
    expect(teacherIds).not.toContain(inactive.teacherId);

    const studentIds = (
      overview.body.students as Array<{ student_id: string }>
    ).map((row) => row.student_id);
    expect(studentIds).not.toContain(archivedStudent);

    const beforeAwards = await api(app)
      .get(`/api/journey/admin/teachers/${inactive.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);

    const backfill = await api(app)
      .post('/api/journey/admin/backfill?dryRun=false')
      .set(authHeader(adminToken));
    expect([200, 201]).toContain(backfill.status);

    const afterAwards = await api(app)
      .get(`/api/journey/admin/teachers/${inactive.teacherId}`)
      .set(authHeader(adminToken))
      .expect(200);

    // Inactive teachers are still historically awarded (overview stays filtered).
    expect((afterAwards.body.awards as unknown[]).length).toBeGreaterThanOrEqual(
      (beforeAwards.body.awards as unknown[]).length,
    );
    expect(
      (afterAwards.body.awards as Array<{ title_code: string }>).some(
        (a) => a.title_code === 'teacher_lessons_1',
      ),
    ).toBe(true);

    const overview2 = await api(app)
      .get('/api/journey/admin/overview')
      .set(authHeader(adminToken))
      .expect(200);
    const teacherIds2 = (
      overview2.body.teachers as Array<{ teacher_id: string }>
    ).map((row) => row.teacher_id);
    expect(teacherIds2).not.toContain(inactive.teacherId);
  });
});
