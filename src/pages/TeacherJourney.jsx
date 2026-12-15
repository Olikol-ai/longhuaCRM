import JourneyPageShell from '@/components/journey/JourneyPageShell';

export default function TeacherJourney() {
  return (
    <JourneyPageShell
      title="Мой путь"
      subtitle="Карьерные достижения LONGHUA за все проведённые занятия. Собирайте звания — история сохраняется навсегда."
      periodLabelBuilder={() => 'За всё время работы'}
      showHistoryMonths={false}
    />
  );
}
