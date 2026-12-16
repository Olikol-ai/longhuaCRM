import { useEffect, useMemo, useState } from 'react';
import { api } from '@/api';
import {
  Button,
  EmptyState,
  ErrorState,
  JourneyAchievementCard,
  JourneyProgress,
  JourneySummaryHero,
  JourneyTopTitle,
  PageLoading,
} from '@/design-system';
import { JourneyMedal } from '@/design-system/domain/JourneyMedal';
import { pickHighestEarnedAchievement } from '@/lib/journey-highest-earned';
import { cn } from '@/lib/utils';

const JOURNEY_STYLE = {
  ['--journey-jade']: '#1f7a5c',
  ['--journey-gold']: '#c9a227',
};

function CongratsOverlay({ items, onAck }) {
  if (!items?.length) return null;
  const first = items[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="journey-congrats-title"
      data-testid="journey-congrats-overlay"
    >
      <div
        className="w-full max-w-md rounded-2xl border shadow-xl p-5 sm:p-6 space-y-4 animate-in fade-in zoom-in-95 duration-300"
        style={{
          borderColor: 'color-mix(in srgb, var(--journey-gold) 55%, transparent)',
          background:
            'linear-gradient(160deg, color-mix(in srgb, var(--journey-gold) 18%, var(--card)), var(--card))',
        }}
      >
        <div className="flex items-start gap-4">
          <JourneyMedal
            iconKey={first.title?.iconKey}
            titleCode={first.titleCode || first.title?.code}
            threshold={first.title?.threshold}
            earned
            size="md"
          />
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Новое достижение
            </p>
            <h2
              id="journey-congrats-title"
              className="text-lg sm:text-xl font-bold text-foreground"
            >
              {first.title?.title || first.titleCode}
            </h2>
            {first.title?.description ? (
              <p className="text-sm text-muted-foreground">
                {first.title.description}
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-sm text-foreground">
          Поздравляем! Достижение добавлено в вашу коллекцию.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" intent="primary" onClick={onAck}>
            Отлично
          </Button>
          <Button
            type="button"
            intent="outline"
            onClick={() => {
              onAck();
              const el = document.getElementById(
                `journey-achievement-anchor-${first.titleCode}`,
              );
              el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }}
          >
            К достижению
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Shared LONGHUA Journey page for teacher/student — summary + full collection.
 */
export default function JourneyPageShell({
  title,
  subtitle,
  periodLabelBuilder,
  showHistoryMonths = false,
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [categoryId, setCategoryId] = useState('all');
  const [rarityFilter, setRarityFilter] = useState('all');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const me = await api.journey.me();
      setData(me);
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить путь LONGHUA');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const ack = async () => {
    const ids = (data?.congratulations || []).map((c) => c.id);
    try {
      await api.journey.ackNotifications(ids);
      await load();
    } catch (err) {
      setError(err?.message || 'Не удалось закрыть поздравление');
    }
  };

  const achievements = data?.achievements || [];
  const categories = data?.categories || [];
  const summary = data?.summary || {
    earned: 0,
    total: achievements.length,
    percent: 0,
  };

  const filtered = useMemo(() => {
    let rows = achievements;
    if (categoryId !== 'all') {
      rows = rows.filter((row) => row.categoryId === categoryId);
    }
    if (rarityFilter !== 'all') {
      rows = rows.filter(
        (row) => (row.rarity || row.title?.rarity || 'common') === rarityFilter,
      );
    }
    return rows;
  }, [achievements, categoryId, rarityFilter]);

  const topAchievement = useMemo(
    () => pickHighestEarnedAchievement(achievements),
    [achievements],
  );

  if (loading) return <PageLoading label="Загрузка пути LONGHUA" />;
  if (error && !data) {
    return (
      <div className="p-4 sm:p-6">
        <ErrorState title="Ошибка" description={error} onRetry={load} />
      </div>
    );
  }

  const periodLabel = periodLabelBuilder?.(data) ?? null;
  const emptyTopHint =
    data?.subjectType === 'student'
      ? 'Подтвердите посещения — и здесь появится ваше главное достижение по посещаемости.'
      : 'Проведите занятия — и здесь появится ваше главное достижение за преподавание.';

  return (
    <div
      className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto w-full min-w-0 space-y-6"
      style={JOURNEY_STYLE}
      data-testid="journey-page"
    >
      <CongratsOverlay items={data?.congratulations} onAck={ack} />

      <div className="space-y-2">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
          {title || 'Мой путь'}
        </h1>
        {periodLabel ? (
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {periodLabel}
          </p>
        ) : null}
      </div>

      <JourneyTopTitle
        achievement={topAchievement}
        emptyHint={emptyTopHint}
      />

      <JourneySummaryHero
        heading="Обзор коллекции"
        currentTitle={data?.currentTitle}
        metricValue={data?.metricValue ?? 0}
        metricLabel={data?.metricLabel || ''}
        summary={summary}
        recentAwards={data?.recentAwards || []}
        periodLabel={null}
      />

      {subtitle ? (
        <p className="text-sm text-muted-foreground -mt-2">{subtitle}</p>
      ) : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <JourneyProgress
        metricValue={data?.metricValue ?? 0}
        metricLabel={data?.metricLabel || ''}
        currentTitle={data?.currentTitle}
        nextTitle={data?.nextTitle}
        remaining={data?.remaining}
        periodLabel="Следующее звание"
      />

      {categories.length > 0 ? (
        <section className="space-y-3" data-testid="journey-categories">
          <h2 className="text-lg font-semibold text-foreground">Категории</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryId(cat.id)}
                className={cn(
                  'text-left rounded-2xl border p-4 min-h-11 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40',
                  categoryId === cat.id
                    ? 'border-[color-mix(in_srgb,var(--journey-gold)_55%,var(--border))] bg-[color-mix(in_srgb,var(--journey-jade)_12%,var(--card))]'
                    : 'border-border/80 bg-card hover:bg-muted/40',
                )}
              >
                <p className="font-semibold text-foreground">{cat.name}</p>
                {cat.description ? (
                  <p className="text-sm text-muted-foreground mt-1">
                    {cat.description}
                  </p>
                ) : null}
                <p className="text-sm text-foreground mt-2 tabular-nums">
                  {cat.earned} / {cat.total} · {cat.percent}%
                </p>
                <div className="mt-2 h-2 rounded-full overflow-hidden bg-muted">
                  <div
                    className="h-full rounded-full bg-brand motion-safe:transition-[width] motion-safe:duration-500"
                    style={{ width: `${Math.min(100, cat.percent || 0)}%` }}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3" data-testid="journey-achievements">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Достижения</h2>
            <p className="text-sm text-muted-foreground">
              Все доступные награды — полученные и ещё впереди.
            </p>
          </div>
          <div className="flex flex-col items-stretch sm:items-end gap-2">
            <div className="flex flex-wrap gap-2 justify-end">
              <Button
                type="button"
                size="sm"
                intent={categoryId === 'all' ? 'primary' : 'outline'}
                onClick={() => setCategoryId('all')}
              >
                Все
              </Button>
              {categories.map((cat) => (
                <Button
                  key={cat.id}
                  type="button"
                  size="sm"
                  intent={categoryId === cat.id ? 'primary' : 'outline'}
                  onClick={() => setCategoryId(cat.id)}
                >
                  {cat.name}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 justify-end" data-testid="journey-rarity-filter">
              {[
                ['all', 'Любая редкость'],
                ['common', 'Обычные'],
                ['rare', 'Редкие'],
                ['epic', 'Эпические'],
                ['legendary', 'Легендарные'],
              ].map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  intent={rarityFilter === value ? 'primary' : 'outline'}
                  onClick={() => setRarityFilter(value)}
                >
                  {label}
                </Button>
              ))}
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            title="Нет достижений в этой категории"
            description="Выберите другую категорию или продолжайте занятия."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {filtered.map((achievement) => (
              <div
                key={achievement.code}
                id={`journey-achievement-anchor-${achievement.code}`}
              >
                <JourneyAchievementCard achievement={achievement} />
              </div>
            ))}
          </div>
        )}
      </section>

      {showHistoryMonths &&
      data?.subjectType === 'teacher' &&
      Array.isArray(data.historyMonths) &&
      data.historyMonths.length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">
            История по месяцам
          </h2>
          <div className="space-y-2">
            {data.historyMonths.map((month) => (
              <div
                key={month.periodKey}
                className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm"
              >
                <span className="font-medium">{month.periodKey}</span>
                <span className="text-muted-foreground">
                  {month.count} уроков
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
