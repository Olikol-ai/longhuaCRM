import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '../..');

describe('Assessment authoring access', () => {
  it('opens shared assessment authoring routes for teacher and tutor without banks or exam blocks UI', () => {
    const app = readFileSync(join(root, 'src/App.jsx'), 'utf8');
    const routing = readFileSync(join(root, 'src/lib/routing.js'), 'utf8');
    assert.match(app, /AssessmentQuestions/);
    assert.match(app, /AssessmentExams/);
    assert.match(app, /TeacherRoute allowTutor/);
    assert.doesNotMatch(app, /AssessmentExamBlocks/);
    assert.doesNotMatch(routing, /AssessmentExamBlocks/);
    assert.match(routing, /AssessmentExams/);
    assert.doesNotMatch(app, /AssessmentBanks/);
    assert.doesNotMatch(routing, /AssessmentBanks/);
    assert.doesNotMatch(app, /AssessmentExamTemplates/);
    assert.doesNotMatch(app, /AssessmentBlueprints/);
  });

  it('shows questions / exams / homework in teacher and tutor navigation without banks or exam blocks', () => {
    const layout = readFileSync(join(root, 'src/Layout.jsx'), 'utf8');
    assert.doesNotMatch(layout, /Банки вопросов/);
    assert.doesNotMatch(layout, /AssessmentBanks/);
    assert.doesNotMatch(layout, /Мои блоки/);
    assert.doesNotMatch(layout, /AssessmentExamBlocks/);
    assert.match(layout, /Мои вопросы/);
    assert.match(layout, /Мои экзамены/);
    assert.match(layout, /Домашние задания/);
    assert.match(layout, /Проверочные работы/);
  });

  it('admin assessment hub routes to shared questions / homework / exams pages', () => {
    const admin = readFileSync(join(root, 'src/pages/AdminAssessment.jsx'), 'utf8');
    assert.match(admin, /Проверочные работы/);
    assert.match(admin, /AssessmentQuestions/);
    assert.match(admin, /HomeworkList/);
    assert.match(admin, /AssessmentExams/);
    assert.doesNotMatch(admin, /\bLayers\b/);
    assert.doesNotMatch(admin, /useAssessmentDashboard/);
    assert.doesNotMatch(admin, /AssessmentExamBlocks/);
  });

  it('keeps import and export actions in the shared questions UI', () => {
    const questions = readFileSync(join(root, 'src/pages/AssessmentQuestions.jsx'), 'utf8');
    assert.match(questions, /Экспорт/);
    assert.match(questions, /Импорт/);
    assert.match(questions, /createQuestion/);
    assert.match(questions, /ReadingTaskEditor|ListeningTaskEditor/);
    assert.doesNotMatch(questions, /listQuestions\(\{\s*status:\s*'published'[\s\S]*ContentTask/);
    assert.doesNotMatch(questions, /listContentTasks/);
    assert.doesNotMatch(questions, /ContentTaskFormDialog/);
    assert.doesNotMatch(questions, /bank_id/);
    assert.doesNotMatch(questions, /AssessmentBanks/);
  });

  it('wires Edit button to QuestionFormDialog without card-level click conflicts', () => {
    const questions = readFileSync(join(root, 'src/pages/AssessmentQuestions.jsx'), 'utf8');
    const form = readFileSync(
      join(root, 'src/components/assessment/QuestionFormDialog.jsx'),
      'utf8',
    );
    assert.match(questions, /data-testid=\{`question-edit-\$\{q\.id\}`\}/);
    assert.match(questions, /onEdit\(q, 'edit'\)/);
    assert.match(questions, /QuestionFormDialog/);
    assert.match(questions, /const openEdit/);
    assert.doesNotMatch(
      questions,
      /role="button"[\s\S]{0,240}onPreview\?\.\(q\.id\)/,
    );
    assert.match(form, /api\.assessment\.getQuestion\(questionId\)/);
    assert.match(form, /api\.assessment\.updateQuestion\(questionId/);
    assert.match(form, /Редактировать вопрос/);
  });

  it('Reading/Listening editors create nested questions without bank listQuestions', () => {
    const reading = readFileSync(
      join(root, 'src/components/assessment/ReadingTaskEditor.jsx'),
      'utf8',
    );
    const listening = readFileSync(
      join(root, 'src/components/assessment/ListeningTaskEditor.jsx'),
      'utf8',
    );
    assert.match(reading, /createReadingTask|updateReadingTask/);
    assert.match(listening, /createListeningTask|updateListeningTask/);
    assert.match(reading, /TaskVocabularyEditor/);
    assert.match(listening, /TaskVocabularyEditor/);
    assert.match(reading, /vocabulary/);
    assert.match(listening, /vocabulary/);
    assert.match(listening, /\.mov/);
    assert.match(listening, /video\/\*/);
    assert.match(listening, /аудиодорожк/);
    assert.doesNotMatch(reading, /api\.assessment\.listQuestions/);
    assert.doesNotMatch(listening, /api\.assessment\.listQuestions/);
  });

  it('opens Reading/Listening edit dialog using tab or task_type (API may omit task_type)', () => {
    const questions = readFileSync(join(root, 'src/pages/AssessmentQuestions.jsx'), 'utf8');
    const readingDto = readFileSync(
      join(root, 'apps/api/src/modules/assessment/services/reading-task.service.ts'),
      'utf8',
    );
    const listeningDto = readFileSync(
      join(root, 'apps/api/src/modules/assessment/services/listening-task.service.ts'),
      'utf8',
    );
    assert.match(questions, /const openEditTask/);
    assert.match(questions, /data-testid=\{`task-edit-\$\{task\.id\}`\}/);
    assert.match(questions, /task_type: tab === 'reading' \? 'reading' : 'listening'/);
    assert.match(questions, /taskDialogType === 'reading'/);
    assert.match(questions, /taskDialogType === 'listening'/);
    assert.doesNotMatch(
      questions,
      /setTaskDialogType\(task\.task_type\);/,
    );
    assert.match(readingDto, /task_type: 'reading'/);
    assert.match(listeningDto, /task_type: 'listening'/);
  });

  it('backend module drops ContentTask and keeps Reading/Listening controllers', () => {
    const mod = readFileSync(
      join(root, 'apps/api/src/modules/assessment/assessment.module.ts'),
      'utf8',
    );
    assert.doesNotMatch(mod, /ContentTasksController/);
    assert.doesNotMatch(mod, /ContentTaskService/);
    assert.match(mod, /ReadingTasksController/);
    assert.match(mod, /ListeningTasksController/);
    const authoring = readFileSync(
      join(root, 'apps/api/src/modules/assessment/services/question-authoring.service.ts'),
      'utf8',
    );
    assert.match(authoring, /AUTHORING_ATOMIC_QUESTION_TYPES/);
  });

  it('draft exams are editable with parts; published exams allow name and description meta edit', () => {
    const list = readFileSync(join(root, 'src/pages/AssessmentExams.jsx'), 'utf8');
    const detail = readFileSync(join(root, 'src/pages/AssessmentExamDetail.jsx'), 'utf8');
    const editor = readFileSync(
      join(root, 'src/components/assessment/ExamPartsEditor.jsx'),
      'utf8',
    );
    const guard = readFileSync(
      join(root, 'apps/api/src/modules/assessment/services/assessment-content.guard.ts'),
      'utf8',
    );
    const examService = readFileSync(
      join(root, 'apps/api/src/modules/assessment/services/exam.service.ts'),
      'utf8',
    );
    const updateDto = readFileSync(
      join(root, 'apps/api/src/modules/assessment/dto/exams/update-exam.dto.ts'),
      'utf8',
    );

    assert.match(list, /Редактировать/);
    assert.match(list, /exam\.status === 'draft'/);
    assert.match(list, /exam\.status === 'published'/);
    assert.match(list, /Открыть/);
    assert.match(list, /exam-open-/);
    assert.match(detail, /ExamPartsEditor/);
    assert.match(detail, /Сохранить черновик/);
    assert.match(detail, /Сохранить изменения/);
    assert.match(detail, /exam-save-published-meta/);
    assert.match(detail, /exam-published-meta-edit-mode/);
    assert.match(detail, /isDraft/);
    assert.match(detail, /isPublished/);
    assert.match(detail, /canEditMeta/);
    assert.match(detail, /exam-draft-edit-mode/);
    assert.match(detail, /buildPartsPayload/);
    assert.match(detail, /toRuleNumber/);
    assert.match(
      detail,
      /updateExam\(examId, \{\s*name: nextName,\s*description: nextDescription,\s*\}\)/,
    );
    assert.match(editor, /onRequestDelete/);
    assert.match(editor, /movePart/);
    assert.match(editor, /уже в черновике/);
    assert.match(editor, /exam-part-description/);
    assert.match(editor, /description/);
    assert.match(
      readFileSync(join(root, 'src/components/assessment/LearnerSectionHeader.jsx'), 'utf8'),
      /learner-section-header/,
    );
    assert.match(guard, /published and cannot be modified/);
    assert.match(examService, /assertDraft\(exam\.status, 'Exam'\)/);
    assert.match(examService, /updatePublishedExamMeta/);
    assert.match(
      examService,
      /Only exam name and description can be changed while published/,
    );
    assert.match(examService, /replaceParts/);
    assert.match(updateDto, /parts\?:/);
    assert.match(updateDto, /Learner-facing exam description/);
  });
});
