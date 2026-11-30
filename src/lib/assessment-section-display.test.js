import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  flattenAttemptQuestions,
  groupQuestionsBySection,
} from './assessment-ui.js';

describe('learner section display helpers', () => {
  it('flattens section title and description onto questions', () => {
    const flat = flattenAttemptQuestions({
      sections: [
        {
          section_key: 'part:a',
          title: 'Составьте правильные предложения',
          description: 'Восстановите порядок слов',
          questions: [{ snapshot_id: 'q1', stem: 'A' }, { snapshot_id: 'q2', stem: 'B' }],
        },
        {
          section_key: 'part:b',
          title: 'Второй блок',
          description: null,
          questions: [{ snapshot_id: 'q3', stem: 'C' }],
        },
      ],
    });
    assert.equal(flat.length, 3);
    assert.equal(flat[0].section_title, 'Составьте правильные предложения');
    assert.equal(flat[0].section_description, 'Восстановите порядок слов');
    assert.equal(flat[2].section_title, 'Второй блок');
  });

  it('groups consecutive questions and keeps header once per section', () => {
    const sections = groupQuestionsBySection([
      { snapshot_id: '1', section_key: 'part:a', section_title: 'A', section_description: 'Da' },
      { snapshot_id: '2', section_key: 'part:a', section_title: 'A', section_description: 'Da' },
      { snapshot_id: '3', section_key: 'part:b', section_title: 'B', section_description: '' },
    ]);
    assert.equal(sections.length, 2);
    assert.equal(sections[0].questions.length, 2);
    assert.equal(sections[0].title, 'A');
    assert.equal(sections[0].description, 'Da');
    assert.equal(sections[1].title, 'B');
    assert.equal(sections[1].description, null);
  });

  it('omits empty headers for legacy questions without section metadata', () => {
    const sections = groupQuestionsBySection([
      { snapshot_id: '1', section_key: 'test' },
      { snapshot_id: '2', section_key: 'test' },
    ]);
    assert.equal(sections.length, 1);
    assert.equal(sections[0].title, null);
    assert.equal(sections[0].description, null);
  });

  it('keeps three exam blocks as separate sections with own titles (no join)', () => {
    const flat = flattenAttemptQuestions({
      sections: [
        {
          section_key: 'part:1',
          title: 'Грамматика',
          description: 'Выберите правильный вариант ответа.',
          questions: [{ snapshot_id: 'q1' }, { snapshot_id: 'q2' }],
        },
        {
          section_key: 'part:2',
          title: 'Лексика',
          description: 'Проверьте знание слов.',
          questions: [{ snapshot_id: 'q3' }],
        },
        {
          section_key: 'part:3',
          title: 'Аудирование',
          description: 'Прослушайте аудиозапись и ответьте на вопрос.',
          questions: [{ snapshot_id: 'q4' }, { snapshot_id: 'q5' }],
        },
      ],
    });
    const sections = groupQuestionsBySection(flat);
    assert.equal(sections.length, 3);
    assert.equal(sections[0].title, 'Грамматика');
    assert.equal(sections[1].title, 'Лексика');
    assert.equal(sections[2].title, 'Аудирование');
    assert.equal(sections[0].questions.length, 2);
    assert.equal(sections[1].questions.length, 1);
    assert.equal(sections[2].questions.length, 2);
    // Regression: never present a joined mega-title to the learner UI.
    const joined = sections.map((s) => s.title).join(' · ');
    assert.notEqual(sections[0].title, joined);
    assert.ok(!sections[0].title.includes('·'));
  });
});
