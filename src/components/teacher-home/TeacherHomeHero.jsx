import { CalendarDays, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, Card } from '@/design-system';
import { createPageUrl } from '@/utils';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';

/**
 * Compact welcome banner for the teacher home.
 */
export default function TeacherHomeHero({
  greeting,
  subtitle,
  onInvite,
  inviteBusy = false,
}) {
  return (
    <Card className="relative overflow-hidden border-border/80 shadow-sm">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at 100% 0%, color-mix(in srgb, var(--brand) 14%, transparent), transparent 55%), linear-gradient(135deg, color-mix(in srgb, var(--brand) 6%, var(--card)), var(--card))',
        }}
        aria-hidden
      />
      <div className="relative flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6 p-4 sm:p-5">
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {format(new Date(), 'EEEE, d MMMM yyyy', { locale: ru })}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
            {greeting}
          </h1>
          <p className="text-sm text-muted-foreground max-w-xl">
            {subtitle || 'Ваш рабочий день в LONGHUA — уроки, ученики и прогресс в одном месте.'}
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button
              type="button"
              intent="primary"
              size="md"
              loading={inviteBusy}
              disabled={inviteBusy}
              onClick={onInvite}
              className="gap-2 min-h-11"
              data-testid="teacher-invite-create"
            >
              <UserPlus className="h-4 w-4" aria-hidden />
              Пригласить ученика
            </Button>
            <Link
              to={createPageUrl('TeacherSchedule')}
              className="inline-flex items-center justify-center gap-2 min-h-11 rounded-xl border border-border bg-background px-4 text-sm font-medium text-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
            >
              <CalendarDays className="h-4 w-4" aria-hidden />
              Расписание
            </Link>
          </div>
        </div>
        <div className="hidden sm:flex shrink-0 items-center justify-center">
          <img
            src="/brand/journey/dragon_trainer.svg"
            alt=""
            width={96}
            height={96}
            className="w-20 h-20 lg:w-24 lg:h-24 select-none drop-shadow-sm"
            aria-hidden
          />
        </div>
      </div>
    </Card>
  );
}
