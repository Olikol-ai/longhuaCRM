import { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import {
  api,
  authHeader,
  createTestApp,
  ensureDatabaseReady,
  login,
} from './e2e-helpers';
import { TeacherEntity } from '../src/modules/teachers/entities/teacher.entity';
import { UserEntity } from '../src/modules/users/entities/user.entity';

const hasDatabase = Boolean(process.env.DATABASE_URL || process.env.DB_PASSWORD);
const describeE2E = hasDatabase ? describe : describe.skip;
const PASSWORD = 'TestPass123!';

async function seedTeacher(ds: DataSource, email: string, name: string) {
  const id = randomUUID();
  const now = new Date();
  await ds.getRepository(UserEntity).save({
    id,
    email,
    passwordHash: bcrypt.hashSync(PASSWORD, 10),
    role: 'teacher',
    status: 'active',
    emailVerified: true,
    verificationCode: null,
    verificationCodeExpiresAt: null,
    verificationCodeSentAt: null,
    verificationAttempts: 0,
    firstName: name,
    lastName: 'Teacher',
    phone: '',
    telegramId: '',
    telegramUsername: '',
    telegramConnectedAt: null,
    telegramLinkToken: null,
    telegramLinkExpires: null,
    createdDate: now,
    updatedDate: now,
  });
  await ds.getRepository(TeacherEntity).save({
    id: randomUUID(),
    userId: id,
    name: `${name} Teacher`,
    firstName: name,
    lastName: 'Teacher',
    email,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

async function createPublishedQuestion(
  app: INestApplication,
  token: string,
  stem: string,
) {
  const created = await api(app)
    .post('/api/assessment/questions')
    .set(authHeader(token))
    .send({
      type: 'single_choice',
      stem,
      points: 1,
      difficulty: 1,
      answers: [
        { text: 'A', is_correct: true },
        { text: 'B', is_correct: false },
      ],
    })
    .expect(201);
  await api(app)
    .post(`/api/assessment/questions/${created.body.id}/publish`)
    .set(authHeader(token))
    .expect((res) => expect([200, 201]).toContain(res.status));
  return created.body.id as string;
}

const baseRule = {
  duration_minutes: 45,
  max_attempts: 1,
  allow_retake: false,
  retake_policy: 'last',
  allow_review: false,
  show_result_after_submit: true,
  show_correct_answers: 'never',
  auto_submit_on_timeout: true,
  allow_pause: false,
  randomize_questions: true,
  randomize_answers: false,
  passing_mode: 'percent',
  pass_score_percent: 60,
  allow_navigation: true,
};

describeE2E('Assessment exam draft edit + publish lock (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
  }, 180000);

  afterAll(async () => {
    if (app) await app.close();
  });

  it('allows draft part edits and blocks mutations after publish; isolates other teacher', async () => {
    const ds = app.get(DataSource);
    const suffix = randomUUID().slice(0, 8);

    await seedTeacher(ds, `exam-draft-a-${suffix}@test.local`, 'Owner');
    await seedTeacher(ds, `exam-draft-b-${suffix}@test.local`, 'Other');
    const ownerToken = (await login(app, `exam-draft-a-${suffix}@test.local`, PASSWORD)).token;
    const otherToken = (await login(app, `exam-draft-b-${suffix}@test.local`, PASSWORD)).token;
    const auth = authHeader(ownerToken);

    const q1 = await createPublishedQuestion(app, ownerToken, `Draft Q1 ${suffix}`);
    const q2 = await createPublishedQuestion(app, ownerToken, `Draft Q2 ${suffix}`);
    const q3 = await createPublishedQuestion(app, ownerToken, `Draft Q3 ${suffix}`);

    const createRes = await api(app)
      .post('/api/assessment/exams')
      .set(auth)
      .send({
        name: `Draft Exam ${suffix}`,
        description: 'Initial draft',
        parts: [
          {
            part_kind: 'test',
            title: 'Block A',
            select_count: 1,
            pool: [{ question_id: q1 }, { question_id: q2 }],
          },
        ],
        rule: baseRule,
      })
      .expect(201);

    const examId = createRes.body.id as string;
    expect(createRes.body.status).toBe('draft');

    // Reload structure
    let detail = await api(app).get(`/api/assessment/exams/${examId}`).set(auth).expect(200);
    expect(detail.body.status).toBe('draft');
    expect((detail.body.parts || []).length).toBe(1);

    // Edit: rename, add second block, reorder via full parts replace
    const patched = await api(app)
      .patch(`/api/assessment/exams/${examId}`)
      .set(auth)
      .send({
        name: `Draft Exam Edited ${suffix}`,
        description: 'Updated description',
        rule: { ...baseRule, duration_minutes: 50, pass_score_percent: 70 },
        parts: [
          {
            part_kind: 'test',
            title: 'Block B',
            select_count: 1,
            pool: [{ question_id: q3 }],
          },
          {
            part_kind: 'test',
            title: 'Block A updated',
            select_count: 2,
            pool: [{ question_id: q1 }, { question_id: q2 }],
          },
        ],
      })
      .expect(200);

    expect(patched.body.name).toBe(`Draft Exam Edited ${suffix}`);
    expect(patched.body.status).toBe('draft');

    detail = await api(app).get(`/api/assessment/exams/${examId}`).set(auth).expect(200);
    const parts = [...(detail.body.parts || [])].sort(
      (a: { sort_order: number }, b: { sort_order: number }) =>
        a.sort_order - b.sort_order,
    );
    expect(parts.length).toBe(2);
    expect(parts[0].title).toBe('Block B');
    expect(parts[1].title).toBe('Block A updated');
    expect(parts[1].select_count).toBe(2);
    expect(detail.body.rule?.duration_minutes).toBe(50);

    // Other teacher cannot edit foreign draft
    await api(app)
      .patch(`/api/assessment/exams/${examId}`)
      .set(authHeader(otherToken))
      .send({ name: 'Hijack' })
      .expect(403);

    // Publish
    await api(app)
      .post(`/api/assessment/exams/${examId}/publish`)
      .set(auth)
      .expect((res) => expect([200, 201]).toContain(res.status));

    detail = await api(app).get(`/api/assessment/exams/${examId}`).set(auth).expect(200);
    expect(detail.body.status).toBe('published');
    const publishedParts = detail.body.parts || [];
    expect(publishedParts.length).toBe(2);

    // Published: metadata patch rejected
    await api(app)
      .patch(`/api/assessment/exams/${examId}`)
      .set(auth)
      .send({ name: 'Should fail' })
      .expect(409);

    // Published: parts replace rejected
    await api(app)
      .patch(`/api/assessment/exams/${examId}`)
      .set(auth)
      .send({
        parts: [
          {
            part_kind: 'test',
            title: 'Illegal',
            select_count: 1,
            pool: [{ question_id: q1 }],
          },
        ],
      })
      .expect(409);

    // Structure unchanged after rejected mutations
    detail = await api(app).get(`/api/assessment/exams/${examId}`).set(auth).expect(200);
    expect(detail.body.name).toBe(`Draft Exam Edited ${suffix}`);
    expect((detail.body.parts || []).length).toBe(2);
  });
});
