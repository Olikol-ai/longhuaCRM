import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';
import { Calendar, CheckCircle2, XCircle } from 'lucide-react';
import { Button, EmptyState } from '@/design-system';
import { createPageUrl } from '@/utils';
import { resolveLessonStudentLabel } from '@/lib/studentLabels';
import TeacherCollapsibleWidget from './TeacherCollapsibleWidget';

function formatLessonWhen(lesson) {
  try {
    const day = format(new Date(`${lesson.date}T00:00:00`), 'd MMM', { locale: ru });
    return `${day} · ${lesson.start_time || lesson.startTime || '—'}`;
  } catch {
    return lesson.start_time || lesson.startTime || '—';
  }
}

/**
 * Collapsible upcoming lessons widget (uses existing lesson list).
 */
export default function TeacherUpcomingWidget({
  open,
  onOpenChange,
  lessons,
  students,
  upcomingCount,
  onComplete,
  onCancel,
  actionBusy = false,
}) {
  const nearest = lessons[0] || null;
  const restCount = Math.max(0, (upcomingCount || lessons.length) - (nearest ? 1 : 0));

  return (
    <TeacherCollapsibleWidget
      id="teacher-upcoming"
      title="Предстоящие уроки"
      open={open}
      onOpenChange={onOpenChange}
      summary={(
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">Предстоящие уроки</p>
          {nearest ? (
            <>
              <p className="text-base font-bold text-foreground tabular-nums">
                {formatLessonWhen(nearest)}
              </p>
              <p className="text-sm text-muted-foreground truncate">
                {resolveLessonStudentLabel(nearest, students)}
                {nearest.lesson_type || nearest.lessonType
                  ? ` · ${nearest.lesson_type === 'group' || nearest.lessonType === 'group' ? 'группа' : 'индивидуально'}`
                  : ''}
              </p>
              <p className="text-xs text-muted-foreground">
                {upcomingCount || lessons.length} в ближайшее время
                {restCount > 0 ? ` · ещё ${restCount}` : ''}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">В ближайшие два дня занятий нет</p>
          )}
        </div>
      )}
    >
      <div className="pt-3 space-y-3">
        {lessons.length === 0 ? (
          <EmptyState
            title="Нет ближайших занятий"
            description="Откройте расписание, чтобы запланировать урок."
          />
        ) : (
          lessons.map((lesson) => (
            <div
              key={lesson.id}
              className="rounded-xl border border-border/80 bg-muted/20 p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="text-center min-w-[3.5rem]">
                  <p className="text-xs text-muted-foreground">
                    {format(new Date(`${lesson.date}T00:00:00`), 'd MMM', { locale: ru })}
                  </p>
                  <p className="text-lg font-bold tabular-nums text-foreground">
                    {lesson.start_time || lesson.startTime}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {lesson.duration || 60} мин
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate">
                    {resolveLessonStudentLabel(lesson, students)}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {(lesson.lesson_type || lesson.lessonType) === 'group'
                      ? 'Групповое'
                      : 'Индивидуальное'}
                    {' · '}
                    {lesson.status === 'planned' ? 'Запланирован' : lesson.status}
                  </p>
                  {lesson.notes ? (
                    <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{lesson.notes}</p>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <Button
                  type="button"
                  intent="outline"
                  size="sm"
                  disabled={actionBusy}
                  onClick={() => onCancel(lesson)}
                  className="text-red-600 border-red-200 dark:border-red-900"
                >
                  <XCircle className="h-4 w-4 mr-1" aria-hidden />
                  Отменить
                </Button>
                <Button
                  type="button"
                  intent="primary"
                  size="sm"
                  disabled={actionBusy}
                  onClick={() => onComplete(lesson)}
                  className="bg-emerald-600 hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-4 w-4 mr-1" aria-hidden />
                  Завершить
                </Button>
              </div>
            </div>
          ))
        )}
        <Link
          to={createPageUrl('TeacherSchedule')}
          className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline min-h-11"
        >
          <Calendar className="h-4 w-4" aria-hidden />
          Открыть полное расписание
        </Link>
      </div>
    </TeacherCollapsibleWidget>
  );
}
