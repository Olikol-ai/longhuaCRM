/**
 * Browser e2e must never seed into the production CRM database ("longhua").
 * Prefer longhua_e2e; allow override only with ALLOW_PRODUCTION_TEST_DB=1.
 */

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

export function resolveBrowserE2eDatabaseUrl(
  raw = process.env.E2E_DATABASE_URL || process.env.DATABASE_URL || '',
): string {
  const source = String(raw || '').trim();
  if (!source) {
    return 'postgres://postgres:postgres@localhost:5432/longhua_e2e';
  }
  const name = parseDatabaseName(source);
  if (name === 'longhua' && process.env.ALLOW_PRODUCTION_TEST_DB !== '1') {
    return source.replace(/\/longhua(\?|$)/, '/longhua_e2e$1');
  }
  return source;
}

export function assertBrowserSafeDatabase(databaseUrl: string): void {
  if (process.env.ALLOW_PRODUCTION_TEST_DB === '1') return;
  const name = parseDatabaseName(databaseUrl);
  if (name === 'longhua') {
    throw new Error(
      'Refusing browser e2e seed against production database "longhua". '
        + 'Use longhua_e2e or set ALLOW_PRODUCTION_TEST_DB=1 for explicit diagnostics.',
    );
  }
}
