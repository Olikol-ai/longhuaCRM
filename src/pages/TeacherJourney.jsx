import JourneyPageShell from '@/components/journey/JourneyPageShell';

export default function TeacherJourney() {
  return (
    <JourneyPageShell
      title="Мой путь LONGHUA"
      subtitle="Ежемесячные титулы за проведённые уроки. История прошлых месяцев сохраняется."
      periodLabelBuilder={(data) =>
        data?.periodKey ? `Сезон ${data.periodKey}` : null
      }
    />
  );
}
