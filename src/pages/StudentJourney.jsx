import JourneyPageShell from '@/components/journey/JourneyPageShell';

export default function StudentJourney() {
  return (
    <JourneyPageShell
      title="Мой путь"
      subtitle="Достижения LONGHUA за все подтверждённые посещения. Смотрите, что уже открыто и что ждёт впереди."
      periodLabelBuilder={() => 'За всё время обучения'}
    />
  );
}
