/**
 * Prevents accidental e2e/QA runs against the production PostgreSQL database.
 * Production CRM uses database name `longhua`; isolated tests must use `longhua_e2e`
 * (or another explicit *_e2e / *_test database).
 */

export const PRODUCTION_DATABASE_NAME = 'longhua';
export const DEFAULT_E2E_DATABASE_NAME = 'longhua_e2e';

export function parseDatabaseName(databaseUrl: string): string | null {
  const trimmed = String(databaseUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const name = (parsed.pathname || '').replace(/^\//, '').split('/')[0]?.trim();
    return name || null;
  } catch {
    const match = trimmed.match(/\/([^/?]+)(?:\?|$)/);
    return match?.[1]?.trim() || null;
  }
}

export function isProductionLonghuaDatabase(databaseUrl: string): boolean {
  return parseDatabaseName(databaseUrl) === PRODUCTION_DATABASE_NAME;
}

export function isAllowedAutomatedTestDatabase(databaseUrl: string): boolean {
  const name = parseDatabaseName(databaseUrl);
  if (!name) return false;
  if (name === PRODUCTION_DATABASE_NAME) return false;
  return (
    name === DEFAULT_E2E_DATABASE_NAME
    || name.endsWith('_e2e')
    || name.endsWith('_test')
  );
}

/**
 * Throws unless DATABASE_URL targets an isolated test database.
 * Set ALLOW_PRODUCTION_TEST_DB=1 only for deliberate diagnostics.
 */
export function assertSafeTestDatabase(databaseUrl = process.env.DATABASE_URL): void {
  if (process.env.ALLOW_PRODUCTION_TEST_DB === '1') {
    return;
  }

  const url = String(databaseUrl || '').trim();
  if (!url) {
    throw new Error(
      'DATABASE_URL is empty for automated tests. '
        + `Set E2E_DATABASE_URL / DATABASE_URL to "${DEFAULT_E2E_DATABASE_NAME}".`,
    );
  }

  if (isProductionLonghuaDatabase(url)) {
    throw new Error(
      `Refusing to run automated tests against production database "${PRODUCTION_DATABASE_NAME}". `
        + `Use database "${DEFAULT_E2E_DATABASE_NAME}" (via setup-env.ts / E2E_DATABASE_URL) `
        + 'or set ALLOW_PRODUCTION_TEST_DB=1 only for explicit, read-only diagnostics.',
    );
  }

  if (!isAllowedAutomatedTestDatabase(url)) {
    throw new Error(
      `Refusing to run automated tests against database "${parseDatabaseName(url)}". `
        + `Allowed: ${DEFAULT_E2E_DATABASE_NAME}, *_e2e, *_test.`,
    );
  }
}
