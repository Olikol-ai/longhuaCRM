import { createRequire } from 'module';
import { resetUiIssues } from './issue-tracker';
import {
  assertBrowserSafeDatabase,
  DEFAULT_E2E_DATABASE_URL,
  resolveBrowserE2eDatabaseUrl,
} from './db-guard';

const require = createRequire(import.meta.url);
const pg = require('../../apps/api/node_modules/pg');

export default async function globalSetup(): Promise<void> {
  resetUiIssues();

  // Force isolated DB for any seed helpers / API webServer env consumers.
  const databaseUrl = resolveBrowserE2eDatabaseUrl(
    process.env.E2E_DATABASE_URL || DEFAULT_E2E_DATABASE_URL,
  );
  assertBrowserSafeDatabase(databaseUrl);
  process.env.E2E_DATABASE_URL = databaseUrl;
  process.env.DATABASE_URL = databaseUrl;

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await client.query('SELECT current_database() AS name');
    const name = String(result.rows[0]?.name || '');
    if (name === 'longhua' && process.env.ALLOW_PRODUCTION_TEST_DB !== '1') {
      throw new Error(
        `Playwright globalSetup connected to production database "${name}". Aborting.`,
      );
    }
    if (!name.endsWith('_e2e') && !name.endsWith('_test') && name !== 'longhua_e2e') {
      if (process.env.ALLOW_PRODUCTION_TEST_DB !== '1') {
        throw new Error(
          `Playwright globalSetup database "${name}" is not an allowed test database.`,
        );
      }
    }
  } finally {
    await client.end();
  }
}
