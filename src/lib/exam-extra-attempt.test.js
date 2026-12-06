import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  canStartAnotherAttempt,
  countConsumingAttempts,
  resolveAttemptAllowance,
} from './assessment-ui.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

test('two allocated attempts leave the second available after the first is submitted', () => {
  const attempts = [{ id: 'a1', status: 'submitted' }];
  const allowed = resolveAttemptAllowance(2, 0);
  assert.equal(allowed, 2);
  assert.equal(countConsumingAttempts(attempts), 1);
  assert.equal(canStartAnotherAttempt(attempts, allowed), true);
});

test('a started attempt is not reopened and blocks a parallel start', () => {
  const attempts = [
    { id: 'a1', status: 'submitted' },
    { id: 'a2', status: 'started' },
  ];
  assert.equal(canStartAnotherAttempt(attempts, 2), false);
});

test('after both attempts are used a granted extra unlocks one new start', () => {
  const used = [
    { id: 'a1', status: 'submitted' },
    { id: 'a2', status: 'submitted' },
  ];
  assert.equal(canStartAnotherAttempt(used, resolveAttemptAllowance(2, 0)), false);
  assert.equal(canStartAnotherAttempt(used, resolveAttemptAllowance(2, 1)), true);
});

test('teacher UI grants an extra attempt per student and students cannot call that endpoint', () => {
  const detail = readFileSync(
    join(root, 'src/pages/AssessmentAssignmentDetail.jsx'),
    'utf8',
  );
  const api = readFileSync(join(root, 'src/api/assessment.api.js'), 'utf8');
  const controller = readFileSync(
    join(
      root,
      'apps/api/src/modules/assessment/controllers/assessment-assignments.controller.ts',
    ),
    'utf8',
  );
  const quotaService = readFileSync(
    join(
      root,
      'apps/api/src/modules/assessment/services/assessment-attempt-quota.service.ts',
    ),
    'utf8',
  );
  const card = readFileSync(
    join(root, 'src/components/assessment/ExamAssignmentCard.jsx'),
    'utf8',
  );
  assert.match(detail, /Выдать ещё одну попытку/);
  assert.match(detail, /grant-extra-attempt-/);
  assert.match(detail, /student_id/);
  assert.match(detail, /Другие ученики назначения не/);
  assert.match(detail, /Пройти ещё раз/);
  assert.match(detail, /assignment-remaining-attempts-hint/);
  assert.match(api, /grant-extra-attempt/);
  assert.match(api, /learner-quotas/);
  assert.match(controller, /@Roles\('admin', 'teacher', 'tutor'\)/);
  assert.match(controller, /grant-extra-attempt/);
  assert.match(controller, /learner-quotas/);
  assert.doesNotMatch(
    controller,
    /@Roles\([^)]*student[^)]*\)[\s\S]{0,120}grant-extra-attempt/,
  );
  assert.match(quotaService, /assessment_assignment_learner_quotas|LearnerQuota/);
  assert.match(quotaService, /countUsedAttempts/);
  assert.match(quotaService, /assignmentId, userId/);
  assert.match(card, /exam-start-another-button/);
  assert.match(card, /Пройти ещё раз/);
  const assignmentService = readFileSync(
    join(
      root,
      'apps/api/src/modules/assessment/services/assignment.service.ts',
    ),
    'utf8',
  );
  assert.match(assignmentService, /learnerCanStartAnother/);
  assert.match(assignmentService, /buildDuplicateAssignmentMessage/);
  assert.match(assignmentService, /Осталось попыток/);
});
