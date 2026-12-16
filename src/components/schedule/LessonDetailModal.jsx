import { useEffect, useRef, useState } from "react";
import { X, Edit2, Trash2, CheckCircle2, XCircle, Video, Clock, Calendar, RefreshCw, Users, Loader2, MapPin } from "lucide-react";
import { api } from "@/api";
import { resolveLessonTeacherLabel } from "@/lib/teacherLabels";
import { resolveLessonStudentNames } from "@/lib/studentLabels";
import LessonAttendancePanel from "@/components/groups/LessonAttendancePanel";
import EditLessonStudentsModal from "@/components/schedule/EditLessonStudentsModal";
import RecurrenceApplyScopeDialog from "@/components/schedule/RecurrenceApplyScopeDialog";
import {
  futureDeleteWarningText,
  lessonBelongsToSeries,
  statusChangeDialogTitle,
  thisDeleteWarningText,
} from "@/lib/lessonSeriesScope";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const OUTSIDE_AVAILABILITY_MESSAGE =
  "Преподаватель не указал это время как свободное.";
const SLOT_CHECK_DEBOUNCE_MS = 400;

export const STATUS_LABELS = {
  planned: "Запланировано",
  completed: "Проведено",
  cancelled: "Отменено",
  rescheduled: "Перенесено",
  missed: "Пропущено",
  missed_no_notice: "Пропущено без предупреждения",
};

const FORMAT_LABELS = { online: "Дистанционное", offline: "Очное" };

const statusColors = {
  planned: "bg-brand-muted text-brand dark:bg-brand/20 dark:text-brand",
  completed: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400",
  cancelled: "bg-red-100 text-red-500 dark:bg-red-950/50 dark:text-red-400",
  rescheduled: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400",
  missed: "bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-400",
  missed_no_notice: "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300",
};

const fieldLabelClass =
  "text-[11px] font-medium uppercase tracking-wide text-muted-foreground";
const fieldValueClass =
  "text-sm font-medium text-foreground break-words [overflow-wrap:anywhere]";
const actionBtnBase =
  "inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors text-center whitespace-normal leading-snug";

function DetailField({ label, children, icon: Icon }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className={`${fieldLabelClass} flex items-center gap-1`}>
        {Icon ? <Icon className="h-3 w-3 shrink-0" /> : null}
        {label}
      </p>
      <div className={fieldValueClass}>{children}</div>
    </div>
  );
}

function seriesUntilFromLesson(lesson) {
  const series = lesson?.recurrence_series || lesson?.recurrenceSeries || null;
  const raw =
    series?.until_date ||
    series?.untilDate ||
    lesson?.recurrence_until ||
    "";
  return raw ? String(raw).slice(0, 10) : "";
}

function contactIdFromLesson(lesson) {
  return (
    lesson?.primary_teacher_student_contact_id ||
    lesson?.primaryTeacherStudentContactId ||
    lesson?.teacher_student_contact_id ||
    lesson?.teacherStudentContactId ||
    ""
  );
}

function resolveStudentTargetType(lesson) {
  if (contactIdFromLesson(lesson)) return "contact";
  return "crm";
}

export default function LessonDetailModal({
  lesson,
  teachers,
  students,
  contacts = [],
  tutorStudents = [],
  isAdmin,
  isTeacher,
  isTutor = false,
  onUpdate,
  onDelete,
  onClose,
  onStudentsUpdated,
  showAttendance = false,
}) {
  const initialInSeries = lessonBelongsToSeries(lesson);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    ...lesson,
    student_target_type: resolveStudentTargetType(lesson),
    primary_student_id:
      lesson.primary_student_id || lesson.student_id || lesson.primaryStudentId || "",
    teacher_student_contact_id: contactIdFromLesson(lesson),
  });
  const [recurring, setRecurring] = useState(initialInSeries);
  const [recurrenceUntil, setRecurrenceUntil] = useState(seriesUntilFromLesson(lesson));
  const [confirmAttendance, setConfirmAttendance] = useState(null);
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [editingStudents, setEditingStudents] = useState(false);
  const [scopeDialogOpen, setScopeDialogOpen] = useState(false);
  const [scopeDialogMode, setScopeDialogMode] = useState("edit");
  const [applyScope, setApplyScope] = useState("this");
  const [pendingPayload, setPendingPayload] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [outsideAvailabilityOpen, setOutsideAvailabilityOpen] = useState(false);
  const [pendingOutsideUpdate, setPendingOutsideUpdate] = useState(null);
  const [futurePreview, setFuturePreview] = useState(null);
  const [futurePreviewLoading, setFuturePreviewLoading] = useState(false);
  const [futurePreviewError, setFuturePreviewError] = useState("");
  const [slotCheck, setSlotCheck] = useState(null);
  const [slotCheckLoading, setSlotCheckLoading] = useState(false);
  const slotCheckRequestId = useRef(0);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const isGroupLesson = Boolean(form.group_id || lesson.group_id || lesson.lesson_type === "group");
  const isTrialLesson = Boolean(
    form.lesson_type === "trial"
    || lesson.lesson_type === "trial"
    || lesson.lessonType === "trial",
  );
  const canMarkAttendance =
    Boolean(isTeacher) && !isAdmin && lesson.status === "planned" && isGroupLesson;
  const showAdminStatusActions =
    Boolean(isAdmin) && lesson.status !== "cancelled";
  const canChangeStudents = Boolean(isAdmin || isTeacher || isTutor) && !isTrialLesson;
  const wasInSeries = lessonBelongsToSeries(lesson);

  useEffect(() => {
    if (!editing) {
      setSlotCheck(null);
      setSlotCheckLoading(false);
      return undefined;
    }
    const teacherId = String(form.teacher_id || lesson.teacher_id || "").trim();
    const dateValue = String(form.date || "").trim();
    const startTime = String(form.start_time || "").trim();
    if (!teacherId || !dateValue || !startTime) {
      setSlotCheck(null);
      return undefined;
    }
    const requestId = ++slotCheckRequestId.current;
    setSlotCheckLoading(true);
    const timer = setTimeout(() => {
      api.schedule
        .checkTeacherAvailability(teacherId, {
          date: dateValue,
          start_time: startTime,
          duration: Number(form.duration) || 60,
          exclude_lesson_id: lesson.id,
        })
        .then((data) => {
          if (slotCheckRequestId.current !== requestId) return;
          setSlotCheck(data);
        })
        .catch(() => {
          if (slotCheckRequestId.current !== requestId) return;
          setSlotCheck(null);
        })
        .finally(() => {
          if (slotCheckRequestId.current === requestId) {
            setSlotCheckLoading(false);
          }
        });
    }, SLOT_CHECK_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [
    editing,
    form.teacher_id,
    form.date,
    form.start_time,
    form.duration,
    lesson.id,
    lesson.teacher_id,
  ]);

  const activeContacts = (Array.isArray(contacts) ? contacts : []).filter(
    (c) => c.status !== "inactive",
  );
  const activeStudents = (Array.isArray(students) ? students : []).filter(
    (s) => s.status !== "inactive",
  );

  const buildUpdatePayload = () => {
    const primaryStudentId =
      form.primary_student_id || form.student_id || "";
    const contactId = form.teacher_student_contact_id || "";

    const base =
      isTeacher && !isAdmin
        ? {
            date: form.date,
            start_time: form.start_time,
            duration: form.duration,
            room: form.room,
            meeting_link: form.meeting_link,
            notes: form.notes,
          }
        : {
            teacher_id: form.teacher_id,
            date: form.date,
            start_time: form.start_time,
            duration: form.duration,
            status: form.status,
            lesson_format: form.lesson_format,
            room: form.room,
            meeting_link: form.meeting_link,
            notes: form.notes,
            lesson_type: isTrialLesson
              ? "trial"
              : isGroupLesson
                ? "group"
                : "individual",
            ...(isTrialLesson
              ? {}
              : isGroupLesson
                ? { group_id: form.group_id || lesson.group_id }
                : form.student_target_type === "contact"
                  ? { teacher_student_contact_id: contactId }
                  : { primary_student_id: primaryStudentId }),
          };

    return {
      ...base,
      recurrence_weekly: recurring,
      recurrence_until: recurring ? recurrenceUntil || null : null,
    };
  };

  const needsScopePrompt = (payload) => {
    if (wasInSeries) return true;
    if (!wasInSeries && payload.recurrence_weekly) return false;
    return false;
  };

  const handleSave = async () => {
    const primaryStudentId =
      form.primary_student_id || form.student_id || "";
    if (!isGroupLesson && !isTrialLesson && isAdmin) {
      if (form.student_target_type === "contact" && !form.teacher_student_contact_id) {
        alert("Выберите ученика преподавателя");
        return;
      }
      if (form.student_target_type !== "contact" && !primaryStudentId) {
        alert("Выберите ученика для индивидуального урока");
        return;
      }
    }

    const payload = buildUpdatePayload();

    if (needsScopePrompt(payload)) {
      setPendingPayload(payload);
      setApplyScope("this");
      setScopeDialogMode(
        payload.status === "cancelled" ? "status" : "edit",
      );
      setScopeDialogOpen(true);
      return;
    }

    await maybeWarnOutsideAvailabilityThenSubmit(payload);
  };

  const slotChangedVsLesson = (payload) => {
    const nextDate = payload.date || lesson.date;
    const nextStart = payload.start_time || lesson.start_time;
    const nextDuration = Number(payload.duration ?? lesson.duration ?? 60);
    const nextTeacher = payload.teacher_id || lesson.teacher_id;
    return (
      nextDate !== lesson.date
      || String(nextStart).slice(0, 5) !== String(lesson.start_time || "").slice(0, 5)
      || nextDuration !== Number(lesson.duration ?? 60)
      || nextTeacher !== lesson.teacher_id
    );
  };

  const maybeWarnOutsideAvailabilityThenSubmit = async (payload, scope) => {
    const teacherId = payload.teacher_id || lesson.teacher_id;
    if (
      isAdmin
      && teacherId
      && slotChangedVsLesson(payload)
      && payload.status !== "cancelled"
    ) {
      try {
        const result = await api.schedule.checkTeacherAvailability(teacherId, {
          date: payload.date || lesson.date,
          start_time: payload.start_time || lesson.start_time,
          duration: Number(payload.duration ?? lesson.duration ?? 60),
          exclude_lesson_id: lesson.id,
        });
        // Busy overlaps are still blocked by the API — only warn for outside declared schedule.
        if (result?.status === "outside_availability" || (result && result.available === false && !result.occupied)) {
          setPendingOutsideUpdate({ payload, scope });
          setOutsideAvailabilityOpen(true);
          return;
        }
      } catch {
        // If the advisory check fails, still allow admin save — backend conflicts remain.
      }
    }
    await submitUpdate(payload, scope);
  };

  const requestStatusChange = (status, extra = {}) => {
    const payload = { status, ...extra };
    if (wasInSeries) {
      setPendingPayload(payload);
      setApplyScope("this");
      setScopeDialogMode("status");
      setScopeDialogOpen(true);
      return;
    }
    void submitUpdate(payload, "this");
  };

  const submitUpdate = async (payload, scope) => {
    setSaving(true);
    try {
      const body = { ...payload };
      if (scope) {
        body.apply_scope = scope;
      } else if (wasInSeries) {
        body.apply_scope = "this";
      }
      await onUpdate(lesson.id, body);
      setEditing(false);
      setScopeDialogOpen(false);
      setPendingPayload(null);
      setPendingDelete(false);
    } catch {
      // Parent shows error toast / alert
    } finally {
      setSaving(false);
    }
  };

  const requestDelete = () => {
    if (!onDelete) return;
    setPendingPayload(null);
    setPendingDelete(true);
    setApplyScope("this");
    setScopeDialogMode("delete");
    setFuturePreview(null);
    setFuturePreviewError("");
    setScopeDialogOpen(true);
  };

  useEffect(() => {
    if (
      !scopeDialogOpen ||
      scopeDialogMode !== "delete" ||
      (applyScope !== "future" && applyScope !== "series") ||
      !lesson?.id
    ) {
      return undefined;
    }
    let cancelled = false;
    setFuturePreviewLoading(true);
    setFuturePreviewError("");
    const loader =
      applyScope === "series"
        ? api.lessons.previewSeriesDelete(lesson.id)
        : api.lessons.previewFutureDelete(lesson.id);
    void loader
      .then((preview) => {
        if (cancelled) return;
        setFuturePreview(preview);
      })
      .catch((err) => {
        if (cancelled) return;
        setFuturePreview(null);
        setFuturePreviewError(
          err?.message || "Не удалось подсчитать будущие занятия",
        );
      })
      .finally(() => {
        if (!cancelled) setFuturePreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scopeDialogOpen, scopeDialogMode, applyScope, lesson?.id]);

  const executeDelete = async (scope = "this") => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(lesson.id, scope);
      setScopeDialogOpen(false);
      setPendingDelete(false);
      setFuturePreview(null);
    } catch {
      // Parent shows error toast
    } finally {
      setDeleting(false);
    }
  };

  const handleConfirmAttendance = async () => {
    if (!confirmAttendance) return;
    setAttendanceBusy(true);
    try {
      await onUpdate(lesson.id, {
        status: "completed",
        completion_attendance: confirmAttendance,
      });
      setConfirmAttendance(null);
    } catch {
      // Parent shows toast; keep confirmation open for retry.
    } finally {
      setAttendanceBusy(false);
    }
  };

  const displayStudentNames = resolveLessonStudentNames(lesson, students);

  const currentStudentId =
    form.primary_student_id || form.student_id || lesson.primary_student_id || lesson.student_id || "";

  const shellClass =
    "@container bg-card rounded-2xl w-full max-w-[min(100%,28rem)] sm:max-w-lg shadow-xl max-h-[min(90vh,100%)] flex flex-col min-w-0 overflow-hidden";

  const openEditing = () => {
    setForm({
      ...lesson,
      student_target_type: resolveStudentTargetType(lesson),
      primary_student_id:
        lesson.primary_student_id || lesson.student_id || lesson.primaryStudentId || "",
      teacher_student_contact_id: contactIdFromLesson(lesson),
    });
    setRecurring(lessonBelongsToSeries(lesson));
    setRecurrenceUntil(seriesUntilFromLesson(lesson));
    setEditing(true);
  };

  if (editing) {
    return (
      <>
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
          <div className={`${shellClass} rounded-b-none sm:rounded-2xl mt-auto sm:mt-0`}>
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-border flex-shrink-0 min-w-0">
              <h3 className="text-base font-semibold text-foreground min-w-0 break-words">
                {isTeacher && !isAdmin ? "Изменить занятие" : "Редактировать урок"}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="p-1.5 shrink-0 hover:bg-muted rounded-lg"
              >
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1 min-w-0 overscroll-contain">
              <div className="grid grid-cols-1 gap-4 min-w-0">
                {isAdmin && (
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Преподаватель</label>
                    <select
                      value={form.teacher_id}
                      onChange={(e) => set("teacher_id", e.target.value)}
                      className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                    >
                      {teachers.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                    {slotCheckLoading ? (
                      <p className="mt-2 text-xs text-muted-foreground inline-flex items-center gap-1.5">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        Проверяем занятость…
                      </p>
                    ) : slotCheck?.status === "busy" || slotCheck?.occupied ? (
                      <p className="mt-2 text-xs text-destructive">
                        🔴 {slotCheck.conflict?.summary || "Занят"}
                      </p>
                    ) : slotCheck?.status === "outside_availability" ? (
                      <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">
                        ⚪ Вне заявленного графика — можно сохранить после подтверждения
                      </p>
                    ) : slotCheck?.status === "free" ? (
                      <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400">
                        🟢 Свободен
                      </p>
                    ) : null}
                  </div>
                )}
                {isAdmin && (
                  <div className="min-w-0">
                    {isTrialLesson ? (
                      <>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">Тип занятия</label>
                        <p className="text-sm text-foreground px-3 py-2 border border-border rounded-lg bg-muted break-words [overflow-wrap:anywhere]">
                          Пробное занятие — без ученика. Оплата преподавателю: 10 BYN после проведения.
                        </p>
                      </>
                    ) : isGroupLesson ? (
                      <>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">Группа</label>
                        <p className="text-sm text-foreground px-3 py-2 border border-border rounded-lg bg-muted break-words [overflow-wrap:anywhere]">
                          Групповой урок — состав учеников берётся из группы
                        </p>
                      </>
                    ) : (
                      <>
                        <label className="block text-xs font-medium text-muted-foreground mb-1">
                          Тип ученика *
                        </label>
                        <select
                          value={form.student_target_type || "crm"}
                          onChange={(e) => {
                            setForm((f) => ({
                              ...f,
                              student_target_type: e.target.value,
                              primary_student_id: "",
                              teacher_student_contact_id: "",
                            }));
                          }}
                          className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40 mb-3"
                          data-testid="lesson-edit-student-target-type"
                        >
                          <option value="crm">Ученик школы</option>
                          <option value="contact">Ученик преподавателя</option>
                        </select>
                        {form.student_target_type === "contact" ? (
                          <>
                            <label className="block text-xs font-medium text-muted-foreground mb-1">
                              Ученик преподавателя *
                            </label>
                            <select
                              value={form.teacher_student_contact_id || ""}
                              onChange={(e) => set("teacher_student_contact_id", e.target.value)}
                              className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                              data-testid="lesson-edit-contact-select"
                            >
                              <option value="">Выбрать из списка</option>
                              {activeContacts.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                  {c.phone ? ` · ${c.phone}` : ""}
                                </option>
                              ))}
                            </select>
                          </>
                        ) : (
                          <>
                            <label className="block text-xs font-medium text-muted-foreground mb-1">
                              Ученик школы *
                            </label>
                            <select
                              value={currentStudentId}
                              onChange={(e) => set("primary_student_id", e.target.value)}
                              className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                              data-testid="lesson-edit-student-select"
                            >
                              <option value="">Выбрать ученика</option>
                              {activeStudents.map((s) => (
                                <option key={s.id} value={s.id}>{s.name}</option>
                              ))}
                            </select>
                          </>
                        )}
                      </>
                    )}
                  </div>
                )}
                <div className="grid grid-cols-1 @[22rem]:grid-cols-2 gap-4 min-w-0">
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Дата</label>
                    <input
                      type="date"
                      value={form.date}
                      onChange={(e) => set("date", e.target.value)}
                      className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Время начала</label>
                    <input
                      type="time"
                      value={String(form.start_time || "").slice(0, 5)}
                      onChange={(e) => set("start_time", e.target.value)}
                      className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Длительность (мин)</label>
                    <select
                      value={form.duration}
                      onChange={(e) => set("duration", +e.target.value)}
                      className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                    >
                      {[30, 45, 60, 90, 120].map((d) => (
                        <option key={d} value={d}>{d} мин</option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-muted-foreground mb-1">Кабинет</label>
                    <input
                      value={form.room || ""}
                      onChange={(e) => set("room", e.target.value)}
                      placeholder="Например, 204"
                      className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                    />
                  </div>
                  {isAdmin && (
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-muted-foreground mb-1">Статус</label>
                      <select
                        value={form.status}
                        onChange={(e) => set("status", e.target.value)}
                        className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                      >
                        {Object.entries(STATUS_LABELS).map(([v, l]) => (
                          <option key={v} value={v}>{l}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {isAdmin && (
                    <div className="min-w-0">
                      <label className="block text-xs font-medium text-muted-foreground mb-1">Формат</label>
                      <select
                        value={form.lesson_format || "online"}
                        onChange={(e) => set("lesson_format", e.target.value)}
                        className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                      >
                        <option value="online">Дистанционное</option>
                        <option value="offline">Очное</option>
                      </select>
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Ссылка на онлайн-занятие</label>
                  <input
                    value={form.meeting_link || ""}
                    onChange={(e) => set("meeting_link", e.target.value)}
                    placeholder="Ссылка на Zoom, Google Meet или Teams"
                    className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Комментарий</label>
                  <textarea
                    value={form.notes || ""}
                    onChange={(e) => set("notes", e.target.value)}
                    rows={3}
                    className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40 resize-y"
                  />
                </div>

                <div
                  onClick={() => setRecurring(!recurring)}
                  className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                    recurring
                      ? "border-brand/40 bg-brand-soft dark:bg-brand-soft/30"
                      : "border-border hover:bg-muted"
                  }`}
                >
                  <RefreshCw className={`w-4 h-4 ${recurring ? "text-brand" : "text-muted-foreground"}`} />
                  <div className="min-w-0">
                    <p className={`text-xs font-semibold ${recurring ? "text-brand" : "text-muted-foreground"}`}>
                      Повторять каждую неделю
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {wasInSeries
                        ? "Урок относится к еженедельной серии"
                        : "Создать еженедельную серию от этого урока"}
                    </p>
                  </div>
                  <div
                    className={`ml-auto w-4 h-4 rounded border-2 flex items-center justify-center ${
                      recurring ? "border-brand bg-brand" : "border-border"
                    }`}
                  >
                    {recurring ? <span className="text-white text-[8px] font-bold">✓</span> : null}
                  </div>
                </div>

                {recurring ? (
                  <div className="min-w-0">
                    <label className="block text-xs font-medium text-muted-foreground mb-1">
                      Дата окончания серии (необязательно)
                    </label>
                    <input
                      type="date"
                      value={recurrenceUntil}
                      min={form.date || undefined}
                      onChange={(e) => setRecurrenceUntil(e.target.value)}
                      className="w-full min-w-0 px-3 py-2 text-sm border border-border rounded-lg bg-background focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand/40"
                    />
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-4 sm:px-6 py-4 border-t border-border flex-shrink-0">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className={`${actionBtnBase} text-muted-foreground hover:bg-muted sm:w-auto sm:min-w-[6.5rem]`}
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className={`${actionBtnBase} bg-primary text-primary-foreground hover:bg-primary/90 sm:w-auto sm:min-w-[6.5rem] disabled:opacity-40`}
              >
                {saving ? "Сохранение..." : "Сохранить"}
              </button>
            </div>
          </div>
        </div>

        <RecurrenceApplyScopeDialog
          open={scopeDialogOpen}
          mode={scopeDialogMode}
          value={applyScope}
          onChange={setApplyScope}
          title={
            scopeDialogMode === "status"
              ? statusChangeDialogTitle(pendingPayload?.status)
              : scopeDialogMode === "delete"
                ? "Удалить занятие"
                : undefined
          }
          confirmLabel={
            scopeDialogMode === "delete"
              ? "Удалить"
              : scopeDialogMode === "status" && pendingPayload?.status === "cancelled"
                ? "Отменить"
                : "Применить"
          }
          inSeries={wasInSeries}
          deleteWarningSummary={
            futurePreviewError
              || (applyScope === "this"
                ? thisDeleteWarningText(lesson)
                : futureDeleteWarningText(futurePreview, applyScope === "series" ? "series" : "future"))
          }
          futurePreviewLoading={futurePreviewLoading}
          confirmDisabled={Boolean(
            deleting
            || ((applyScope === "future" || applyScope === "series") && futurePreviewError),
          )}
          onCancel={() => {
            setScopeDialogOpen(false);
            setPendingPayload(null);
            setPendingDelete(false);
            setFuturePreview(null);
            setFuturePreviewError("");
          }}
          onConfirm={() => {
            if (scopeDialogMode === "delete" || pendingDelete) {
              void executeDelete(applyScope);
              return;
            }
            if (!pendingPayload) return;
            setScopeDialogOpen(false);
            void maybeWarnOutsideAvailabilityThenSubmit(pendingPayload, applyScope);
          }}
        />

      <AlertDialog
        open={outsideAvailabilityOpen}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setOutsideAvailabilityOpen(false);
            setPendingOutsideUpdate(null);
          }
        }}
      >
        <AlertDialogContent className="max-w-[min(100%,24rem)] mx-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Время вне заявленного графика</AlertDialogTitle>
            <AlertDialogDescription>
              ⚠️ {OUTSIDE_AVAILABILITY_MESSAGE}
              {" "}
              Вы можете всё равно назначить занятие.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <AlertDialogCancel disabled={saving} className="w-full sm:w-auto">
              Отмена
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              className="w-full sm:w-auto"
              onClick={(e) => {
                e.preventDefault();
                if (!pendingOutsideUpdate) return;
                const { payload, scope } = pendingOutsideUpdate;
                setOutsideAvailabilityOpen(false);
                setPendingOutsideUpdate(null);
                void submitUpdate(payload, scope);
              }}
            >
              {saving ? "Сохранение..." : "Всё равно назначить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      </>
    );
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto">
        <div className={`${shellClass} rounded-b-none sm:rounded-2xl mt-auto sm:mt-0`} role="dialog" aria-modal="true">
          <div className="flex flex-wrap items-start justify-between gap-3 px-4 sm:px-5 py-4 border-b border-border flex-shrink-0 min-w-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
              <span
                className={`text-xs font-bold uppercase px-2.5 py-1 rounded-lg max-w-full break-words ${statusColors[lesson.status] || statusColors.planned}`}
              >
                {STATUS_LABELS[lesson.status] || lesson.status}
              </span>
              <span
                className={`text-xs font-medium px-2.5 py-1 rounded-lg max-w-full break-words ${
                  lesson.lesson_format === "offline"
                    ? "bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-400"
                    : "bg-brand-soft text-brand"
                }`}
              >
                {FORMAT_LABELS[lesson.lesson_format] || "Дистанционное"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0 ml-auto">
              {(isAdmin || (isTeacher && lesson.status === "planned") || isTutor) && (
                <button
                  type="button"
                  onClick={openEditing}
                  data-testid="lesson-detail-edit"
                  className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 text-sm font-medium rounded-lg bg-brand-soft text-brand hover:bg-brand-muted dark:bg-brand-soft/40"
                  title="Изменить параметры урока"
                >
                  <Edit2 className="w-4 h-4" />
                  Изменить
                </button>
              )}
              {isAdmin && typeof onDelete === "function" && (
                <button
                  type="button"
                  onClick={requestDelete}
                  data-testid="lesson-detail-delete"
                  disabled={deleting}
                  className="p-2 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/40 text-muted-foreground rounded-lg disabled:opacity-40"
                  title="Удалить урок"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-2 hover:bg-muted text-muted-foreground rounded-lg"
                title="Закрыть"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1 min-w-0 overscroll-contain">
            <section className="grid grid-cols-1 gap-3 min-w-0 rounded-xl border border-border bg-muted/80 p-3 sm:p-4">
              <DetailField label="Дата" icon={Calendar}>
                {lesson.date}
              </DetailField>
              <DetailField label="Время" icon={Clock}>
                {String(lesson.start_time || "").slice(0, 5)} · {lesson.duration || 60} мин
              </DetailField>
              <DetailField label="Статус">
                {STATUS_LABELS[lesson.status] || lesson.status}
              </DetailField>
            </section>

            <section className="grid grid-cols-1 gap-3 min-w-0 rounded-xl border border-border p-3 sm:p-4">
              <DetailField label="Преподаватель">
                {resolveLessonTeacherLabel(lesson, teachers)}
              </DetailField>
              <DetailField label={`Ученики (${displayStudentNames.length})`} icon={Users}>
                {displayStudentNames.length > 0 ? (
                  <ul className="space-y-1.5 list-none m-0 p-0">
                    {displayStudentNames.map((name, i) => (
                      <li key={i} className="break-words [overflow-wrap:anywhere]">
                        {name}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-muted-foreground font-normal">—</span>
                )}
              </DetailField>
              {canChangeStudents ? (
                <button
                  type="button"
                  onClick={() => setEditingStudents(true)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"
                >
                  <Users className="w-3.5 h-3.5" />
                  Изменить учеников
                </button>
              ) : null}
              {lesson.room ? (
                <DetailField label="Кабинет" icon={MapPin}>
                  {lesson.room}
                </DetailField>
              ) : null}
            </section>

            {lesson.meeting_link ? (
              <a
                href={lesson.meeting_link}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-2 px-3 py-2.5 bg-brand-soft text-brand rounded-xl text-sm font-medium hover:bg-brand-muted transition-colors min-w-0"
              >
                <Video className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="min-w-0 break-all [overflow-wrap:anywhere]">
                  Открыть ссылку на занятие
                </span>
              </a>
            ) : null}

            {lesson.notes ? (
              <section className="min-w-0 rounded-xl border border-border bg-muted/80 p-3 sm:p-4">
                <DetailField label="Комментарий">
                  <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-normal text-foreground">
                    {lesson.notes}
                  </p>
                </DetailField>
              </section>
            ) : null}

            {wasInSeries ? (
              <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 rounded-lg px-3 py-2 min-w-0">
                <RefreshCw className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span className="break-words [overflow-wrap:anywhere]">
                  Повторяющийся урок (каждую неделю)
                  {seriesUntilFromLesson(lesson)
                    ? ` · до ${seriesUntilFromLesson(lesson)}`
                    : " · без даты окончания"}
                </span>
              </div>
            ) : null}

            {showAttendance ? (
              <section className="min-w-0 border-t border-border pt-4">
                <LessonAttendancePanel
                  lessonId={lesson.id}
                  students={students}
                  isAdmin={Boolean(isAdmin)}
                  isGroupLesson={isGroupLesson}
                />
              </section>
            ) : null}
          </div>

          {canMarkAttendance ? (
            <div className="flex flex-col gap-2 px-4 sm:px-5 py-4 border-t border-border flex-shrink-0 min-w-0">
              <div className="flex flex-col gap-2 @[26rem]:flex-row @[26rem]:flex-wrap">
                <button
                  type="button"
                  onClick={() => setConfirmAttendance("attended")}
                  className={`${actionBtnBase} @[26rem]:flex-1 @[26rem]:min-w-[11rem] bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400 dark:hover:bg-emerald-950/70`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Ученик присутствовал</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAttendance("missed")}
                  className={`${actionBtnBase} @[26rem]:flex-1 @[26rem]:min-w-[11rem] bg-orange-50 text-orange-600 hover:bg-orange-100 dark:bg-orange-950/40 dark:text-orange-400 dark:hover:bg-orange-950/70`}
                >
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Ученик отсутствовал</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => requestStatusChange("cancelled")}
                className={`${actionBtnBase} bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-950/70`}
              >
                <XCircle className="w-4 h-4 shrink-0" />
                <span>Отменить урок</span>
              </button>
            </div>
          ) : null}

          {showAdminStatusActions ? (
            <div className="flex flex-col gap-2 px-4 sm:px-5 py-4 border-t border-border flex-shrink-0 min-w-0">
              <div className="flex flex-col gap-2 @[26rem]:flex-row @[26rem]:flex-wrap">
                {lesson.status === "planned" ? (
                  <button
                    type="button"
                    onClick={() => requestStatusChange("completed")}
                    className={`${actionBtnBase} @[26rem]:flex-1 @[26rem]:min-w-[8.5rem] bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400 dark:hover:bg-emerald-950/70`}
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Проведено</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => requestStatusChange("cancelled")}
                  className={`${actionBtnBase} @[26rem]:flex-1 @[26rem]:min-w-[8.5rem] bg-red-50 text-red-500 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-400 dark:hover:bg-red-950/70`}
                >
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Отменить</span>
                </button>
                {lesson.status === "planned" && isGroupLesson ? (
                  <button
                    type="button"
                    onClick={() => requestStatusChange("missed")}
                    className={`${actionBtnBase} @[26rem]:flex-1 @[26rem]:min-w-[8.5rem] bg-orange-50 text-orange-600 hover:bg-orange-100 dark:bg-orange-950/40 dark:text-orange-400 dark:hover:bg-orange-950/70`}
                  >
                    <XCircle className="w-4 h-4 shrink-0" />
                    <span>Пропущено</span>
                  </button>
                ) : null}
              </div>
              {lesson.status === "planned" && isGroupLesson ? (
                <button
                  type="button"
                  onClick={() => requestStatusChange("missed_no_notice")}
                  className={`${actionBtnBase} bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900 dark:hover:bg-red-950/70`}
                >
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Пропущено без предупреждения</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      <RecurrenceApplyScopeDialog
        open={scopeDialogOpen}
        mode={scopeDialogMode}
        value={applyScope}
        onChange={setApplyScope}
        title={
          scopeDialogMode === "status"
            ? statusChangeDialogTitle(pendingPayload?.status)
            : scopeDialogMode === "delete"
              ? "Удалить занятие"
              : undefined
        }
        confirmLabel={
          scopeDialogMode === "delete"
            ? "Удалить"
            : scopeDialogMode === "status" && pendingPayload?.status === "cancelled"
              ? "Отменить"
              : "Применить"
        }
        inSeries={wasInSeries}
        deleteWarningSummary={
          futurePreviewError
            || (applyScope === "this"
              ? thisDeleteWarningText(lesson)
              : futureDeleteWarningText(futurePreview, applyScope === "series" ? "series" : "future"))
        }
        futurePreviewLoading={futurePreviewLoading}
        confirmDisabled={Boolean(
          deleting
          || ((applyScope === "future" || applyScope === "series") && futurePreviewError),
        )}
        onCancel={() => {
          setScopeDialogOpen(false);
          setPendingPayload(null);
          setPendingDelete(false);
          setFuturePreview(null);
          setFuturePreviewError("");
        }}
        onConfirm={() => {
          if (scopeDialogMode === "delete" || pendingDelete) {
            void executeDelete(applyScope);
            return;
          }
          if (!pendingPayload) return;
          setScopeDialogOpen(false);
          void maybeWarnOutsideAvailabilityThenSubmit(pendingPayload, applyScope);
        }}
      />

      <AlertDialog
        open={Boolean(confirmAttendance)}
        onOpenChange={(open) => !attendanceBusy && !open && setConfirmAttendance(null)}
      >
        <AlertDialogContent className="max-w-[min(100%,24rem)] mx-4">
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words [overflow-wrap:anywhere]">
              {confirmAttendance === "missed"
                ? "Подтвердить, что ученик отсутствовал?"
                : "Подтвердить посещение занятия?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              После подтверждения изменить отметку будет нельзя.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <AlertDialogCancel disabled={attendanceBusy} className="w-full sm:w-auto">
              Отмена
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={attendanceBusy}
              onClick={(e) => {
                e.preventDefault();
                handleConfirmAttendance();
              }}
              className={
                confirmAttendance === "missed"
                  ? "w-full sm:w-auto bg-orange-600 hover:bg-orange-700"
                  : "w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700"
              }
            >
              {attendanceBusy ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Сохранение…
                </span>
              ) : (
                "Подтвердить"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={outsideAvailabilityOpen}
        onOpenChange={(open) => {
          if (!open && !saving) {
            setOutsideAvailabilityOpen(false);
            setPendingOutsideUpdate(null);
          }
        }}
      >
        <AlertDialogContent className="max-w-[min(100%,24rem)] mx-4">
          <AlertDialogHeader>
            <AlertDialogTitle>Время вне заявленного графика</AlertDialogTitle>
            <AlertDialogDescription>
              ⚠️ {OUTSIDE_AVAILABILITY_MESSAGE}
              {" "}
              Вы можете всё равно назначить занятие.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <AlertDialogCancel disabled={saving} className="w-full sm:w-auto">
              Отмена
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              className="w-full sm:w-auto"
              onClick={(e) => {
                e.preventDefault();
                if (!pendingOutsideUpdate) return;
                const { payload, scope } = pendingOutsideUpdate;
                setOutsideAvailabilityOpen(false);
                setPendingOutsideUpdate(null);
                void submitUpdate(payload, scope);
              }}
            >
              {saving ? "Сохранение..." : "Всё равно назначить"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {editingStudents ? (
        <EditLessonStudentsModal
          lesson={lesson}
          students={students}
          contacts={contacts}
          tutorStudents={tutorStudents}
          onClose={() => setEditingStudents(false)}
          onUpdated={(updated) => {
            onStudentsUpdated?.(updated);
          }}
        />
      ) : null}
    </>
  );
}
