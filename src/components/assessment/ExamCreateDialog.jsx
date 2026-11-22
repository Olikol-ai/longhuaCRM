import { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '@/api';
import ExamPartsEditor, {
  buildPartsPayload,
  createEmptyExamPart,
  validateExamParts,
} from '@/components/assessment/ExamPartsEditor';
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
import {
  DEFAULT_EXAM_RULE,
  QUESTION_TYPE_LABEL,
  unwrapItems,
} from '@/lib/assessment-admin';

/**
 * Create exam from generation rules (pools + select_count).
 * Editing existing drafts happens on AssessmentExamDetail.
 */
export default function ExamCreateDialog({
  open,
  onOpenChange,
  onCreated,
  prefillQuestionId = null,
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [duration, setDuration] = useState(String(DEFAULT_EXAM_RULE.duration_minutes));
  const [passPercent, setPassPercent] = useState(
    String(DEFAULT_EXAM_RULE.pass_score_percent),
  );
  const [maxAttempts, setMaxAttempts] = useState(String(DEFAULT_EXAM_RULE.max_attempts));
  const [parts, setParts] = useState([createEmptyExamPart('test')]);
  const [questions, setQuestions] = useState([]);
  const [readingTasks, setReadingTasks] = useState([]);
  const [listeningTasks, setListeningTasks] = useState([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return;
    setName('');
    setDescription('');
    setError(null);
    const seedPart = createEmptyExamPart('test');
    if (prefillQuestionId) {
      seedPart.pool_ids = [prefillQuestionId];
      seedPart.select_count = 1;
    }
    setParts([seedPart]);
    setDuration(String(DEFAULT_EXAM_RULE.duration_minutes));
    setPassPercent(String(DEFAULT_EXAM_RULE.pass_score_percent));
    setMaxAttempts(String(DEFAULT_EXAM_RULE.max_attempts));
    setLoadingMeta(true);
    Promise.all([
      api.assessment.listQuestions({ status: 'published', limit: 500 }),
      api.assessment.listReadingTasks(),
      api.assessment.listListeningTasks(),
    ])
      .then(([qs, reading, listening]) => {
        setQuestions(unwrapItems(qs));
        const r = Array.isArray(reading) ? reading : unwrapItems(reading);
        const l = Array.isArray(listening) ? listening : unwrapItems(listening);
        setReadingTasks(r.filter((t) => t.status === 'published'));
        setListeningTasks(l.filter((t) => t.status === 'published'));
      })
      .catch((err) => setError(err?.message || 'Не удалось загрузить пулы'))
      .finally(() => setLoadingMeta(false));
  }, [open, prefillQuestionId]);

  const poolOptions = useMemo(() => {
    return {
      test: questions.map((q) => ({
        id: q.id,
        label: `${QUESTION_TYPE_LABEL[q.type] || q.type}: ${q.stem}`,
        typeHint: q.type,
      })),
      listening: listeningTasks.map((t) => ({ id: t.id, label: t.title })),
      reading: readingTasks.map((t) => ({ id: t.id, label: t.title })),
    };
  }, [questions, readingTasks, listeningTasks]);

  const handleCreate = async () => {
    if (!name.trim()) {
      setError('Укажите название экзамена');
      return;
    }
    const partsError = validateExamParts(parts);
    if (partsError) {
      setError(partsError);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await api.assessment.createExam({
        name: name.trim(),
        description: description.trim() || null,
        parts: buildPartsPayload(parts),
        rule: {
          ...DEFAULT_EXAM_RULE,
          duration_minutes: Math.max(1, Number(duration) || 60),
          max_attempts: Math.max(1, Number(maxAttempts) || 1),
          pass_score_percent: Math.min(100, Math.max(0, Number(passPercent) || 60)),
          randomize_questions: true,
        },
      });
      onCreated?.(created);
      onOpenChange(false);
    } catch (err) {
      setError(err?.message || 'Не удалось создать экзамен');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Создать экзамен из пулов</DialogTitle>
        </DialogHeader>

        {loadingMeta ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : (
          <div className="space-y-4 py-1">
            <p className="text-xs text-muted-foreground">
              При старте попытки из каждого пула случайно выбирается указанное число элементов.
              Черновик можно будет редактировать до публикации.
            </p>

            <div className="space-y-1.5">
              <Label>Название экзамена</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="HSK 1 — март"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Описание</Label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Кратко: что сдавать и на что обратить внимание"
                rows={3}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-y min-h-[4.5rem]"
                data-testid="exam-description-input"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label>Время (мин)</Label>
                <Input
                  type="number"
                  min={1}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Проходной %</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={passPercent}
                  onChange={(e) => setPassPercent(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Попытки</Label>
                <Input
                  type="number"
                  min={1}
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(e.target.value)}
                />
              </div>
            </div>

            <ExamPartsEditor
              parts={parts}
              onChange={setParts}
              poolOptions={poolOptions}
            />

            {error && (
              <p className="text-sm text-rose-600 dark:text-rose-400" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Отмена
          </Button>
          <Button onClick={handleCreate} disabled={saving || loadingMeta}>
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Создание…
              </>
            ) : (
              'Создать экзамен'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
