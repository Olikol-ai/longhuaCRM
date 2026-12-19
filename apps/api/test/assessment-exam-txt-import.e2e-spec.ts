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

type ParsedChoice = {
  label?: string;
  text?: string;
  is_correct?: boolean;
  isCorrect?: boolean;
};

type ParsedItem = {
  id?: string;
  order?: number;
  stem?: string;
  answer_key?: string;
  answerKey?: string;
  answer_alternatives?: string[];
  grammar_hint?: string;
  grammarHint?: string;
  notes?: string;
  parts?: string[];
  warnings?: string[];
  errors?: string[];
  choices?: ParsedChoice[];
};

type ParsedPassage = {
  id?: string;
  order?: number;
  title?: string;
  title_zh?: string;
  title_ru?: string;
  text?: string;
  items?: ParsedItem[];
  warnings?: string[];
  errors?: string[];
};

type ParsedBlock = {
  id?: string;
  order?: number;
  kind?: string;
  title?: string;
  instructions?: string;
  answer_type?: string;
  reading_text?: string;
  reading_passages?: ParsedPassage[];
  items?: ParsedItem[];
  warnings?: string[];
  errors?: string[];
};

function mapItem(item: ParsedItem) {
  if (!item) {
    throw new Error('Parsed item is missing');
  }
  return {
    id: item.id,
    order: item.order,
    stem: item.stem,
    answerKey: item.answer_key ?? item.answerKey,
    answerAlternatives: item.answer_alternatives,
    grammarHint: item.grammar_hint ?? item.grammarHint,
    notes: item.notes,
    parts: item.parts,
    warnings: item.warnings || [],
    errors: item.errors || [],
    choices: (item.choices || []).map((choice) => ({
      label: choice.label,
      text: choice.text,
      isCorrect: choice.is_correct ?? choice.isCorrect,
    })),
  };
}

function mapBlocks(blocks: ParsedBlock[]) {
  return blocks.map((block) => ({
    id: block.id,
    order: block.order,
    kind: block.kind,
    title: block.title,
    instructions: block.instructions,
    answerType: block.answer_type,
    readingText: block.reading_text,
    readingPassages: (block.reading_passages || []).map((passage) => ({
      id: passage.id,
      order: passage.order,
      title: passage.title,
      titleZh: passage.title_zh,
      titleRu: passage.title_ru,
      text: passage.text,
      items: (passage.items || []).map(mapItem),
      warnings: passage.warnings || [],
      errors: passage.errors || [],
    })),
    items: (block.items || []).map(mapItem),
    warnings: block.warnings || [],
    errors: block.errors || [],
  }));
}

describe('Assessment exam TXT import (e2e, longhua_e2e only)', () => {
  let app: INestApplication;
  let adminToken: string;
  const fixture = readFileSync(
    join(__dirname, 'fixtures/exam-import-hsk2-sample.txt'),
    'utf8',
  );
  const crmFixturePath = join(
    __dirname,
    'fixtures/exam-import-hsk2-crm-blocks.txt',
  );
  const crmFixture = readFileSync(crmFixturePath, 'utf8');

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

  it('parses the CRM HSK2 fixture with five blocks and reading passages', async () => {
    const before = readFileSync(crmFixturePath, 'utf8');
    const res = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({ text: crmFixture })
      .expect(201);
    const after = readFileSync(crmFixturePath, 'utf8');

    expect(after).toBe(before);
    expect(res.body.format).toBe('crm_blocks');
    expect(res.body.errors || []).toEqual([]);
    expect(res.body.stats.block_count).toBe(5);
    expect(res.body.stats.item_count).toBe(74);
    expect(res.body.blocks[0].items).toHaveLength(20);
    expect(res.body.blocks[1].items).toHaveLength(10);
    expect(res.body.blocks[2].items).toHaveLength(20);
    expect(res.body.blocks[3].items).toHaveLength(14);
    expect(res.body.blocks[4].items).toHaveLength(10);
    expect(res.body.blocks[0].kind).toBe('single_choice');
    expect(res.body.blocks[1].kind).toBe('sentence_build');
    expect(res.body.blocks[2].kind).toBe('error_correction');
    expect(res.body.blocks[3].kind).toBe('translation');
    expect(res.body.blocks[4].kind).toBe('reading');
    expect(res.body.blocks[4].reading_passages).toHaveLength(2);
    expect(res.body.blocks[3].items[1].answer_alternatives).toEqual([
      '我没穿过白色的裤子。',
      '我从来没穿过白色的裤子。',
    ]);
  });

  it('rejects empty file parse with errors', async () => {
    const res = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({ text: '   ' })
      .expect(201);
    expect((res.body.errors || []).length).toBeGreaterThan(0);
  });

  it('returns a readable CRM format error instead of a generic failure', async () => {
    const res = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({
        text: `[БЛОК 1]
Тип блока: Тест
Тип ответа: Один ответ
Название: Ошибка
1. 问题
A. 一
B. 二
`,
      })
      .expect(201);
    const errors = (res.body.errors || []).join(' ');
    expect(errors).toContain('Блок 1');
    expect(errors).toContain('вопрос 1');
    expect(errors.toLowerCase()).toContain('правильный');
  });

  it('commits parsed fixture into a real Assessment exam', async () => {
    const parsed = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({ text: fixture })
      .expect(201);

    const commit = await api(app)
      .post('/api/assessment/exams/import-txt/commit')
      .set(authHeader(adminToken))
      .send({
        examTitle: parsed.body.exam_title,
        examDescription: parsed.body.exam_description,
        blocks: mapBlocks(parsed.body.blocks || []),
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

  it('commits the CRM fixture and stores both reading texts with alternatives', async () => {
    const parsed = await api(app)
      .post('/api/assessment/exams/import-txt/parse')
      .set(authHeader(adminToken))
      .send({ text: crmFixture })
      .expect(201);

    const commit = await api(app)
      .post('/api/assessment/exams/import-txt/commit')
      .set(authHeader(adminToken))
      .send({
        examTitle: 'HSK2 Общая контрольная Уроки 4-7 (e2e)',
        examDescription: parsed.body.exam_description,
        blocks: mapBlocks(parsed.body.blocks || []),
      });

    expect([200, 201]).toContain(commit.status);
    expect(commit.body.question_count || commit.body.questionCount).toBe(64);
    expect(commit.body.reading_task_count || commit.body.readingTaskCount).toBe(2);

    const examId = commit.body.exam_id || commit.body.examId;
    const exam = await api(app)
      .get(`/api/assessment/exams/${examId}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(exam.body.name || exam.body.title).toContain('Уроки 4-7');

    const tasks = await api(app)
      .get('/api/assessment/reading-tasks')
      .set(authHeader(adminToken))
      .expect(200);
    const rows = Array.isArray(tasks.body) ? tasks.body : tasks.body.items || [];
    const first = rows.find((row: { title?: string }) =>
      String(row.title || '').includes('去小雨家过生日'),
    );
    const second = rows.find((row: { title?: string }) =>
      String(row.title || '').includes('下课后的比赛'),
    );
    expect(first).toBeTruthy();
    expect(second).toBeTruthy();

    const firstTask = await api(app)
      .get(`/api/assessment/reading-tasks/${first.id}`)
      .set(authHeader(adminToken))
      .expect(200);
    const secondTask = await api(app)
      .get(`/api/assessment/reading-tasks/${second.id}`)
      .set(authHeader(adminToken))
      .expect(200);

    expect(firstTask.body.text_content).toContain('今天是小雨的生日。');
    expect(firstTask.body.text_content).toContain('大家一起吃了蛋糕、水果什么的。');
    expect(secondTask.body.text_content).toContain('周五，小明一下课就从教室往操场跑。');
    expect(firstTask.body.questions).toHaveLength(5);
    expect(secondTask.body.questions).toHaveLength(5);
    expect(firstTask.body.questions[0].stem).toBe('小林先去哪儿买礼物？');
    expect(secondTask.body.questions[0].stem).toBe('小明一下课就往哪儿跑？');
    const altAnswers = (firstTask.body.questions[1].answers || []).map(
      (answer: { text: string }) => answer.text,
    );
    expect(altAnswers).toEqual([
      '因为小雨喜欢绿色。',
      '因为绿色的更便宜，小雨也喜欢绿色。',
    ]);
  });
});
