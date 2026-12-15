import React, { useMemo, useState, useEffect } from "react";
import { fetchUserAccessEditor, syncUserMaterialAccess } from "@/lib/materialAccess";
import { X, Save, Loader2, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function UserAccessEditor({ targetUser, onClose, onSaved }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [courses, setCourses] = useState([]);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [expandedCourses, setExpandedCourses] = useState(new Set());
  const [allMaterialsMode, setAllMaterialsMode] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      try {
        const data = await fetchUserAccessEditor(targetUser.userId);
        if (cancelled) return;

        setCourses(data.courses ?? []);
        const granted = new Set();
        for (const course of data.courses ?? []) {
          for (const material of course.materials ?? []) {
            if (material.granted) {
              granted.add(material.id);
            }
          }
        }
        const mode = data.accessMode || data.access_mode || "none";
        setAllMaterialsMode(mode === "all");
        setSelectedIds(granted);
        setExpandedCourses(new Set((data.courses ?? []).map((c) => c.id)));
      } catch (err) {
        if (!cancelled) {
          setCourses([]);
          setSelectedIds(new Set());
          setAllMaterialsMode(false);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [targetUser.userId]);

  const allMaterialIds = useMemo(
    () =>
      courses.flatMap((course) => (course.materials ?? []).map((material) => material.id)),
    [courses],
  );

  const statusLabel = useMemo(() => {
    if (allMaterialsMode) return "Все материалы";
    if (selectedIds.size === 0) return "Доступ не предоставлен";
    if (
      allMaterialIds.length > 0 &&
      allMaterialIds.every((id) => selectedIds.has(id))
    ) {
      return "Выбраны все текущие материалы";
    }
    return "Выбраны отдельные материалы";
  }, [allMaterialsMode, selectedIds, allMaterialIds]);

  const toggleMaterial = (materialId) => {
    if (allMaterialsMode) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(materialId)) {
        next.delete(materialId);
      } else {
        next.add(materialId);
      }
      return next;
    });
  };

  const toggleCourse = (course) => {
    if (allMaterialsMode) return;
    const materialIds = (course.materials ?? []).map((m) => m.id);
    const allSelected = materialIds.length > 0 && materialIds.every((id) => selectedIds.has(id));

    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        materialIds.forEach((id) => next.delete(id));
      } else {
        materialIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleExpanded = (courseId) => {
    setExpandedCourses((prev) => {
      const next = new Set(prev);
      if (next.has(courseId)) {
        next.delete(courseId);
      } else {
        next.add(courseId);
      }
      return next;
    });
  };

  const toggleAllMaterialsMode = (checked) => {
    setAllMaterialsMode(checked);
    if (checked) {
      setSelectedIds(new Set(allMaterialIds));
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await syncUserMaterialAccess(
        targetUser.userId,
        allMaterialsMode ? [] : Array.from(selectedIds),
        allMaterialsMode ? "all" : "selected",
      );
      onSaved?.();
      onClose();
    } catch (err) {
      alert("Не удалось сохранить доступ");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center">
        <div className="bg-card rounded-2xl p-8 border border-border">
          <Loader2 className="h-6 w-6 animate-spin text-brand mx-auto" />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-card rounded-t-2xl sm:rounded-2xl max-w-2xl w-full max-h-[92dvh] sm:max-h-[85vh] overflow-y-auto border border-border">
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-border sticky top-0 bg-card z-10">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-foreground">Настроить доступ</h2>
            <p className="text-sm text-muted-foreground mt-0.5 break-words">{targetUser.name}</p>
            <p className="text-xs text-muted-foreground break-all">{targetUser.email}</p>
          </div>
          <button onClick={onClose} className="p-2 min-h-touch min-w-touch inline-flex items-center justify-center hover:bg-muted rounded-xl transition-colors shrink-0">
            <X className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          <div
            className="rounded-xl border border-border bg-muted/20 p-3 space-y-2"
            data-testid="material-access-all-toggle"
          >
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allMaterialsMode}
                onChange={(e) => toggleAllMaterialsMode(e.target.checked)}
                className="mt-1 rounded accent-brand"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-foreground">
                  Все материалы
                </span>
                <span className="block text-xs text-muted-foreground mt-0.5">
                  Доступ ко всем текущим и будущим материалам одним действием.
                  Индивидуальные отметки при включении не нужны.
                </span>
              </span>
            </label>
            <p
              className="text-xs font-medium text-muted-foreground"
              data-testid="material-access-status"
            >
              Состояние: {statusLabel}
            </p>
          </div>

          {courses.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              Нет доступных курсов и материалов для настройки
            </p>
          ) : (
            courses.map((course) => {
              const materialIds = (course.materials ?? []).map((m) => m.id);
              const selectedCount = allMaterialsMode
                ? materialIds.length
                : materialIds.filter((id) => selectedIds.has(id)).length;
              const allSelected =
                materialIds.length > 0 && selectedCount === materialIds.length;
              const partiallySelected = selectedCount > 0 && !allSelected;
              const isExpanded = expandedCourses.has(course.id);

              return (
                <div key={course.id} className="border border-border rounded-xl overflow-hidden">
                  <div className="flex items-center gap-3 p-3 bg-muted/30">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      disabled={allMaterialsMode}
                      ref={(el) => {
                        if (el) el.indeterminate = !allMaterialsMode && partiallySelected;
                      }}
                      onChange={() => toggleCourse(course)}
                      className="rounded accent-brand disabled:opacity-60"
                    />
                    <button
                      type="button"
                      onClick={() => toggleExpanded(course.id)}
                      className="flex-1 flex items-center gap-2 text-left"
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                      <span className="text-amber-500">📁</span>
                      <span className="text-sm font-semibold text-foreground">{course.name || course.course_name}</span>
                      <span className="text-xs text-muted-foreground ml-auto">
                        {selectedCount}/{materialIds.length}
                      </span>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="divide-y divide-border">
                      {(course.materials ?? []).map((material) => (
                        <label
                          key={material.id}
                          className={`flex items-center gap-3 px-4 py-2.5 ${
                            allMaterialsMode
                              ? "opacity-70 cursor-not-allowed"
                              : "hover:bg-muted/40 cursor-pointer"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={allMaterialsMode || selectedIds.has(material.id)}
                            disabled={allMaterialsMode}
                            onChange={() => toggleMaterial(material.id)}
                            className="rounded accent-brand disabled:opacity-60"
                          />
                          <span className="text-sm text-foreground">{material.title}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 sm:gap-3 px-4 sm:px-6 py-4 border-t border-border sticky bottom-0 bg-card">
          <Button variant="outline" onClick={onClose} className="w-full sm:w-auto min-h-touch">
            Отмена
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving}
            className="bg-primary hover:bg-primary/90 gap-2 w-full sm:w-auto min-h-touch"
            data-testid="material-access-save"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Сохранить
          </Button>
        </div>
      </div>
    </div>
  );
}
