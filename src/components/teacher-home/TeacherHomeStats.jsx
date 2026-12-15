import { Award, Calendar, CheckCircle2, Clock } from 'lucide-react';
import StatCard from '@/components/dashboard/StatCard';

/**
 * Top metric strip for teacher home.
 */
export default function TeacherHomeStats({
  todayCount,
  upcomingCount,
  completedMonth,
  journeyTitle,
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
      <StatCard
        title="Уроки сегодня"
        value={todayCount}
        icon={Calendar}
        color="brand"
        subtitle="Запланировано на сегодня"
      />
      <StatCard
        title="Предстоящие"
        value={upcomingCount}
        icon={Clock}
        color="muted"
        subtitle="В ближайшие 48 часов"
      />
      <StatCard
        title={completedMonth.label}
        value={completedMonth.value}
        icon={CheckCircle2}
        color="emerald"
        previousLine={completedMonth.previousLine}
        trendLine={completedMonth.trendLine}
        trendTone={completedMonth.trendTone}
      />
      <StatCard
        title="Звание LONGHUA"
        value={journeyTitle || '—'}
        icon={Award}
        color="amber"
        subtitle="Карьера за всё время"
      />
    </div>
  );
}
