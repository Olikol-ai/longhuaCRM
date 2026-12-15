import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

describe('materials all-access mode', () => {
  it('ships scope entity, migration, and ACL all source', () => {
    assert.equal(
      existsSync(
        join(
          root,
          'apps/api/src/modules/materials/entities/material-access-scope.entity.ts',
        ),
      ),
      true,
    );
    assert.equal(
      existsSync(
        join(
          root,
          'apps/api/src/database/migrations/1748400000000-MaterialAccessScopes.ts',
        ),
      ),
      true,
    );
    const acl = read(
      'apps/api/src/common/access/materials-domain-access.service.ts',
    );
    assert.match(acl, /hasAllMaterialsScope/);
    assert.match(acl, /all: 'Все материалы'/);
  });

  it('UserAccessEditor exposes Все материалы toggle and status', () => {
    const editor = read('src/components/materials/UserAccessEditor.jsx');
    assert.match(editor, /Все материалы/);
    assert.match(editor, /allMaterialsMode/);
    assert.match(editor, /access_mode/);
    assert.match(editor, /material-access-all-toggle/);
    assert.match(editor, /Доступ не предоставлен/);
    assert.match(editor, /Выбраны отдельные материалы/);
  });

  it('client sync passes access_mode', () => {
    const helper = read('src/lib/materialAccess.js');
    assert.match(helper, /access_mode/);
    assert.match(helper, /accessMode === 'all'/);
  });
});
