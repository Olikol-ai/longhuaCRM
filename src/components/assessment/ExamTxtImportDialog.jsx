import { useMemo, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { api } from '@/api';
import { snakeToCamel } from '@/api/domain-client';
import {
  Badge,
  Button,
  Caption,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
  iconSize,
} from '@/design-system';
import { toast } from '@/components/ui/use-toast';

function keysToCamel(value) {
  if (Array.isArray(value)) return value.map((item) => keysToCamel(item));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [key, nested] of Object.entries(value)) {
      out[snakeToCamel(key)] = keysToCamel(nested);
    }
    return out;
  }
  return value;
}

const KIND_LABEL = {
  single_choice: 'Тест (один ответ)',
  sentence_build: 'Составление предложения',
  error_correction: 'Исправление ошибок',
  translation: 'Перевод',
  reading: 'Чтение',
};

function titleFromFileName(fileName) {
  return String(fileName || '')
    .replace(/\.txt$/i, '')
    .replace(/_/g, ' ')
    .trim();
}

function itemAlternatives(item) {
  if (Array.isArray(item.answerAlternatives) && item.answerAlternatives.length) {
    return item.answerAlternatives;
  }
  const key = item.answerKey || '';
  return key
    .split('／')
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Teacher-facing TXT → Assessment exam import with preview/edit.
 */
export default function ExamTxtImportDialog({ open, onOpenChange, onCreated }) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [draft, setDraft] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const criticalErrors = useMemo(() => {
    if (!draft) return [];
    return Array.isArray(draft.errors) ? draft.errors : [];
  }, [draft]);

  const recognizedFully = Boolean(draft) && criticalErrors.length === 0;

  const reset = () => {
    setRawText('');
    setFileName('');
    setDraft(null);
    setError('');
  };

  const handleFile = async (file) => {
    if (!file) return;
    setFileName(file.name);
    setError('');
    try {
      const text = await file.text();
      setRawText(text);
    } catch (err) {
      setError(err?.message || 'Не удалось прочитать файл');
    }
  };

  const handleParse = async () => {
    if (!rawText.trim()) {
      setError('Загрузите TXT-файл или вставьте текст');
      return;
    }
    setParsing(true);
    setError('');
    try {
      const parsed = keysToCamel(await api.assessment.parseExamTxt(rawText));
      if (
        fileName &&
        (!parsed.examTitle || parsed.examTitle === 'Импортированный экзамен')
      ) {
        parsed.examTitle = titleFromFileName(fileName) || parsed.examTitle;
      }
      setDraft(parsed);
      if (parsed?.errors?.length) {
        toast({
          title: 'Файл распознан частично',
          description: 'Исправьте ошибки в предпросмотре перед созданием экзамена.',
          variant: 'destructive',
        });
      }
    } catch (err) {
      setError(err?.message || 'Не удалось распознать файл');
      setDraft(null);
    } finally {
      setParsing(false);
    }
  };

  const updateExamMeta = (field, value) => {
    setDraft((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const updateBlock = (blockIndex, patch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const blocks = prev.blocks.map((block, index) =>
        index === blockIndex ? { ...block, ...patch } : block,
      );
      return { ...prev, blocks };
    });
  };

  const updateItem = (blockIndex, itemIndex, patch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const blocks = prev.blocks.map((block, bi) => {
        if (bi !== blockIndex) return block;
        const items = (block.items || []).map((item, ii) =>
          ii === itemIndex ? { ...item, ...patch } : item,
        );
        return { ...block, items };
      });
      return { ...prev, blocks };
    });
  };

  const updatePassage = (blockIndex, passageIndex, patch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const blocks = prev.blocks.map((block, bi) => {
        if (bi !== blockIndex) return block;
        const readingPassages = (block.readingPassages || []).map((passage, pi) =>
          pi === passageIndex ? { ...passage, ...patch } : passage,
        );
        return {
          ...block,
          readingPassages,
          readingText:
            readingPassages.length === 1
              ? readingPassages[0].text
              : readingPassages.map((passage) => passage.text).join('\n\n'),
        };
      });
      return { ...prev, blocks };
    });
  };

  const updatePassageItem = (blockIndex, passageIndex, itemIndex, patch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const blocks = prev.blocks.map((block, bi) => {
        if (bi !== blockIndex) return block;
        const readingPassages = (block.readingPassages || []).map((passage, pi) => {
          if (pi !== passageIndex) return passage;
          const items = (passage.items || []).map((item, ii) =>
            ii === itemIndex ? { ...item, ...patch } : item,
          );
          return { ...passage, items };
        });
        return {
          ...block,
          readingPassages,
          items: readingPassages.flatMap((passage) => passage.items || []),
        };
      });
      return { ...prev, blocks };
    });
  };

  const removeItem = (blockIndex, itemIndex) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const blocks = prev.blocks.map((block, bi) => {
        if (bi !== blockIndex) return block;
        return {
          ...block,
          items: (block.items || []).filter((_, ii) => ii !== itemIndex),
        };
      });
      return { ...prev, blocks };
    });
  };

  const moveBlock = (from, to) => {
    setDraft((prev) => {
      if (!prev) return prev;
      if (to < 0 || to >= prev.blocks.length) return prev;
      const blocks = [...prev.blocks];
      const [row] = blocks.splice(from, 1);
      blocks.splice(to, 0, row);
      return {
        ...prev,
        blocks: blocks.map((block, index) => ({ ...block, order: index + 1 })),
      };
    });
  };

  const handleCommit = async () => {
    if (!draft) return;
    if (criticalErrors.length) {
      setError('Устраните критические ошибки перед созданием экзамена');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await api.assessment.commitExamTxt({
        examTitle: draft.examTitle,
        examDescription: draft.examDescription,
        blocks: draft.blocks,
      });
      toast({
        title: 'Экзамен создан',
        description: result?.exam_name || result?.examName || 'Готово',
      });
      onCreated?.(result);
      reset();
      onOpenChange(false);
    } catch (err) {
      const details = err?.data?.errors || err?.data?.message;
      setError(
        Array.isArray(details)
          ? details.join('; ')
          : err?.message || 'Не удалось создать экзамен',
      );
    } finally {
      setSaving(false);
    }
  };

  const renderItemEditor = (block, blockIndex, item, itemIndex, onPatch, onRemove) => (
    <div
      key={item.id || itemIndex}
      className="rounded border bg-muted/30 p-2 space-y-1"
    >
      <div className="flex justify-between gap-2">
        <Label>
          Вопрос {item.order}
          {item.sourceLine ? ` · строка ${item.sourceLine}` : ''}
        </Label>
        {onRemove ? (
          <Button type="button" size="sm" intent="ghost" onClick={onRemove}>
            Удалить из черновика
          </Button>
        ) : null}
      </div>
      <Textarea
        value={item.stem || ''}
        onChange={(event) => onPatch({ stem: event.target.value })}
      />
      {item.parts?.length ? (
        <Caption>Части: {item.parts.join(' / ')}</Caption>
      ) : null}
      {item.notes ? <Caption>Пояснение: {item.notes}</Caption> : null}
      {block.kind !== 'single_choice' && (
        <>
          <Input
            value={item.answerKey || ''}
            onChange={(event) => {
              const answerKey = event.target.value;
              onPatch({
                answerKey,
                answerAlternatives: answerKey
                  .split('／')
                  .map((part) => part.trim())
                  .filter(Boolean),
              });
            }}
            placeholder="Ключ проверки"
          />
          {itemAlternatives(item).length > 1 ? (
            <Caption>
              Допустимые ответы: {itemAlternatives(item).join(' / ')}
            </Caption>
          ) : item.answerKey ? (
            <Caption>Ключ: {item.answerKey}</Caption>
          ) : null}
        </>
      )}
      {block.kind === 'single_choice' && (
        <div className="space-y-1">
          {(item.choices || []).map((choice, choiceIndex) => (
            <label
              key={`${choice.label}-${choiceIndex}`}
              className="flex items-center gap-2 text-sm"
            >
              <input
                type="radio"
                name={`correct-${blockIndex}-${item.id || itemIndex}`}
                checked={Boolean(choice.isCorrect)}
                onChange={() => {
                  const choices = (item.choices || []).map((row, idx) => ({
                    ...row,
                    isCorrect: idx === choiceIndex,
                  }));
                  onPatch({ choices });
                }}
              />
              <span className="font-medium w-5">{choice.label}</span>
              <span>{choice.text}</span>
              {choice.isCorrect ? (
                <Badge tone="success">верный</Badge>
              ) : null}
            </label>
          ))}
        </div>
      )}
      {(item.errors || []).map((msg) => (
        <p key={msg} className="text-xs text-red-700">
          {msg}
        </p>
      ))}
    </div>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Импортировать экзамен из TXT</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Файл .txt (UTF-8)</Label>
            <Input
              type="file"
              accept=".txt,text/plain"
              onChange={(event) => handleFile(event.target.files?.[0])}
            />
            {fileName && <Caption>{fileName}</Caption>}
          </div>

          <div className="space-y-2">
            <Label>Или вставьте текст</Label>
            <Textarea
              value={rawText}
              onChange={(event) => setRawText(event.target.value)}
              placeholder={'[БЛОК 1]\nТип блока: Тест\nТип ответа: Один ответ\n\nили\n\n=== ЭКЗАМЕН ==='}
            />
          </div>

          <Button type="button" onClick={handleParse} disabled={parsing}>
            {parsing ? (
              <Loader2 className={`${iconSize.sm} animate-spin mr-2`} />
            ) : (
              <Upload className={`${iconSize.sm} mr-2`} />
            )}
            Распознать
          </Button>

          {error && <p className="text-sm text-red-600">{error}</p>}

          {draft && (
            <div className="space-y-4 border rounded-lg p-3">
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <Label>Название экзамена</Label>
                  <Input
                    value={draft.examTitle || ''}
                    onChange={(event) => updateExamMeta('examTitle', event.target.value)}
                  />
                </div>
                <div>
                  <Label>Описание</Label>
                  <Input
                    value={draft.examDescription || ''}
                    onChange={(event) =>
                      updateExamMeta('examDescription', event.target.value)
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-sm">
                  Формат:{' '}
                  {draft.format === 'crm_blocks'
                    ? 'блоки LONGHUA CRM'
                    : 'прежний TXT-формат'}
                </p>
                <p className="text-sm text-muted-foreground">
                  Блоков: {draft.stats?.blockCount ?? draft.blocks?.length} · заданий:{' '}
                  {draft.stats?.itemCount ?? '—'}
                  {draft.stats?.readingPassageCount
                    ? ` · текстов для чтения: ${draft.stats.readingPassageCount}`
                    : ''}
                </p>
                {recognizedFully ? (
                  <p className="text-sm text-emerald-700">
                    Файл распознан полностью. Проверьте блоки и ключи перед созданием экзамена.
                  </p>
                ) : (
                  <p className="text-sm text-red-700">
                    Файл распознан частично. Создание экзамена недоступно, пока есть ошибки.
                  </p>
                )}
              </div>

              {criticalErrors.length > 0 && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 space-y-1">
                  <p className="font-medium">Ошибки распознавания</p>
                  {criticalErrors.map((msg) => (
                    <p key={msg}>• {msg}</p>
                  ))}
                </div>
              )}

              {(draft.warnings || []).map((msg) => (
                <p key={msg} className="text-xs text-amber-700">
                  ⚠ {msg}
                </p>
              ))}

              {(draft.blocks || []).map((block, bi) => (
                <div key={block.id || bi} className="rounded-md border p-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 justify-between">
                    <p className="font-medium">
                      Блок {block.order}: {KIND_LABEL[block.kind] || block.kind}
                    </p>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        size="sm"
                        intent="outline"
                        onClick={() => moveBlock(bi, bi - 1)}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        intent="outline"
                        onClick={() => moveBlock(bi, bi + 1)}
                      >
                        ↓
                      </Button>
                    </div>
                  </div>
                  <Caption>
                    Тип ответа: {block.answerType || 'не указан'} · вопросов:{' '}
                    {(block.items || []).length}
                    {block.blockTypeLabel ? ` · тип блока: ${block.blockTypeLabel}` : ''}
                  </Caption>
                  <Input
                    value={block.title || ''}
                    onChange={(event) => updateBlock(bi, { title: event.target.value })}
                    placeholder="Название блока"
                  />
                  <Input
                    value={block.instructions || ''}
                    onChange={(event) =>
                      updateBlock(bi, { instructions: event.target.value })
                    }
                    placeholder="Инструкция"
                  />

                  {block.kind === 'reading' && (block.readingPassages || []).length > 0
                    ? (block.readingPassages || []).map((passage, pi) => (
                        <div key={passage.id || pi} className="rounded border p-2 space-y-2">
                          <p className="text-sm font-medium">
                            Текст {passage.order}: {passage.title}
                          </p>
                          {passage.titleZh || passage.titleRu ? (
                            <Caption>
                              {[passage.titleZh, passage.titleRu].filter(Boolean).join(' — ')}
                            </Caption>
                          ) : null}
                          <Textarea
                            value={passage.text || ''}
                            onChange={(event) =>
                              updatePassage(bi, pi, { text: event.target.value })
                            }
                          />
                          <Caption>
                            Вопросов к тексту: {(passage.items || []).length}
                          </Caption>
                          {(passage.items || []).map((item, ii) =>
                            renderItemEditor(
                              block,
                              bi,
                              item,
                              ii,
                              (patch) => updatePassageItem(bi, pi, ii, patch),
                            ),
                          )}
                        </div>
                      ))
                    : null}

                  {block.kind === 'reading' && !(block.readingPassages || []).length ? (
                    <Textarea
                      value={block.readingText || ''}
                      onChange={(event) =>
                        updateBlock(bi, { readingText: event.target.value })
                      }
                      placeholder="Текст для чтения"
                    />
                  ) : null}

                  {block.kind !== 'reading' || !(block.readingPassages || []).length
                    ? (block.items || []).map((item, ii) =>
                        renderItemEditor(
                          block,
                          bi,
                          item,
                          ii,
                          (patch) => updateItem(bi, ii, patch),
                          () => removeItem(bi, ii),
                        ),
                      )
                    : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            intent="outline"
            onClick={() => {
              reset();
              onOpenChange(false);
            }}
          >
            Отмена
          </Button>
          <Button
            type="button"
            onClick={handleCommit}
            disabled={!draft || saving || criticalErrors.length > 0}
          >
            {saving && <Loader2 className={`${iconSize.sm} animate-spin mr-2`} />}
            Создать экзамен
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
