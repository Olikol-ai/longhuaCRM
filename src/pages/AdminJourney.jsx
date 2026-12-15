import { useEffect, useState } from 'react';
import { api } from '@/api';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  PageLoading,
  Badge,
  JourneyAchievementCard,
} from '@/design-system';

const JOURNEY_STYLE = {
  ['--journey-jade']: '#1f7a5c',
  ['--journey-gold']: '#c9a227',
};

export default function AdminJourney() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [backfillMsg, setBackfillMsg] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [manual, setManual] = useState({
    subjectType: 'teacher',
    subjectId: '',
    titleCode: '',
    periodKey: '',
    reason: '',
  });

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const overview = await api.journey.adminOverview();
      setData(overview);
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить Journey');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const runBackfill = async (dryRun) => {
    setBackfillMsg('');
    try {
      const report = await api.journey.backfill({ dryRun });
      setBackfillMsg(
        `${dryRun ? 'Dry-run' : 'Применено'}: teachers=${report.teachersProcessed}, months=${report.teacherMonthsProcessed}, teacherAwards≈${report.teacherAwardsGranted}, students=${report.studentsProcessed}, studentAwards≈${report.studentAwardsGranted}`,
      );
      if (!dryRun) await load();
    } catch (err) {
      setBackfillMsg(err?.message || 'Backfill failed');
    }
  };

  const grantManual = async () => {
    setBackfillMsg('');
    try {
      await api.journey.manualAward({
        subjectType: manual.subjectType,
        subjectId: manual.subjectId.trim(),
        titleCode: manual.titleCode.trim(),
        periodKey: manual.periodKey.trim() || undefined,
        reason: manual.reason.trim(),
      });
      setBackfillMsg('Ручная награда выдана');
      await load();
    } catch (err) {
      setBackfillMsg(err?.message || 'Не удалось выдать награду');
    }
  };

  const openTeacher = async (teacherId, name) => {
    setDetailBusy(true);
    setBackfillMsg('');
    try {
      const row = await api.journey.adminTeacher(teacherId);
      setDetail({ kind: 'teacher', name, data: row });
    } catch (err) {
      setBackfillMsg(err?.message || 'Не удалось открыть путь преподавателя');
    } finally {
      setDetailBusy(false);
    }
  };

  const openStudent = async (studentId, name) => {
    setDetailBusy(true);
    setBackfillMsg('');
    try {
      const row = await api.journey.adminStudent(studentId);
      setDetail({ kind: 'student', name, data: row });
    } catch (err) {
      setBackfillMsg(err?.message || 'Не удалось открыть путь ученика');
    } finally {
      setDetailBusy(false);
    }
  };

  if (loading) return <PageLoading label="Загрузка Journey" />;
  if (error && !data) {
    return (
      <div className="p-4 sm:p-6">
        <ErrorState title="Ошибка" description={error} onRetry={load} />
      </div>
    );
  }

  return (
    <div
      className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full min-w-0 space-y-6"
      style={JOURNEY_STYLE}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold">LONGHUA Journey</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Обзор карьерных и ученических достижений. Нажмите на пользователя, чтобы
            открыть полную коллекцию.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" intent="secondary" onClick={() => runBackfill(true)}>
            Dry-run backfill
          </Button>
          <Button type="button" intent="primary" onClick={() => runBackfill(false)}>
            Применить backfill
          </Button>
        </div>
      </div>

      {backfillMsg && <p className="text-sm text-muted-foreground">{backfillMsg}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      <Card className="p-4 space-y-3">
        <h2 className="font-semibold">Ручная награда</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          <select
            className="h-10 rounded-md border bg-background px-3 text-sm"
            value={manual.subjectType}
            onChange={(e) => setManual((s) => ({ ...s, subjectType: e.target.value }))}
          >
            <option value="teacher">Преподаватель</option>
            <option value="student">Ученик</option>
          </select>
          <Input
            placeholder="subject UUID"
            value={manual.subjectId}
            onChange={(e) => setManual((s) => ({ ...s, subjectId: e.target.value }))}
          />
          <Input
            placeholder="title code"
            value={manual.titleCode}
            onChange={(e) => setManual((s) => ({ ...s, titleCode: e.target.value }))}
          />
          <Input
            placeholder="period (обычно lifetime)"
            value={manual.periodKey}
            onChange={(e) => setManual((s) => ({ ...s, periodKey: e.target.value }))}
          />
          <Input
            className="sm:col-span-2"
            placeholder="Причина"
            value={manual.reason}
            onChange={(e) => setManual((s) => ({ ...s, reason: e.target.value }))}
          />
        </div>
        <Button type="button" onClick={grantManual}>
          Выдать
        </Button>
      </Card>

      {detail ? (
        <Card className="p-4 space-y-4" data-testid="admin-journey-detail">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {detail.kind === 'teacher' ? 'Преподаватель' : 'Ученик'}: {detail.name}
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {detail.data?.currentTitle?.title || 'Без звания'} ·{' '}
                {detail.data?.metricValue ?? 0} {detail.data?.metricLabel || ''} ·{' '}
                {detail.data?.summary?.earned ?? 0}/{detail.data?.summary?.total ?? 0}{' '}
                достижений
              </p>
            </div>
            <Button type="button" intent="outline" onClick={() => setDetail(null)}>
              Закрыть
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(detail.data?.achievements || []).map((achievement) => (
              <JourneyAchievementCard
                key={achievement.code}
                achievement={achievement}
              />
            ))}
          </div>
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Преподаватели — карьера (lifetime)</h2>
        {(data?.teachers || []).length === 0 ? (
          <EmptyState title="Нет данных" description="Нет преподавателей или уроков." />
        ) : (
          <div className="space-y-2">
            {data.teachers.map((row) => (
              <button
                key={row.teacherId}
                type="button"
                disabled={detailBusy}
                onClick={() => openTeacher(row.teacherId, row.name)}
                className="w-full text-left flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm min-h-11 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
              >
                <span className="font-medium">{row.name}</span>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{row.metricValue} ур.</Badge>
                  <span className="text-muted-foreground">
                    {row.currentTitle?.title || '—'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Ученики (накопительно)</h2>
        {(data?.students || []).length === 0 ? (
          <EmptyState title="Нет посещений" description="Пока нет учтённых посещений." />
        ) : (
          <div className="space-y-2">
            {data.students.map((row) => (
              <button
                key={row.studentId}
                type="button"
                disabled={detailBusy}
                onClick={() => openStudent(row.studentId, row.name)}
                className="w-full text-left flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm min-h-11 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
              >
                <span className="font-medium">{row.name}</span>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{row.metricValue} пос.</Badge>
                  <span className="text-muted-foreground">
                    {row.currentTitle?.title || '—'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
