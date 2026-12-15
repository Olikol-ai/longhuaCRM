import { useMemo, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { snakeToCamel } from '@/api/domain-client';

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
      setDraft(parsed);
      if (parsed?.errors?.length) {
        toast({
          title: 'Есть ошибки распознавания',
          description: 'Исправьте их в предпросмотре перед созданием.',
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
      const blocks = prev.blocks.map((b, i) =>
        i === blockIndex ? { ...b, ...patch } : b,
      );
      return { ...prev, blocks };
    });
  };

  const updateItem = (blockIndex, itemIndex, patch) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const blocks = prev.blocks.map((b, bi) => {
        if (bi !== blockIndex) return b;
        const items = b.items.map((it, ii) =>
          ii === itemIndex ? { ...it, ...patch } : it,
        );
        return { ...b, items };
      });
      return { ...prev, blocks };
    });
  };

  const removeItem = (blockIndex, itemIndex) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const blocks = prev.blocks.map((b, bi) => {
        if (bi !== blockIndex) return b;
        return {
          ...b,
          items: b.items.filter((_, ii) => ii !== itemIndex),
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
        blocks: blocks.map((b, i) => ({ ...b, order: i + 1 })),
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
        examTitle: draft.exam_title || draft.examTitle,
        examDescription: draft.exam_description ?? draft.examDescription,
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
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
            {fileName && (
              <p className="text-xs text-muted-foreground">{fileName}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label>Или вставьте текст</Label>
            <textarea
              className="w-full min-h-[120px] rounded-md border bg-background px-3 py-2 text-sm"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="=== ЭКЗАМЕН ===&#10;Название: …"
            />
          </div>

          <Button type="button" onClick={handleParse} disabled={parsing}>
            {parsing ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : (
              <Upload className="h-4 w-4 mr-2" />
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
                    value={draft.examTitle || draft.exam_title || ''}
                    onChange={(e) => updateExamMeta('examTitle', e.target.value)}
                  />
                </div>
                <div>
                  <Label>Описание</Label>
                  <Input
                    value={draft.examDescription || draft.exam_description || ''}
                    onChange={(e) =>
                      updateExamMeta('examDescription', e.target.value)
                    }
                  />
                </div>
              </div>

              <p className="text-sm text-muted-foreground">
                Блоков: {draft.stats?.block_count ?? draft.stats?.blockCount ?? draft.blocks?.length} ·
                заданий:{' '}
                {draft.stats?.item_count ?? draft.stats?.itemCount ?? '—'}
              </p>

              {criticalErrors.length > 0 && (
                <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800 space-y-1">
                  <p className="font-medium">Критические ошибки</p>
                  {criticalErrors.slice(0, 12).map((msg) => (
                    <p key={msg}>• {msg}</p>
                  ))}
                </div>
              )}

              {(draft.warnings || []).slice(0, 8).map((msg) => (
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
                        variant="outline"
                        onClick={() => moveBlock(bi, bi - 1)}
                      >
                        ↑
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => moveBlock(bi, bi + 1)}
                      >
                        ↓
                      </Button>
                    </div>
                  </div>
                  <Input
                    value={block.title || ''}
                    onChange={(e) => updateBlock(bi, { title: e.target.value })}
                    placeholder="Название блока"
                  />
                  <Input
                    value={block.instructions || ''}
                    onChange={(e) =>
                      updateBlock(bi, { instructions: e.target.value })
                    }
                    placeholder="Инструкция"
                  />
                  {block.kind === 'reading' && (
                    <textarea
                      className="w-full min-h-[80px] rounded-md border bg-background px-3 py-2 text-sm"
                      value={block.readingText || block.reading_text || ''}
                      onChange={(e) =>
                        updateBlock(bi, { readingText: e.target.value })
                      }
                      placeholder="Текст для чтения"
                    />
                  )}
                  <p className="text-xs text-muted-foreground">
                    Заданий: {(block.items || []).length}
                  </p>
                  {(block.items || []).map((item, ii) => (
                    <div
                      key={item.id || ii}
                      className="rounded border bg-muted/30 p-2 space-y-1"
                    >
                      <div className="flex justify-between gap-2">
                        <Label>Задание {item.order}</Label>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => removeItem(bi, ii)}
                        >
                          Удалить из черновика
                        </Button>
                      </div>
                      <textarea
                        className="w-full min-h-[56px] rounded-md border bg-background px-2 py-1 text-sm"
                        value={item.stem || ''}
                        onChange={(e) =>
                          updateItem(bi, ii, { stem: e.target.value })
                        }
                      />
                      {block.kind !== 'single_choice' && (
                        <Input
                          value={item.answerKey || item.answer_key || ''}
                          onChange={(e) =>
                            updateItem(bi, ii, { answerKey: e.target.value })
                          }
                          placeholder="Ключ проверки"
                        />
                      )}
                      {block.kind === 'single_choice' && (
                        <div className="space-y-1">
                          {(item.choices || []).map((c, ci) => (
                            <label
                              key={`${c.label}-${ci}`}
                              className="flex items-center gap-2 text-sm"
                            >
                              <input
                                type="radio"
                                name={`correct-${bi}-${ii}`}
                                checked={Boolean(c.isCorrect || c.is_correct)}
                                onChange={() => {
                                  const choices = (item.choices || []).map(
                                    (row, idx) => ({
                                      ...row,
                                      isCorrect: idx === ci,
                                    }),
                                  );
                                  updateItem(bi, ii, { choices });
                                }}
                              />
                              <span className="font-medium w-5">{c.label}</span>
                              <span>{c.text}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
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
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            Создать экзамен
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
