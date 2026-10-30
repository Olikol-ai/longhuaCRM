import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  buildRegistryQuery,
  parseRegistryFilters,
  serializeRegistryFilters,
} from './user-registry.utils.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

describe('student archive (no-account) UI contracts', () => {
  it('UserManagement exposes archive filter Все / Активные / В архиве', () => {
    const page = read('pages/UserManagement.jsx');
    const constants = read('pages/userManagement.constants.js');
    assert.match(constants, /ARCHIVE_STATUS_OPTIONS/);
    assert.match(constants, /profile_active: 'Активен'/);
    assert.match(constants, /archived: 'В архиве'/);
    assert.match(page, /registry-archive-status-filter/);
    assert.match(page, /archiveStatus/);
  });

  it('UserEditDialog archives via students.setArchived for student_profile only', () => {
    const dialog = read('components/users/UserEditDialog.jsx');
    assert.match(dialog, /user-edit-student-archive-status/);
    assert.match(dialog, /api\.students\.setArchived/);
    assert.match(dialog, /isStudentProfileOnly/);
    // Registered accounts keep status blocked/active — not profile archive.
    assert.match(dialog, /Статус аккаунта/);
    assert.match(dialog, /STATUS_OPTIONS/);
  });

  it('students API client exposes setArchived', () => {
    const api = read('api/students.api.js');
    assert.match(api, /setArchived\(studentId, archived\)/);
    assert.match(api, /\/students\/\$\{studentId\}\/archive/);
  });

  it('registry utils round-trip archiveStatus', () => {
    const parsed = parseRegistryFilters(new URLSearchParams('archiveStatus=archived'));
    assert.equal(parsed.archiveStatus, 'archived');
    const params = serializeRegistryFilters(parsed);
    assert.equal(params.get('archiveStatus'), 'archived');
    const query = buildRegistryQuery(parsed);
    assert.equal(query.archiveStatus, 'archived');

    const active = parseRegistryFilters(new URLSearchParams(''));
    assert.equal(active.archiveStatus, 'active');
    assert.equal(serializeRegistryFilters(active).get('archiveStatus'), null);
  });
});
