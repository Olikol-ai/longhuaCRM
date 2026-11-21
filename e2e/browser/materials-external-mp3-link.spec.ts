import { test, expect } from '@playwright/test';
import { createRequire } from 'module';
import { randomUUID } from 'crypto';
import { apiLogin, apiRequest, loginViaApi } from './api-helpers';
import { assertBrowserSafeDatabase, assertConnectedDatabaseName, resolveBrowserE2eDatabaseUrl } from './db-guard';

const require = createRequire(import.meta.url);
const bcrypt = require('../../apps/api/node_modules/bcryptjs');
const pg = require('../../apps/api/node_modules/pg');

const DATABASE_URL = resolveBrowserE2eDatabaseUrl();
assertBrowserSafeDatabase(DATABASE_URL);

const YANDEX_LINK_ID = 'c7d34829-1d86-4496-89f3-e894eb8fbeaa';
const UPLOADED_MP3_ID = '3e5785a7-4232-4928-be8b-e7f094ab6ea2';
const UPLOADED_PDF_ID = 'b33fb7a1-4c77-4c95-84c7-3785211f1704';

async function seedTeacherAccount(label: string) {
  const suffix = randomUUID().slice(0, 8);
  const email = `pw-ext-link-${label}-${suffix}@test.local`;
  const password = 'TeacherPass123!';
  const userId = randomUUID();
  const teacherId = randomUUID();
  const now = new Date();
  const passwordHash = bcrypt.hashSync(password, 10);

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
      [userId, email.toLowerCase(), passwordHash, 'PW', `ExtLink ${suffix}`, now],
    );
    await client.query(
      `INSERT INTO teachers (
        id, name, first_name, last_name, email, phone, hourly_rate,
        telegram_id, status, specializations, notes, user_id, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, '', 30, '', 'active', NULL, NULL, $6, $7, $7
      )`,
      [teacherId, `PW Ext ${suffix}`, 'PW', `Ext ${suffix}`, email.toLowerCase(), userId, now],
    );
  } finally {
    await client.end();
  }

  return { email, password, userId, teacherId };
}

async function grantMaterials(teacherUserId: string, materialIds: string[]) {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    const dbNameRes = await client.query('SELECT current_database() AS name');
    assertConnectedDatabaseName(String(dbNameRes.rows[0]?.name || ''));
    for (const materialId of materialIds) {
      await client.query(
        `INSERT INTO material_access (user_id, material_id, access, granted_by_role)
         SELECT $1, $2, true, 'ADMIN'
         WHERE NOT EXISTS (
           SELECT 1 FROM material_access
           WHERE user_id = $1 AND material_id = $2
         )`,
        [teacherUserId, materialId],
      );
    }
  } finally {
    await client.end();
  }
}

test.describe('External MP3 link vs uploaded audio (teacher UI)', () => {
  test('teacher with grant opens Yandex .mp3 as a tab, uploaded MP3 in the CRM player', async ({
    page,
    context,
  }) => {
    const teacher = await seedTeacherAccount('granted');
    const outsider = await seedTeacherAccount('outsider');

    await grantMaterials(teacher.userId, [
      YANDEX_LINK_ID,
      UPLOADED_MP3_ID,
      UPLOADED_PDF_ID,
    ]);

    const outsiderToken = (await apiLogin(outsider.email, outsider.password)).token;
    const outsiderList = await apiRequest('/materials', outsiderToken);
    expect(outsiderList.ok).toBeTruthy();
    const outsiderIds = ((await outsiderList.json()) as Array<{ id: string }>).map((row) => row.id);
    expect(outsiderIds).not.toContain(YANDEX_LINK_ID);
    expect(outsiderIds).not.toContain(UPLOADED_MP3_ID);

    const teacherToken = (await apiLogin(teacher.email, teacher.password)).token;
    const courseRes = await apiRequest('/courses', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        name: `PW Ext Course ${randomUUID().slice(0, 8)}`,
        courseType: 'basic_beginner',
      }),
    });
    expect(courseRes.ok).toBeTruthy();
    const course = (await courseRes.json()) as { id: string; name?: string; course_name?: string };
    const ownCourseName = course.name || course.course_name || '';

    const folderRes = await apiRequest('/materials/folders', teacherToken, {
      method: 'POST',
      body: JSON.stringify({
        name: `PW Ext Folder ${randomUUID().slice(0, 8)}`,
        courseTemplateId: course.id,
      }),
    });
    expect(folderRes.ok).toBeTruthy();
    const folder = (await folderRes.json()) as { id: string };

    const dropboxUrl = 'https://www.dropbox.com/s/abc/dialog.mp3?dl=0';
    const driveUrl = 'https://drive.google.com/file/d/abc123/view';
    const dropboxTitle = `PW Dropbox ${randomUUID().slice(0, 6)}`;
    const driveTitle = `PW Drive ${randomUUID().slice(0, 6)}`;

    for (const item of [
      { title: dropboxTitle, fileUrl: dropboxUrl },
      { title: driveTitle, fileUrl: driveUrl },
    ]) {
      const created = await apiRequest('/materials', teacherToken, {
        method: 'POST',
        body: JSON.stringify({
          folderId: folder.id,
          title: item.title,
          fileType: 'link',
          fileUrl: item.fileUrl,
        }),
      });
      expect(created.ok, await created.text()).toBeTruthy();
    }

    await loginViaApi(page, teacher.email, teacher.password, '/MaterialsHub');
    await expect(page.getByRole('heading', { name: 'Материалы уроков' })).toBeVisible({
      timeout: 20_000,
    });

    await page.getByText('hsk1 с нуля', { exact: true }).click();
    await page.getByText('5 урок', { exact: true }).click();
    await expect(page.getByTestId(`material-title-${YANDEX_LINK_ID}`)).toBeVisible({
      timeout: 15_000,
    });

    const yandexPopupPromise = context.waitForEvent('page');
    await page.getByTestId(`material-title-${YANDEX_LINK_ID}`).click();
    const yandexPage = await yandexPopupPromise;
    await yandexPage.waitForLoadState('domcontentloaded');
    expect(yandexPage.url()).toMatch(/disk\.yandex\.ru/i);
    await expect(page.locator('audio')).toHaveCount(0);
    await yandexPage.close();

    await page.getByText('2 урок', { exact: true }).click();
    await expect(page.getByTestId(`material-title-${UPLOADED_MP3_ID}`)).toBeVisible({
      timeout: 15_000,
    });
    await page.getByTestId(`material-title-${UPLOADED_MP3_ID}`).click();
    await expect(page.getByTestId('material-media-preview')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Аудио', { exact: true })).toBeVisible();
    await expect(page.locator('audio.lh-audio-engine')).toBeAttached({ timeout: 15_000 });
    await page.getByTestId('material-media-preview-close').click();
    await expect(page.getByTestId('material-media-preview')).toHaveCount(0);

    await page.getByText('Полезное', { exact: true }).click();
    await expect(page.getByTestId(`material-title-${UPLOADED_PDF_ID}`)).toBeVisible({
      timeout: 15_000,
    });
    const pdfPopupPromise = context.waitForEvent('page');
    await page.getByTestId(`material-title-${UPLOADED_PDF_ID}`).click();
    const pdfPage = await pdfPopupPromise;
    await pdfPage.waitForLoadState('domcontentloaded');
    expect(pdfPage.url()).toMatch(/\/api\/files\/signed\//);
    await pdfPage.close();

    await page.getByText(ownCourseName, { exact: true }).click();
    await expect(page.getByText(dropboxTitle, { exact: true })).toBeVisible({ timeout: 15_000 });

    const dropboxPopupPromise = context.waitForEvent('page');
    await page.getByText(dropboxTitle, { exact: true }).click();
    const dropboxPage = await dropboxPopupPromise;
    expect(dropboxPage.url()).toMatch(/dropbox\.com/i);
    await expect(page.locator('audio')).toHaveCount(0);
    await dropboxPage.close();

    const drivePopupPromise = context.waitForEvent('page');
    await page.getByText(driveTitle, { exact: true }).click();
    const drivePage = await drivePopupPromise;
    expect(drivePage.url()).toMatch(/drive\.google\.com/i);
    await expect(page.locator('audio')).toHaveCount(0);
    await drivePage.close();
  });
});
