import React, { useEffect, useMemo, useState } from 'react';
import MaterialPickerDialog from '@/components/materials/MaterialPickerDialog';
import { api } from '@/api';
import { useAuth } from '@/lib/AuthContext';
import { formatWelcomeGreeting, getGreetingName } from '@/lib/display-name';
import { resolveLessonStudentLabel } from '@/lib/studentLabels';
import { inviteUrlFromResponse, inviteUrlFromRow, isActiveInvite } from '@/lib/invite-links';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';
import { Copy, Link2 } from 'lucide-react';
import { Button, Badge, Card, PageLoading, ErrorState, PageShell } from '@/design-system';
import { toast } from '@/components/ui/use-toast';
import { filterLessonsWithinNext48Hours } from '@/lib/teacherUpcomingLessons';
import {
  buildCompletedLessonsMonthStats,
  formatCompletedMonthComparison,
} from '@/lib/completedLessonsMonthStats';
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
import RecurrenceApplyScopeDialog from '@/components/schedule/RecurrenceApplyScopeDialog';
import { lessonBelongsToSeries } from '@/lib/lessonSeriesScope';
import TeacherHomeHero from '@/components/teacher-home/TeacherHomeHero';
import TeacherHomeStats from '@/components/teacher-home/TeacherHomeStats';
import TeacherUpcomingWidget from '@/components/teacher-home/TeacherUpcomingWidget';
import TeacherPayoutsWidget from '@/components/teacher-home/TeacherPayoutsWidget';
import TeacherJourneyWidget from '@/components/teacher-home/TeacherJourneyWidget';
import TeacherQuickLinks from '@/components/teacher-home/TeacherQuickLinks';

export default function TeacherDashboard() {
  const { user } = useAuth();
  const [teacher, setTeacher] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [students, setStudents] = useState([]);
  const [paymentPeriods, setPaymentPeriods] = useState([]);
  const [invites, setInvites] = useState([]);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [latestInviteUrl, setLatestInviteUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [confirmAction, setConfirmAction] = useState(null);
  const [showMaterialPicker, setShowMaterialPicker] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [cancelScopeOpen, setCancelScopeOpen] = useState(false);
  const [cancelScope, setCancelScope] = useState('this');
  const [pendingCancelLesson, setPendingCancelLesson] = useState(null);
  const [completedMonthStats, setCompletedMonthStats] = useState(
    () => buildCompletedLessonsMonthStats(0, 0),
  );
  const [opsCounts, setOpsCounts] = useState({ today: 0, upcoming: 0 });
  const [upcomingOpen, setUpcomingOpen] = useState(false);
  const [payoutsOpen, setPayoutsOpen] = useState(false);
  const [invitePanelOpen, setInvitePanelOpen] = useState(false);
  const [journeyLoading, setJourneyLoading] = useState(true);
  const [journeyError, setJourneyError] = useState('');
  const [journeyData, setJourneyData] = useState(null);

  const activeInvites = useMemo(
    () => invites.filter(isActiveInvite),
    [invites],
  );

  const loadJourney = async () => {
    setJourneyLoading(true);
    setJourneyError('');
    try {
      const me = await api.journey.me();
      setJourneyData(me);
    } catch (err) {
      setJourneyError(err?.message || 'Не удалось загрузить Journey');
    } finally {
      setJourneyLoading(false);
    }
  };

  const loadData = async () => {
    if (!user) return;
    setLoadError(null);
    try {
      const [allTeachers, allLessons, allStudents, myPeriods, myInvites, monthStats] =
        await Promise.all([
          api.teachers.list(),
          api.lessons.list('-date', 200),
          api.students.list(),
          api.teacherPayments.myPeriods().catch(() => []),
          api.teacherInvites.list().catch(() => []),
          api.teachers.getCompletedLessonMonthStats().catch(() => null),
        ]);
      const t = allTeachers.find((x) => x.user_id === user.id || x.email === user.email);
      setTeacher(t);
      if (t) {
        setLessons(allLessons.filter((l) => l.teacher_id === t.id));
        setStudents(
          allStudents.filter(
            (s) =>
              s.assigned_teacher === t.id
              && s.status !== 'inactive'
              && (s.user_role == null || s.user_role === 'student' || s.userRole === 'student'),
          ),
        );
      } else {
        setLessons([]);
        setStudents([]);
      }
      setPaymentPeriods(Array.isArray(myPeriods) ? myPeriods : []);
      const inviteRows = Array.isArray(myInvites) ? myInvites : [];
      setInvites(inviteRows);
      const active = inviteRows.find(isActiveInvite);
      setLatestInviteUrl(active ? inviteUrlFromRow(active) : '');
      if (monthStats) {
        setCompletedMonthStats(
          buildCompletedLessonsMonthStats(
            monthStats.currentCount ?? monthStats.current_count,
            monthStats.previousCount ?? monthStats.previous_count,
          ),
        );
        setOpsCounts({
          today: Number(monthStats.todayCount ?? monthStats.today_count) || 0,
          upcoming: Number(
            monthStats.upcoming48hCount
              ?? monthStats.upcoming48h_count
              ?? monthStats.upcoming_48h_count,
          ) || 0,
        });
      } else {
        setCompletedMonthStats(buildCompletedLessonsMonthStats(0, 0));
        setOpsCounts({ today: 0, upcoming: 0 });
      }
    } catch (err) {
      setLoadError(err?.message || 'Не удалось загрузить данные');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      loadData();
      loadJourney();
    }
  }, [user]);

  /** Idempotent: server returns the single active link (creates only if missing). */
  const handleEnsureInvite = async () => {
    setInviteBusy(true);
    setInvitePanelOpen(true);
    try {
      const ensured = await api.teacherInvites.create();
      const url = inviteUrlFromResponse(ensured);
      setLatestInviteUrl(url);
      if (ensured?.created) {
        toast({ title: 'Ссылка приглашения создана' });
      } else {
        toast({ title: 'Ссылка уже существует' });
      }
      await loadData();
    } catch (err) {
      toast({
        title: 'Не удалось получить ссылку',
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setInviteBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    let url = latestInviteUrl;
    if (!url) {
      setInviteBusy(true);
      try {
        const ensured = await api.teacherInvites.create();
        url = inviteUrlFromResponse(ensured);
        setLatestInviteUrl(url);
        await loadData();
      } catch (err) {
        toast({
          title: 'Не удалось получить ссылку',
          description: err?.message,
          variant: 'destructive',
        });
        return;
      } finally {
        setInviteBusy(false);
      }
    }
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Ссылка скопирована' });
    } catch {
      toast({ title: 'Скопируйте ссылку вручную', description: url });
    }
  };

  const handleRevokeInvite = async (id) => {
    try {
      setInvites((prev) =>
        prev.map((row) =>
          row.id === id ? { ...row, revoked_at: new Date().toISOString() } : row,
        ),
      );
      setLatestInviteUrl('');
      await api.teacherInvites.revoke(id);
      toast({ title: 'Ссылка отозвана' });
      await loadData();
    } catch (err) {
      await loadData();
      toast({
        title: 'Не удалось отозвать ссылку',
        description: err?.message,
        variant: 'destructive',
      });
    }
  };

  const handleMarkComplete = async (lesson, materialIds = []) => {
    setActionBusy(true);
    try {
      await api.lessons.update(lesson.id, { status: 'completed', material_ids: materialIds });
      setConfirmAction(null);
      await loadData();
      await loadJourney();
    } catch (err) {
      toast({
        title: 'Не удалось завершить урок',
        description: err?.message || 'Попробуйте ещё раз',
        variant: 'destructive',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkCancelled = async (lesson, applyScope = 'this') => {
    setActionBusy(true);
    try {
      const payload = { status: 'cancelled' };
      if (applyScope && applyScope !== 'this') {
        payload.apply_scope = applyScope;
      }
      await api.lessons.update(lesson.id, payload);
      setConfirmAction(null);
      const series = applyScope === 'all' || applyScope === 'series';
      toast({
        title: series ? 'Занятия серии отменены' : 'Урок отменён',
      });
      await loadData();
    } catch (err) {
      toast({
        title: 'Не удалось отменить урок',
        description: err?.message || 'Попробуйте ещё раз',
        variant: 'destructive',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const beginCancel = (lesson) => {
    setConfirmAction(null);
    if (lessonBelongsToSeries(lesson)) {
      setPendingCancelLesson(lesson);
      setCancelScope('this');
      setCancelScopeOpen(true);
      return;
    }
    void handleMarkCancelled(lesson, 'this');
  };

  if (loading) {
    return (
      <PageShell maxWidth="lg">
        <PageLoading label="Загрузка кабинета" />
      </PageShell>
    );
  }

  if (loadError) {
    return (
      <PageShell maxWidth="lg">
        <ErrorState
          title="Не удалось загрузить кабинет"
          description={loadError}
          onRetry={() => {
            setLoading(true);
            loadData();
          }}
        />
      </PageShell>
    );
  }

  if (!teacher) {
    return (
      <PageShell maxWidth="lg">
        <Card className="p-8 text-center space-y-2">
          <p className="text-muted-foreground">Профиль преподавателя не найден для вашего аккаунта.</p>
          <p className="text-xs text-muted-foreground">Обратитесь к администратору.</p>
        </Card>
      </PageShell>
    );
  }

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const todayLessons = lessons.filter((l) => l.date === todayStr && l.status !== 'cancelled');
  const upcomingLessons = filterLessonsWithinNext48Hours(lessons);
  const completedMonth = formatCompletedMonthComparison(completedMonthStats);
  const todayCount = opsCounts.today || todayLessons.length;
  const upcomingCount = opsCounts.upcoming || upcomingLessons.length;
  const greetingProfile = getGreetingName(teacher)
    ? teacher
    : getGreetingName(user)
      ? user
      : null;

  return (
    <PageShell maxWidth="lg">
      <TeacherHomeHero
        greeting={formatWelcomeGreeting(greetingProfile)}
        subtitle="Сегодняшний день, выплаты и карьерный путь LONGHUA — под рукой."
        onInvite={handleEnsureInvite}
        inviteBusy={inviteBusy}
      />

      <TeacherHomeStats
        todayCount={todayCount}
        upcomingCount={upcomingCount}
        completedMonth={completedMonth}
        journeyTitle={journeyData?.currentTitle?.title || null}
      />

      {(invitePanelOpen || latestInviteUrl || activeInvites.length > 0) && (
        <Card className="p-4 sm:p-5 space-y-3 shadow-sm border-border/80">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Link2 className="h-4 w-4 text-brand" aria-hidden />
                Приглашение учеников
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                Одна постоянная ссылка. После регистрации и подтверждения email ученик закрепится за вами.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              intent="outline"
              onClick={handleCopyInvite}
              disabled={inviteBusy}
              className="gap-2"
              data-testid="teacher-invite-copy"
            >
              <Copy className="h-4 w-4" />
              Скопировать ссылку
            </Button>
          </div>
          {latestInviteUrl && (
            <p className="text-xs break-all text-brand" data-testid="teacher-invite-url">
              {latestInviteUrl}
            </p>
          )}
          {activeInvites.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-border">
              {activeInvites.slice(0, 5).map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <Badge variant="default">Активна</Badge>
                    <span className="ml-2 text-xs text-muted-foreground">
                      до {format(new Date(row.expires_at || row.expiresAt), 'dd.MM.yyyy')} · реферальных учеников:{' '}
                      {row.active_students_count ?? row.activeStudentsCount ?? row.use_count ?? 0}
                    </span>
                  </div>
                  <Button type="button" intent="ghost" size="sm" onClick={() => handleRevokeInvite(row.id)}>
                    Отозвать
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <TeacherUpcomingWidget
          open={upcomingOpen}
          onOpenChange={setUpcomingOpen}
          lessons={upcomingLessons}
          students={students}
          upcomingCount={upcomingCount}
          actionBusy={actionBusy}
          onComplete={(lesson) => {
            setConfirmAction({ type: 'complete', lesson });
            setShowMaterialPicker(true);
          }}
          onCancel={(lesson) => setConfirmAction({ type: 'cancel', lesson })}
        />
        <TeacherPayoutsWidget
          open={payoutsOpen}
          onOpenChange={setPayoutsOpen}
          periods={paymentPeriods}
        />
      </div>

      <TeacherJourneyWidget
        loading={journeyLoading}
        error={journeyError}
        data={journeyData}
        onRetry={loadJourney}
      />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-foreground">Быстрые переходы</h2>
        <TeacherQuickLinks />
      </section>

      {showMaterialPicker && confirmAction?.type === 'complete' && (
        <MaterialPickerDialog
          lessonInfo={`${resolveLessonStudentLabel(confirmAction.lesson, students)} · ${confirmAction.lesson.date} ${confirmAction.lesson.start_time}`}
          onConfirm={(materialIds) => {
            handleMarkComplete(confirmAction.lesson, materialIds);
            setShowMaterialPicker(false);
            setConfirmAction(null);
          }}
          onSkip={() => {
            handleMarkComplete(confirmAction.lesson, []);
            setShowMaterialPicker(false);
            setConfirmAction(null);
          }}
          onCancel={() => {
            setShowMaterialPicker(false);
            setConfirmAction(null);
          }}
        />
      )}

      <AlertDialog open={!!confirmAction && !showMaterialPicker} onOpenChange={() => setConfirmAction(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.type === 'complete' ? 'Отметить урок как завершённый?' : 'Отменить урок?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.type === 'complete'
                ? 'Урок будет отмечен как завершённый, а баланс ученика уменьшится на 1.'
                : 'Урок будет отменён. Баланс ученика не изменится.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionBusy}>Назад</AlertDialogCancel>
            <AlertDialogAction
              disabled={actionBusy}
              onClick={() =>
                confirmAction?.type === 'complete'
                  ? handleMarkComplete(confirmAction.lesson)
                  : beginCancel(confirmAction.lesson)
              }
              className={confirmAction?.type === 'complete' ? 'bg-emerald-600' : 'bg-red-600'}
            >
              {actionBusy ? 'Сохранение…' : 'Подтвердить'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RecurrenceApplyScopeDialog
        open={cancelScopeOpen}
        mode="status"
        value={cancelScope}
        onChange={setCancelScope}
        title="Отменить:"
        confirmLabel="Отменить"
        onCancel={() => {
          setCancelScopeOpen(false);
          setPendingCancelLesson(null);
        }}
        onConfirm={() => {
          if (!pendingCancelLesson) return;
          const lesson = pendingCancelLesson;
          setCancelScopeOpen(false);
          setPendingCancelLesson(null);
          void handleMarkCancelled(lesson, cancelScope);
        }}
      />
    </PageShell>
  );
}
