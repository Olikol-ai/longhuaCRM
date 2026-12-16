import { Card } from '@/design-system';
import { JourneyMedal } from '@/design-system/domain/JourneyMedal';
import { cn } from '@/lib/utils';

/**
 * Large «главное достижение» block for Мой путь.
 * Shows the highest earned title (by threshold/sortOrder), never the newest by date.
 */
export function JourneyTopTitle({
  achievement = null,
  className,
  emptyHint = 'Пройдите первый порог — и здесь появится ваша главная медаль.',
}) {
  const title = achievement?.title;
  const earned = Boolean(achievement && achievement.status === 'earned' && title);

  return (
    <Card
      className={cn(
        'relative overflow-hidden border shadow-sm',
        earned
          ? 'border-[color-mix(in_srgb,var(--journey-gold)_55%,var(--border))]'
          : 'border-border/80',
        className,
      )}
      data-testid="journey-top-title"
      data-state={earned ? 'earned' : 'empty'}
    >
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background: earned
            ? 'radial-gradient(ellipse at 20% 0%, color-mix(in srgb, var(--journey-gold) 22%, transparent), transparent 55%), radial-gradient(ellipse at 90% 100%, color-mix(in srgb, var(--journey-jade) 16%, transparent), transparent 50%)'
            : 'radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--journey-jade) 8%, transparent), transparent 60%)',
        }}
        aria-hidden
      />

      <div className="relative p-5 sm:p-7 flex flex-col sm:flex-row items-center gap-5 sm:gap-7 text-center sm:text-left">
        {earned ? (
          <JourneyMedal
            iconKey={title.iconKey}
            titleCode={title.code || achievement?.code}
            threshold={title.threshold}
            earned
            size="lg"
            className="sm:scale-110"
            alt={title.title || 'Главное достижение'}
          />
        ) : (
          <div
            className="h-24 w-24 rounded-full border-2 border-dashed border-border/80 bg-muted/40 flex items-center justify-center shrink-0"
            aria-hidden
          >
            <span className="text-xs font-medium text-muted-foreground px-2">
              Медаль
            </span>
          </div>
        )}

        <div className="min-w-0 space-y-2 max-w-xl">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Главное достижение
          </p>
          {earned ? (
            <>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground leading-tight">
                {title.title}
              </h2>
              {title.description ? (
                <p className="text-sm sm:text-base text-muted-foreground leading-snug">
                  {title.description}
                </p>
              ) : null}
              {title.threshold != null ? (
                <p className="text-xs text-muted-foreground tabular-nums pt-1">
                  Порог: {title.threshold}
                </p>
              ) : null}
            </>
          ) : (
            <>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                Пока без главного титула
              </h2>
              <p className="text-sm text-muted-foreground leading-snug">
                {emptyHint}
              </p>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
