import { useState } from 'react';
import { Badge, Card } from '@/design-system';
import { journeyIconFallbackSrc, journeyIconSrc } from '@/lib/journey-icons';
import { cn } from '@/lib/utils';

/**
 * WoW-inspired achievement card: earned (full color) or locked (desaturated).
 */
export function JourneyAchievementCard({
  achievement,
  highlight = false,
  className,
}) {
  const title = achievement?.title;
  const earned = achievement?.status === 'earned';
  const progress = achievement?.progress;
  const [src, setSrc] = useState(journeyIconSrc(title?.iconKey));
  const when = achievement?.awardedAt
    ? new Date(achievement.awardedAt).toLocaleString('ru-RU', {
        timeZone: 'Europe/Moscow',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  const barPct = earned
    ? 100
    : Math.min(100, Math.max(0, Number(progress?.percent) || 0));

  return (
    <Card
      data-testid={`journey-achievement-${achievement?.code || 'unknown'}`}
      data-status={earned ? 'earned' : 'locked'}
      className={cn(
        'journey-achievement-card relative overflow-hidden border p-3 sm:p-4 transition-colors',
        earned
          ? 'border-[color-mix(in_srgb,var(--journey-gold)_55%,var(--border))] bg-[color-mix(in_srgb,var(--journey-jade)_10%,var(--card))] shadow-sm'
          : 'border-border/70 bg-muted/30',
        highlight && 'ring-2 ring-[var(--journey-gold)]',
        'hover:border-[color-mix(in_srgb,var(--journey-gold)_40%,var(--border))]',
        className,
      )}
    >
      <div className="flex gap-3 sm:gap-4">
        <div
          className={cn(
            'relative shrink-0 rounded-xl overflow-hidden border',
            earned
              ? 'border-[color-mix(in_srgb,var(--journey-gold)_60%,transparent)] shadow-[0_0_0_1px_color-mix(in_srgb,var(--journey-gold)_25%,transparent)]'
              : 'border-border/60',
          )}
        >
          <img
            src={src}
            alt=""
            width={72}
            height={72}
            className={cn(
              'h-[4.5rem] w-[4.5rem] object-cover select-none',
              !earned && 'grayscale opacity-55 contrast-75',
            )}
            onError={() => setSrc(journeyIconFallbackSrc(title?.iconKey))}
            aria-hidden
          />
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm sm:text-base font-semibold text-foreground leading-snug">
              {title?.title || 'Достижение'}
            </h3>
            {earned ? (
              <Badge variant="gold">Получено</Badge>
            ) : (
              <Badge variant="outline">Не получено</Badge>
            )}
            {achievement?.source === 'manual' ? (
              <Badge variant="secondary">Особая</Badge>
            ) : null}
          </div>

          {title?.description ? (
            <p className="text-sm text-muted-foreground leading-snug">
              {title.description}
            </p>
          ) : null}

          {progress ? (
            <div className="space-y-1 pt-1">
              <div className="flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                <span>
                  {Math.min(progress.current, progress.target)} / {progress.target}{' '}
                  {progress.unit}
                </span>
                <span>{barPct}%</span>
              </div>
              <div
                className="h-2 rounded-full overflow-hidden bg-muted"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={barPct}
                aria-label={`Прогресс: ${title?.title || 'достижение'}`}
              >
                <div
                  className={cn(
                    'h-full rounded-full bg-brand motion-safe:transition-[width] motion-safe:duration-700 motion-safe:ease-out',
                    earned && 'bg-[var(--journey-gold)]',
                  )}
                  style={{ width: `${barPct}%` }}
                />
              </div>
            </div>
          ) : null}

          {earned && when ? (
            <p className="text-xs text-muted-foreground pt-0.5">
              Получено: {when}
            </p>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
