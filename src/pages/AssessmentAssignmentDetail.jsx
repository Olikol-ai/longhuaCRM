import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, Plus, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { api } from '@/api';
import {
  AssignmentStatusBadge,
  ResultStatusBadge,
} from '@/components/assessment/StatusBadges';
import ResponsiveTable from '@/components/responsive/ResponsiveTable';
import { Button } from '@/components/ui/button';
import { Button as DsButton } from '@/design-system';
import { Card } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from '@/components/ui/use-toast';
import { createPageUrl } from '@/utils';
import { useAssessmentAssignmentDetail } from '@/hooks/useAssessmentAssignments';
import {
  ASSIGNMENT_TARGET_LABEL,
  formatDateTime,
} from '@/lib/assessment-admin';
import { resolveAttemptAllowance } from '@/lib/assessment-ui';

const ATTEMPT_STATUS_LABEL = {
  created: 'Создана',
  started: 'В процессе',
  submitted: 'Сдана',
};

export default function AssessmentAssignmentDetail() {
  const [params] = useSearchParams();
  const assignmentId = params.get('id') || '';
  const navigate = useNavigate();
  const {
    assignment,
    exam,
    participants,
    learnerQuotas,
    attempts,
    results,
    loading,
    error,
    reload,
  } = useAssessmentAssignmentDetail(assignmentId);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [grantTarget, setGrantTarget] = useState(null);
  const [busy, setBusy] = useState(false);

  const baseAttempts = resolveAttemptAllowance(exam?.rule?.max_attempts, 0);
  const quotaByStudentId = useMemo(() => {
    const map = new Map();
    for (const row of learnerQuotas || []) {
      if (row?.student_id) map.set(row.student_id, row);
    }
    return map;
  }, [learnerQuotas]);

  const participantRows = useMemo(
    () =>
      (participants || []).map((participant) => {
        const quota = quotaByStudentId.get(participant.id);
        const used = Number(quota?.attempts_used ?? 0);
        const allowed = Number(
          quota?.attempts_allowed ?? baseAttempts,
        );
        return {
          ...participant,
          attemptsUsed: used,
          attemptsAllowed: allowed,
          canGrantExtra:
            assignment?.status !== 'cancelled' &&
            assignment?.status !== 'completed' &&
            used >= allowed,
        };
      }),
    [participants, quotaByStudentId, baseAttempts, assignment?.status],
  );

  const handleGrantExtra = async () => {
    if (!grantTarget?.id) return;
    setBusy(true);
    try {
      const result = await api.assessment.grantExtraAttempt(assignmentId, {
        student_id: grantTarget.id,
      });
      toast({
        title:
          result?.granted === false
            ? 'Попытка уже доступна'
            : 'Дополнительная попытка выдана',
        description:
          result?.attempts_allowed != null
            ? `${grantTarget.name}: доступно попыток ${result.attempts_allowed}. Предыдущие результаты не изменены.`
            : 'Предыдущие результаты не изменены.',
      });
      setGrantTarget(null);
      reload();
    } catch (err) {
      toast({
        title: 'Не удалось выдать попытку',
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    setBusy(true);
    try {
      await api.assessment.cancelAssignment(assignmentId);
      toast({ title: 'Назначение отменено' });
      setConfirmCancel(false);
      reload();
    } catch (err) {
      toast({
        title: 'Не удалось отменить',
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  if (!assignmentId) {
    return (
      <div className="p-6 max-w-lg mx-auto text-center space-y-4">
        <p>Не указано назначение.</p>
        <Button asChild variant="outline">
          <Link to={createPageUrl('AssessmentAssignments')}>К списку</Link>
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-brand" />
      </div>
    );
  }

  if (error || !assignment) {
    return (
      <div className="p-6 max-w-lg mx-auto space-y-4">
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 p-4 text-sm text-rose-800 dark:text-rose-200">
          {error?.message || 'Назначение не найдено'}
        </div>
        <Button asChild variant="outline">
          <Link to={createPageUrl('AssessmentAssignments')}>Назад</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6 pb-16">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Link
            to={createPageUrl('AssessmentAssignments')}
            className="text-xs text-muted-foreground hover:text-brand dark:hover:text-brand"
          >
            ← Назначения экзаменов
          </Link>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h1 className="text-2xl font-bold text-foreground">
              {exam?.name || 'Экзамен'}
            </h1>
            <AssignmentStatusBadge status={assignment.status} />
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {ASSIGNMENT_TARGET_LABEL[assignment.target_type] || assignment.target_type}
          </p>
        </div>
        {assignment.status !== 'cancelled' && assignment.status !== 'completed' && (
          <Button
            variant="outline"
            size="sm"
            className="text-rose-600"
            disabled={busy}
            onClick={() => setConfirmCancel(true)}
          >
            <XCircle className="h-4 w-4 mr-1" />
            Отменить
          </Button>
        )}
      </div>

      <Card className="p-4 sm:p-5 space-y-2 text-sm">
        <p className="text-muted-foreground dark:text-slate-300">
          <span className="text-muted-foreground">Период: </span>
          {formatDateTime(assignment.valid_from)} — {formatDateTime(assignment.valid_to)}
        </p>
        {exam?.rule && (
          <p className="text-muted-foreground dark:text-slate-300">
            <span className="text-muted-foreground">Правило: </span>
            {exam.rule.duration_minutes} мин · {baseAttempts} попыт. на ученика · проходной{' '}
            {exam.rule.pass_score_percent}%
          </p>
        )}
      </Card>

      <Card className="p-4 sm:p-5 space-y-3">
        <h2 className="font-semibold text-foreground">
          Назначенные пользователи ({participantRows.length})
        </h2>
        {participantRows.some(
          (p) => p.attemptsUsed < p.attemptsAllowed && !p.canGrantExtra,
        ) ? (
          <p
            className="text-sm text-foreground rounded-xl border border-brand/30 bg-brand-soft/40 dark:bg-brand-soft/20 px-3 py-2"
            data-testid="assignment-remaining-attempts-hint"
          >
            У ученика ещё есть доступные попытки в этом назначении. Повторно
            назначать экзамен не нужно — ученик начинает следующую попытку кнопкой
            «Пройти ещё раз» в разделе «Мои экзамены».
          </p>
        ) : null}
        {participantRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Список участников пуст</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {participantRows.map((participant) => (
              <li
                key={participant.id}
                className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                data-testid={`assignment-participant-${participant.id}`}
              >
                <div className="min-w-0">
                  <p className="text-sm text-foreground font-medium truncate">
                    {participant.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Использовано {participant.attemptsUsed} из {participant.attemptsAllowed}{' '}
                    попыт.
                  </p>
                </div>
                {participant.canGrantExtra && (
                  <DsButton
                    intent="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => setGrantTarget(participant)}
                    data-testid={`grant-extra-attempt-${participant.id}`}
                  >
                    <Plus className="h-4 w-4 mr-1" />
                    Выдать ещё одну попытку
                  </DsButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4 sm:p-5 space-y-3">
        <h2 className="font-semibold text-foreground">
          Попытки ({attempts.length})
        </h2>
        {attempts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Попыток ещё нет</p>
        ) : (
          <ResponsiveTable
            rows={attempts}
            columns={[
              {
                id: 'num',
                header: '№',
                cell: (a) => a.attempt_number,
              },
              {
                id: 'status',
                header: 'Статус',
                cell: (a) => ATTEMPT_STATUS_LABEL[a.status] || a.status,
              },
              {
                id: 'start',
                header: 'Старт',
                cell: (a) => formatDateTime(a.started_at),
              },
              {
                id: 'submit',
                header: 'Сдача',
                cell: (a) => formatDateTime(a.submitted_at),
              },
            ]}
            cardTitle={(a) => `Попытка #${a.attempt_number}`}
          />
        )}
      </Card>

      <Card className="p-4 sm:p-5 space-y-3">
        <h2 className="font-semibold text-foreground">
          Результаты ({results.length})
        </h2>
        {results.length === 0 ? (
          <p className="text-sm text-muted-foreground">Результатов пока нет</p>
        ) : (
          <ResponsiveTable
            rows={results}
            columns={[
              {
                id: 'attempt',
                header: 'Попытка',
                cell: (r) => `#${r.attempt_number}`,
              },
              {
                id: 'score',
                header: 'Баллы',
                cell: (r) => `${r.score} / ${r.max_score}`,
              },
              {
                id: 'percent',
                header: '%',
                cell: (r) =>
                  r.percent != null ? `${Number(r.percent).toFixed(0)}%` : '—',
              },
              {
                id: 'status',
                header: 'Статус',
                cell: (r) => <ResultStatusBadge status={r.status} />,
              },
            ]}
            cardTitle={(r) => `Попытка #${r.attempt_number}`}
            cardActions={(r) => (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  navigate(
                    `${createPageUrl('AssessmentResultDetail')}?id=${encodeURIComponent(r.id)}`,
                  )
                }
              >
                Открыть
              </Button>
            )}
          />
        )}
      </Card>

      <AlertDialog
        open={Boolean(grantTarget)}
        onOpenChange={(open) => {
          if (!open) setGrantTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Выдать ещё одну попытку?</AlertDialogTitle>
            <AlertDialogDescription>
              {grantTarget?.name || 'Ученик'} получит отдельное новое прохождение. Сданная
              попытка, ответы и оценка останутся без изменений. Другие ученики назначения не
              получат дополнительную попытку.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Назад</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={handleGrantExtra}>
              {busy ? 'Выдаём…' : 'Выдать попытку'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отменить назначение?</AlertDialogTitle>
            <AlertDialogDescription>
              Блокируется, если есть попытка в статусе started.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Назад</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={handleCancel}>
              {busy ? 'Отмена…' : 'Отменить'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
