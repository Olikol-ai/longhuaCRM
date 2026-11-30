import {
  PART_KIND_LABEL,
  buildSourceQuestionToPartIdMap,
  examPartSectionKey,
  isLegacyPartKindSectionKey,
  resolveLearnerSectionKey,
} from './learner-section-keys';

describe('learner-section-keys', () => {
  const parts = [
    {
      id: 'part-grammar',
      partKind: 'test',
      title: 'Грамматика',
      description: 'Выберите правильный вариант',
      sortOrder: 0,
      poolItems: [
        { questionId: 'q1' },
        { questionId: 'q2' },
      ],
    },
    {
      id: 'part-lexis',
      partKind: 'test',
      title: 'Лексика',
      description: 'Проверьте знание слов',
      sortOrder: 1,
      poolItems: [
        { questionId: 'q3' },
        { questionId: 'q4' },
      ],
    },
    {
      id: 'part-listening',
      partKind: 'listening',
      title: 'Аудирование',
      description: 'Прослушайте аудио',
      sortOrder: 2,
      poolItems: [
        {
          listeningTaskId: 'lt1',
          listeningTask: {
            id: 'lt1',
            questions: [{ id: 'lq1' }, { id: 'lq2' }],
          },
        },
      ],
    },
  ];

  it('builds part:{id} keys', () => {
    expect(examPartSectionKey('abc')).toBe('part:abc');
    expect(isLegacyPartKindSectionKey('test')).toBe(true);
    expect(isLegacyPartKindSectionKey('part:abc')).toBe(false);
  });

  it('maps source questions and nested listening questions to owning parts', () => {
    const map = buildSourceQuestionToPartIdMap(parts);
    expect(map.get('q1')).toBe('part-grammar');
    expect(map.get('q3')).toBe('part-lexis');
    expect(map.get('lq1')).toBe('part-listening');
    expect(map.get('lt1')).toBe('part-listening');
  });

  it('remaps legacy test section keys to distinct part keys (no title join)', () => {
    const map = buildSourceQuestionToPartIdMap(parts);
    const keys = ['q1', 'q2', 'q3', 'q4', 'lq1'].map((sourceId) =>
      resolveLearnerSectionKey('test', sourceId, map),
    );
    expect(keys).toEqual([
      'part:part-grammar',
      'part:part-grammar',
      'part:part-lexis',
      'part:part-lexis',
      'part:part-listening',
    ]);
    expect(new Set(keys).size).toBe(3);
  });

  it('keeps already-unique part keys unchanged', () => {
    const map = buildSourceQuestionToPartIdMap(parts);
    expect(resolveLearnerSectionKey('part:part-grammar', 'q1', map)).toBe(
      'part:part-grammar',
    );
  });

  it('falls back to legacy key when source is unknown', () => {
    const map = buildSourceQuestionToPartIdMap(parts);
    expect(resolveLearnerSectionKey('test', 'unknown-q', map)).toBe('test');
    expect(PART_KIND_LABEL.test).toBe('Тест');
  });

  it('groups three blocks without merging titles when remapped', () => {
    const map = buildSourceQuestionToPartIdMap(parts);
    const snapshots = [
      { sectionKey: 'test', sourceQuestionId: 'q1' },
      { sectionKey: 'test', sourceQuestionId: 'q2' },
      { sectionKey: 'test', sourceQuestionId: 'q3' },
      { sectionKey: 'test', sourceQuestionId: 'q4' },
      { sectionKey: 'listening', sourceQuestionId: 'lq1' },
    ];
    const buckets = new Map<string, string[]>();
    for (const snap of snapshots) {
      const key = resolveLearnerSectionKey(
        snap.sectionKey,
        snap.sourceQuestionId,
        map,
      );
      const list = buckets.get(key) ?? [];
      list.push(snap.sourceQuestionId);
      buckets.set(key, list);
    }
    expect([...buckets.keys()]).toEqual([
      'part:part-grammar',
      'part:part-lexis',
      'part:part-listening',
    ]);
    expect(buckets.get('part:part-grammar')).toEqual(['q1', 'q2']);
    expect(buckets.get('part:part-lexis')).toEqual(['q3', 'q4']);
    // Titles stay per-part — never joined with « · »
    const titles = [...buckets.keys()].map((key) => {
      const part = parts.find((p) => examPartSectionKey(p.id) === key)!;
      return part.title;
    });
    expect(titles.join(' · ')).not.toBe(titles[0]);
    expect(titles).toEqual(['Грамматика', 'Лексика', 'Аудирование']);
  });
});
