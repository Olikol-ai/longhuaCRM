import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import {
  assertBrowserSafeDatabase,
  assertConnectedDatabaseName,
  DEFAULT_E2E_DATABASE_URL,
  isProductionLonghuaDatabase,
  parseDatabaseName,
  resolveBrowserE2eDatabaseUrl,
} from './db-guard.ts';

describe('browser db-guard', () => {
  const prev = {
    E2E_DATABASE_URL: process.env.E2E_DATABASE_URL,
    DATABASE_URL: process.env.DATABASE_URL,
    ALLOW_PRODUCTION_TEST_DB: process.env.ALLOW_PRODUCTION_TEST_DB,
  };

  beforeEach(() => {
    delete process.env.E2E_DATABASE_URL;
    delete process.env.DATABASE_URL;
    delete process.env.ALLOW_PRODUCTION_TEST_DB;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(prev)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('parses database names', () => {
    assert.equal(parseDatabaseName('postgresql://u:p@localhost:5432/longhua'), 'longhua');
    assert.equal(parseDatabaseName(DEFAULT_E2E_DATABASE_URL), 'longhua_e2e');
  });

  it('detects production longhua', () => {
    assert.equal(isProductionLonghuaDatabase('postgresql://localhost/longhua'), true);
    assert.equal(isProductionLonghuaDatabase(DEFAULT_E2E_DATABASE_URL), false);
  });

  it('defaults to longhua_e2e when no URL is set', () => {
    assert.equal(resolveBrowserE2eDatabaseUrl(), DEFAULT_E2E_DATABASE_URL);
  });

  it('does not use production DATABASE_URL; falls back to longhua_e2e', () => {
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/longhua';
    assert.equal(resolveBrowserE2eDatabaseUrl(), DEFAULT_E2E_DATABASE_URL);
  });

  it('rejects E2E_DATABASE_URL pointing at production', () => {
    process.env.E2E_DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/longhua';
    assert.throws(() => resolveBrowserE2eDatabaseUrl(), /production database/);
  });

  it('assertBrowserSafeDatabase blocks production', () => {
    assert.throws(
      () => assertBrowserSafeDatabase('postgresql://postgres:postgres@localhost:5432/longhua'),
      /Refusing browser e2e/,
    );
  });

  it('assertBrowserSafeDatabase allows longhua_e2e', () => {
    assert.doesNotThrow(() => assertBrowserSafeDatabase(DEFAULT_E2E_DATABASE_URL));
  });

  it('assertConnectedDatabaseName blocks production', () => {
    assert.throws(() => assertConnectedDatabaseName('longhua'), /production database/);
    assert.doesNotThrow(() => assertConnectedDatabaseName('longhua_e2e'));
  });
});
