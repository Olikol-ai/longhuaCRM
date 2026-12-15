import { config as loadEnv } from 'dotenv';
import { existsSync } from 'fs';
import { join } from 'path';
import { assertSafeTestDatabase } from './database-guard';

const rootEnv = join(__dirname, '../../../.env');
if (existsSync(rootEnv)) {
  loadEnv({ path: rootEnv });
}

const defaultDatabaseUrl = process.env.DATABASE_URL ?? '';
const explicitE2eUrl = String(process.env.E2E_DATABASE_URL || '').trim();

if (explicitE2eUrl) {
  // Explicit E2E_DATABASE_URL must already be an isolated DB — never silently accept production.
  process.env.DATABASE_URL = explicitE2eUrl;
} else if (defaultDatabaseUrl) {
  // Root .env often points at production "longhua". API e2e always remaps to longhua_e2e.
  process.env.E2E_DATABASE_URL = defaultDatabaseUrl.replace(
    /\/([^/?]+)(\?.*)?$/,
    '/longhua_e2e$2',
  );
  process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
} else {
  process.env.E2E_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/longhua_e2e';
  process.env.DATABASE_URL = process.env.E2E_DATABASE_URL;
}

assertSafeTestDatabase();

// Force test mode so TypeORM dropSchema/synchronize run (do not keep NODE_ENV=development from .env).
process.env.NODE_ENV = 'test';
process.env.E2E_SYNC_SCHEMA = process.env.E2E_SYNC_SCHEMA ?? 'true';
process.env.E2E_DROP_SCHEMA = process.env.E2E_DROP_SCHEMA ?? 'true';
process.env.SERVE_FRONTEND = 'false';
process.env.ENABLE_CRON = 'false';
process.env.TELEGRAM_ENABLED = 'false';
process.env.TELEGRAM_MOCK = 'true';
process.env.TELEGRAM_MODE = 'polling';
// Reception bot stays idle in e2e unless a test opts in with a mock gateway.
process.env.LONGHUA_RECEPTION_ENABLED = 'false';
process.env.LONGHUA_RECEPTION_BOT_TOKEN = '';
process.env.LONGHUA_RECEPTION_MODE = 'polling';
process.env.LONGHUA_RECEPTION_ADMIN_TELEGRAM_IDS = '';
// Empty strings from root .env must not block e2e admin bootstrap.
process.env.ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim() || 'admin@test.local';
process.env.ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || '').trim() || 'TestAdmin123!';
process.env.JWT_SECRET = (process.env.JWT_SECRET || '').trim() || 'test-jwt-secret';
process.env.ALFA_BANK_TOKEN = 'e2e-test-alfa-token';
process.env.ALFA_BANK_MERCHANT_ID = 'e2e-merchant';
// Prevent MailService from blocking app bootstrap on real SMTP verify during E2E.
process.env.MAIL_PASS = '';
process.env.SMTP_PASSWORD = '';
process.env.MAIL_USER = '';
