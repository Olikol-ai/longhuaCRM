import { Card } from '@/design-system';

/**
 * Progress toward next Journey title.
 * @param {{ metricValue: number, metricLabel: string, currentTitle?: { title?: string, iconKey?: string|null }|null, nextTitle?: { title?: string, threshold?: number|null }|null, remaining?: number|null, periodLabel?: string|null }} props
 */
export function JourneyProgress({
  metricValue,
  metricLabel,
  currentTitle = null,
  nextTitle = null,
  remaining = null,
  periodLabel = null,
}) {
  const target = nextTitle?.threshold ?? currentTitle?.threshold ?? Math.max(metricValue, 1);
  const pct = Math.min(100, Math.round((metricValue / Math.max(target, 1)) * 100));

  return (
    <Card
      className="p-5 space-y-4"
      style={{
        background:
          'radial-gradient(ellipse at top right, color-mix(in srgb, var(--journey-gold) 22%, transparent), transparent 55%), linear-gradient(160deg, color-mix(in srgb, var(--journey-jade) 16%, var(--card)), var(--card))',
        borderColor: 'color-mix(in srgb, var(--journey-jade) 40%, transparent)',
      }}
    >
      {periodLabel && (
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {periodLabel}
        </p>
      )}
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-foreground">
          {currentTitle?.title || 'Путь только начинается'}
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          {metricValue} {metricLabel}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{metricValue}</span>
          <span>{nextTitle ? `${nextTitle.threshold}` : 'макс.'}</span>
        </div>
        <div
          className="h-3 rounded-full overflow-hidden"
          style={{ background: 'color-mix(in srgb, var(--journey-jade) 18%, var(--muted))' }}
        >
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${pct}%`,
              background:
                'linear-gradient(90deg, var(--journey-jade), var(--journey-gold))',
            }}
          />
        </div>
        {nextTitle ? (
          <p className="text-sm text-foreground">
            Следующий титул: <strong>{nextTitle.title}</strong>
            {remaining != null ? ` — осталось ${remaining}` : ''}
          </p>
        ) : (
          <p className="text-sm text-foreground">Вы достигли вершины текущей линейки титулов.</p>
        )}
      </div>
    </Card>
  );
}
