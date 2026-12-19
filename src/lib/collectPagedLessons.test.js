import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectPagedLessons } from './collectPagedLessons.js';

function makeRows(count, prefix = 'l') {
  return Array.from({ length: count }, (_, i) => ({ id: `${prefix}-${i}` }));
}

describe('collectPagedLessons', () => {
  it('returns every row across pages without duplicates', async () => {
    const all = makeRows(1200);
    const rows = await collectPagedLessons(
      async (limit, offset) => all.slice(offset, offset + limit),
      async () => all,
      500,
    );
    assert.equal(rows.length, 1200);
    assert.equal(new Set(rows.map((row) => row.id)).size, 1200);
  });

  it('keeps history older than the first 500 rows when more lessons exist', async () => {
    const all = makeRows(902);
    const rows = await collectPagedLessons(
      async (limit, offset) => all.slice(offset, offset + limit),
      async () => all,
      500,
    );
    assert.equal(rows.length, 902);
    assert.ok(rows.some((row) => row.id === 'l-0'));
    assert.ok(rows.some((row) => row.id === 'l-901'));
  });

  it('treats an oversized first response as an unpaginated full list', async () => {
    const all = makeRows(750);
    const rows = await collectPagedLessons(
      async () => all,
      async () => {
        throw new Error('unpaged fallback should not run');
      },
      500,
    );
    assert.equal(rows.length, 750);
  });

  it('falls back to an unpaged fetch when the server ignores offset', async () => {
    const all = makeRows(600);
    const firstPage = all.slice(0, 500);
    const rows = await collectPagedLessons(
      async () => firstPage,
      async () => all,
      500,
    );
    assert.equal(rows.length, 600);
  });

  it('handles exact page-size boundaries and volumes above 1000 and 2000', async () => {
    for (const count of [500, 501, 1000, 1001, 2000, 2001]) {
      const all = makeRows(count, `n${count}`);
      const rows = await collectPagedLessons(
        async (limit, offset) => all.slice(offset, offset + limit),
        async () => all,
        500,
      );
      assert.equal(rows.length, count, `expected ${count} rows`);
    }
  });
});
