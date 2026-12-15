import JourneyPageShell from '@/components/journey/JourneyPageShell';

export default function StudentJourney() {
  return (
    <JourneyPageShell
      title="Мой путь LONGHUA"
      subtitle="Накопительные титулы за все посещённые занятия с начала обучения."
      periodLabelBuilder={() => 'За всё время обучения'}
    />
  );
}
