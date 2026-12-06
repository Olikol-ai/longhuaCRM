import { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import {
  adminLogin,
  api,
  authHeader,
  createTestApp,
  ensureDatabaseReady,
  login,
} from './e2e-helpers';
import { UserEntity } from '../src/modules/users/entities/user.entity';

const hasDatabase = Boolean(process.env.DATABASE_URL || process.env.DB_PASSWORD);
const describeE2E = hasDatabase ? describe : describe.skip;
const STUDENT_PASSWORD = 'StudentPass123!';

async function createStudentWithUser(
  app: INestApplication,
  adminToken: string,
  label: string,
): Promise<{ studentId: string; userId: string; token: string; email: string }> {
  const ds = app.get(DataSource);
  const userId = randomUUID();
  const email = `${label}-${randomUUID().slice(0, 8)}@test.local`;
  const now = new Date();

  await ds.getRepository(UserEntity).save({
    id: userId,
    email,
    passwordHash: bcrypt.hashSync(STUDENT_PASSWORD, 10),
    role: 'student',
    status: 'active',
    emailVerified: true,
    verificationCode: null,
    verificationCodeExpiresAt: null,
    verificationCodeSentAt: null,
    verificationAttempts: 0,
    firstName: 'Quota',
    lastName: label,
    phone: '',
    telegramId: '',
    telegramUsername: '',
    telegramConnectedAt: null,
    telegramLinkToken: null,
    telegramLinkExpires: null,
    passwordResetToken: null,
    passwordResetExpiresAt: null,
    telegramNotify24h: true,
    telegramNotify3h: true,
    createdDate: now,
    updatedDate: now,
  });

  const studentRes = await api(app)
    .post('/api/students')
    .set(authHeader(adminToken))
    .send({ name: `Quota ${label}`, userId, email, status: 'active' })
    .expect(201);

  const session = await login(app, email, STUDENT_PASSWORD);
  return {
    studentId: studentRes.body.id,
    userId,
    token: session.token,
    email,
  };
}

async function createMinimalPublishedExam(
  app: INestApplication,
  adminToken: string,
  suffix: string,
  maxAttempts: number,
  allowRetake = true,
): Promise<string> {
  const auth = authHeader(adminToken);
  const question = await api(app)
    .post('/api/assessment/questions')
    .set(auth)
    .send({
      type: 'single_choice',
      stem: `Quota SC ${suffix}`,
      points: 1,
      difficulty: 1,
      answers: [
        { text: 'Correct', is_correct: true },
        { text: 'Wrong', is_correct: false },
      ],
    })
    .expect(201);
  await api(app)
    .post(`/api/assessment/questions/${question.body.id}/publish`)
    .set(auth)
    .expect((res) => expect([200, 201]).toContain(res.status));

  const block = await api(app)
    .post('/api/assessment/blocks')
    .set(auth)
    .send({
      name: `Quota Block ${suffix}`,
      level_label: 'HSK1',
      question_ids: [question.body.id],
    })
    .expect(201);
  await api(app)
    .post(`/api/assessment/blocks/${block.body.id}/publish`)
    .set(auth)
    .expect((res) => expect([200, 201]).toContain(res.status));

  const exam = await api(app)
    .post('/api/assessment/exams')
    .set(auth)
    .send({
      block_ids: [block.body.id],
      name: `Quota Exam ${suffix}`,
      rule: {
        duration_minutes: 20,
        max_attempts: maxAttempts,
        allow_retake: allowRetake,
        retake_policy: 'last',
        allow_review: false,
        show_result_after_submit: true,
        show_correct_answers: 'never',
        auto_submit_on_timeout: true,
        allow_pause: false,
        randomize_questions: false,
        randomize_answers: false,
        passing_mode: 'percent',
        pass_score_percent: 50,
        allow_navigation: true,
      },
    })
    .expect(201);
  await api(app)
    .post(`/api/assessment/exams/${exam.body.id}/publish`)
    .set(auth)
    .expect((res) => expect([200, 201]).toContain(res.status));
  return exam.body.id as string;
}

async function submitStartedAttempt(
  app: INestApplication,
  token: string,
  attemptId: string,
) {
  const snaps = await api(app)
    .get(`/api/assessment/attempts/${attemptId}/snapshots`)
    .set(authHeader(token))
    .expect(200);
  const questions = snaps.body.questions ?? snaps.body.question_snapshots ?? [];
  const first = questions[0];
  const qSnapId = first?.id;
  const answers = first?.answers ?? first?.answer_snapshots ?? [];
  const correct =
    answers.find(
      (a: { is_correct?: boolean; isCorrect?: boolean }) =>
        a.is_correct === true || a.isCorrect === true,
    ) ?? answers[0];

  if (qSnapId && correct?.id) {
    await api(app)
      .patch(`/api/assessment/attempts/${attemptId}/answers`)
      .set(authHeader(token))
      .send({
        answers: [
          {
            question_snapshot_id: qSnapId,
            selected_answer_snapshot_ids: [correct.id],
          },
        ],
      })
      .expect((res) => expect([200, 201]).toContain(res.status));
  }

  await api(app)
    .post(`/api/assessment/attempts/${attemptId}/submit`)
    .set(authHeader(token))
    .send({ submit_reason: 'manual' })
    .expect((res) => expect([200, 201]).toContain(res.status));
}

function quotaForStudent(
  rows: Array<Record<string, unknown>>,
  studentId: string,
) {
  return rows.find(
    (row) =>
      row.student_id === studentId ||
      row.studentId === studentId,
  );
}

describeE2E('Assessment per-learner attempt quotas (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
    adminToken = (await adminLogin(app)).token;
  }, 180000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it('keeps group attempt quotas independent, grants per student, and blocks self-grant', async () => {
    const suffix = randomUUID().slice(0, 8);
    const auth = authHeader(adminToken);
    const examId = await createMinimalPublishedExam(app, adminToken, suffix, 2);

    const teacher = await api(app)
      .post('/api/teachers')
      .set(auth)
      .send({ name: `Quota Teacher ${suffix}`, status: 'active' })
      .expect(201);

    const group = await api(app)
      .post('/api/groups')
      .set(auth)
      .send({
        name: `Quota Group ${suffix}`,
        teacherId: teacher.body.id,
        status: 'active',
      })
      .expect(201);

    const a = await createStudentWithUser(app, adminToken, `qa-${suffix}`);
    const b = await createStudentWithUser(app, adminToken, `qb-${suffix}`);
    const c = await createStudentWithUser(app, adminToken, `qc-${suffix}`);

    for (const student of [a, b, c]) {
      await api(app)
        .post(`/api/groups/${group.body.id}/members`)
        .set(auth)
        .send({ studentId: student.studentId })
        .expect(201);
    }

    const assignRes = await api(app)
      .post('/api/assessment/assignments')
      .set(auth)
      .send({
        exam_id: examId,
        target_type: 'group',
        target_id: group.body.id,
      })
      .expect(201);
    const assignmentId = assignRes.body.id as string;

    // Student A uses 1 attempt — still has one remaining.
    const a1 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(a.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    await submitStartedAttempt(app, a.token, a1.body.id);

    // Student B uses both attempts.
    const b1 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(b.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    await submitStartedAttempt(app, b.token, b1.body.id);
    const b2 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(b.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    await submitStartedAttempt(app, b.token, b2.body.id);

    await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(b.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(409);

    const midQuotasRes = await api(app)
      .get(`/api/assessment/assignments/${assignmentId}/learner-quotas`)
      .set(auth)
      .expect(200);
    const midQuotas = Array.isArray(midQuotasRes.body)
      ? midQuotasRes.body
      : midQuotasRes.body.items ?? [];
    expect(midQuotas).toHaveLength(3);
    expect(quotaForStudent(midQuotas, a.studentId)).toMatchObject({
      attempts_used: 1,
      attempts_allowed: 2,
      can_start_another: true,
    });
    expect(quotaForStudent(midQuotas, b.studentId)).toMatchObject({
      attempts_used: 2,
      attempts_allowed: 2,
      can_start_another: false,
    });
    expect(quotaForStudent(midQuotas, c.studentId)).toMatchObject({
      attempts_used: 0,
      attempts_allowed: 2,
      can_start_another: true,
    });

    // While A still has a free slot, grant is a no-op (no duplicate extras).
    const earlyGrant = await api(app)
      .post(`/api/assessment/assignments/${assignmentId}/grant-extra-attempt`)
      .set(auth)
      .send({ student_id: a.studentId })
      .expect((res) => expect([200, 201]).toContain(res.status));
    expect(earlyGrant.body.granted).toBe(false);
    expect(earlyGrant.body.extra_attempts).toBe(0);

    // A finishes the second allocated attempt.
    const a2 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(a.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    await submitStartedAttempt(app, a.token, a2.body.id);

    // Student C still has full quota despite A/B activity.
    const c1 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(c.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    expect(c1.body.attempt_number ?? c1.body.attemptNumber).toBe(1);
    await submitStartedAttempt(app, c.token, c1.body.id);

    // Grant extra only to A after exhaustion; B/C unchanged.
    const grant1 = await api(app)
      .post(`/api/assessment/assignments/${assignmentId}/grant-extra-attempt`)
      .set(auth)
      .send({ student_id: a.studentId })
      .expect((res) => expect([200, 201]).toContain(res.status));
    expect(grant1.body.granted).toBe(true);
    expect(grant1.body.attempts_allowed).toBe(3);
    expect(grant1.body.user_id).toBe(a.userId);

    const grantDup = await api(app)
      .post(`/api/assessment/assignments/${assignmentId}/grant-extra-attempt`)
      .set(auth)
      .send({ student_id: a.studentId })
      .expect((res) => expect([200, 201]).toContain(res.status));
    expect(grantDup.body.granted).toBe(false);
    expect(grantDup.body.extra_attempts).toBe(1);

    const afterGrant = await api(app)
      .get(`/api/assessment/assignments/${assignmentId}/learner-quotas`)
      .set(auth)
      .expect(200);
    const afterRows = Array.isArray(afterGrant.body)
      ? afterGrant.body
      : afterGrant.body.items ?? [];
    expect(quotaForStudent(afterRows, a.studentId)).toMatchObject({
      attempts_used: 2,
      attempts_allowed: 3,
      extra_attempts: 1,
      can_start_another: true,
    });
    expect(quotaForStudent(afterRows, b.studentId)).toMatchObject({
      attempts_allowed: 2,
      extra_attempts: 0,
    });
    expect(quotaForStudent(afterRows, c.studentId)).toMatchObject({
      attempts_allowed: 2,
      extra_attempts: 0,
    });

    // Prior attempts and results remain after the grant.
    const attemptsRes = await api(app)
      .get('/api/assessment/attempts')
      .query({ assignment_id: assignmentId })
      .set(auth)
      .expect(200);
    const attemptItems = attemptsRes.body.items ?? attemptsRes.body;
    expect(
      attemptItems.filter(
        (row: { user_id?: string; userId?: string }) =>
          row.user_id === a.userId || row.userId === a.userId,
      ).length,
    ).toBe(2);

    const a3 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(a.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    expect(a3.body.attempt_number ?? a3.body.attemptNumber).toBe(3);

    // Student cannot call grant endpoint.
    await api(app)
      .post(`/api/assessment/assignments/${assignmentId}/grant-extra-attempt`)
      .set(authHeader(a.token))
      .send({ student_id: a.studentId })
      .expect(403);

    // Individual assignment regression: second attempt remains available.
    const solo = await createStudentWithUser(app, adminToken, `solo-${suffix}`);
    const soloAssign = await api(app)
      .post('/api/assessment/assignments')
      .set(auth)
      .send({
        exam_id: examId,
        target_type: 'student',
        target_id: solo.studentId,
      })
      .expect(201);
    const soloAsg = soloAssign.body.id as string;
    const s1 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(solo.token))
      .send({ exam_id: examId, assignment_id: soloAsg })
      .expect(201);
    await submitStartedAttempt(app, solo.token, s1.body.id);
    const s2 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(solo.token))
      .send({ exam_id: examId, assignment_id: soloAsg })
      .expect(201);
    expect(s2.body.status).toBe('started');
    await submitStartedAttempt(app, solo.token, s2.body.id);

    const soloGrant = await api(app)
      .post(`/api/assessment/assignments/${soloAsg}/grant-extra-attempt`)
      .set(auth)
      .send({})
      .expect((res) => expect([200, 201]).toContain(res.status));
    expect(soloGrant.body.granted).toBe(true);

    // Concurrent starts at the edge of the quota: only one should win.
    const raceStudent = await createStudentWithUser(
      app,
      adminToken,
      `race-${suffix}`,
    );
    const raceAssign = await api(app)
      .post('/api/assessment/assignments')
      .set(auth)
      .send({
        exam_id: examId,
        target_type: 'student',
        target_id: raceStudent.studentId,
      })
      .expect(201);
    // Exhaust one slot first so only one remaining.
    const r1 = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(raceStudent.token))
      .send({ exam_id: examId, assignment_id: raceAssign.body.id })
      .expect(201);
    await submitStartedAttempt(app, raceStudent.token, r1.body.id);

    const [first, second] = await Promise.all([
      api(app)
        .post('/api/assessment/attempts')
        .set(authHeader(raceStudent.token))
        .send({ exam_id: examId, assignment_id: raceAssign.body.id }),
      api(app)
        .post('/api/assessment/attempts')
        .set(authHeader(raceStudent.token))
        .send({ exam_id: examId, assignment_id: raceAssign.body.id }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);
  }, 240000);

  it('keeps second attempt available after a reviewed first try and blocks duplicate assign', async () => {
    const suffix = randomUUID().slice(0, 8);
    const auth = authHeader(adminToken);
    // Mirror production контрольные: max_attempts=2 with allow_retake left false.
    const examId = await createMinimalPublishedExam(
      app,
      adminToken,
      `rev-${suffix}`,
      2,
      false,
    );

    const student = await createStudentWithUser(app, adminToken, `rev-s-${suffix}`);
    const assign = await api(app)
      .post('/api/assessment/assignments')
      .set(auth)
      .send({
        exam_id: examId,
        target_type: 'student',
        target_id: student.studentId,
      })
      .expect(201);
    const assignmentId = assign.body.id as string;

    const first = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(student.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    const firstId = first.body.id as string;
    await submitStartedAttempt(app, student.token, firstId);

    const result = await api(app)
      .get(`/api/assessment/attempts/${firstId}/result`)
      .set(authHeader(student.token))
      .expect(200);
    expect(['passed', 'failed', 'pending_review']).toContain(result.body.status);

    const listed = await api(app)
      .get('/api/assessment/assignments')
      .set(authHeader(student.token))
      .expect(200);
    const items = listed.body.items ?? listed.body;
    const row = items.find((item: { id: string }) => item.id === assignmentId);
    expect(row).toMatchObject({
      learner_attempts_used: 1,
      learner_attempts_allowed: 2,
      learner_can_start_another: true,
    });

    const dup = await api(app)
      .post('/api/assessment/assignments')
      .set(auth)
      .send({
        exam_id: examId,
        target_type: 'student',
        target_id: student.studentId,
      })
      .expect(409);
    expect(String(dup.body.message || '')).toMatch(/Пройти ещё раз|Осталось попыток/i);

    const second = await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(student.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(201);
    expect(second.body.id).not.toBe(firstId);
    expect(second.body.attempt_number ?? second.body.attemptNumber).toBe(2);

    const firstAgain = await api(app)
      .get(`/api/assessment/attempts/${firstId}`)
      .set(authHeader(student.token))
      .expect(200);
    expect(firstAgain.body.status).toBe('submitted');
    expect(firstAgain.body.attempt_number ?? firstAgain.body.attemptNumber).toBe(1);

    await api(app)
      .post('/api/assessment/attempts')
      .set(authHeader(student.token))
      .send({ exam_id: examId, assignment_id: assignmentId })
      .expect(409);
  }, 240000);
});
