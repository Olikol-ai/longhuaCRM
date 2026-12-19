import {
  ExamTxtBlock,
  ExamTxtBlockKind,
  ExamTxtChoice,
  ExamTxtItem,
  ExamTxtParseResult,
  ExamTxtReadingPassage,
} from './exam-txt-types';

const BLOCK_HEADER_RE = /^\[БЛОК\s+(\d+)\]$/i;
const PASSAGE_HEADER_RE = /^\[ТЕКСТ\s+(\d+)\]$/i;
const BLOCK_TYPE_RE = /^тип\s+блока\s*[:：]\s*(.+)$/i;
const ANSWER_TYPE_RE = /^тип\s+ответа\s*[:：]\s*(.+)$/i;
const TITLE_RE = /^название\s*[:：]\s*(.+)$/i;
const PASSAGE_TITLE_RE = /^название\s+текста\s*[:：]\s*(.+)$/i;
const PASSAGE_TEXT_RE = /^текст\s+для\s+чтения\s*[:：]\s*(.*)$/i;
const EXAM_TITLE_RE = /^(?:название\s+экзамена|экзамен)\s*[:：]\s*(.+)$/i;
const ITEM_START_RE = /^(\d+)[.)]\s*(.*)$/;
const CHOICE_RE = /^([+＋])?\s*([A-Za-z])[.)．、]\s*(.*)$/;
const KEY_RE =
  /^(?:ключ(?:\s+для\s+проверки)?|правильный\s+ответ|ответ)\s*[:：]\s*(.*)$/i;

const KIND_ALIASES: Record<string, ExamTxtBlockKind> = {
  single_choice: 'single_choice',
  test: 'single_choice',
  quiz: 'single_choice',
  тест: 'single_choice',
  выбор: 'single_choice',
  'выбор ответа': 'single_choice',
  sentence_build: 'sentence_build',
  составление: 'sentence_build',
  'составление предложения': 'sentence_build',
  error_correction: 'error_correction',
  исправление: 'error_correction',
  'исправление ошибок': 'error_correction',
  translation: 'translation',
  перевод: 'translation',
  'перевод на китайский': 'translation',
  reading: 'reading',
  чтение: 'reading',
};

function newId(prefix: string, n: number): string {
  return `${prefix}_${n}`;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function splitExamTxtLines(raw: string): string[] {
  return stripBom(raw).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
}

export function isCrmBlockExamTxt(raw: string): boolean {
  return splitExamTxtLines(String(raw ?? '')).some((line) =>
    BLOCK_HEADER_RE.test(line.trim()),
  );
}

export function splitAnswerAlternatives(key: string): string[] {
  return key
    .split('／')
    .map((part) => part.trim())
    .filter(Boolean);
}

function normalizeLabel(raw: string | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function aliasKind(raw: string | null | undefined): ExamTxtBlockKind | null {
  const key = normalizeLabel(raw);
  return key ? KIND_ALIASES[key] ?? null : null;
}

function isSingleAnswerType(raw: string | null | undefined): boolean {
  const key = normalizeLabel(raw);
  return key === 'один ответ' || key === 'single' || key === 'single_choice';
}

function isExtendedAnswerType(raw: string | null | undefined): boolean {
  const key = normalizeLabel(raw);
  return (
    key === 'развёрнутый ответ' ||
    key === 'развернутый ответ' ||
    key === 'extended' ||
    key === 'free_text'
  );
}

function inferKindFromTitle(title: string): ExamTxtBlockKind | null {
  const key = normalizeLabel(title);
  if (!key) return null;
  if (
    key.includes('составьте предложение') ||
    key.includes('составление предложения') ||
    key.includes('составьте предложения')
  ) {
    return 'sentence_build';
  }
  if (key.includes('исправьте') || key.includes('исправление ошиб')) {
    return 'error_correction';
  }
  if (key.includes('переведите') || key.includes('перевод')) {
    return 'translation';
  }
  if (key.includes('прочитайте') || key.includes('чтение')) {
    return 'reading';
  }
  return null;
}

function looksLikeSentenceParts(stem: string): boolean {
  return stem.includes(' / ');
}

function extractParentheticalNotes(stem: string): {
  notes: string | null;
  grammarHint: string | null;
} {
  const notes: string[] = [];
  const re = /[（(]([^）)]+)[）)]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(stem))) {
    const value = match[1].trim();
    if (value) notes.push(value);
  }
  if (!notes.length) return { notes: null, grammarHint: null };
  const grammarHint =
    notes.find((note) => /[\u4e00-\u9fff…]/.test(note) && note.length <= 40) ??
    null;
  return { notes: notes.join('；'), grammarHint };
}

function splitPassageTitle(title: string): {
  titleZh: string | null;
  titleRu: string | null;
} {
  const parts = title.split(/\s+[—–-]\s+/);
  if (parts.length < 2) {
    return {
      titleZh: /[\u4e00-\u9fff]/.test(title) ? title : null,
      titleRu: /[\u4e00-\u9fff]/.test(title) ? null : title,
    };
  }
  return {
    titleZh: parts[0].trim() || null,
    titleRu: parts.slice(1).join(' — ').trim() || null,
  };
}

function location(blockOrder: number, itemOrder?: number, line?: number): string {
  const bits = [`Блок ${blockOrder}`];
  if (itemOrder != null) bits.push(`вопрос ${itemOrder}`);
  if (line != null) bits.push(`строка ${line}`);
  return bits.join(', ');
}

function finalizeChoiceItem(
  item: ExamTxtItem,
  block: ExamTxtBlock,
): void {
  const choices = item.choices ?? [];
  if (choices.length < 2) {
    item.errors.push(
      `${location(block.order, item.order, item.sourceLine)}: нужно минимум два варианта ответа`,
    );
  }
  const correct = choices.filter((choice) => choice.isCorrect);
  if (correct.length === 0) {
    item.errors.push(
      `${location(block.order, item.order, item.sourceLine)}: не отмечен правильный ответ. Поставьте «+» перед буквой верного варианта`,
    );
  } else if (correct.length > 1 && isSingleAnswerType(block.answerType)) {
    item.errors.push(
      `${location(block.order, item.order, item.sourceLine)}: отмечено несколько правильных ответов, а тип ответа — «Один ответ»`,
    );
  } else if (correct.length > 1) {
    item.errors.push(
      `${location(block.order, item.order, item.sourceLine)}: отмечено несколько правильных ответов — допустим только один`,
    );
  }
  if (!item.stem.trim()) {
    item.errors.push(
      `${location(block.order, item.order, item.sourceLine)}: пустой текст вопроса`,
    );
  }
}

function finalizeFreeTextItem(item: ExamTxtItem, block: ExamTxtBlock): void {
  if (!item.stem.trim()) {
    item.errors.push(
      `${location(block.order, item.order, item.sourceLine)}: пустой текст задания`,
    );
  }
  if (!item.answerKey?.trim()) {
    item.errors.push(
      `${location(block.order, item.order, item.sourceLine)}: нет ключа проверки (строка «Ключ для проверки: …»)`,
    );
  }
}

function resolveBlockKind(block: ExamTxtBlock): void {
  const fromType = aliasKind(block.blockTypeLabel);
  if (fromType === 'reading' || inferKindFromTitle(block.title) === 'reading') {
    block.kind = 'reading';
    return;
  }
  if (isSingleAnswerType(block.answerType)) {
    block.kind = 'single_choice';
    return;
  }
  if (fromType && fromType !== 'single_choice') {
    block.kind = fromType;
    return;
  }
  const fromTitle = inferKindFromTitle(block.title);
  if (fromTitle && fromTitle !== 'reading') {
    block.kind = fromTitle;
    return;
  }
  if (
    isExtendedAnswerType(block.answerType) &&
    block.items.some((item) => looksLikeSentenceParts(item.stem))
  ) {
    block.kind = 'sentence_build';
    return;
  }
  if (fromType === 'single_choice' && isExtendedAnswerType(block.answerType)) {
    block.errors.push(
      `${location(block.order, undefined, block.sourceLine)}: тип блока «Тест» с развёрнутым ответом, но не удалось определить вид задания по названию`,
    );
    block.kind = 'translation';
    return;
  }
  if (fromType) {
    block.kind = fromType;
    return;
  }
  if (block.blockTypeLabel) {
    block.errors.push(
      `${location(block.order, undefined, block.sourceLine)}: неизвестный тип блока «${block.blockTypeLabel}»`,
    );
  } else {
    block.errors.push(
      `${location(block.order, undefined, block.sourceLine)}: не указан тип блока (строка «Тип блока: …»)`,
    );
  }
}

function applyItemMetadata(item: ExamTxtItem, kind: ExamTxtBlockKind): void {
  const extracted = extractParentheticalNotes(item.stem);
  item.notes = extracted.notes;
  item.grammarHint = extracted.grammarHint;
  if (item.answerKey) {
    item.answerAlternatives = splitAnswerAlternatives(item.answerKey);
  }
  if (kind === 'sentence_build') {
    item.parts = item.stem
      .split(' / ')
      .map((part) => part.trim())
      .filter(Boolean);
  }
}

function finalizePassage(passage: ExamTxtReadingPassage, block: ExamTxtBlock): void {
  if (!passage.title.trim()) {
    passage.errors.push(
      `${location(block.order, undefined, passage.sourceLine)}: у текста ${passage.order} нет названия`,
    );
    passage.title = `Текст ${passage.order}`;
  }
  if (!passage.text.trim()) {
    passage.errors.push(
      `${location(block.order, undefined, passage.sourceLine)}: у текста ${passage.order} пустое содержание`,
    );
  }
  if (!passage.items.length) {
    passage.errors.push(
      `${location(block.order, undefined, passage.sourceLine)}: к тексту ${passage.order} не привязаны вопросы`,
    );
  }
  for (const item of passage.items) {
    applyItemMetadata(item, 'reading');
    finalizeFreeTextItem(item, block);
    passage.errors.push(...item.errors);
    passage.warnings.push(...item.warnings);
  }
}

function finalizeBlock(block: ExamTxtBlock): void {
  resolveBlockKind(block);
  if (!block.title.trim()) {
    block.warnings.push(
      `${location(block.order, undefined, block.sourceLine)}: нет названия — будет использовано имя по умолчанию`,
    );
    block.title = `Блок ${block.order}`;
  }
  if (!block.instructions) {
    block.instructions = block.title;
  }

  if (block.kind === 'reading') {
    const passages = block.readingPassages ?? [];
    if (!passages.length) {
      if (block.readingText?.trim()) {
        const fallback: ExamTxtReadingPassage = {
          id: `${block.id}_text_1`,
          order: 1,
          title: block.title,
          titleZh: null,
          titleRu: null,
          text: block.readingText,
          sourceLine: block.sourceLine,
          items: block.items,
          warnings: [],
          errors: [],
        };
        block.readingPassages = [fallback];
      } else {
        block.errors.push(
          `${location(block.order, undefined, block.sourceLine)}: в блоке чтения нет текста. Ожидается «[ТЕКСТ 1]» и «Текст для чтения: …»`,
        );
      }
    }
    for (const passage of block.readingPassages ?? []) {
      finalizePassage(passage, block);
      block.errors.push(...passage.errors);
      block.warnings.push(...passage.warnings);
    }
    block.items = (block.readingPassages ?? []).flatMap((passage) =>
      passage.items.map((item) => ({
        ...item,
        choices: item.choices ? item.choices.map((choice) => ({ ...choice })) : item.choices,
        answerAlternatives: item.answerAlternatives
          ? [...item.answerAlternatives]
          : item.answerAlternatives,
        parts: item.parts ? [...item.parts] : item.parts,
        warnings: [...item.warnings],
        errors: [...item.errors],
      })),
    );
    if (block.readingPassages?.length === 1) {
      block.readingText = block.readingPassages[0].text;
    } else if (block.readingPassages?.length) {
      block.readingText = block.readingPassages
        .map((passage) => passage.text)
        .join('\n\n');
    }
  } else {
    if (block.items.length === 0) {
      block.errors.push(
        `${location(block.order, undefined, block.sourceLine)}: в блоке нет заданий`,
      );
    }
    for (const item of block.items) {
      applyItemMetadata(item, block.kind);
      if (block.kind === 'single_choice') finalizeChoiceItem(item, block);
      else finalizeFreeTextItem(item, block);
      block.errors.push(...item.errors);
      block.warnings.push(...item.warnings);
    }
  }

  if (block.kind === 'single_choice' && !isSingleAnswerType(block.answerType) && block.answerType) {
    block.warnings.push(
      `${location(block.order, undefined, block.sourceLine)}: блок распознан как тест с одним ответом`,
    );
  }
}

function emptyResult(): ExamTxtParseResult {
  return {
    format: 'crm_blocks',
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
      readingPassageCount: 0,
    },
  };
}

/**
 * Parse LONGHUA CRM block TXT:
 * [БЛОК N] / Тип блока / Тип ответа / Название / вопросы.
 */
export function parseCrmBlockExamTxt(raw: string): ExamTxtParseResult {
  const lines = splitExamTxtLines(String(raw ?? ''));
  const result = emptyResult();

  if (!lines.some((line) => line.trim())) {
    result.errors.push('Файл пуст');
    return result;
  }

  const state: {
    block: ExamTxtBlock | null;
    item: ExamTxtItem | null;
    passage: ExamTxtReadingPassage | null;
  } = { block: null, item: null, passage: null };
  let passageTextMode = false;
  let itemCounter = 0;
  let blockCounter = 0;
  let passageCounter = 0;
  let lastContentTarget: 'stem' | 'choice' | 'key' | 'passage' | null = null;

  const flushItem = () => {
    if (!state.item || !state.block) return;
    if (state.passage) state.passage.items.push(state.item);
    else state.block.items.push(state.item);
    state.item = null;
    lastContentTarget = null;
  };

  const flushPassage = () => {
    flushItem();
    if (state.block && state.passage) {
      state.block.readingPassages = state.block.readingPassages ?? [];
      state.block.readingPassages.push(state.passage);
      state.passage = null;
    }
    passageTextMode = false;
  };

  const flushBlock = () => {
    flushPassage();
    if (state.block) {
      finalizeBlock(state.block);
      result.blocks.push(state.block);
      state.block = null;
    }
  };

  const startItem = (order: number, stem: string, lineNo: number) => {
    if (!state.block) return;
    flushItem();
    itemCounter += 1;
    state.item = {
      id: newId('item', itemCounter),
      order,
      stem,
      choices: isSingleAnswerType(state.block.answerType) ? [] : undefined,
      answerKey: null,
      answerAlternatives: [],
      grammarHint: null,
      notes: null,
      sourceLine: lineNo,
      warnings: [],
      errors: [],
    };
  };

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const line = rawLine.trim();
    const lineNo = i + 1;

    if (!line) continue;

    const examTitle = EXAM_TITLE_RE.exec(line);
    if (examTitle && !state.block) {
      result.examTitle = examTitle[1].trim();
      continue;
    }

    const blockMatch = BLOCK_HEADER_RE.exec(line);
    if (blockMatch) {
      flushBlock();
      blockCounter += 1;
      state.block = {
        id: newId('block', blockCounter),
        order: Number(blockMatch[1]) || blockCounter,
        kind: 'single_choice',
        title: '',
        instructions: null,
        answerType: null,
        blockTypeLabel: null,
        readingText: null,
        readingPassages: [],
        sourceLine: lineNo,
        items: [],
        warnings: [],
        errors: [],
      };
      continue;
    }

    if (!state.block) {
      result.warnings.push(
        `Строка ${lineNo}: текст до первого блока пропущен: ${line.slice(0, 80)}`,
      );
      continue;
    }

    const passageMatch = PASSAGE_HEADER_RE.exec(line);
    if (passageMatch) {
      flushPassage();
      passageCounter += 1;
      state.passage = {
        id: newId('passage', passageCounter),
        order: Number(passageMatch[1]) || (state.block.readingPassages?.length ?? 0) + 1,
        title: '',
        titleZh: null,
        titleRu: null,
        text: '',
        sourceLine: lineNo,
        items: [],
        warnings: [],
        errors: [],
      };
      continue;
    }

    const blockType = BLOCK_TYPE_RE.exec(line);
    if (blockType) {
      state.block.blockTypeLabel = blockType[1].trim();
      continue;
    }

    const answerType = ANSWER_TYPE_RE.exec(line);
    if (answerType) {
      state.block.answerType = answerType[1].trim();
      continue;
    }

    const passageTitle = PASSAGE_TITLE_RE.exec(line);
    if (passageTitle) {
      if (!state.passage) {
        state.block.errors.push(
          `${location(state.block.order, undefined, lineNo)}: название текста встретилось до маркера «[ТЕКСТ N]»`,
        );
        continue;
      }
      state.passage.title = passageTitle[1].trim();
      const split = splitPassageTitle(state.passage.title);
      state.passage.titleZh = split.titleZh;
      state.passage.titleRu = split.titleRu;
      passageTextMode = false;
      continue;
    }

    const passageText = PASSAGE_TEXT_RE.exec(line);
    if (passageText) {
      if (!state.passage) {
        state.block.errors.push(
          `${location(state.block.order, undefined, lineNo)}: текст для чтения встретился до маркера «[ТЕКСТ N]»`,
        );
        continue;
      }
      state.passage.text = passageText[1] ?? '';
      passageTextMode = true;
      lastContentTarget = 'passage';
      continue;
    }

    const titleMatch = TITLE_RE.exec(line);
    if (titleMatch) {
      state.block.title = titleMatch[1].trim();
      state.block.instructions = state.block.title;
      continue;
    }

    const itemMatch = ITEM_START_RE.exec(line);
    if (itemMatch) {
      if (
        state.passage == null &&
        (aliasKind(state.block.blockTypeLabel) === 'reading' ||
          inferKindFromTitle(state.block.title) === 'reading')
      ) {
        state.block.errors.push(
          `${location(state.block.order, Number(itemMatch[1]), lineNo)}: вопрос чтения появился до текста. Сначала укажите «[ТЕКСТ N]»`,
        );
      }
      startItem(Number(itemMatch[1]) || 0, itemMatch[2], lineNo);
      lastContentTarget = 'stem';
      continue;
    }

    const keyMatch = KEY_RE.exec(line);
    if (keyMatch) {
      if (!state.item) {
        state.block.errors.push(
          `${location(state.block.order, undefined, lineNo)}: ключ проверки указан без вопроса`,
        );
        continue;
      }
      if (state.item.answerKey) {
        state.item.errors.push(
          `${location(state.block.order, state.item.order, lineNo)}: повторный ключ проверки`,
        );
      }
      state.item.answerKey = keyMatch[1];
      lastContentTarget = 'key';
      continue;
    }

    const choiceMatch = CHOICE_RE.exec(line);
    if (choiceMatch && state.item) {
      const choice: ExamTxtChoice = {
        label: choiceMatch[2].toUpperCase(),
        text: choiceMatch[3],
        isCorrect: Boolean(choiceMatch[1]),
      };
      if (!state.item.choices) state.item.choices = [];
      state.item.choices.push(choice);
      lastContentTarget = 'choice';
      continue;
    }

    if (passageTextMode && state.passage && !state.item) {
      state.passage.text = state.passage.text
        ? `${state.passage.text}\n${rawLine}`
        : rawLine;
      lastContentTarget = 'passage';
      continue;
    }

    if (state.item && lastContentTarget === 'choice' && state.item.choices?.length) {
      const last = state.item.choices[state.item.choices.length - 1];
      last.text = `${last.text}\n${rawLine}`;
      continue;
    }

    if (state.item && lastContentTarget === 'key') {
      state.item.answerKey = `${state.item.answerKey ?? ''}\n${rawLine}`;
      continue;
    }

    if (state.item && lastContentTarget === 'stem') {
      state.item.stem = `${state.item.stem}\n${rawLine}`;
      continue;
    }

    state.block.warnings.push(
      `${location(state.block.order, state.item?.order, lineNo)}: строка не распознана: ${line.slice(0, 80)}`,
    );
  }

  flushBlock();

  if (result.blocks.length === 0) {
    result.errors.push(
      'Не найден ни один блок. Ожидается заголовок вида «[БЛОК 1]»',
    );
  }

  let itemCount = 0;
  let singleChoiceCount = 0;
  let freeTextCount = 0;
  let readingQuestionCount = 0;
  let readingPassageCount = 0;
  for (const block of result.blocks) {
    itemCount += block.items.length;
    if (block.kind === 'single_choice') singleChoiceCount += block.items.length;
    else if (block.kind === 'reading') {
      readingQuestionCount += block.items.length;
      readingPassageCount += block.readingPassages?.length ?? 0;
    } else freeTextCount += block.items.length;
    result.errors.push(...block.errors);
    result.warnings.push(...block.warnings);
  }

  result.stats = {
    blockCount: result.blocks.length,
    itemCount,
    singleChoiceCount,
    freeTextCount,
    readingQuestionCount,
    readingPassageCount,
  };

  return result;
}
