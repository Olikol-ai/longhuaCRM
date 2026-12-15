import { Link } from 'react-router-dom';
import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  NotebookPen,
  Sparkles,
  Users,
} from 'lucide-react';
import { Card } from '@/design-system';
import { createPageUrl } from '@/utils';

const LINKS = [
  { page: 'TeacherStudents', label: 'Ученики', icon: Users },
  { page: 'TeacherSchedule', label: 'Расписание', icon: CalendarDays },
  { page: 'TeacherAssessment', label: 'Экзамены', icon: ClipboardList },
  { page: 'HomeworkList', label: 'Домашние задания', icon: NotebookPen },
  { page: 'MaterialsHub', label: 'Материалы', icon: BookOpen },
  { page: 'TeacherJourney', label: 'Мой путь', icon: Sparkles },
];

/**
 * Uniform quick-action cards for everyday teacher tasks.
 */
export default function TeacherQuickLinks() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
      {LINKS.map(({ page, label, icon: Icon }) => (
        <Link
          key={page}
          to={createPageUrl(page)}
          className="group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 rounded-2xl"
        >
          <Card className="h-full min-h-[5.5rem] p-3 sm:p-4 border-border/80 shadow-sm transition-colors group-hover:bg-muted/40 group-hover:border-brand/30">
            <div className="flex h-full flex-col items-start justify-between gap-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="text-sm font-medium leading-snug text-foreground">
                {label}
              </span>
            </div>
          </Card>
        </Link>
      ))}
    </div>
  );
}
