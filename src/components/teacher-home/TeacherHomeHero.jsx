import { CalendarDays, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, Card } from '@/design-system';
import { createPageUrl } from '@/utils';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';

/**
 * Compact typographic welcome for the teacher home (no decorative illustration).
 */
export default function TeacherHomeHero({
  greeting,
  subtitle,
  onInvite,
  inviteBusy = false,
}) {
  return (
    <Card className="border-border/80 shadow-sm">
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {format(new Date(), 'EEEE, d MMMM yyyy', { locale: ru })}
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-foreground tracking-tight">
            {greeting}
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            {subtitle ||
              'Ваш рабочий день в LONGHUA — уроки, ученики и прогресс в одном месте.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            intent="primary"
            size="md"
            loading={inviteBusy}
            disabled={inviteBusy}
            onClick={onInvite}
            className="min-h-11 gap-2"
            data-testid="teacher-invite-create"
          >
            <UserPlus className="h-4 w-4" aria-hidden />
            Пригласить ученика
          </Button>
          <Button
            asChild
            intent="outline"
            size="md"
            className="min-h-11 gap-2"
          >
            <Link to={createPageUrl('TeacherSchedule')}>
              <CalendarDays className="h-4 w-4" aria-hidden />
              Расписание
            </Link>
          </Button>
        </div>
      </div>
    </Card>
  );
}
