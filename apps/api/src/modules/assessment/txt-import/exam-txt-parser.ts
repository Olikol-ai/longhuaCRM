import {
  isCrmBlockExamTxt,
  parseCrmBlockExamTxt,
} from './exam-txt-crm-parser';
import {
  ExamTxtBlock,
  ExamTxtBlockKind,
  ExamTxtChoice,
  ExamTxtItem,
  ExamTxtParseResult,
} from './exam-txt-types';

const BLOCK_HEADER_RE =
  /^===\s*БЛОК\s+(\d+)\s*(?:\|\s*([^=]+?))?\s*===\s*$/i;
const EXAM_HEADER_RE = /^===\s*ЭКЗАМЕН\s*===\s*$/i;
const ITEM_START_RE = /^(\d+)[.)]\s*(.+)$/;
const CHOICE_RE = /^(\+)?\s*([A-Ea-e])[.)]\s*(.*)$/;
const KEY_RE = /^(?:ключ|правильный ответ|ответ)\s*[:：]\s*(.+)$/i;
const TITLE_RE = /^название\s*[:：]\s*(.+)$/i;
const DESC_RE = /^описание\s*[:：]\s*(.+)$/i;
const INSTR_RE = /^инструкция\s*[:：]\s*(.+)$/i;
const TEXT_RE = /^текст\s*[:：]\s*(.*)$/i;
const TYPE_RE = /^тип\s*[:：]\s*(.+)$/i;

const KIND_ALIASES: Record<string, ExamTxtBlockKind> = {
  single_choice: 'single_choice',
  test: 'single_choice',
  choice: 'single_choice',
  quiz: 'single_choice',
  тест: 'single_choice',
  выбор: 'single_choice',
  'выбор ответа': 'single_choice',
  sentence_build: 'sentence_build',
  sentence: 'sentence_build',
  составление: 'sentence_build',
  'составление предложения': 'sentence_build',
  error_correction: 'error_correction',
  correction: 'error_correction',
  исправление: 'error_correction',
  'исправление ошибок': 'error_correction',
  translation: 'translation',
  перевод: 'translation',
  'перевод на китайский': 'translation',
  reading: 'reading',
  чтение: 'reading',
};

function normalizeKind(raw: string | null | undefined): ExamTxtBlockKind | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  return KIND_ALIASES[key] ?? null;
}

function newId(prefix: string, n: number): string {
  return `${prefix}_${n}`;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function splitLines(raw: string): string[] {
  return stripBom(raw).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

function extractGrammarHint(stem: string): { stem: string; hint: string | null } {
  const match = /\(([^)]+)\)\s*$/.exec(stem);
  if (!match) return { stem, hint: null };
  const hint = match[1].trim();
  if (!hint) return { stem, hint: null };
  return { stem: stem.slice(0, match.index).trim(), hint };
}

function finalizeItem(item: ExamTxtItem, kind: ExamTxtBlockKind): void {
  if (kind === 'single_choice') {
    const choices = item.choices ?? [];
    if (choices.length < 2) {
      item.errors.push('Нужно минимум два варианта ответа');
    }
    const correct = choices.filter((c) => c.isCorrect);
    if (correct.length === 0) {
      item.errors.push('Не отмечен правильный ответ (используйте + перед вариантом или строку «Ключ:»)');
    } else if (correct.length > 1) {
      item.errors.push('Отмечено несколько правильных ответов — допустим только один');
    }
    if (!item.stem.trim()) item.errors.push('Пустой текст вопроса');
    return;
  }

  if (!item.stem.trim()) item.errors.push('Пустой текст задания');
  if (!item.answerKey?.trim()) {
    item.errors.push('Нет ключа проверки (строка «Ключ: …»)');
  }
}

function finalizeBlock(block: ExamTxtBlock): void {
  if (!block.title.trim()) {
    block.warnings.push('У блока нет названия — будет использовано имя по умолчанию');
    block.title = `Блок ${block.order}`;
  }
  if (block.kind === 'reading' && !block.readingText?.trim()) {
    block.errors.push('В блоке чтения отсутствует текст');
  }
  if (block.items.length === 0) {
    block.errors.push('В блоке нет заданий');
  }
  for (const item of block.items) {
    finalizeItem(item, block.kind);
    block.errors.push(...item.errors.map((e) => `Задание ${item.order}: ${e}`));
    block.warnings.push(...item.warnings.map((w) => `Задание ${item.order}: ${w}`));
  }
}

/**
 * Parse LONGHUA exam TXT into a structured draft.
 * Supports the legacy «=== БЛОК N ===» format and the CRM «[БЛОК N]» format.
 */
export function parseExamTxt(raw: string): ExamTxtParseResult {
  const text = String(raw ?? '');
  if (isCrmBlockExamTxt(text)) {
    return parseCrmBlockExamTxt(text);
  }
  return parseLegacyExamTxt(text);
}

function parseLegacyExamTxt(raw: string): ExamTxtParseResult {
  const lines = splitLines(String(raw ?? ''));
  const result: ExamTxtParseResult = {
    format: 'legacy',
    examTitle: 'Импортированный экзамен',
    examDescription: null,
    blocks: [],
    warnings: [],
    errors: [],
    stats: {
      blockCount: 0,
      itemCount: 0,
      singleChoiceCount: 0,
      freeTextCount: 0,
      readingQuestionCount: 0,
    },
  };

  if (!lines.some((l) => l.trim())) {
    result.errors.push('Файл пуст');
    return result;
  }

  let mode: 'meta' | 'block' = 'meta';
  let current: ExamTxtBlock | null = null;
  let currentItem: ExamTxtItem | null = null;
  let readingTextMode = false;
  let itemCounter = 0;
  let blockCounter = 0;

  const flushItem = () => {
    if (current && currentItem) {
      current.items.push(currentItem);
      currentItem = null;
    }
  };

  const flushBlock = () => {
    flushItem();
    if (current) {
      finalizeBlock(current);
      result.blocks.push(current);
      current = null;
    }
    readingTextMode = false;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const line = rawLine.trim();

    if (EXAM_HEADER_RE.test(line)) {
      flushBlock();
      mode = 'meta';
      continue;
    }

    const blockMatch = BLOCK_HEADER_RE.exec(line);
    if (blockMatch) {
      flushBlock();
      blockCounter += 1;
      const order = Number(blockMatch[1]) || blockCounter;
      const kindFromHeader = normalizeKind(blockMatch[2]);
      current = {
        id: newId('block', blockCounter),
        order,
        kind: kindFromHeader || 'single_choice',
        title: '',
        instructions: null,
        readingText: null,
        items: [],
        warnings: [],
        errors: [],
      };
      if (!kindFromHeader && blockMatch[2]) {
        current.warnings.push(`Неизвестный тип «${blockMatch[2].trim()}» — использован single_choice`);
      } else if (!kindFromHeader) {
        current.warnings.push('Тип блока не указан в заголовке — по умолчанию single_choice');
      }
      mode = 'block';
      continue;
    }

    if (!line) {
      if (readingTextMode && current) {
        current.readingText = `${current.readingText || ''}\n`;
      }
      continue;
    }

    if (mode === 'meta') {
      const title = TITLE_RE.exec(line);
      if (title) {
        result.examTitle = title[1].trim();
        continue;
      }
      const desc = DESC_RE.exec(line);
      if (desc) {
        result.examDescription = desc[1].trim();
        continue;
      }
      // Ignore unknown meta lines as soft warnings once.
      continue;
    }

    if (!current) continue;

    const typeMatch = TYPE_RE.exec(line);
    if (typeMatch) {
      const kind = normalizeKind(typeMatch[1]);
      if (kind) current.kind = kind;
      else current.warnings.push(`Неизвестный тип блока: ${typeMatch[1]}`);
      continue;
    }

    const titleMatch = TITLE_RE.exec(line);
    if (titleMatch) {
      current.title = titleMatch[1].trim();
      readingTextMode = false;
      continue;
    }

    const instrMatch = INSTR_RE.exec(line);
    if (instrMatch) {
      current.instructions = instrMatch[1].trim();
      readingTextMode = false;
      continue;
    }

    const textMatch = TEXT_RE.exec(line);
    if (textMatch) {
      readingTextMode = true;
      current.readingText = textMatch[1] || '';
      continue;
    }

    if (readingTextMode) {
      const itemProbe = ITEM_START_RE.exec(line);
      const keyProbe = KEY_RE.exec(line);
      if (itemProbe || keyProbe || CHOICE_RE.test(line)) {
        readingTextMode = false;
      } else {
        current.readingText = `${(current.readingText || '').replace(/\s+$/, '')}\n${rawLine}`.trim();
        continue;
      }
    }

    const itemMatch = ITEM_START_RE.exec(line);
    if (itemMatch) {
      flushItem();
      itemCounter += 1;
      const { stem, hint } = extractGrammarHint(itemMatch[2].trim());
      currentItem = {
        id: newId('item', itemCounter),
        order: Number(itemMatch[1]) || current.items.length + 1,
        stem,
        choices: current.kind === 'single_choice' ? [] : undefined,
        answerKey: null,
        grammarHint: hint,
        warnings: [],
        errors: [],
      };
      continue;
    }

    const keyMatch = KEY_RE.exec(line);
    if (keyMatch) {
      const key = keyMatch[1].trim();
      if (!currentItem) {
        current.warnings.push(`Ключ без задания: ${key}`);
        continue;
      }
      // Support "Ключ: C" for single choice
      if (current.kind === 'single_choice' && /^[A-Ea-e]$/.test(key)) {
        const label = key.toUpperCase();
        for (const c of currentItem.choices || []) {
          c.isCorrect = c.label === label;
        }
        if (!(currentItem.choices || []).some((c) => c.label === label)) {
          currentItem.errors.push(`Ключ указывает на вариант ${label}, которого нет`);
        }
      } else {
        currentItem.answerKey = key;
        if (current.kind === 'single_choice' && currentItem.choices?.length) {
          // Try match by full text
          let matched = false;
          for (const c of currentItem.choices) {
            if (c.text.trim() === key) {
              c.isCorrect = true;
              matched = true;
            } else if (matched) {
              // keep others
            }
          }
        }
      }
      continue;
    }

    const choiceMatch = CHOICE_RE.exec(line);
    if (choiceMatch && currentItem) {
      if (current.kind !== 'single_choice') {
        currentItem.warnings.push('Вариант ответа встретился вне блока теста');
      }
      const isCorrect = Boolean(choiceMatch[1]);
      const label = choiceMatch[2].toUpperCase();
      const text = choiceMatch[3].trim();
      const choice: ExamTxtChoice = { label, text, isCorrect };
      if (!currentItem.choices) currentItem.choices = [];
      currentItem.choices.push(choice);
      continue;
    }

    // Continuation of stem / reading / free text
    if (currentItem) {
      currentItem.stem = `${currentItem.stem}\n${rawLine}`.trim();
    } else if (current.kind === 'reading') {
      current.readingText = `${current.readingText || ''}\n${rawLine}`.trim();
    } else {
      current.warnings.push(`Строка вне задания проигнорирована: ${line.slice(0, 80)}`);
    }
  }

  flushBlock();

  if (result.blocks.length === 0) {
    result.errors.push(
      'Не найден ни один блок. Ожидается заголовок вида «=== БЛОК 1 | single_choice ===» или «[БЛОК 1]»',
    );
  }

  let itemCount = 0;
  let singleChoiceCount = 0;
  let freeTextCount = 0;
  let readingQuestionCount = 0;
  for (const block of result.blocks) {
    itemCount += block.items.length;
    if (block.kind === 'single_choice') singleChoiceCount += block.items.length;
    else if (block.kind === 'reading') readingQuestionCount += block.items.length;
    else freeTextCount += block.items.length;
    result.errors.push(...block.errors);
    result.warnings.push(...block.warnings);
  }

  result.stats = {
    blockCount: result.blocks.length,
    itemCount,
    singleChoiceCount,
    freeTextCount,
    readingQuestionCount,
  };

  return result;
}

export function validateExamTxtDraft(draft: ExamTxtParseResult): string[] {
  const critical = [...draft.errors];
  if (!draft.examTitle?.trim()) critical.push('Укажите название экзамена');
  if (!draft.blocks.length) critical.push('Нет блоков для сохранения');
  return [...new Set(critical)];
}

export { splitAnswerAlternatives } from './exam-txt-crm-parser';
