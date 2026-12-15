import { INestApplication } from '@nestjs/common';
import {
  adminLogin,
  api,
  authHeader,
  createTestApp,
  ensureDatabaseReady,
} from './e2e-helpers';

describe('Audit security hardening (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
    const admin = await adminLogin(app);
    adminToken = admin.token;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('does not expose swagger docs by default', async () => {
    const res = await api(app).get('/api/docs');
    expect(res.status).not.toBe(200);
  });

  it('rejects unauthenticated legacy functions RPC', async () => {
    const res = await api(app).post('/api/functions/checkBotInfo').send({});
    expect(res.status).toBe(401);
  });

  it('serves admin analytics SSOT for admin', async () => {
    const res = await api(app)
      .get('/api/dashboard/admin/analytics')
      .set(authHeader(adminToken))
      .expect(200);
    expect(res.body).toEqual(
      expect.objectContaining({
        total_revenue: expect.any(Number),
        month_revenue: expect.any(Number),
        active_students: expect.any(Number),
        completed_lessons: expect.any(Number),
        teacher_stats: expect.any(Array),
        monthly_revenue: expect.any(Array),
        this_month_by_status: expect.any(Object),
      }),
    );
  });

  it('rejects non-admin analytics', async () => {
    // Unauthenticated
    await api(app).get('/api/dashboard/admin/analytics').expect(401);
  });
});
