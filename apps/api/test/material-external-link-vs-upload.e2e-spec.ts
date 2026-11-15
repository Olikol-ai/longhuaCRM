import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  adminLogin,
  api,
  authHeader,
  createTeacherUser,
  createTestApp,
  ensureDatabaseReady,
} from './e2e-helpers';

const hasDatabase = Boolean(process.env.DATABASE_URL || process.env.DB_PASSWORD);
const describeE2E = hasDatabase ? describe : describe.skip;

const EXTERNAL_MP3 = 'https://files.example.com/lessons/01-5.mp3';
const DROPBOX_URL = 'https://www.dropbox.com/s/abc/dialog.mp3?dl=0';
const DRIVE_URL = 'https://drive.google.com/file/d/abc123/view';

describeE2E('External link vs uploaded file materials (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
    const admin = await adminLogin(app);
    adminToken = admin.token;
  }, 120000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function seedFolder(token: string): Promise<string> {
    const courseRes = await api(app)
      .post('/api/courses')
      .set(authHeader(adminToken))
      .send({
        name: `Link vs Upload ${randomUUID().slice(0, 8)}`,
        courseType: 'basic_beginner',
      })
      .expect(201);

    const folderRes = await api(app)
      .post('/api/materials/folders')
      .set(authHeader(token))
      .send({
        name: `Folder ${randomUUID().slice(0, 8)}`,
        courseTemplateId: courseRes.body.id,
      })
      .expect(201);

    return folderRes.body.id as string;
  }

  it('stores Ссылка to MP3/Dropbox/Drive as external URLs and never signs them', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `link-owner-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Link Owner',
    });
    const outsider = await createTeacherUser(app, adminToken, {
      email: `link-outsider-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Link Outsider',
    });
    const folderId = await seedFolder(teacher.token);

    const cases = [
      { title: `External MP3 ${randomUUID().slice(0, 6)}`, fileUrl: EXTERNAL_MP3 },
      { title: `Dropbox ${randomUUID().slice(0, 6)}`, fileUrl: DROPBOX_URL },
      { title: `Drive ${randomUUID().slice(0, 6)}`, fileUrl: DRIVE_URL },
    ];

    for (const item of cases) {
      const created = await api(app)
        .post('/api/materials')
        .set(authHeader(teacher.token))
        .send({
          folderId,
          title: item.title,
          fileType: 'link',
          fileUrl: item.fileUrl,
        })
        .expect(201);

      expect(created.body.file_type).toBe('link');
      expect(created.body.file_url).toBe(item.fileUrl);
      expect(String(created.body.file_url)).not.toMatch(/\/api\/files\/signed\//);
      expect(String(created.body.file_url)).not.toMatch(/^\/uploads\//);

      const granted = await api(app)
        .get(`/api/files/material/${created.body.id}/url`)
        .set(authHeader(teacher.token))
        .expect(200);
      expect(granted.body.url).toBe(item.fileUrl);

      const denied = await api(app)
        .get(`/api/files/material/${created.body.id}/url`)
        .set(authHeader(outsider.token))
        .expect(200);
      expect(denied.body.url).toBeNull();

      const patched = await api(app)
        .patch(`/api/materials/${created.body.id}`)
        .set(authHeader(teacher.token))
        .send({ title: `${item.title} renamed` })
        .expect(200);
      expect(patched.body.file_type).toBe('link');
      expect(patched.body.file_url).toBe(item.fileUrl);
    }
  });

  it('keeps uploaded MP3 as audio and uploaded PDF as a document; outsider cannot open', async () => {
    const teacher = await createTeacherUser(app, adminToken, {
      email: `upload-owner-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Upload Owner',
    });
    const outsider = await createTeacherUser(app, adminToken, {
      email: `upload-outsider-${randomUUID().slice(0, 8)}@test.local`,
      password: 'TestTeacher123!',
      name: 'Upload Outsider',
    });
    const folderId = await seedFolder(teacher.token);

    const audioBytes = Buffer.from(`ID3-upload-${randomUUID()}`);
    const audioUpload = await api(app)
      .post('/api/files/upload')
      .set(authHeader(teacher.token))
      .attach('file', audioBytes, {
        filename: 'lesson.mp3',
        contentType: 'audio/mpeg',
      })
      .expect(201);

    const audioMaterial = await api(app)
      .post('/api/materials')
      .set(authHeader(teacher.token))
      .send({
        folderId,
        title: `Uploaded MP3 ${randomUUID().slice(0, 6)}`,
        fileUrl: audioUpload.body.url,
        fileType: audioUpload.body.file_type || 'audio',
        mimeType: audioUpload.body.mime_type || 'audio/mpeg',
        originalFilename: audioUpload.body.original_name || 'lesson.mp3',
      })
      .expect(201);

    expect(audioMaterial.body.file_type).toBe('audio');
    expect(String(audioMaterial.body.file_url)).toMatch(/^\/uploads\//);

    const audioOpen = await api(app)
      .get(`/api/files/material/${audioMaterial.body.id}/url`)
      .set(authHeader(teacher.token))
      .expect(200);
    expect(audioOpen.body.url).toMatch(/^\/api\/files\/signed\//);

    const renamedAudio = await api(app)
      .patch(`/api/materials/${audioMaterial.body.id}`)
      .set(authHeader(teacher.token))
      .send({ title: `${audioMaterial.body.title} renamed` })
      .expect(200);
    expect(renamedAudio.body.file_type).toBe('audio');
    expect(renamedAudio.body.file_url).toBe(audioMaterial.body.file_url);

    const pdfBytes = Buffer.from('%PDF-1.4 uploaded-e2e');
    const pdfUpload = await api(app)
      .post('/api/files/upload')
      .set(authHeader(teacher.token))
      .attach('file', pdfBytes, {
        filename: 'workbook.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const pdfMaterial = await api(app)
      .post('/api/materials')
      .set(authHeader(teacher.token))
      .send({
        folderId,
        title: `Uploaded PDF ${randomUUID().slice(0, 6)}`,
        fileUrl: pdfUpload.body.url,
        fileType: pdfUpload.body.file_type || 'pdf',
        mimeType: pdfUpload.body.mime_type || 'application/pdf',
        originalFilename: pdfUpload.body.original_name || 'workbook.pdf',
      })
      .expect(201);

    expect(pdfMaterial.body.file_type).toBe('pdf');
    const pdfOpen = await api(app)
      .get(`/api/files/material/${pdfMaterial.body.id}/url`)
      .set(authHeader(teacher.token))
      .expect(200);
    expect(pdfOpen.body.url).toMatch(/^\/api\/files\/signed\//);

    const deniedAudio = await api(app)
      .get(`/api/files/material/${audioMaterial.body.id}/url`)
      .set(authHeader(outsider.token))
      .expect(200);
    expect(deniedAudio.body.url).toBeNull();

    const deniedPdf = await api(app)
      .get(`/api/files/material/${pdfMaterial.body.id}/url`)
      .set(authHeader(outsider.token))
      .expect(200);
    expect(deniedPdf.body.url).toBeNull();

    const listOutsider = await api(app)
      .get('/api/materials')
      .set(authHeader(outsider.token))
      .expect(200);
    const ids = (listOutsider.body as Array<{ id: string }>).map((row) => row.id);
    expect(ids).not.toContain(audioMaterial.body.id);
    expect(ids).not.toContain(pdfMaterial.body.id);
  });
});
