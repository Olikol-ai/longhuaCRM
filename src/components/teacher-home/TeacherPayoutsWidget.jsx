import { format } from 'date-fns';
import { ru } from 'date-fns/locale';
import { DollarSign } from 'lucide-react';
import { EmptyState } from '@/design-system';
import { formatBYN } from '@/lib/formatters';
import TeacherCollapsibleWidget from './TeacherCollapsibleWidget';

function payoutHint(period) {
  const payoutDate = period?.payoutDate || period?.payout_date;
  if (!payoutDate) return null;
  try {
    return format(new Date(`${payoutDate}T00:00:00`), 'd MMMM yyyy', { locale: ru });
  } catch {
    return payoutDate;
  }
}

/**
 * Collapsible payouts widget — displays existing myPeriods payload only.
 */
export default function TeacherPayoutsWidget({ open, onOpenChange, periods }) {
  const list = Array.isArray(periods) ? periods : [];
  const current = list[0] || null;
  const total = list.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  return (
    <TeacherCollapsibleWidget
      id="teacher-payouts"
      title="Мои выплаты"
      open={open}
      onOpenChange={onOpenChange}
      summary={(
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-brand" aria-hidden />
            Мои выплаты
          </p>
          {current ? (
            <>
              <p className="text-base font-bold tabular-nums text-foreground">
                {formatBYN(current.amount)}
              </p>
              <p className="text-sm text-muted-foreground">{current.label}</p>
              {payoutHint(current) ? (
                <p className="text-xs text-muted-foreground">К выплате {payoutHint(current)}</p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Начислений пока нет</p>
          )}
        </div>
      )}
    >
      <div className="pt-3 space-y-3">
        {list.length === 0 ? (
          <EmptyState
            title="Начислений пока нет"
            description="После проведения занятий здесь появятся периоды выплат."
          />
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              Всего по показанным периодам:{' '}
              <span className="font-medium text-foreground tabular-nums">{formatBYN(total)}</span>
            </p>
            {list.map((period) => (
              <div
                key={period.key || period.month || period.label}
                className="rounded-xl border border-border/80 bg-muted/20 p-3 sm:p-4"
              >
                <p className="text-sm font-medium text-foreground">{period.label}</p>
                {payoutHint(period) ? (
                  <p className="text-xs text-muted-foreground mt-1">
                    К выплате {payoutHint(period)}
                  </p>
                ) : null}
                <p className="text-xs text-muted-foreground mt-2">Начислено</p>
                <p className="font-semibold tabular-nums text-foreground mt-0.5">
                  {formatBYN(period.amount)}
                </p>
              </div>
            ))}
          </>
        )}
      </div>
    </TeacherCollapsibleWidget>
  );
}
