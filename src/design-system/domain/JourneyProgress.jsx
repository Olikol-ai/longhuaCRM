import { useEffect, useState } from 'react';
import { Card } from '@/design-system';

/** Russian plural: 1 занятие / 2–4 занятия / 5+ занятий */
function ruPlural(n, one, few, many) {
  const abs = Math.abs(Number(n)) % 100;
  const n1 = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (n1 > 1 && n1 < 5) return few;
  if (n1 === 1) return one;
  return many;
}

/**
 * Gender-neutral progress copy: «До следующего достижения: 3 занятия».
 */
function formatRemainingToNext(remaining, metricLabel) {
  const n = Number(remaining);
  if (!Number.isFinite(n)) return '';
  const label = String(metricLabel || '').toLowerCase();
  let unit = '';
  if (label.includes('посещ')) {
    unit = ruPlural(n, 'посещение', 'посещения', 'посещений');
  } else if (label.includes('занят')) {
    unit = ruPlural(n, 'занятие', 'занятия', 'занятий');
  }
  return unit
    ? `До следующего достижения: ${n} ${unit}`
    : `До следующего достижения: ${n}`;
}

/**
 * Segment progress between current and next Journey title.
 * Formula: (metric - currentThreshold) / (nextThreshold - currentThreshold) * 100, clamped 0–100.
 *
 * @param {{
 *   metricValue: number,
 *   metricLabel: string,
 *   currentTitle?: { title?: string, threshold?: number|null, iconKey?: string|null }|null,
 *   nextTitle?: { title?: string, threshold?: number|null }|null,
 *   remaining?: number|null,
 *   periodLabel?: string|null,
 * }} props
 */
export function JourneyProgress({
  metricValue,
  metricLabel,
  currentTitle = null,
  nextTitle = null,
  remaining = null,
  periodLabel = null,
}) {
  const currentThreshold =
    currentTitle?.threshold != null && Number.isFinite(Number(currentTitle.threshold))
      ? Number(currentTitle.threshold)
      : 0;
  const nextThreshold =
    nextTitle?.threshold != null && Number.isFinite(Number(nextTitle.threshold))
      ? Number(nextTitle.threshold)
      : null;

  let targetPct = 100;
  if (nextThreshold != null && nextThreshold > currentThreshold) {
    targetPct = Math.min(
      100,
      Math.max(
        0,
        Math.round(
          ((Number(metricValue) - currentThreshold) /
            (nextThreshold - currentThreshold)) *
            100,
        ),
      ),
    );
  } else if (nextThreshold != null && nextThreshold <= currentThreshold) {
    targetPct = 100;
  }

  const [pct, setPct] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduceMotion(Boolean(mq.matches));
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      setPct(targetPct);
      return undefined;
    }
    setPct(0);
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => setPct(targetPct));
    });
    return () => cancelAnimationFrame(id);
  }, [targetPct, reduceMotion, metricValue, currentThreshold, nextThreshold]);

  return (
    <Card className="p-5 space-y-4 border-border/80 shadow-sm">
      {periodLabel ? (
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {periodLabel}
        </p>
      ) : null}
      <div>
        <h2 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
          {currentTitle?.title || 'Путь только начинается'}
        </h2>
        <p className="text-sm text-muted-foreground mt-1">
          {metricValue} {metricLabel}
        </p>
      </div>

      <div className="space-y-2">
        <div className="flex justify-between gap-3 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            {currentTitle?.title
              ? `С ${currentThreshold}`
              : `От 0`}
          </span>
          <span className="shrink-0 tabular-nums">{Math.round(pct)}%</span>
          <span className="min-w-0 truncate text-right">
            {nextTitle ? `До ${nextThreshold}` : 'Максимум'}
          </span>
        </div>
        <div
          className="h-3 rounded-full overflow-hidden bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-label="Прогресс до следующего звания"
        >
          <div
            className="h-full rounded-full bg-brand motion-safe:transition-[width] motion-safe:duration-700 motion-safe:ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>
        {nextTitle ? (
          <p className="text-sm text-foreground">
            Следующее достижение: <strong>{nextTitle.title}</strong>
            {remaining != null
              ? `. ${formatRemainingToNext(remaining, metricLabel)}`
              : ''}
          </p>
        ) : (
          <p className="text-sm text-foreground">
            Достигнуто высшее звание LONGHUA Journey.
          </p>
        )}
      </div>
    </Card>
  );
}
