import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { api } from '@/api';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  NumberInput,
  PageLoading,
  Badge,
  JourneyAchievementCard,
  JourneyMedal,
  Textarea,
} from '@/design-system';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

const JOURNEY_STYLE = {
  ['--journey-jade']: '#1f7a5c',
  ['--journey-gold']: '#c9a227',
};

function FieldLabel({ htmlFor, children, hint }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
        {children}
      </Label>
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = 'Выберите…',
  searchPlaceholder = 'Поиск…',
  emptyText = 'Ничего не найдено',
  disabled = false,
  testId,
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((opt) => opt.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          intent="outline"
          disabled={disabled}
          data-testid={testId}
          role="combobox"
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          <span className="truncate text-left">
            {selected?.label || placeholder}
          </span>
          <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command>
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((opt) => (
                <CommandItem
                  key={opt.value}
                  value={`${opt.label} ${opt.value}`}
                  onSelect={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                >
                  <Check
                    className={cn(
                      'mr-2 size-4',
                      value === opt.value ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <span className="truncate">{opt.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function titleAudienceLabel(title) {
  if (
    title?.audience === 'student' ||
    String(title?.code || '').startsWith('student_')
  ) {
    return 'Ученик';
  }
  return 'Преподаватель';
}

export default function AdminJourney() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [backfillMsg, setBackfillMsg] = useState('');
  const [formError, setFormError] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [grantBusy, setGrantBusy] = useState(false);
  const [editBusy, setEditBusy] = useState(false);

  const [manual, setManual] = useState({
    subjectType: 'teacher',
    subjectId: '',
    titleCode: '',
    reason: '',
  });

  const [editCode, setEditCode] = useState('');
  const [editForm, setEditForm] = useState({
    title: '',
    description: '',
    threshold: '',
    isActive: true,
    sortOrder: '',
    category: 'teachers',
    rarity: 'common',
    isSecret: false,
    displayPriority: '',
    isFinancePrivate: false,
  });

  const [officeUserId, setOfficeUserId] = useState('');
  const [officeComment, setOfficeComment] = useState('');
  const [officeBusy, setOfficeBusy] = useState(false);
  const [officeUsers, setOfficeUsers] = useState([]);
  const [officeVisits, setOfficeVisits] = useState([]);
  const [outbox, setOutbox] = useState([]);
  const [outboxBusy, setOutboxBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [overview, titles, directory, visits] = await Promise.all([
        api.journey.adminOverview(),
        api.journey.titles().catch(() => null),
        api.users.directory().catch(() => []),
        api.journey.listOfficeVisits(40).catch(() => []),
      ]);
      setData(overview);
      const accounts = (Array.isArray(directory) ? directory : [])
        .filter(
          (row) =>
            row?.has_account !== false &&
            row?.hasAccount !== false &&
            (row?.user_id || row?.userId || row?.id) &&
            row?.entry_type !== 'student_profile' &&
            row?.entry_type !== 'teacher_profile' &&
            row?.entry_type !== 'tutor_profile' &&
            String(row?.status || '').toLowerCase() !== 'blocked',
        )
        .map((row) => {
          const userId = row.user_id || row.userId || row.id;
          const name =
            row.full_name ||
            row.fullName ||
            [row.first_name || row.firstName, row.last_name || row.lastName]
              .filter(Boolean)
              .join(' ') ||
            row.email ||
            userId;
          const role = row.role || 'user';
          const roleLabel =
            role === 'teacher'
              ? 'преподаватель'
              : role === 'student'
                ? 'ученик'
                : role === 'tutor'
                  ? 'тьютор'
                  : role === 'admin'
                    ? 'админ'
                    : role;
          const email = row.email ? String(row.email) : '';
          return {
            value: String(userId),
            label: `${name} · ${roleLabel}${email ? ` · ${email}` : ''}`,
          };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'ru'));
      setOfficeUsers(accounts);
      setOfficeVisits(Array.isArray(visits) ? visits : []);
      const list = Array.isArray(titles)
        ? titles
        : [
            ...(overview?.titles?.teacher || []),
            ...(overview?.titles?.student || []),
          ];
      setCatalog(list);
      if (!editCode && list[0]?.code) {
        setEditCode(list[0].code);
      }
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить Journey');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    loadOutbox().catch(() => undefined);
  }, []);

  useEffect(() => {
    const row = catalog.find((t) => t.code === editCode);
    if (!row) return;
    setEditForm({
      title: row.title || '',
      description: row.description || '',
      threshold: row.threshold == null ? '' : String(row.threshold),
      isActive: row.isActive !== false,
      sortOrder: row.sortOrder == null ? '' : String(row.sortOrder),
      category: row.category || 'teachers',
      rarity: row.rarity || 'common',
      isSecret: Boolean(row.isSecret),
      displayPriority:
        row.displayPriority == null ? '' : String(row.displayPriority),
      isFinancePrivate: Boolean(row.isFinancePrivate),
    });
  }, [editCode, catalog]);

  const titleOptions = useMemo(() => {
    const audience = manual.subjectType === 'student' ? 'student' : 'teacher';
    return catalog.filter((t) => {
      const aud =
        t.audience ||
        (String(t.code || '').startsWith('student_') ? 'student' : 'teacher');
      return aud === audience && t.isActive !== false;
    });
  }, [catalog, manual.subjectType]);

  useEffect(() => {
    if (!titleOptions.some((t) => t.code === manual.titleCode)) {
      setManual((s) => ({ ...s, titleCode: titleOptions[0]?.code || '' }));
    }
  }, [titleOptions, manual.titleCode]);

  const personOptions = useMemo(() => {
    if (manual.subjectType === 'student') {
      return (data?.students || []).map((row) => ({
        value: row.studentId,
        label: `${row.name} · ${row.metricValue} пос.`,
      }));
    }
    return (data?.teachers || []).map((row) => ({
      value: row.teacherId,
      label: `${row.name} · ${row.metricValue} ур.`,
    }));
  }, [data, manual.subjectType]);

  useEffect(() => {
    if (!personOptions.some((p) => p.value === manual.subjectId)) {
      setManual((s) => ({ ...s, subjectId: personOptions[0]?.value || '' }));
    }
  }, [personOptions, manual.subjectId]);

  const editTitleOptions = useMemo(
    () =>
      catalog.map((title) => ({
        value: title.code,
        label: `${titleAudienceLabel(title)} · ${title.title}`,
      })),
    [catalog],
  );

  const grantTitleOptions = useMemo(
    () =>
      titleOptions.map((title) => ({
        value: title.code,
        label:
          title.threshold != null
            ? `${title.title} · порог ${title.threshold}`
            : title.title,
      })),
    [titleOptions],
  );

  const runBackfill = async (dryRun) => {
    setBackfillMsg('');
    try {
      const report = await api.journey.backfill({ dryRun });
      const awards =
        (report.teacherAwardsGranted || 0) + (report.studentAwardsGranted || 0);
      const officeLessons = report.officeLessonsScanned ?? 0;
      const officeCreated = report.officeVisitsCreated ?? 0;
      setBackfillMsg(
        dryRun
          ? `Проверка: обработано преподавателей ${report.teachersProcessed}, учеников ${report.studentsProcessed}; к выдаче наград ≈${awards}; очных занятий в студии к учёту: ${officeLessons}`
          : `Синхронизация выполнена: пересчитаны метрики и достижения для ${report.teachersProcessed} преподавателей и ${report.studentsProcessed} учеников; выдано новых наград: ${awards}; очных занятий проверено: ${officeLessons}, новых визитов в студию: ${officeCreated}`,
      );
      if (!dryRun) await load();
    } catch (err) {
      setBackfillMsg(err?.message || 'Не удалось выполнить синхронизацию');
    }
  };

  const grantManual = async () => {
    setFormError('');
    setBackfillMsg('');
    if (!manual.subjectType || !manual.subjectId || !manual.titleCode) {
      setFormError('Выберите роль, человека и достижение.');
      return;
    }
    if (manual.reason.trim().length < 3) {
      setFormError('Укажите причину — не короче 3 символов.');
      return;
    }
    setGrantBusy(true);
    try {
      await api.journey.manualAward({
        subjectType: manual.subjectType,
        subjectId: manual.subjectId,
        titleCode: manual.titleCode,
        periodKey: 'lifetime',
        reason: manual.reason.trim(),
      });
      setBackfillMsg('Особая награда выдана.');
      setManual((s) => ({ ...s, reason: '' }));
      await load();
    } catch (err) {
      setFormError(err?.message || 'Не удалось выдать награду');
    } finally {
      setGrantBusy(false);
    }
  };

  const saveTitle = async () => {
    setFormError('');
    setBackfillMsg('');
    if (!editCode) {
      setFormError('Выберите достижение для редактирования.');
      return;
    }
    if (!editForm.title.trim()) {
      setFormError('Название обязательно.');
      return;
    }
    const thresholdRaw = editForm.threshold.trim();
    const sortRaw = editForm.sortOrder.trim();
    const payload = {
      title: editForm.title.trim(),
      description: editForm.description.trim() || null,
      isActive: Boolean(editForm.isActive),
    };
    if (thresholdRaw === '') {
      payload.threshold = null;
    } else {
      const n = Number(thresholdRaw);
      if (!Number.isInteger(n) || n < 0) {
        setFormError('Порог должен быть целым числом ≥ 0.');
        return;
      }
      payload.threshold = n;
    }
    if (sortRaw !== '') {
      const s = Number(sortRaw);
      if (!Number.isInteger(s)) {
        setFormError('Порядок сортировки — целое число.');
        return;
      }
      payload.sortOrder = s;
    }
    payload.category = editForm.category;
    payload.rarity = editForm.rarity;
    payload.isSecret = Boolean(editForm.isSecret);
    payload.isFinancePrivate = Boolean(editForm.isFinancePrivate);
    const prioRaw = String(editForm.displayPriority || '').trim();
    if (prioRaw !== '') {
      const p = Number(prioRaw);
      if (!Number.isInteger(p)) {
        setFormError('Приоритет отображения — целое число.');
        return;
      }
      payload.displayPriority = p;
    }
    setEditBusy(true);
    try {
      await api.journey.updateTitle(editCode, payload);
      setBackfillMsg('Достижение сохранено.');
      await load();
    } catch (err) {
      setFormError(err?.message || 'Не удалось сохранить достижение');
    } finally {
      setEditBusy(false);
    }
  };

  const officeUserOptions = useMemo(() => officeUsers, [officeUsers]);

  const recordOfficeVisit = async () => {
    setFormError('');
    setBackfillMsg('');
    if (!officeUserId.trim()) {
      setFormError('Выберите пользователя из списка.');
      return;
    }
    if (officeBusy) return;
    setOfficeBusy(true);
    try {
      await api.journey.createOfficeVisit({
        userId: officeUserId.trim(),
        comment: officeComment.trim() || undefined,
      });
      const visits = await api.journey.listOfficeVisits(40).catch(() => []);
      setOfficeVisits(Array.isArray(visits) ? visits : []);
      setBackfillMsg(
        `Визит в офис записан. Всего недавних визитов: ${Array.isArray(visits) ? visits.length : '—'}`,
      );
      setOfficeComment('');
    } catch (err) {
      setFormError(err?.message || 'Не удалось записать визит');
    } finally {
      setOfficeBusy(false);
    }
  };

  const loadOutbox = async () => {
    setOutboxBusy(true);
    try {
      const rows = await api.journey.listOutbox(40);
      setOutbox(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setFormError(err?.message || 'Не удалось загрузить outbox');
    } finally {
      setOutboxBusy(false);
    }
  };

  const flushOutbox = async () => {
    setOutboxBusy(true);
    try {
      const res = await api.journey.processOutbox(40);
      const processed = res?.processed ?? 0;
      const settled = res?.settled ?? 0;
      setBackfillMsg(
        `Outbox: обработано ${processed}, исторических пропущено ${settled}`,
      );
      await loadOutbox();
    } catch (err) {
      setFormError(err?.message || 'Не удалось обработать outbox');
    } finally {
      setOutboxBusy(false);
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

  const selectedTitle = catalog.find((t) => t.code === editCode);

  return (
    <div
      className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto w-full min-w-0 space-y-6"
      style={JOURNEY_STYLE}
      data-testid="admin-journey-page"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            LONGHUA Journey
          </h1>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Управление достижениями: выдайте особую награду, настройте пороги и
            откройте коллекцию пользователя.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" intent="secondary" onClick={() => runBackfill(true)}>
            Проверить синхронизацию
          </Button>
          <Button type="button" intent="primary" onClick={() => runBackfill(false)}>
            Синхронизировать награды
          </Button>
        </div>
      </div>

      {backfillMsg ? (
        <p className="text-sm text-muted-foreground" role="status">
          {backfillMsg}
        </p>
      ) : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
      {formError ? (
        <p className="text-sm text-red-600" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 sm:p-5 space-y-4 border-border/80 shadow-sm">
          <div>
            <h2 className="text-lg font-semibold">Выдать особую награду</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Выберите человека и достижение из списка. Период всегда «За всё
              время».
            </p>
          </div>

          <div className="space-y-3">
            <FieldLabel htmlFor="manual-role" hint="Кому выдаём награду">
              Роль
            </FieldLabel>
            <Select
              value={manual.subjectType}
              onValueChange={(value) =>
                setManual((s) => ({
                  ...s,
                  subjectType: value,
                  subjectId: '',
                  titleCode: '',
                }))
              }
            >
              <SelectTrigger id="manual-role" data-testid="admin-journey-role">
                <SelectValue placeholder="Выберите роль" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="teacher">Преподаватель</SelectItem>
                <SelectItem value="student">Ученик</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-3">
            <FieldLabel
              htmlFor="manual-person"
              hint="Только действующие пользователи из обзора Journey"
            >
              {manual.subjectType === 'student' ? 'Ученик' : 'Преподаватель'}
            </FieldLabel>
            <SearchableSelect
              id="manual-person"
              value={manual.subjectId}
              onChange={(value) =>
                setManual((s) => ({ ...s, subjectId: value }))
              }
              options={personOptions}
              placeholder={
                personOptions.length
                  ? 'Выберите из списка'
                  : 'Нет доступных людей'
              }
              searchPlaceholder="Начните вводить имя…"
              emptyText="Никого не найдено"
              disabled={personOptions.length === 0}
              testId="admin-journey-person"
            />
          </div>

          <div className="space-y-3">
            <FieldLabel
              htmlFor="manual-title"
              hint="Активные достижения выбранной роли"
            >
              Достижение
            </FieldLabel>
            <SearchableSelect
              id="manual-title"
              value={manual.titleCode}
              onChange={(value) =>
                setManual((s) => ({ ...s, titleCode: value }))
              }
              options={grantTitleOptions}
              placeholder="Выберите достижение"
              searchPlaceholder="Поиск достижения…"
              emptyText="Нет достижений"
              disabled={grantTitleOptions.length === 0}
              testId="admin-journey-title"
            />
          </div>

          <div className="space-y-3">
            <FieldLabel htmlFor="manual-period">Период</FieldLabel>
            <Input
              id="manual-period"
              value="За всё время"
              readOnly
              disabled
              className="bg-muted/40"
            />
          </div>

          <div className="space-y-3">
            <FieldLabel htmlFor="manual-reason" hint="Обязательно, минимум 3 символа">
              Причина *
            </FieldLabel>
            <Textarea
              id="manual-reason"
              value={manual.reason}
              onChange={(e) =>
                setManual((s) => ({ ...s, reason: e.target.value }))
              }
              placeholder="Например: особый вклад в сезоне"
              className="min-h-24"
            />
          </div>

          <Button
            type="button"
            intent="primary"
            loading={grantBusy}
            disabled={grantBusy || !manual.subjectId || !manual.titleCode}
            onClick={grantManual}
            data-testid="admin-journey-grant"
          >
            Выдать награду
          </Button>
        </Card>

        <Card className="p-4 sm:p-5 space-y-4 border-border/80 shadow-sm">
          <div className="flex items-start gap-3">
            {selectedTitle ? (
              <JourneyMedal
                iconKey={selectedTitle.iconKey}
                titleCode={selectedTitle.code}
                threshold={selectedTitle.threshold}
                earned
                size="md"
              />
            ) : null}
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">Настройка достижения</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Измените название, описание, порог и доступность. История выдач
                не затрагивается.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <FieldLabel htmlFor="edit-code">Достижение</FieldLabel>
            <SearchableSelect
              id="edit-code"
              value={editCode}
              onChange={setEditCode}
              options={editTitleOptions}
              placeholder="Выберите достижение"
              searchPlaceholder="Поиск достижения…"
              emptyText="Нет достижений"
              disabled={editTitleOptions.length === 0}
              testId="admin-journey-edit-code"
            />
          </div>

          <div className="space-y-3">
            <FieldLabel htmlFor="edit-title">Название *</FieldLabel>
            <Input
              id="edit-title"
              value={editForm.title}
              onChange={(e) =>
                setEditForm((s) => ({ ...s, title: e.target.value }))
              }
            />
          </div>

          <div className="space-y-3">
            <FieldLabel htmlFor="edit-description">Описание</FieldLabel>
            <Textarea
              id="edit-description"
              value={editForm.description}
              onChange={(e) =>
                setEditForm((s) => ({ ...s, description: e.target.value }))
              }
              className="min-h-20"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-3">
              <FieldLabel
                htmlFor="edit-threshold"
                hint="Пусто = без числового порога"
              >
                Порог
              </FieldLabel>
              <NumberInput
                id="edit-threshold"
                min={0}
                step={1}
                value={editForm.threshold}
                onChange={(e) =>
                  setEditForm((s) => ({ ...s, threshold: e.target.value }))
                }
                placeholder="Например, 100"
              />
            </div>
            <div className="space-y-3">
              <FieldLabel htmlFor="edit-sort">Порядок в списке</FieldLabel>
              <NumberInput
                id="edit-sort"
                step={1}
                value={editForm.sortOrder}
                onChange={(e) =>
                  setEditForm((s) => ({ ...s, sortOrder: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-3">
              <FieldLabel htmlFor="edit-category">Категория</FieldLabel>
              <Select
                value={editForm.category}
                onValueChange={(value) =>
                  setEditForm((s) => ({ ...s, category: value }))
                }
              >
                <SelectTrigger id="edit-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {[
                    'students',
                    'teachers',
                    'streaks',
                    'packages',
                    'finance',
                    'life',
                    'special',
                    'secret',
                  ].map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-3">
              <FieldLabel htmlFor="edit-rarity">Редкость</FieldLabel>
              <Select
                value={editForm.rarity}
                onValueChange={(value) =>
                  setEditForm((s) => ({ ...s, rarity: value }))
                }
              >
                <SelectTrigger id="edit-rarity">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {['common', 'rare', 'epic', 'legendary'].map((r) => (
                    <SelectItem key={r} value={r}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-3">
            <FieldLabel htmlFor="edit-priority">Приоритет отображения</FieldLabel>
            <NumberInput
              id="edit-priority"
              step={1}
              value={editForm.displayPriority}
              onChange={(e) =>
                setEditForm((s) => ({
                  ...s,
                  displayPriority: e.target.value,
                }))
              }
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">Доступно в коллекции</p>
              <p className="text-xs text-muted-foreground">
                Выключенные достижения не выдаются автоматически
              </p>
            </div>
            <Switch
              checked={editForm.isActive}
              onCheckedChange={(checked) =>
                setEditForm((s) => ({ ...s, isActive: checked }))
              }
              aria-label="Доступно в коллекции"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">Секретное</p>
              <p className="text-xs text-muted-foreground">
                В коллекции отображается как ??? до получения
              </p>
            </div>
            <Switch
              checked={editForm.isSecret}
              onCheckedChange={(checked) =>
                setEditForm((s) => ({ ...s, isSecret: checked }))
              }
              aria-label="Секретное достижение"
            />
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-border/70 px-3 py-2.5">
            <div>
              <p className="text-sm font-medium">Финансы (приватно)</p>
              <p className="text-xs text-muted-foreground">
                Видно только субъекту и администратору
              </p>
            </div>
            <Switch
              checked={editForm.isFinancePrivate}
              onCheckedChange={(checked) =>
                setEditForm((s) => ({ ...s, isFinancePrivate: checked }))
              }
              aria-label="Приватное финансовое достижение"
            />
          </div>

          <Button
            type="button"
            intent="primary"
            loading={editBusy}
            disabled={editBusy || !editCode}
            onClick={saveTitle}
            data-testid="admin-journey-save-title"
          >
            Сохранить достижение
          </Button>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 sm:p-5 space-y-4 border-border/80 shadow-sm">
          <div>
            <h2 className="text-lg font-semibold">Визит в студию</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Ручная отметка: человек пришёл в студию не на занятие (встреча,
              документы, материалы). Очные занятия в студии учитываются
              автоматически при завершении урока.
            </p>
          </div>
          <div className="space-y-3">
            <FieldLabel
              htmlFor="office-user"
              hint="Аккаунты CRM: преподаватели, ученики и другие роли"
            >
              Пользователь
            </FieldLabel>
            <SearchableSelect
              id="office-user"
              value={officeUserId}
              onChange={setOfficeUserId}
              options={officeUserOptions}
              placeholder="Выберите пользователя"
              searchPlaceholder="Поиск по имени или email…"
              emptyText="Пользователи не найдены"
              testId="admin-journey-office-user"
            />
          </div>
          <div className="space-y-3">
            <FieldLabel htmlFor="office-comment">Комментарий</FieldLabel>
            <Input
              id="office-comment"
              value={officeComment}
              onChange={(e) => setOfficeComment(e.target.value)}
            />
          </div>
          <Button
            type="button"
            intent="primary"
            loading={officeBusy}
            disabled={officeBusy || !officeUserId}
            onClick={recordOfficeVisit}
            data-testid="admin-journey-office-submit"
          >
            Записать визит
          </Button>
          {officeVisits.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Недавних визитов в списке: {officeVisits.length}
            </p>
          ) : null}
        </Card>

        <Card className="p-4 sm:p-5 space-y-4 border-border/80 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold">Telegram outbox</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Очередь уведомлений о наградах через рабочий CRM Telegram-бот.
                Обрабатывается автоматически каждую минуту.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                intent="outline"
                size="sm"
                loading={outboxBusy}
                onClick={loadOutbox}
              >
                Обновить
              </Button>
              <Button
                type="button"
                intent="primary"
                size="sm"
                loading={outboxBusy}
                onClick={flushOutbox}
              >
                Обработать
              </Button>
            </div>
          </div>
          {outbox.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Нет записей (нажмите «Обновить»).
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-auto">
              {outbox.map((row) => {
                const label =
                  row.displayStatus ||
                  row.display_status ||
                  row.status;
                const title =
                  row.awardTitle ||
                  row.award_title ||
                  row.titleCode ||
                  row.title_code ||
                  row.awardId ||
                  row.award_id;
                const sentAt = row.sentAt || row.sent_at;
                const nextAt = row.nextAttemptAt || row.next_attempt_at;
                const err = row.lastError || row.last_error;
                return (
                  <div
                    key={row.id}
                    className="rounded-xl border border-border/70 px-3 py-2 text-sm"
                    data-testid="admin-journey-outbox-row"
                  >
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium">{label}</span>
                      <span className="text-muted-foreground tabular-nums">
                        попыток: {row.attempts ?? 0}
                      </span>
                    </div>
                    {title ? (
                      <p className="text-xs text-muted-foreground mt-1 truncate">
                        {title}
                      </p>
                    ) : null}
                    {sentAt ? (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Отправлено:{' '}
                        {new Date(sentAt).toLocaleString('ru-RU', {
                          timeZone: 'Europe/Moscow',
                        })}
                      </p>
                    ) : null}
                    {nextAt && row.status === 'failed' ? (
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Следующая попытка:{' '}
                        {new Date(nextAt).toLocaleString('ru-RU', {
                          timeZone: 'Europe/Moscow',
                        })}
                      </p>
                    ) : null}
                    {err ? (
                      <p className="text-xs text-red-600 mt-1">{err}</p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {detail ? (
        <Card
          className="p-4 sm:p-5 space-y-4 border-border/80 shadow-sm"
          data-testid="admin-journey-detail"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">
                {detail.kind === 'teacher' ? 'Преподаватель' : 'Ученик'}:{' '}
                {detail.name}
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {detail.data?.currentTitle?.title || 'Без звания'} ·{' '}
                {detail.data?.metricValue ?? 0} {detail.data?.metricLabel || ''} ·{' '}
                Получено достижений:{' '}
                {detail.data?.summary?.earned ?? 0} из{' '}
                {detail.data?.summary?.total ?? 0}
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
        <h2 className="text-lg font-semibold">Преподаватели</h2>
        {(data?.teachers || []).length === 0 ? (
          <EmptyState
            title="Нет действующих преподавателей"
            description="В обзоре только активные профили с ролью преподавателя."
          />
        ) : (
          <div className="space-y-2">
            {data.teachers.map((row) => (
              <button
                key={row.teacherId}
                type="button"
                disabled={detailBusy}
                onClick={() => openTeacher(row.teacherId, row.name)}
                className="w-full text-left flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/80 bg-card px-3 py-2.5 text-sm min-h-11 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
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
        <h2 className="text-lg font-semibold">Ученики</h2>
        {(data?.students || []).length === 0 ? (
          <EmptyState
            title="Нет посещений"
            description="Показываются только неархивные ученики с подтверждёнными посещениями."
          />
        ) : (
          <div className="space-y-2">
            {data.students.map((row) => (
              <button
                key={row.studentId}
                type="button"
                disabled={detailBusy}
                onClick={() => openStudent(row.studentId, row.name)}
                className="w-full text-left flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/80 bg-card px-3 py-2.5 text-sm min-h-11 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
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
