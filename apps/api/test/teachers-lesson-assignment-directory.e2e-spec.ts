import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import {
  adminLogin,
  api,
  authHeader,
  createTeacherUser,
  createTestApp,
  ensureDatabaseReady,
} from './e2e-helpers';
import { TeacherEntity } from '../src/modules/teachers/entities/teacher.entity';
import { UserEntity } from '../src/modules/users/entities/user.entity';

const hasDatabase = Boolean(process.env.DATABASE_URL || process.env.DB_PASSWORD);
const describeE2E = hasDatabase ? describe : describe.skip;

describeE2E('Teachers directory for lesson assignment (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;
  let ds: DataSource;

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
    ds = app.get(DataSource);
    const admin = await adminLogin(app);
    adminToken = admin.token;
  }, 120000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  function futureDate(daysAhead = 14): string {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    return d.toISOString().slice(0, 10);
  }

  async function setTeacherAvailability(teacherId: string, date: string): Promise<void> {
    const day = new Date(`${date}T12:00:00`).getDay();
    const dayOfWeek = day === 0 ? 6 : day - 1;
    await api(app)
      .post(`/api/schedule/teachers/${teacherId}/availability/replace`)
      .set(authHeader(adminToken))
      .send({
        slots: [{ day: dayOfWeek, from: '09:00', to: '18:00' }],
      })
      .expect(200);
  }

  it('includes active teachers and excludes inactive / blocked / students from list and available', async () => {
    const suffix = randomUUID().slice(0, 8);
    const date = futureDate(21);

    const active = await createTeacherUser(app, adminToken, {
      email: `assign-active-${suffix}@test.local`,
      password: 'TestTeacher123!',
      name: `Assign Active ${suffix}`,
    });
    await setTeacherAvailability(active.teacherId, date);

    const inactive = await createTeacherUser(app, adminToken, {
      email: `assign-inactive-${suffix}@test.local`,
      password: 'TestTeacher123!',
      name: `Assign Inactive ${suffix}`,
    });
    await ds.getRepository(TeacherEntity).update(inactive.teacherId, { status: 'inactive' });
    await setTeacherAvailability(inactive.teacherId, date);

    const blocked = await createTeacherUser(app, adminToken, {
      email: `assign-blocked-${suffix}@test.local`,
      password: 'TestTeacher123!',
      name: `Assign Blocked ${suffix}`,
    });
    await ds.getRepository(UserEntity).update(blocked.userId, { status: 'blocked' });
    await setTeacherAvailability(blocked.teacherId, date);

    const studentRes = await api(app)
      .post('/api/students')
      .set(authHeader(adminToken))
      .send({ name: `Assign Student ${suffix}`, status: 'active' })
      .expect(201);
    expect(studentRes.body.id).toBeTruthy();

    const listRes = await api(app)
      .get('/api/teachers')
      .set(authHeader(adminToken))
      .expect(200);
    const listIds = (listRes.body as Array<{ id: string; name?: string }>).map((row) => row.id);
    expect(listIds).toContain(active.teacherId);
    expect(listIds).not.toContain(inactive.teacherId);
    expect(listIds).not.toContain(blocked.teacherId);
    expect(listIds).not.toContain(studentRes.body.id);

    const activeRes = await api(app)
      .get('/api/teachers/active')
      .set(authHeader(adminToken))
      .expect(200);
    const activeIds = (activeRes.body as Array<{ id: string }>).map((row) => row.id);
    expect(activeIds).toContain(active.teacherId);
    expect(activeIds).not.toContain(inactive.teacherId);
    expect(activeIds).not.toContain(blocked.teacherId);

    const availableRes = await api(app)
      .get('/api/teachers/available')
      .query({ date, startTime: '10:00', duration: 60 })
      .set(authHeader(adminToken))
      .expect(200);
    const availableIds = (availableRes.body as Array<{ id: string }>).map((row) => row.id);
    expect(availableIds).toContain(active.teacherId);
    expect(availableIds).not.toContain(inactive.teacherId);
    expect(availableIds).not.toContain(blocked.teacherId);

    // Empty slot response shape stays an array when nobody is free for a weird time.
    const emptyish = await api(app)
      .get('/api/teachers/available')
      .query({ date, startTime: '03:00', duration: 60 })
      .set(authHeader(adminToken))
      .expect(200);
    expect(Array.isArray(emptyish.body)).toBe(true);
  });
});
