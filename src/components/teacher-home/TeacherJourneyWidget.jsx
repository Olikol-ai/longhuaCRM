import { Link } from 'react-router-dom';
import { Card, JourneyProgress, PageLoading, ErrorState } from '@/design-system';
import { createPageUrl } from '@/utils';

const JOURNEY_STYLE = {
  ['--journey-jade']: '#1f7a5c',
  ['--journey-gold']: '#c9a227',
};

/**
 * Compact Journey progress on teacher home (lifetime career).
 */
export default function TeacherJourneyWidget({ loading, error, data, onRetry }) {
  if (loading) {
    return (
      <Card className="p-5">
        <PageLoading label="Загрузка Journey" />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Card className="p-5">
        <ErrorState title="Journey" description={error} onRetry={onRetry} />
      </Card>
    );
  }

  return (
    <div style={JOURNEY_STYLE} className="space-y-3">
      <JourneyProgress
        metricValue={data?.metricValue ?? 0}
        metricLabel={data?.metricLabel || 'проведённых занятий за всё время'}
        currentTitle={data?.currentTitle}
        nextTitle={data?.nextTitle}
        remaining={data?.remaining}
        periodLabel="Карьера LONGHUA"
      />
      <Link
        to={createPageUrl('TeacherJourney')}
        className="inline-flex items-center text-sm font-medium text-brand hover:underline min-h-11"
      >
        Открыть мой путь LONGHUA
      </Link>
    </div>
  );
}
