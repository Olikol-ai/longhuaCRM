import { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { UserEntity } from '../src/modules/users/entities/user.entity';
import {
  adminLogin,
  api,
  authHeader,
  createTestApp,
  ensureDatabaseReady,
} from './e2e-helpers';

describe('Students low-balance list (e2e)', () => {
  let app: INestApplication;
  let adminToken: string;
  let dataSource: DataSource;

  beforeAll(async () => {
    await ensureDatabaseReady();
    app = await createTestApp();
    dataSource = app.get(DataSource);
    const admin = await adminLogin(app);
    adminToken = admin.token;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('returns only active students with lesson_balance <= 2', async () => {
    const suffix = randomUUID().slice(0, 8);

    const create = async (payload: Record<string, unknown>) => {
      const res = await api(app)
        .post('/api/students')
        .set(authHeader(adminToken))
        .send(payload);
      expect(res.status).toBe(201);
      return res.body.id as string;
    };

    // PATCH /students strips lessonBalance; set the column directly on the e2e DB.
    const setBalance = async (id: string, lessonBalance: number) => {
      await dataSource.query(
        `UPDATE students SET lesson_balance = $1, updated_at = NOW() WHERE id = $2`,
        [lessonBalance, id],
      );
    };

    const id0 = await create({
      name: `Low0 ${suffix}`,
      status: 'active',
      email: `low0-${suffix}@test.local`,
      phone: '+375291000001',
    });
    const id1 = await create({
      name: `Low1 ${suffix}`,
      status: 'active',
      email: `low1-${suffix}@test.local`,
    });
    const id2 = await create({
      name: `Low2 ${suffix}`,
      status: 'active',
    });
    const id3 = await create({
      name: `Ok3 ${suffix}`,
      status: 'active',
    });
    const idInactive = await create({
      name: `InactiveLow ${suffix}`,
      status: 'inactive',
    });
    const idPaused = await create({
      name: `PausedLow ${suffix}`,
      status: 'paused',
    });

    const idDebt = await create({
      name: `DebtNeg ${suffix}`,
      status: 'active',
    });

    await setBalance(id0, 0);
    await setBalance(id1, 1);
    await setBalance(id2, 2);
    await setBalance(id3, 3);
    await setBalance(idDebt, -4);
    await setBalance(idInactive, 0);
    await setBalance(idPaused, 1);

    const listRes = await api(app)
      .get('/api/students/low-balance')
      .set(authHeader(adminToken));
    expect(listRes.status).toBe(200);
    expect(Array.isArray(listRes.body)).toBe(true);

    const ids = new Set(
      listRes.body.map((row: { id: string }) => row.id as string),
    );

    expect(ids.has(id0)).toBe(true);
    expect(ids.has(id1)).toBe(true);
    expect(ids.has(id2)).toBe(true);
    expect(ids.has(idDebt)).toBe(true);
    expect(ids.has(id3)).toBe(false);
    expect(ids.has(idInactive)).toBe(false);
    expect(ids.has(idPaused)).toBe(false);

    const rowDebt = listRes.body.find((row: { id: string }) => row.id === idDebt);
    expect(rowDebt.lesson_balance ?? rowDebt.lessonBalance).toBe(-4);

    const row0 = listRes.body.find((row: { id: string }) => row.id === id0);
    expect(row0.name).toContain(`Low0 ${suffix}`);
    expect(row0.lesson_balance ?? row0.lessonBalance).toBe(0);
    expect(row0.email ?? null).toBe(`low0-${suffix}@test.local`);
    expect(row0.phone ?? null).toBe('+375291000001');

    // Soft-delete style: mark inactive and ensure gone from list
    await api(app)
      .patch(`/api/students/${id2}`)
      .set(authHeader(adminToken))
      .send({ status: 'inactive' });

    const afterInactive = await api(app)
      .get('/api/students/low-balance')
      .set(authHeader(adminToken));
    const idsAfter = new Set(
      afterInactive.body.map((row: { id: string }) => row.id as string),
    );
    expect(idsAfter.has(id2)).toBe(false);
  });

  it('excludes archived no-account students from low-balance list and dashboard count', async () => {
    const suffix = randomUUID().slice(0, 8);

    const createRes = await api(app)
      .post('/api/students')
      .set(authHeader(adminToken))
      .send({
        name: `ArchiveLow ${suffix}`,
        status: 'active',
      });
    expect(createRes.status).toBe(201);
    const studentId = createRes.body.id as string;

    await dataSource.query(
      `UPDATE students SET lesson_balance = $1, updated_at = NOW() WHERE id = $2`,
      [1, studentId],
    );

    const beforeList = await api(app)
      .get('/api/students/low-balance')
      .set(authHeader(adminToken));
    expect(beforeList.status).toBe(200);
    expect(
      beforeList.body.some((row: { id: string }) => row.id === studentId),
    ).toBe(true);

    const beforeDash = await api(app)
      .get('/api/dashboard/admin')
      .set(authHeader(adminToken));
    expect(beforeDash.status).toBe(200);
    const beforeCount = Number(beforeDash.body?.counts?.low_balance_students ?? 0);

    const archiveRes = await api(app)
      .patch(`/api/students/${studentId}/archive`)
      .set(authHeader(adminToken))
      .send({ archived: true });
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.is_archived ?? archiveRes.body.isArchived).toBe(true);

    const afterArchiveList = await api(app)
      .get('/api/students/low-balance')
      .set(authHeader(adminToken));
    expect(
      afterArchiveList.body.some((row: { id: string }) => row.id === studentId),
    ).toBe(false);

    const afterArchiveDash = await api(app)
      .get('/api/dashboard/admin')
      .set(authHeader(adminToken));
    const afterArchiveCount = Number(
      afterArchiveDash.body?.counts?.low_balance_students ?? 0,
    );
    expect(afterArchiveCount).toBe(beforeCount - 1);

    const restoreRes = await api(app)
      .patch(`/api/students/${studentId}/archive`)
      .set(authHeader(adminToken))
      .send({ archived: false });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.is_archived ?? restoreRes.body.isArchived).toBe(false);

    const afterRestoreList = await api(app)
      .get('/api/students/low-balance')
      .set(authHeader(adminToken));
    expect(
      afterRestoreList.body.some((row: { id: string }) => row.id === studentId),
    ).toBe(true);

    const afterRestoreDash = await api(app)
      .get('/api/dashboard/admin')
      .set(authHeader(adminToken));
    expect(Number(afterRestoreDash.body?.counts?.low_balance_students ?? 0)).toBe(
      beforeCount,
    );
  });

  it('counts only active student users and matches dashboard KPI to the list', async () => {
    const suffix = randomUUID().slice(0, 8);

    const setBalance = async (id: string, lessonBalance: number) => {
      await dataSource.query(
        `UPDATE students SET lesson_balance = $1, updated_at = NOW() WHERE id = $2`,
        [lessonBalance, id],
      );
    };

    const createRegisteredStudent = async (params: {
      name: string;
      email: string;
      userStatus: 'active' | 'blocked' | 'pending';
      studentStatus?: 'active' | 'inactive';
    }) => {
      const userId = randomUUID();
      const now = new Date();
      await dataSource.getRepository(UserEntity).save({
        id: userId,
        email: params.email,
        passwordHash: bcrypt.hashSync('TestStudent123!', 10),
        role: 'student',
        status: params.userStatus,
        emailVerified: true,
        verificationCode: null,
        verificationCodeExpiresAt: null,
        verificationCodeSentAt: null,
        verificationAttempts: 0,
        firstName: 'Low',
        lastName: 'Balance',
        phone: '',
        telegramId: '',
        telegramUsername: '',
        telegramConnectedAt: null,
        telegramLinkToken: null,
        telegramLinkExpires: null,
        createdDate: now,
        updatedDate: now,
      });

      const created = await api(app)
        .post('/api/students')
        .set(authHeader(adminToken))
        .send({
          name: params.name,
          email: params.email,
          userId,
          status: params.studentStatus ?? 'active',
        });
      expect(created.status).toBe(201);
      return created.body.id as string;
    };

    const active0 = await createRegisteredStudent({
      name: `Active0 ${suffix}`,
      email: `lb-active0-${suffix}@test.local`,
      userStatus: 'active',
    });
    const active1 = await createRegisteredStudent({
      name: `Active1 ${suffix}`,
      email: `lb-active1-${suffix}@test.local`,
      userStatus: 'active',
    });
    const active2 = await createRegisteredStudent({
      name: `Active2 ${suffix}`,
      email: `lb-active2-${suffix}@test.local`,
      userStatus: 'active',
    });
    const active3 = await createRegisteredStudent({
      name: `Active3 ${suffix}`,
      email: `lb-active3-${suffix}@test.local`,
      userStatus: 'active',
    });
    const blocked0 = await createRegisteredStudent({
      name: `Blocked0 ${suffix}`,
      email: `lb-blocked0-${suffix}@test.local`,
      userStatus: 'blocked',
    });
    const blocked1 = await createRegisteredStudent({
      name: `Blocked1 ${suffix}`,
      email: `lb-blocked1-${suffix}@test.local`,
      userStatus: 'blocked',
    });
    const blocked2 = await createRegisteredStudent({
      name: `Blocked2 ${suffix}`,
      email: `lb-blocked2-${suffix}@test.local`,
      userStatus: 'blocked',
    });
    const inactive0 = await createRegisteredStudent({
      name: `Inactive0 ${suffix}`,
      email: `lb-inactive0-${suffix}@test.local`,
      userStatus: 'active',
      studentStatus: 'inactive',
    });
    const archiveRes = await api(app)
      .post('/api/students')
      .set(authHeader(adminToken))
      .send({
        name: `Archived1 ${suffix}`,
        status: 'active',
      });
    expect(archiveRes.status).toBe(201);
    const archived1 = archiveRes.body.id as string;

    await setBalance(active0, 0);
    await setBalance(active1, 1);
    await setBalance(active2, 2);
    await setBalance(active3, 3);
    await setBalance(blocked0, 0);
    await setBalance(blocked1, 1);
    await setBalance(blocked2, 2);
    await setBalance(inactive0, 0);
    await setBalance(archived1, 1);

    const archivePatch = await api(app)
      .patch(`/api/students/${archived1}/archive`)
      .set(authHeader(adminToken))
      .send({ archived: true });
    expect(archivePatch.status).toBe(200);

    const listRes = await api(app)
      .get('/api/students/low-balance')
      .set(authHeader(adminToken));
    expect(listRes.status).toBe(200);
    const ids = new Set(listRes.body.map((row: { id: string }) => row.id as string));

    expect(ids.has(active0)).toBe(true);
    expect(ids.has(active1)).toBe(true);
    expect(ids.has(active2)).toBe(true);
    expect(ids.has(active3)).toBe(false);
    expect(ids.has(blocked0)).toBe(false);
    expect(ids.has(blocked1)).toBe(false);
    expect(ids.has(blocked2)).toBe(false);
    expect(ids.has(inactive0)).toBe(false);
    expect(ids.has(archived1)).toBe(false);

    const dashRes = await api(app)
      .get('/api/dashboard/admin')
      .set(authHeader(adminToken));
    expect(dashRes.status).toBe(200);
    expect(Number(dashRes.body?.counts?.low_balance_students ?? -1)).toBe(
      listRes.body.length,
    );
  });
});
