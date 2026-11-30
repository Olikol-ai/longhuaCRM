import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CONTENT_TASK_TYPE_LABEL, QUESTION_TYPE_LABEL } from '@/lib/assessment-admin';

export const EXAM_PART_KINDS = [
  { value: 'test', label: 'Тест' },
  { value: 'listening', label: 'Аудирование' },
  { value: 'reading', label: 'Чтение' },
];

export function createEmptyExamPart(kind = 'test') {
  return {
    localKey: `part-${Date.now()}-${Math.random().toString(16).slice(2)}`,
    part_kind: kind,
    title: EXAM_PART_KINDS.find((p) => p.value === kind)?.label || kind,
    description: '',
    select_count: 1,
    pool_ids: [],
  };
}

export function partsFromExam(exam) {
  const rows = Array.isArray(exam?.parts) ? exam.parts : [];
  return [...rows]
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((part) => ({
      localKey: part.id || createEmptyExamPart(part.part_kind).localKey,
      part_kind: part.part_kind,
      title:
        part.title ||
        EXAM_PART_KINDS.find((k) => k.value === part.part_kind)?.label ||
        part.part_kind,
      description: part.description || '',
      select_count: part.select_count ?? 1,
      pool_ids: (part.pool_items || [])
        .map((item) => item.question_id || item.reading_task_id || item.listening_task_id)
        .filter(Boolean),
    }));
}

export function buildPartsPayload(parts) {
  return parts.map((part) => ({
    part_kind: part.part_kind,
    title: part.title,
    description: String(part.description || '').trim() || null,
    select_count: Math.max(1, Number(part.select_count) || 1),
    pool: part.pool_ids.map((id) => {
      if (part.part_kind === 'test') return { question_id: id };
      if (part.part_kind === 'reading') return { reading_task_id: id };
      return { listening_task_id: id };
    }),
  }));
}

export function validateExamParts(parts) {
  if (!parts.length) return 'Добавьте хотя бы одну часть (блок)';
  for (const part of parts) {
    if (part.pool_ids.length < 1) {
      return `Часть «${part.title}»: выберите элементы пула`;
    }
    if (part.pool_ids.length < Number(part.select_count || 1)) {
      return `Часть «${part.title}»: пул меньше числа выбираемых`;
    }
  }
  return null;
}

/**
 * Editable list of exam generation parts (blocks) with pool checkboxes and reorder.
 */
export default function ExamPartsEditor({
  parts,
  onChange,
  poolOptions,
  disabled = false,
  onRequestDelete,
}) {
  const updatePart = (localKey, patch) => {
    onChange(
      parts.map((p) => (p.localKey === localKey ? { ...p, ...patch } : p)),
    );
  };

  const togglePool = (localKey, id) => {
    onChange(
      parts.map((p) => {
        if (p.localKey !== localKey) return p;
        const pool_ids = p.pool_ids.includes(id)
          ? p.pool_ids.filter((x) => x !== id)
          : [...p.pool_ids, id];
        return { ...p, pool_ids };
      }),
    );
  };

  const movePart = (index, direction) => {
    const next = [...parts];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    const tmp = next[index];
    next[index] = next[target];
    next[target] = tmp;
    onChange(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <Label>Части экзамена (блоки)</Label>
        {!disabled && (
          <div className="flex flex-wrap gap-1">
            {EXAM_PART_KINDS.map((kind) => (
              <Button
                key={kind.value}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onChange([...parts, createEmptyExamPart(kind.value)])}
              >
                + {kind.label}
              </Button>
            ))}
          </div>
        )}
      </div>

      {parts.map((part, index) => {
        const options = poolOptions[part.part_kind] || [];
        return (
          <div
            key={part.localKey}
            className="rounded-lg border border-border p-3 space-y-2"
            data-testid={`exam-part-${index}`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-sm font-medium">
                Часть {index + 1}:{' '}
                {CONTENT_TASK_TYPE_LABEL[part.part_kind] ||
                  EXAM_PART_KINDS.find((k) => k.value === part.part_kind)?.label}
              </span>
              {!disabled && (
                <div className="flex flex-wrap gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={index === 0}
                    onClick={() => movePart(index, -1)}
                    aria-label="Переместить вверх"
                  >
                    ↑
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={index >= parts.length - 1}
                    onClick={() => movePart(index, 1)}
                    aria-label="Переместить вниз"
                  >
                    ↓
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={parts.length <= 1}
                    onClick={() => {
                      if (onRequestDelete) {
                        onRequestDelete(part);
                        return;
                      }
                      onChange(parts.filter((p) => p.localKey !== part.localKey));
                    }}
                  >
                    Удалить
                  </Button>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Название блока</Label>
                <Input
                  value={part.title}
                  onChange={(e) => updatePart(part.localKey, { title: e.target.value })}
                  disabled={disabled}
                  data-testid={`exam-part-title-${index}`}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Сколько выбрать</Label>
                <Input
                  type="number"
                  min={1}
                  value={part.select_count}
                  onChange={(e) =>
                    updatePart(part.localKey, { select_count: e.target.value })
                  }
                  disabled={disabled}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Описание / инструкция для ученика</Label>
              <textarea
                value={part.description || ''}
                onChange={(e) =>
                  updatePart(part.localKey, { description: e.target.value })
                }
                disabled={disabled}
                rows={2}
                placeholder="Что нужно сделать в этом блоке (видно ученику один раз перед вопросами)"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-y min-h-[3rem] disabled:opacity-60"
                data-testid={`exam-part-description-${index}`}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Пул ({part.pool_ids.length})</Label>
              {(() => {
                const optionIds = new Set(options.map((o) => o.id));
                // Keep already-selected items visible even if catalog options are still
                // loading or the item fell out of the published list.
                const orphanSelected = part.pool_ids
                  .filter((id) => !optionIds.has(id))
                  .map((id) => ({ id, label: id, orphan: true }));
                const rows = [...orphanSelected, ...options];
                if (rows.length === 0) {
                  return (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Нет опубликованных элементов этого типа
                    </p>
                  );
                }
                return (
                  <ul className="max-h-40 overflow-y-auto space-y-1 rounded-md border p-2">
                    {rows.map((opt) => (
                      <li key={opt.id}>
                        <label
                          className={`flex items-start gap-2 text-sm ${
                            disabled ? 'opacity-70' : 'cursor-pointer'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={part.pool_ids.includes(opt.id)}
                            onChange={() => togglePool(part.localKey, opt.id)}
                            disabled={disabled}
                          />
                          <span className="line-clamp-2">
                            {opt.label}
                            {opt.orphan ? (
                              <span className="ml-1 text-xs text-amber-700 dark:text-amber-300">
                                (уже в черновике)
                              </span>
                            ) : null}
                            {opt.typeHint ? (
                              <span className="ml-1 text-xs text-muted-foreground">
                                ({QUESTION_TYPE_LABEL[opt.typeHint] || opt.typeHint})
                              </span>
                            ) : null}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                );
              })()}
            </div>
          </div>
        );
      })}
    </div>
  );
}
