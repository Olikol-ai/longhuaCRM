import { useEffect, useState } from 'react';
import { Card } from '@/design-system';
import { journeyIconFallbackSrc, journeyIconSrc } from '@/lib/journey-icons';
import { cn } from '@/lib/utils';

function MiniIcon({ iconKey, earned }) {
  const [src, setSrc] = useState(journeyIconSrc(iconKey));
  return (
    <img
      src={src}
      alt=""
      width={40}
      height={40}
      className={cn(
        'h-10 w-10 rounded-lg object-cover border border-border/70',
        !earned && 'grayscale opacity-60',
      )}
      onError={() => setSrc(journeyIconFallbackSrc(iconKey))}
      aria-hidden
    />
  );
}

/**
 * Top summary for «Мой путь»: title, completion ring, recent awards.
 */
export function JourneySummaryHero({
  heading = 'Мой путь',
  currentTitle = null,
  metricValue = 0,
  metricLabel = '',
  summary = { earned: 0, total: 0, percent: 0 },
  recentAwards = [],
  periodLabel = null,
}) {
  const earned = Number(summary?.earned) || 0;
  const total = Number(summary?.total) || 0;
  const targetPct = Math.min(100, Math.max(0, Number(summary?.percent) || 0));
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
  }, [targetPct, reduceMotion]);

  const radius = 52;
  const stroke = 8;
  const c = 2 * Math.PI * radius;
  const offset = c - (pct / 100) * c;

  return (
    <Card
      className="relative overflow-hidden border-[color-mix(in_srgb,var(--journey-gold)_35%,var(--border))] shadow-sm"
      data-testid="journey-summary-hero"
    >
      <div
        className="absolute inset-0 pointer-events-none opacity-80"
        style={{
          background:
            'radial-gradient(ellipse at 0% 0%, color-mix(in srgb, var(--journey-gold) 16%, transparent), transparent 50%), radial-gradient(ellipse at 100% 0%, color-mix(in srgb, var(--journey-jade) 14%, transparent), transparent 45%)',
        }}
        aria-hidden
      />
      <div className="relative p-4 sm:p-6 grid gap-5 sm:grid-cols-[auto_1fr] sm:items-center">
        <div className="justify-self-center sm:justify-self-start">
          <svg
            width="128"
            height="128"
            viewBox="0 0 128 128"
            className="block"
            role="img"
            aria-label={`Выполнено ${pct}% достижений`}
          >
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="transparent"
              stroke="hsl(var(--muted))"
              strokeWidth={stroke}
            />
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="transparent"
              stroke="var(--journey-gold)"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
              transform="rotate(-90 64 64)"
              className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700 motion-safe:ease-out"
            />
            <text
              x="64"
              y="60"
              textAnchor="middle"
              className="fill-foreground"
              style={{ fontSize: '22px', fontWeight: 700 }}
            >
              {pct}%
            </text>
            <text
              x="64"
              y="80"
              textAnchor="middle"
              className="fill-muted-foreground"
              style={{ fontSize: '11px' }}
            >
              {earned}/{total}
            </text>
          </svg>
        </div>

        <div className="min-w-0 space-y-3 text-center sm:text-left">
          {periodLabel ? (
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {periodLabel}
            </p>
          ) : null}
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {heading}
            </h1>
            <p className="text-base sm:text-lg font-semibold text-foreground">
              {currentTitle?.title || 'Путь только начинается'}
            </p>
            <p className="text-sm text-muted-foreground">
              {metricValue} {metricLabel}
            </p>
          </div>
          <p className="text-sm sm:text-base font-medium text-foreground">
            {total > 0
              ? `Ты уже открыл ${earned} из ${total} достижений!`
              : 'Достижения появятся по мере прогресса.'}
          </p>

          {recentAwards?.length > 0 ? (
            <div className="pt-1 space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Последние достижения
              </p>
              <ul className="flex flex-wrap justify-center sm:justify-start gap-2">
                {recentAwards.slice(0, 5).map((award) => (
                  <li key={award.id} className="flex items-center gap-2 rounded-xl border border-border/70 bg-card/80 px-2 py-1.5 max-w-full">
                    <MiniIcon iconKey={award.title?.iconKey} earned />
                    <span className="text-xs font-medium text-foreground truncate max-w-[9rem]">
                      {award.title?.title || award.titleCode}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
