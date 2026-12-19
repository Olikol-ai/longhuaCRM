import React, { useState, useEffect } from "react";
import { api } from '@/api';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  Mail,
  Phone,
  MessageCircle,
  GraduationCap,
  BookOpen,
  CreditCard,
  Pencil,
  Loader2,
  TrendingUp,
} from "lucide-react";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { formatBYN, formatDate } from "@/lib/formatters";
import {
  localizeEntityStatus,
  localizeLessonStatus,
} from "@/lib/locale-by";
import { resolveAssignedTeacherLabel, resolveLessonTeacherLabel } from "@/lib/teacherLabels";
import { getLessonBalance } from "@/lib/lessonBalance";
import LessonBalanceDisplay from "@/components/students/LessonBalanceDisplay";
import ResponsiveTable from "@/components/responsive/ResponsiveTable";
import StudentFormDialog from "@/components/students/StudentFormDialog";
import PaymentFormDialog from "@/components/payments/PaymentFormDialog";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/lib/AuthContext";

export default function StudentDetail() {
  const params = new URLSearchParams(window.location.search);
  const studentId = params.get("id");
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const studentsListPath = isAdmin ? '/UserManagement' : createPageUrl('TeacherStudents');

  const [student, setStudent] = useState(null);
  const [teacher, setTeacher] = useState(null);
  const [teachers, setTeachers] = useState([]);
  const [lessons, setLessons] = useState([]);
  const [payments, setPayments] = useState([]);
  const [enrollmentProgress, setEnrollmentProgress] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showEditForm, setShowEditForm] = useState(false);
  const [showPaymentForm, setShowPaymentForm] = useState(false);

  useEffect(() => {
    if (studentId) loadData();
  }, [studentId]);

  const loadData = async () => {
    const [allStudents, allLessons, allPayments, allTeachers, enrollments] = await Promise.all([
      api.students.list(),
      isAdmin
        ? api.lessons.listAll({ student_id: studentId })
        : api.lessons.listAll(),
      api.payments.list("-payment_date", 200),
      api.teachers.list(),
      api.courses.enrollments.filter({ student_id: studentId }),
    ]);

    const s = allStudents.find((x) => x.id === studentId);
    setStudent(s);

    setTeachers(allTeachers);

    if (s?.assigned_teacher) {
      setTeacher(allTeachers.find((t) => t.id === s.assigned_teacher));
    } else {
      setTeacher(null);
    }

    setLessons(
      isAdmin
        ? (Array.isArray(allLessons) ? allLessons : [])
        : (Array.isArray(allLessons) ? allLessons : []).filter((l) =>
            l.primary_student_id === studentId ||
            l.student_id === studentId ||
            (l.student_ids || []).includes(studentId)
          ),
    );
    setPayments(allPayments.filter((p) => p.student_id === studentId));

    const progressRows = await Promise.all(
      (enrollments ?? []).map(async (enrollment) => {
        try {
          const progress = await api.courses.enrollmentProgress(enrollment.id);
          return {
            enrollment,
            progress,
          };
        } catch {
          return { enrollment, progress: null };
        }
      }),
    );
    setEnrollmentProgress(progressRows);
    setLoading(false);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-brand" />
      </div>
    );
  }

  if (!student) {
    return (
      <div className="p-6 lg:p-8 text-center py-20">
        <p className="text-muted-foreground">Ученик не найден</p>
        <Link to={studentsListPath}>
          <Button variant="link" className="mt-2">Назад к ученикам</Button>
        </Link>
      </div>
    );
  }

  const balance = getLessonBalance(student);
  const info = [
    { icon: Mail, label: "Эл. почта", value: student.email },
    { icon: Phone, label: "Телефон", value: student.phone },
    { icon: MessageCircle, label: "Телеграм", value: student.telegram_id },
    { icon: GraduationCap, label: "Преподаватель", value: resolveAssignedTeacherLabel(student.assigned_teacher, teachers) },
    {
      icon: BookOpen,
      label: "Баланс (пакет занятий)",
      value: <LessonBalanceDisplay balance={balance} suffix=" уроков" showDebtHint />,
      isNode: true,
    },
  ].filter((x) => x.value);

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto">
      {/* Back */}
      <Link to={studentsListPath} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6">
        <ArrowLeft className="h-4 w-4" />
        Ученики
      </Link>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-2xl bg-brand-soft dark:bg-brand-soft/40 flex items-center justify-center">
            <span className="text-xl font-bold text-brand">{student.name[0].toUpperCase()}</span>
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">{student.name}</h1>
            <div className="flex items-center gap-2 mt-1">
              <Badge variant="outline" className={
                student.status === "active" ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                student.status === "paused" ? "bg-amber-50 text-amber-700 border-amber-200" :
                "bg-muted text-muted-foreground border-border"
              }>
                {localizeEntityStatus(student.status)}
              </Badge>
              {student.start_date && (
                <span className="text-xs text-muted-foreground">С {formatDate(student.start_date)}</span>
              )}
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowPaymentForm(true)}>
            <CreditCard className="h-4 w-4 mr-2" />
            Добавить платёж
          </Button>
          {isAdmin ? (
            <Button onClick={() => setShowEditForm(true)} className="bg-primary hover:bg-primary/90">
              <Pencil className="h-4 w-4 mr-2" />
              Изменить
            </Button>
          ) : null}
        </div>
      </div>

      {/* Info grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        {info.map((item) => (
          <div key={item.label} className="flex items-center gap-3 p-3 bg-card rounded-lg border border-border">
            <div className="h-9 w-9 rounded-lg bg-muted flex items-center justify-center">
              <item.icon className="h-4 w-4 text-muted-foreground" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">{item.label}</p>
              {item.isNode ? (
                item.value
              ) : (
                <p className="text-sm font-medium text-foreground">{item.value}</p>
              )}
            </div>
          </div>
        ))}
      </div>

      {student.notes && (
        <Card className="mb-8">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Заметки</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">{student.notes}</p>
          </CardContent>
        </Card>
      )}

      {enrollmentProgress.length > 0 && (
        <div className="mb-8">
          <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-brand" />
            Прогресс по курсам
          </h2>
          <div className="grid gap-4">
            {enrollmentProgress.map(({ enrollment, progress }) => {
              const total = progress?.total_lessons ?? enrollment.total_lessons ?? 0;
              const completed = progress?.completed_lessons ?? enrollment.completed_lessons ?? 0;
              const missed = progress?.missed_lessons ?? enrollment.missed_lessons ?? 0;
              const remaining = progress?.remaining_lessons ?? Math.max(0, total - completed - missed);
              const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

              return (
                <Card key={enrollment.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-base">
                        {enrollment.course_name || "Курс"}
                      </CardTitle>
                      <Badge variant="outline">{localizeEntityStatus(enrollment.status)}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <div className="flex justify-between text-sm mb-2">
                        <span className="text-muted-foreground">Прогресс</span>
                        <span className="font-medium text-foreground">{percent}%</span>
                      </div>
                      <Progress value={percent} className="h-2" />
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      <div className="rounded-lg bg-emerald-50 p-3 border border-emerald-100">
                        <p className="text-xs text-emerald-700">Завершено</p>
                        <p className="text-lg font-semibold text-emerald-800">{completed}</p>
                      </div>
                      <div className="rounded-lg bg-amber-50 p-3 border border-amber-100">
                        <p className="text-xs text-amber-700">Пропущено</p>
                        <p className="text-lg font-semibold text-amber-800">{missed}</p>
                      </div>
                      <div className="rounded-lg bg-brand-soft p-3 border border-brand/20">
                        <p className="text-xs text-brand">Осталось</p>
                        <p className="text-lg font-semibold text-brand">{remaining}</p>
                      </div>
                      <div className="rounded-lg bg-muted p-3 border border-border">
                        <p className="text-xs text-muted-foreground">Всего</p>
                        <p className="text-lg font-semibold text-foreground">{total}</p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Lesson History */}
      <div className="mb-8">
        <h2 className="text-lg font-semibold text-foreground mb-4">История уроков</h2>
        <ResponsiveTable
          rows={[...lessons].sort((a, b) => (b.date || "").localeCompare(a.date || ""))}
          columns={[
            { id: 'date', header: 'Дата', cell: (l) => l.date },
            { id: 'time', header: 'Время', cell: (l) => l.start_time },
            {
              id: 'teacher',
              header: 'Преподаватель',
              cell: (l) => resolveLessonTeacherLabel(l, teachers),
            },
            {
              id: 'status',
              header: 'Статус',
              cell: (l) => (
                <Badge variant="outline" className={
                  l.status === "completed" ? "bg-emerald-50 text-emerald-700" :
                  l.status === "cancelled" ? "bg-red-50 text-red-700" :
                  l.status === "rescheduled" ? "bg-amber-50 text-amber-700" :
                  "bg-brand-soft text-brand"
                }>
                  {localizeLessonStatus(l.status)}
                </Badge>
              ),
            },
          ]}
          cardTitle={(l) => l.date || 'Урок'}
          empty="Уроков пока нет"
        />
      </div>

      {/* Payment History */}
      <div>
        <h2 className="text-lg font-semibold text-foreground mb-4">История платежей</h2>
        <ResponsiveTable
          rows={payments}
          columns={[
            { id: 'date', header: 'Дата', cell: (p) => p.payment_date },
            {
              id: 'amount',
              header: 'Сумма',
              cell: (p) => (
                <span className="font-semibold tabular-nums whitespace-nowrap text-emerald-600">
                  {formatBYN(p.amount)}
                </span>
              ),
            },
            {
              id: 'lessons',
              header: 'Уроков добавлено',
              cell: (p) => `+${p.lessons_added}`,
            },
            {
              id: 'comment',
              header: 'Комментарий',
              cell: (p) => p.comment || '—',
            },
          ]}
          cardTitle={(p) => p.payment_date || 'Платёж'}
          empty="Платежей пока нет"
        />
      </div>

      {isAdmin ? (
        <StudentFormDialog
          open={showEditForm}
          onOpenChange={setShowEditForm}
          student={student}
          onSave={loadData}
        />
      ) : null}
      <PaymentFormDialog
        open={showPaymentForm}
        onOpenChange={setShowPaymentForm}
        studentId={studentId}
        onSave={loadData}
      />
    </div>
  );
}