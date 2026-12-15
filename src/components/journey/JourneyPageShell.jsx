import { useEffect, useState } from 'react';
import { api } from '@/api';
import {
  Button,
  EmptyState,
  ErrorState,
  JourneyProgress,
  JourneyTitleCard,
  PageLoading,
} from '@/design-system';

const JOURNEY_STYLE = {
  ['--journey-jade']: '#1f7a5c',
  ['--journey-gold']: '#c9a227',
};

function CongratsBanner({ items, onAck }) {
  if (!items?.length) return null;
  const first = items[0];
  return (
    <div
      className="rounded-xl p-4 sm:p-5 border space-y-3 animate-in fade-in duration-500"
      style={{
        borderColor: 'color-mix(in srgb, var(--journey-gold) 50%, transparent)',
        background:
          'linear-gradient(135deg, color-mix(in srgb, var(--journey-gold) 20%, transparent), color-mix(in srgb, var(--journey-jade) 14%, transparent))',
      }}
      role="status"
    >
      <p className="text-sm font-medium text-muted-foreground">Поздравляем!</p>
      <p className="text-lg font-bold text-foreground">
        Вы достигли нового уровня — {first.title?.title || first.titleCode}!
      </p>
      <p className="text-sm text-muted-foreground">
        Метрика на момент награды: {first.metricValue}
        {first.periodKey && first.periodKey !== 'lifetime'
          ? ` · период ${first.periodKey}`
          : ''}
      </p>
      <Button type="button" onClick={onAck}>
        Отлично
      </Button>
    </div>
  );
}

/**
 * Shared LONGHUA Journey page for teacher/student.
 * @param {{ title: string, subtitle: string, periodLabelBuilder?: (data: object) => string|null, showHistoryMonths?: boolean }} props
 */
export default function JourneyPageShell({
  title,
  subtitle,
  periodLabelBuilder,
  showHistoryMonths = true,
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);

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

  if (loading) return <PageLoading label="Загрузка пути LONGHUA" />;
  if (error && !data) {
    return (
      <div className="p-4 sm:p-6">
        <ErrorState title="Ошибка" description={error} onRetry={load} />
      </div>
    );
  }

  // Active collection only: lifetime awards (legacy monthly rows stay in DB, not shown as current).
  const awards = (data?.periodAwards?.length
    ? data.periodAwards
    : (data?.awards || []).filter((a) => !a.periodKey || a.periodKey === 'lifetime'));
  const periodLabel = periodLabelBuilder?.(data) ?? null;

  return (
    <div
      className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto w-full min-w-0 space-y-6"
      style={JOURNEY_STYLE}
    >
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-foreground">{title}</h1>
        <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>
        {error && <p className="text-sm text-red-600 mt-2">{error}</p>}
      </div>

      <CongratsBanner items={data?.congratulations} onAck={ack} />

      <JourneyProgress
        metricValue={data?.metricValue ?? 0}
        metricLabel={data?.metricLabel || ''}
        currentTitle={data?.currentTitle}
        nextTitle={data?.nextTitle}
        remaining={data?.remaining}
        periodLabel={periodLabel}
      />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Коллекция наград</h2>
        {awards.length === 0 ? (
          <EmptyState
            title="Пока нет наград"
            description="Продолжайте занятия — титулы появятся здесь."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {awards.map((award) => (
              <JourneyTitleCard
                key={award.id}
                title={award.title}
                periodKey={award.periodKey}
                awardedAt={award.awardedAt}
                source={award.source}
                metricValue={award.metricValue}
              />
            ))}
          </div>
        )}
      </section>

      {showHistoryMonths
        && data?.subjectType === 'teacher'
        && Array.isArray(data.historyMonths)
        && data.historyMonths.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-foreground">История по месяцам</h2>
          <div className="space-y-2">
            {data.historyMonths.map((month) => (
              <div
                key={month.periodKey}
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
              >
                <span className="font-medium">{month.periodKey}</span>
                <span className="text-muted-foreground">{month.count} уроков</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
