import { INestApplication } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { assertSafeTestDatabase } from './database-guard';
import {
  api,
  closeTestApp,
  createTestApp,
  ensureDatabaseReady,
  login,
} from './e2e-helpers';
import { UserEntity } from '../src/modules/users/entities/user.entity';

/**
 * Password recovery on longhua_e2e only — never touch production users.
 */
describe('Auth forgot/reset password (e2e, longhua_e2e only)', () => {
  let app: INestApplication;
  let ds: DataSource;

  beforeAll(async () => {
    assertSafeTestDatabase();
    await ensureDatabaseReady();
    assertSafeTestDatabase();
    app = await createTestApp();
    ds = app.get(DataSource);
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  async function createUser(password: string) {
    const id = randomUUID();
    const email = `forgot-${randomUUID().slice(0, 8)}@test.local`;
    const now = new Date();
    await ds.getRepository(UserEntity).save({
      id,
      email,
      passwordHash: bcrypt.hashSync(password, 10),
      role: 'student',
      status: 'active',
      emailVerified: true,
      verificationCode: null,
      verificationCodeExpiresAt: null,
      verificationCodeSentAt: null,
      verificationAttempts: 0,
      firstName: 'Forgot',
      lastName: 'Reset',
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
    return { id, email, password };
  }

  it('forgot-password always returns the generic success payload', async () => {
    const known = await createUser('OldPass1!');
    const knownRes = await api(app)
      .post('/api/auth/forgot-password')
      .send({ email: known.email });
    expect([200, 201]).toContain(knownRes.status);
    expect(knownRes.body.ok).toBe(true);
    expect(String(knownRes.body.message || '')).toMatch(/Если такой email зарегистрирован/i);
    expect(String(knownRes.body.message || '').toLowerCase()).not.toContain('существует');

    const unknownRes = await api(app)
      .post('/api/auth/forgot-password')
      .send({ email: `missing-${randomUUID().slice(0, 8)}@test.local` });
    expect([200, 201]).toContain(unknownRes.status);
    expect(unknownRes.body.ok).toBe(true);
    expect(String(unknownRes.body.message)).toBe(String(knownRes.body.message));
  });

  it('stores hashed reset token and completes reset without leaking raw token', async () => {
    const user = await createUser('OldPass1!');
    const forgot = await api(app)
      .post('/api/auth/forgot-password')
      .send({ email: user.email });
    expect([200, 201]).toContain(forgot.status);
    expect(forgot.body.token).toBeUndefined();
    expect(forgot.body.resetToken).toBeUndefined();
    expect(forgot.body.reset_token).toBeUndefined();

    const row = await ds.getRepository(UserEntity).findOne({ where: { id: user.id } });
    expect(row?.passwordResetToken).toBeTruthy();
    expect(row?.passwordResetExpiresAt).toBeTruthy();
    expect(row!.passwordResetExpiresAt!.getTime()).toBeGreaterThan(Date.now());

    // Simulate the raw token the email would have carried (hash matches stored token).
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    row!.passwordResetToken = tokenHash;
    row!.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await ds.getRepository(UserEntity).save(row!);

    const bad = await api(app)
      .post('/api/auth/reset-password')
      .send({
        token: 'not-the-token',
        password: 'NewPass1!',
        confirm_password: 'NewPass1!',
      });
    expect(bad.status).toBeGreaterThanOrEqual(400);

    const reset = await api(app)
      .post('/api/auth/reset-password')
      .send({
        token: rawToken,
        password: 'NewPass1!',
        confirm_password: 'NewPass1!',
      });
    expect([200, 201]).toContain(reset.status);
    expect(reset.body.ok).toBe(true);

    const after = await ds.getRepository(UserEntity).findOne({ where: { id: user.id } });
    expect(after?.passwordResetToken).toBeNull();
    expect(after?.passwordResetExpiresAt).toBeNull();

    const oldLogin = await api(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: 'OldPass1!' });
    expect(oldLogin.status).toBeGreaterThanOrEqual(400);

    const session = await login(app, user.email, 'NewPass1!');
    expect(session.token).toBeTruthy();

    // Token cannot be reused.
    const reuse = await api(app)
      .post('/api/auth/reset-password')
      .send({
        token: rawToken,
        password: 'Another1!',
        confirm_password: 'Another1!',
      });
    expect(reuse.status).toBeGreaterThanOrEqual(400);
  });
});
