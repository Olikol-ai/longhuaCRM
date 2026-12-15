import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const layout = readFileSync(join(__dirname, '../Layout.jsx'), 'utf8');

function extractNavBlock(constName, nextConstName) {
  const start = layout.indexOf(`const ${constName}`);
  const end = layout.indexOf(`const ${nextConstName}`);
  assert.ok(start >= 0, `missing ${constName}`);
  assert.ok(end > start, `missing end boundary ${nextConstName}`);
  return layout.slice(start, end);
}

function pagesInBlock(block) {
  const pages = [];
  const re = /page:\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(block))) pages.push(m[1]);
  return pages;
}

function namesInBlock(block) {
  const names = [];
  const re = /name:\s*"([^"]+)"/g;
  let m;
  while ((m = re.exec(block))) names.push(m[1]);
  return names;
}

describe('CRM navigation audit (admin / teacher / student)', () => {
  const adminBlock = extractNavBlock('adminNav', 'teacherExamNav');
  const teacherExamBlock = extractNavBlock('teacherExamNav', 'teacherNav');
  const teacherBlock = extractNavBlock('teacherNav', 'tutorNav');
  const studentBlock = extractNavBlock('studentNav', 'tutorStudentNav');

  it('teacher exam nav has exactly four required entries in order', () => {
    assert.deepEqual(namesInBlock(teacherExamBlock), [
      'Домашние задания',
      'Каталог экзаменов',
      'Мои вопросы',
      'Мои экзамены',
    ]);
    assert.deepEqual(pagesInBlock(teacherExamBlock), [
      'HomeworkList',
      'AssessmentExams',
      'AssessmentQuestions',
      'TeacherAssessment',
    ]);
  });

  it('teacher sidebar does not expose HSK Academy / Exam Content shells', () => {
    assert.doesNotMatch(teacherBlock, /HskAcademy/);
    assert.doesNotMatch(teacherBlock, /ExamContent/);
    assert.doesNotMatch(teacherBlock, /LONGHUA Экзамены/);
    assert.doesNotMatch(teacherBlock, /Банк заданий/);
    assert.doesNotMatch(teacherBlock, /Подготовка к HSK/);
  });

  it('no role sidebar exposes chats or certificate menus', () => {
    for (const block of [adminBlock, teacherBlock, studentBlock]) {
      assert.doesNotMatch(block, /page:\s*"Chats"/);
      assert.doesNotMatch(block, /Чаты/);
      assert.doesNotMatch(block, /page:\s*"Certificates"/);
      assert.doesNotMatch(block, /page:\s*"StudentCertificates"/);
      assert.doesNotMatch(block, /Мои сертификаты/);
      assert.doesNotMatch(block, /Сертификаты/);
    }
    assert.doesNotMatch(layout, /refreshChatUnread|connectChatSocket|chatUnread/);
  });

  it('teacher sidebar pages are unique', () => {
    const pages = pagesInBlock(teacherBlock);
    assert.equal(pages.length, new Set(pages).size);
  });

  it('admin keeps distinct HSK prep, HSK bank, and assessment workspaces', () => {
    const pages = pagesInBlock(adminBlock);
    assert.ok(pages.includes('HskAcademy'));
    assert.ok(pages.includes('ExamContent'));
    assert.ok(pages.includes('AdminAssessment'));
    assert.equal(pages.filter((p) => p === 'HskAcademy').length, 1);
    assert.equal(pages.filter((p) => p === 'ExamContent').length, 1);
    assert.equal(pages.filter((p) => p === 'AdminAssessment').length, 1);
    assert.doesNotMatch(adminBlock, /LONGHUA Экзамены/);
    assert.doesNotMatch(adminBlock, /Банк заданий LONGHUA/);
    assert.match(adminBlock, /Подготовка к HSK/);
    assert.match(adminBlock, /Банк заданий HSK/);
    assert.equal(pages.length, new Set(pages).size);
  });

  it('student nav separates assigned exams from HSK practice', () => {
    const names = namesInBlock(studentBlock);
    const pages = pagesInBlock(studentBlock);
    assert.ok(names.includes('Мои экзамены'));
    assert.ok(names.includes('Тренировки HSK'));
    assert.ok(names.includes('Домашние задания'));
    assert.ok(pages.includes('StudentExams'));
    assert.ok(pages.includes('HskAcademy'));
    assert.ok(pages.includes('HomeworkViewer'));
    assert.doesNotMatch(studentBlock, /ExamContent/);
    assert.doesNotMatch(studentBlock, /LONGHUA Экзамены/);
    assert.equal(pages.length, new Set(pages).size);
  });
});
