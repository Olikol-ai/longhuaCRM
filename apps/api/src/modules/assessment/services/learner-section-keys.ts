/**
 * Learner-facing exam section keys.
 *
 * New attempts store `part:{partId}` on each question snapshot so multiple
 * blocks of the same kind (e.g. several «test» parts) stay separate.
 * Legacy snapshots used the part kind (`test` / `reading` / `listening`) and
 * therefore collapsed every block into one section — remap those via pool
 * membership when building attempt state.
 */

export function examPartSectionKey(partId: string): string {
  return `part:${partId}`;
}

export const PART_KIND_LABEL: Record<string, string> = {
  test: 'Тест',
  listening: 'Аудирование',
  reading: 'Чтение',
};

export type LearnerSectionPartPoolItem = {
  questionId?: string | null;
  readingTaskId?: string | null;
  listeningTaskId?: string | null;
  readingTask?: { id?: string; questions?: Array<{ id: string }> | null } | null;
  listeningTask?: { id?: string; questions?: Array<{ id: string }> | null } | null;
};

export type LearnerSectionPart = {
  id: string;
  partKind?: string;
  title?: string | null;
  description?: string | null;
  sortOrder?: number;
  poolItems?: LearnerSectionPartPoolItem[] | null;
};

/** True when snapshot still uses the pre-part:{id} section key scheme. */
export function isLegacyPartKindSectionKey(sectionKey: string): boolean {
  return sectionKey === 'test' || sectionKey === 'listening' || sectionKey === 'reading';
}

/**
 * Map source question / task ids → owning generation part id.
 * First matching part (by sort order) wins if a question appears in several pools.
 */
export function buildSourceQuestionToPartIdMap(
  parts: LearnerSectionPart[] | null | undefined,
): Map<string, string> {
  const map = new Map<string, string>();
  const ordered = [...(parts ?? [])].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  );

  const remember = (sourceId: string | null | undefined, partId: string) => {
    if (!sourceId || map.has(sourceId)) return;
    map.set(sourceId, partId);
  };

  for (const part of ordered) {
    for (const item of part.poolItems ?? []) {
      remember(item.questionId, part.id);
      remember(item.readingTaskId, part.id);
      remember(item.listeningTaskId, part.id);
      remember(item.readingTask?.id, part.id);
      remember(item.listeningTask?.id, part.id);
      for (const q of item.readingTask?.questions ?? []) {
        remember(q.id, part.id);
      }
      for (const q of item.listeningTask?.questions ?? []) {
        remember(q.id, part.id);
      }
    }
  }

  return map;
}

/**
 * Effective learner section key for a question snapshot.
 * Remaps legacy kind keys to `part:{id}` when the source question is in a pool.
 */
export function resolveLearnerSectionKey(
  sectionKey: string,
  sourceQuestionId: string | null | undefined,
  sourceToPartId: Map<string, string>,
): string {
  if (!sectionKey) {
    if (sourceQuestionId && sourceToPartId.has(sourceQuestionId)) {
      return examPartSectionKey(sourceToPartId.get(sourceQuestionId)!);
    }
    return sectionKey;
  }
  if (sectionKey.startsWith('part:')) {
    return sectionKey;
  }
  if (isLegacyPartKindSectionKey(sectionKey) && sourceQuestionId) {
    const partId = sourceToPartId.get(sourceQuestionId);
    if (partId) return examPartSectionKey(partId);
  }
  return sectionKey;
}
