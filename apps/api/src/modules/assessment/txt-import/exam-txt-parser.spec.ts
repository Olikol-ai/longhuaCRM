import { readFileSync } from 'fs';
import { join } from 'path';
import { parseExamTxt } from './exam-txt-parser';

describe('parseExamTxt', () => {
  const fixture = readFileSync(
    join(__dirname, '../../../../test/fixtures/exam-import-hsk2-sample.txt'),
    'utf8',
  );

  it('parses the HSK2 control fixture (5 blocks / 43 items)', () => {
    const result = parseExamTxt(fixture);
    expect(result.errors.filter((e) => !e.includes('Задание'))).toEqual([]);
    expect(result.stats.blockCount).toBe(5);
    expect(result.stats.itemCount).toBe(43);
    expect(result.stats.singleChoiceCount).toBe(15);
    expect(result.stats.freeTextCount).toBe(23); // 6 + 10 + 7
    expect(result.stats.readingQuestionCount).toBe(5);

    const choice = result.blocks[0].items[0];
    expect(choice.choices?.some((c) => c.isCorrect && c.label === 'C')).toBe(true);

    const reading = result.blocks[4];
    expect(reading.readingText).toContain('小明是学生');
    expect(reading.items[0].answerKey).toContain('学生');
  });

  it('reports empty file', () => {
    const result = parseExamTxt('   \n  ');
    expect(result.errors.some((e) => e.includes('пуст'))).toBe(true);
  });

  it('flags missing correct answer', () => {
    const result = parseExamTxt(`
=== БЛОК 1 | single_choice ===
Название: Test
1. Question?
A. one
B. two
`);
    expect(result.errors.some((e) => e.toLowerCase().includes('правильный'))).toBe(
      true,
    );
  });
});
