import { readFileSync } from 'fs';
import { join } from 'path';
import { parseExamTxt } from './exam-txt-parser';

describe('parseExamTxt', () => {
  const legacyFixture = readFileSync(
    join(__dirname, '../../../../test/fixtures/exam-import-hsk2-sample.txt'),
    'utf8',
  );
  const crmFixturePath = join(
    __dirname,
    '../../../../test/fixtures/exam-import-hsk2-crm-blocks.txt',
  );
  const crmFixture = readFileSync(crmFixturePath, 'utf8');

  it('parses the legacy HSK2 control fixture (5 blocks / 43 items)', () => {
    const result = parseExamTxt(legacyFixture);
    expect(result.format).toBe('legacy');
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

  it('parses the CRM block HSK2 fixture without changing the source text', () => {
    const original = crmFixture;
    const result = parseExamTxt(crmFixture);
    expect(crmFixture).toBe(original);
    expect(readFileSync(crmFixturePath, 'utf8')).toBe(original);

    expect(result.format).toBe('crm_blocks');
    expect(result.errors).toEqual([]);
    expect(result.stats.blockCount).toBe(5);
    expect(result.stats.itemCount).toBe(74);
    expect(result.blocks.map((block) => block.kind)).toEqual([
      'single_choice',
      'sentence_build',
      'error_correction',
      'translation',
      'reading',
    ]);
    expect(result.blocks.map((block) => block.items.length)).toEqual([
      20, 10, 20, 14, 10,
    ]);

    const firstChoices = result.blocks[0].items.map((item) =>
      item.choices?.find((choice) => choice.isCorrect)?.label,
    );
    expect(firstChoices).toEqual([
      'C',
      'A',
      'D',
      'B',
      'D',
      'B',
      'E',
      'C',
      'A',
      'C',
      'A',
      'D',
      'B',
      'E',
      'B',
      'E',
      'C',
      'A',
      'D',
      'A',
    ]);
    expect(result.blocks[0].items[0].stem).toBe(
      '这条________太长了，我想试试短的。',
    );
    expect(result.blocks[0].items[0].choices).toHaveLength(5);
    expect(result.blocks[0].answerType).toBe('Один ответ');

    expect(result.blocks[1].items[0].stem).toBe(
      '你 / 这家 / 去 / 吗 / 过 / 商场',
    );
    expect(result.blocks[1].items[0].parts).toEqual([
      '你',
      '这家',
      '去',
      '吗',
      '过',
      '商场',
    ]);
    expect(result.blocks[1].items[0].answerKey).toBe('你去过这家商场吗？');
    expect(result.blocks[1].items[0].choices).toBeUndefined();

    expect(result.blocks[2].items[2].stem).toContain(
      '（Сохраните 因为 и выразите следствие.）',
    );
    expect(result.blocks[2].items[2].notes).toContain('Сохраните 因为');
    expect(result.blocks[2].items[8].answerAlternatives).toEqual([
      '她拿来了一份礼物。',
      '她拿了一份礼物来。',
    ]);

    expect(result.blocks[3].items[0].stem).toBe(
      'Ты когда-нибудь примерял эти брюки?（过）',
    );
    expect(result.blocks[3].items[0].grammarHint).toBe('过');
    expect(result.blocks[3].items[1].answerKey).toBe(
      '我没穿过白色的裤子。／我从来没穿过白色的裤子。',
    );
    expect(result.blocks[3].items[1].answerAlternatives).toEqual([
      '我没穿过白色的裤子。',
      '我从来没穿过白色的裤子。',
    ]);

    const reading = result.blocks[4];
    expect(reading.readingPassages).toHaveLength(2);
    expect(reading.readingPassages?.[0].titleZh).toBe('去小雨家过生日');
    expect(reading.readingPassages?.[0].titleRu).toBe(
      'День рождения у Сяоюй дома',
    );
    expect(reading.readingPassages?.[0].text).toContain('今天是小雨的生日。');
    expect(reading.readingPassages?.[0].text).toContain(
      '大家一起吃了蛋糕、水果什么的。',
    );
    expect(reading.readingPassages?.[0].items).toHaveLength(5);
    expect(reading.readingPassages?.[1].titleZh).toBe('下课后的比赛');
    expect(reading.readingPassages?.[1].text).toContain(
      '周五，小明一下课就从教室往操场跑。',
    );
    expect(reading.readingPassages?.[1].items).toHaveLength(5);
    expect(reading.readingPassages?.[0].items[1].answerAlternatives).toEqual([
      '因为小雨喜欢绿色。',
      '因为绿色的更便宜，小雨也喜欢绿色。',
    ]);
    expect(reading.items[0].stem).toBe('小林先去哪儿买礼物？');
    expect(reading.items[5].stem).toBe('小明一下课就往哪儿跑？');
  });

  it('reports empty file', () => {
    const result = parseExamTxt('   \n  ');
    expect(result.errors.some((e) => e.includes('пуст'))).toBe(true);
  });

  it('flags missing correct answer in the legacy format', () => {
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

  it('explains CRM format errors with block, question and line', () => {
    const result = parseExamTxt(`[БЛОК 1]
Тип блока: Тест
Тип ответа: Один ответ
Название: Проверка ошибок

1. 问题
A. 一
B. 二
`);
    expect(result.errors.some((e) => e.includes('Блок 1'))).toBe(true);
    expect(result.errors.some((e) => e.includes('вопрос 1'))).toBe(true);
    expect(result.errors.some((e) => e.includes('строка'))).toBe(true);
    expect(result.errors.some((e) => e.includes('правильный ответ'))).toBe(true);
    expect(result.errors.join(' ')).not.toBe('неправильный формат');
  });

  it('rejects several correct answers when the CRM type is single answer', () => {
    const result = parseExamTxt(`[БЛОК 2]
Тип блока: Тест
Тип ответа: Один ответ
Название: Несколько плюсов

1. 问题
+A. 一
+B. 二
`);
    expect(
      result.errors.some(
        (e) => e.includes('Блок 2') && e.includes('несколько правильных'),
      ),
    ).toBe(true);
  });

  it('keeps Chinese characters and alternative translation keys', () => {
    const result = parseExamTxt(`[БЛОК 4]
Тип блока: Тест
Тип ответа: Развёрнутый ответ
Название: Переведите на китайский, используя указанные конструкции.

1. Я никогда не носила белые брюки.（没……过）
Ключ для проверки: 我没穿过白色的裤子。／我从来没穿过白色的裤子。
`);
    expect(result.errors).toEqual([]);
    expect(result.blocks[0].kind).toBe('translation');
    expect(result.blocks[0].items[0].stem).toContain('（没……过）');
    expect(result.blocks[0].items[0].answerAlternatives).toEqual([
      '我没穿过白色的裤子。',
      '我从来没穿过白色的裤子。',
    ]);
  });
});
