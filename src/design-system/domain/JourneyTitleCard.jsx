import { Badge, Card } from '@/design-system';

/**
 * Presentational title/award card for LONGHUA Journey.
 * @param {{ title?: { title?: string, description?: string|null, iconKey?: string|null, threshold?: number|null }, periodKey?: string|null, awardedAt?: string|Date|null, source?: string|null, metricValue?: number|null, highlight?: boolean }} props
 */
export function JourneyTitleCard({
  title,
  periodKey = null,
  awardedAt = null,
  source = null,
  metricValue = null,
  highlight = false,
}) {
  const iconKey = title?.iconKey || 'seedling';
  const iconSrc = `/brand/journey/${iconKey}.svg`;
  const when = awardedAt
    ? new Date(awardedAt).toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })
    : null;

  return (
    <Card
      className={[
        'p-4 space-y-2 journey-title-card',
        highlight ? 'ring-2 ring-[var(--journey-gold)]' : '',
      ].join(' ')}
      style={{
        background:
          'linear-gradient(145deg, color-mix(in srgb, var(--journey-jade) 18%, transparent), color-mix(in srgb, var(--journey-gold) 10%, transparent))',
        borderColor: 'color-mix(in srgb, var(--journey-jade) 35%, transparent)',
      }}
    >
      <div className="flex items-start gap-3">
        <img
          src={iconSrc}
          alt=""
          width={40}
          height={40}
          className="shrink-0 select-none"
          aria-hidden
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-foreground">{title?.title || 'Титул'}</p>
            {source === 'manual' && <Badge variant="secondary">Особая</Badge>}
            {periodKey && periodKey !== 'lifetime' && (
              <Badge variant="outline">{periodKey}</Badge>
            )}
          </div>
          {title?.description && (
            <p className="text-sm text-muted-foreground">{title.description}</p>
          )}
          <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-1">
            {title?.threshold != null && <span>Порог: {title.threshold}</span>}
            {metricValue != null && <span>Метрика: {metricValue}</span>}
            {when && <span>Получено: {when}</span>}
          </div>
        </div>
      </div>
    </Card>
  );
}
