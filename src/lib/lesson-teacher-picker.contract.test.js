import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(join(root, rel), 'utf8');

describe('lesson teacher picker contract', () => {
  it('Schedule loads teachers via api.teachers.list (active directory SSOT)', () => {
    const schedule = read('src/pages/Schedule.jsx');
    assert.match(schedule, /api\.teachers\.list\(/);
    assert.doesNotMatch(schedule, /api\.users\.list\(/);
  });

  it('LessonModal uses teachers prop and available endpoint, not users list', () => {
    const modal = read('src/components/schedule/LessonModal.jsx');
    assert.match(modal, /activeTeachers/);
    assert.match(modal, /getAvailable/);
    assert.match(modal, /api\.teachers/);
    assert.doesNotMatch(modal, /api\.users\.list\(/);
  });

  it('LessonDetailModal edits teacher from the same teachers prop', () => {
    const detail = read('src/components/schedule/LessonDetailModal.jsx');
    assert.match(detail, /teachers\.map/);
    assert.match(detail, /teacher_id/);
    assert.doesNotMatch(detail, /api\.users\.list\(/);
  });
});
