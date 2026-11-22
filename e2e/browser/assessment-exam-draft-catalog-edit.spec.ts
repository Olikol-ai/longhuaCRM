import { test, expect } from '@playwright/test';
import { createRequire } from 'module';
import { randomUUID } from 'crypto';
import { apiLogin, apiRequest, loginViaApi } from './api-helpers';
import {
  assertBrowserSafeDatabase,
  assertConnectedDatabaseName,
  resolveBrowserE2eDatabaseUrl,
} from './db-guard';

const require = createRequire(import.meta.url);
const bcrypt = require('../../apps/api/node_modules/bcryptjs');
const pg = require('../../apps/api/node_modules/pg');

const DATABASE_URL = resolveBrowserE2eDatabaseUrl();
assertBrowserSafeDatabase(DATABASE_URL);

const PASSWORD = 'TeacherPass123!';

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

async function seedTeacherAccount(label: string) {
  const suffix = randomUUID().slice(0, 8);
  const email = `pw-draft-cat-${label}-${suffix}@playwright.test`;
  const userId = randomUUID();
  const teacherId = randomUUID();
  const now = new Date();
  const passwordHash = bcrypt.hashSync(PASSWORD, 10);

  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const dbNameRes = await client.query('SELECT current_database() AS name');
    assertConnectedDatabaseName(String(dbNameRes.rows[0]?.name || ''));
    await client.query(
      `INSERT INTO users (
        id, email, password_hash, role, status, email_verified,
        verification_code, verification_attempts, verification_code_expires_at,
        verification_code_sent_at, first_name, last_name, phone,
        telegram_id, telegram_username, telegram_link_token, telegram_link_expires,
        created_date, updated_date
      ) VALUES (
        $1, $2, $3, 'teacher', 'active', true,
        NULL, 0, NULL, NULL, $4, $5, '', '', '', NULL, NULL, $6, $6
      )`,
      [userId, email.toLowerCase(), passwordHash, 'PW', `DraftCat ${suffix}`, now],
    );
    await client.query(
      `INSERT INTO teachers (
        id, name, first_name, last_name, email, phone, hourly_rate,
        telegram_id, status, specializations, notes, user_id, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, '', 30, '', 'active', NULL, NULL, $6, $7, $7
      )`,
      [teacherId, `PW Draft ${suffix}`, 'PW', `Draft ${suffix}`, email.toLowerCase(), userId, now],
    );
  } finally {
    await client.end();
  }

  return { email, password: PASSWORD, userId, teacherId };
}

async function createPublishedQuestion(token: string, stem: string) {
  const created = await apiRequest('/assessment/questions', token, {
    method: 'POST',
    body: JSON.stringify({
      type: 'single_choice',
      stem,
      points: 1,
      difficulty: 1,
      answers: [
        { text: 'A', is_correct: true },
        { text: 'B', is_correct: false },
      ],
    }),
  });
  if (!created.ok) {
    throw new Error(`create question failed: HTTP ${created.status} ${await created.text()}`);
  }
  const body = (await created.json()) as { id: string };
  const pub = await apiRequest(`/assessment/questions/${body.id}/publish`, token, {
    method: 'POST',
  });
  if (!pub.ok) {
    throw new Error(`publish question failed: HTTP ${pub.status}`);
  }
  return body.id;
}

test.describe('Existing draft exam from catalog is fully editable', () => {
  test('open existing draft → edit → save → reopen; publish locks; ACL', async ({
    page,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    const owner = await seedTeacherAccount('owner');
    const other = await seedTeacherAccount('other');

    const ownerSession = await apiLogin(owner.email, owner.password);
    const otherSession = await apiLogin(other.email, other.password);

    const q1 = await createPublishedQuestion(ownerSession.token, `Catalog Q1 ${suffix}`);
    const q2 = await createPublishedQuestion(ownerSession.token, `Catalog Q2 ${suffix}`);
    const q3 = await createPublishedQuestion(ownerSession.token, `Catalog Q3 ${suffix}`);

    // Pre-create via API so the UI opens an EXISTING draft from the catalog
    // (not through the create-exam dialog).
    const createRes = await apiRequest('/assessment/exams', ownerSession.token, {
      method: 'POST',
      body: JSON.stringify({
        name: `Existing Draft ${suffix}`,
        description: 'Seeded before catalog open',
        parts: [
          {
            part_kind: 'test',
            title: 'Block A',
            select_count: 1,
            pool: [{ question_id: q1 }, { question_id: q2 }],
          },
        ],
        rule: baseRule,
      }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; status: string };
    expect(created.status).toBe('draft');
    const examId = created.id;

    await loginViaApi(page, owner.email, owner.password, '/AssessmentExams');

    await expect(page.getByRole('heading', { name: 'Экзамены' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByText(`Existing Draft ${suffix}`)).toBeVisible();

    const editBtn = page.getByTestId(`exam-edit-${examId}`);
    await expect(editBtn).toBeVisible();
    await expect(editBtn).toContainText('Редактировать');
    await expect(editBtn).not.toContainText('Открыть');
    await editBtn.click();

    await expect(page).toHaveURL(new RegExp(`AssessmentExamDetail\\?id=${examId}`));
    await expect(page.getByTestId('exam-draft-edit-mode')).toBeVisible();
    await expect(page.getByTestId('exam-save-draft')).toBeVisible();
    await expect(page.getByTestId('exam-detail-name')).toBeEnabled();

    const renamed = `Existing Draft Edited ${suffix}`;
    await page.getByTestId('exam-detail-name').fill(renamed);
    await page.locator('input[type="number"]').nth(0).fill('55');

    const part0 = page.getByTestId('exam-part-0');
    await expect(part0).toBeVisible();
    await part0.locator('input').first().fill('Block A updated');

    await page.getByRole('button', { name: '+ Тест' }).click();
    const part1 = page.getByTestId('exam-part-1');
    await expect(part1).toBeVisible();
    await part1.locator('input').first().fill('Block B');
    await part1.getByText(`Catalog Q3 ${suffix}`).click();

    await page.getByTestId('exam-save-draft').click();
    await expect(page.getByText('Черновик сохранён')).toBeVisible({ timeout: 15_000 });

    await page.goto('/AssessmentExams');
    await expect(page.getByText(renamed)).toBeVisible();
    await page.getByTestId(`exam-edit-${examId}`).click();
    await expect(page.getByTestId('exam-detail-name')).toHaveValue(renamed);
    await expect(page.getByTestId('exam-part-0').locator('input').first()).toHaveValue(
      'Block A updated',
    );
    await expect(page.getByTestId('exam-part-1')).toBeVisible();

    const reloaded = await apiRequest(`/assessment/exams/${examId}`, ownerSession.token);
    expect(reloaded.ok).toBeTruthy();
    const detail = (await reloaded.json()) as {
      name: string;
      status: string;
      rule: { duration_minutes: number };
      parts: Array<{ title: string }>;
    };
    expect(detail.name).toBe(renamed);
    expect(detail.status).toBe('draft');
    expect(detail.rule.duration_minutes).toBe(55);
    expect(detail.parts.length).toBe(2);

    const hijack = await apiRequest(`/assessment/exams/${examId}`, otherSession.token, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Hijack' }),
    });
    expect(hijack.status).toBe(403);

    await page.getByTestId('exam-publish').click();
    await expect(page.getByText('Экзамен опубликован')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('exam-readonly-mode')).toBeVisible();
    await expect(page.getByTestId('exam-detail-name')).toBeDisabled();
    await expect(page.getByTestId('exam-save-draft')).toHaveCount(0);

    const locked = await apiRequest(`/assessment/exams/${examId}`, ownerSession.token, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Should fail' }),
    });
    expect(locked.status).toBe(409);

    await page.goto('/AssessmentExams');
    await expect(page.getByTestId(`exam-view-${examId}`)).toContainText('Просмотр');
    await expect(page.getByTestId(`exam-edit-${examId}`)).toHaveCount(0);
  });
});
