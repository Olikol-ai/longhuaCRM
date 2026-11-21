/**
 * Browser e2e must never seed or mutate the production CRM database ("longhua").
 *
 * Fail-closed rules:
 * - Prefer explicit E2E_DATABASE_URL.
 * - Never fall back to production DATABASE_URL=…/longhua.
 * - If only an empty URL is available, default to longhua_e2e (local isolated DB).
 * - ALLOW_PRODUCTION_TEST_DB=1 is the only escape hatch (diagnostics).
 */

export const PRODUCTION_DATABASE_NAME = 'longhua';
export const DEFAULT_E2E_DATABASE_NAME = 'longhua_e2e';
export const DEFAULT_E2E_DATABASE_URL =
  `postgres://postgres:postgres@localhost:5432/${DEFAULT_E2E_DATABASE_NAME}`;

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
 * Resolve the DB URL for browser seeds / destructive helpers.
 * Does NOT rewrite production → e2e silently: that hid misconfiguration.
 */
export function resolveBrowserE2eDatabaseUrl(
  raw = process.env.E2E_DATABASE_URL || '',
): string {
  if (process.env.ALLOW_PRODUCTION_TEST_DB === '1') {
    const override = String(
      process.env.E2E_DATABASE_URL || process.env.DATABASE_URL || '',
    ).trim();
    if (!override) {
      throw new Error(
        'ALLOW_PRODUCTION_TEST_DB=1 requires E2E_DATABASE_URL or DATABASE_URL.',
      );
    }
    return override;
  }

  const explicit = String(raw || process.env.E2E_DATABASE_URL || '').trim();
  if (explicit) {
    if (isProductionLonghuaDatabase(explicit)) {
      throw new Error(
        `E2E_DATABASE_URL points at production database "${PRODUCTION_DATABASE_NAME}". `
          + `Use "${DEFAULT_E2E_DATABASE_NAME}" instead.`,
      );
    }
    if (!isAllowedAutomatedTestDatabase(explicit)) {
      throw new Error(
        `E2E_DATABASE_URL database "${parseDatabaseName(explicit)}" is not an allowed test DB `
          + `(expected ${DEFAULT_E2E_DATABASE_NAME} / *_e2e / *_test).`,
      );
    }
    return explicit;
  }

  // Do not inherit production DATABASE_URL from root .env.
  const inherited = String(process.env.DATABASE_URL || '').trim();
  if (inherited && isProductionLonghuaDatabase(inherited)) {
    // Fall through to isolated default rather than mutating production.
    return DEFAULT_E2E_DATABASE_URL;
  }
  if (inherited && isAllowedAutomatedTestDatabase(inherited)) {
    return inherited;
  }
  if (inherited) {
    throw new Error(
      `DATABASE_URL database "${parseDatabaseName(inherited)}" is not an allowed browser e2e DB. `
        + `Set E2E_DATABASE_URL to ${DEFAULT_E2E_DATABASE_URL}.`,
    );
  }

  return DEFAULT_E2E_DATABASE_URL;
}

export function assertBrowserSafeDatabase(databaseUrl: string): void {
  if (process.env.ALLOW_PRODUCTION_TEST_DB === '1') return;
  const url = String(databaseUrl || '').trim();
  if (!url) {
    throw new Error(
      'Browser e2e database URL is empty. Set E2E_DATABASE_URL to an isolated test database.',
    );
  }
  if (isProductionLonghuaDatabase(url)) {
    throw new Error(
      `Refusing browser e2e against production database "${PRODUCTION_DATABASE_NAME}". `
        + `Use "${DEFAULT_E2E_DATABASE_NAME}" (E2E_DATABASE_URL) `
        + 'or set ALLOW_PRODUCTION_TEST_DB=1 only for explicit diagnostics.',
    );
  }
  if (!isAllowedAutomatedTestDatabase(url)) {
    throw new Error(
      `Refusing browser e2e against database "${parseDatabaseName(url)}". `
        + `Allowed: ${DEFAULT_E2E_DATABASE_NAME}, *_e2e, *_test.`,
    );
  }
}

/** Runtime check after pg connect — catches mis-routed connection strings. */
export function assertConnectedDatabaseName(databaseName: string): void {
  if (process.env.ALLOW_PRODUCTION_TEST_DB === '1') return;
  const name = String(databaseName || '').trim();
  if (!name) {
    throw new Error('PostgreSQL current_database() returned empty name.');
  }
  if (name === PRODUCTION_DATABASE_NAME) {
    throw new Error(
      `Refusing destructive e2e SQL against production database "${PRODUCTION_DATABASE_NAME}".`,
    );
  }
  if (
    name !== DEFAULT_E2E_DATABASE_NAME
    && !name.endsWith('_e2e')
    && !name.endsWith('_test')
  ) {
    throw new Error(
      `Refusing destructive e2e SQL against database "${name}". `
        + `Allowed: ${DEFAULT_E2E_DATABASE_NAME}, *_e2e, *_test.`,
    );
  }
}
