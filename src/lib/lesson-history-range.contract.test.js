import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

const CAPPED_LIST = /api\.lessons\.list\(\s*["']-date["']\s*,\s*\d+\s*\)/;

describe('lesson history range contract', () => {
  it('calendars load the visible range instead of a capped newest-N list', () => {
    for (const file of [
      'pages/Schedule.jsx',
      'pages/TeacherSchedule.jsx',
      'pages/TutorSchedule.jsx',
      'pages/StudentLessons.jsx',
    ]) {
      const source = read(file);
      assert.equal(CAPPED_LIST.test(source), false, `${file} still caps lesson history`);
      assert.match(source, /listRange\(/);
      assert.match(source, /listAll\(/);
      assert.match(source, /calendarVisibleRange|onVisibleRangeChange/);
    }
  });

  it('history screens no longer slice lessons by 200/300/500/2000', () => {
    for (const file of [
      'pages/TeacherDashboard.jsx',
      'pages/TutorDashboard.jsx',
      'pages/StudentDashboard.jsx',
      'pages/StudentDetail.jsx',
      'pages/ExportData.jsx',
    ]) {
      const source = read(file);
      assert.equal(CAPPED_LIST.test(source), false, `${file} still caps lesson history`);
      assert.match(source, /listAll\(/);
    }
  });

  it('GET /lessons accepts inclusive from/to and stable pagination', () => {
    const controller = readFileSync(
      join(root, '..', 'apps/api/src/modules/lessons/lessons.controller.ts'),
      'utf8',
    );
    const dto = readFileSync(
      join(root, '..', 'apps/api/src/modules/lessons/dto/list-lessons-query.dto.ts'),
      'utf8',
    );
    const repo = readFileSync(
      join(root, '..', 'apps/api/src/modules/lessons/lessons.repository.ts'),
      'utf8',
    );
    assert.match(controller, /ListLessonsQueryDto/);
    assert.match(dto, /from\?: string/);
    assert.match(dto, /to\?: string/);
    assert.match(repo, /date: 'ASC', startTime: 'ASC', id: 'ASC'/);
    assert.match(repo, /Between\(options\.from, options\.to\)/);
    const tutors = readFileSync(
      join(root, '..', 'apps/api/src/modules/tutors/tutors.service.ts'),
      'utf8',
    );
    assert.doesNotMatch(tutors, /take:\s*500/);
  });

  it('calendar range helper includes month padding and week bounds', () => {
    const helper = read('lib/lessonCalendarRange.js');
    assert.match(helper, /startOfWeek\(startOfMonth/);
    assert.match(helper, /endOfWeek\(endOfMonth/);
    assert.match(helper, /viewMode === 'list'/);
  });
});
