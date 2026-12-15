import JourneyPageShell from '@/components/journey/JourneyPageShell';

export default function TeacherJourney() {
  return (
    <JourneyPageShell
      title="Мой путь LONGHUA"
      subtitle="Постоянные карьерные звания за все проведённые занятия. История сохраняется навсегда."
      periodLabelBuilder={() => 'За всё время работы'}
      showHistoryMonths={false}
    />
  );
}
