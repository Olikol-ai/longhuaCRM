import { INestApplication } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import { assertSafeTestDatabase } from './database-guard';
import {
  adminLogin,
  api,
  authHeader,
  closeTestApp,
  createTestApp,
  ensureDatabaseReady,
} from './e2e-helpers';

describe('Assessment exam TXT import (e2e, longhua_e2e only)', () => {
  let app: INestApplication;
  let adminToken: string;
  const fixture = readFileSync(
    join(__dirname, 'fixtures/exam-import-hsk2-sample.txt'),
    'utf8',
  );

  beforeAll(async () => {
    assertSafeTestDatabase();
    await ensureDatabaseReady();
    assertSafeTestDatabase();
    app = await createTestApp();
    const admin = await adminLogin(app);
    adminToken = admin.token;
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('parses control fixture with expected counts', async () => {
    const res = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({ text: fixture })
      .expect(201);

    expect(res.body.stats.block_count).toBe(5);
    expect(res.body.stats.item_count).toBe(43);
    expect(res.body.stats.single_choice_count).toBe(15);
    expect(res.body.stats.reading_question_count).toBe(5);
    expect(res.body.exam_title).toContain('HSK2');
  });

  it('rejects empty file parse with errors', async () => {
    const res = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({ text: '   ' })
      .expect(201);
    expect((res.body.errors || []).length).toBeGreaterThan(0);
  });

  it('commits parsed fixture into a real Assessment exam', async () => {
    const parsed = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({ text: fixture })
      .expect(201);

    // Convert snake_case response back to commit payload shape (camelCase DTO fields + blocks as returned).
    const blocks = (parsed.body.blocks || []).map((block: Record<string, unknown>) => ({
      id: block.id,
      order: block.order,
      kind: block.kind,
      title: block.title,
      instructions: block.instructions,
      readingText: block.reading_text,
      items: ((block.items as Array<Record<string, unknown>>) || []).map((item) => ({
        id: item.id,
        order: item.order,
        stem: item.stem,
        answerKey: item.answer_key,
        grammarHint: item.grammar_hint,
        warnings: item.warnings || [],
        errors: item.errors || [],
        choices: ((item.choices as Array<Record<string, unknown>>) || []).map((c) => ({
          label: c.label,
          text: c.text,
          isCorrect: c.is_correct,
        })),
      })),
      warnings: block.warnings || [],
      errors: block.errors || [],
    }));

    const commit = await api(app)
      .post('/api/assessment/exams/import-txt/commit')
      .set(authHeader(adminToken))
      .send({
        examTitle: parsed.body.exam_title,
        examDescription: parsed.body.exam_description,
        blocks,
      });

    expect([200, 201]).toContain(commit.status);
    expect(commit.body.exam_id || commit.body.examId).toBeTruthy();

    const examId = commit.body.exam_id || commit.body.examId;
    const exam = await api(app)
      .get(`/api/assessment/exams/${examId}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(exam.body.name || exam.body.title).toBeTruthy();
  });
});
