import { apiFetch } from './http';
import { createDomainClient } from './domain-client';
import { toLessonWritePayload } from '../lib/lessonPayload';
import { collectPagedLessons, LESSON_PAGE_SIZE } from '../lib/collectPagedLessons';

export { toLessonWritePayload } from '../lib/lessonPayload';

const lessonsClient = createDomainClient('/lessons');
const attendance = {
  ...createDomainClient('/lessons/attendance', {
    listPath: '/lessons/attendance',
    filterPath: '/lessons/attendance/filter',
  }),
  present(id) {
    return apiFetch(`/lessons/attendance/${encodeURIComponent(id)}/present`, {
      method: 'PATCH',
      body: '{}',
    });
  },
  absent(id) {
    return apiFetch(`/lessons/attendance/${encodeURIComponent(id)}/absent`, {
      method: 'PATCH',
      body: '{}',
    });
  },
  late(id) {
    return apiFetch(`/lessons/attendance/${encodeURIComponent(id)}/late`, {
      method: 'PATCH',
      body: '{}',
    });
  },
  excused(id) {
    return apiFetch(`/lessons/attendance/${encodeURIComponent(id)}/excused`, {
      method: 'PATCH',
      body: '{}',
    });
  },
};

function lessonListQuery(params = {}) {
  const search = new URLSearchParams();
  if (params.from) search.set('from', String(params.from));
  if (params.to) search.set('to', String(params.to));
  if (params.student_id || params.studentId) {
    search.set('student_id', String(params.student_id ?? params.studentId));
  }
  if (params.limit != null) search.set('limit', String(params.limit));
  if (params.offset != null) search.set('offset', String(params.offset));
  const qs = search.toString();
  return qs ? `/lessons?${qs}` : '/lessons';
}

/**
 * Load every lesson the actor may see for the given range.
 * Pages through GET /lessons so a growing school history cannot hide older rows.
 */
async function listAllLessons(params = {}) {
  const pageSize = Number(params.pageSize) > 0 ? Number(params.pageSize) : LESSON_PAGE_SIZE;
  return collectPagedLessons(
    (limit, offset) =>
      apiFetch(
        lessonListQuery({
          ...params,
          limit,
          offset,
        }),
      ),
    () =>
      apiFetch(
        lessonListQuery({
          from: params.from,
          to: params.to,
          student_id: params.student_id ?? params.studentId,
        }),
      ),
    pageSize,
  );
}

export const lessons = {
  ...lessonsClient,
  /**
   * Full scoped history without a client-side cap.
   * Optional from/to/student_id are applied on the server.
   */
  listAll(params = {}) {
    return listAllLessons(params);
  },
  /** Inclusive school-calendar range, fully paged. */
  listRange(from, to, params = {}) {
    return listAllLessons({ ...params, from, to });
  },
  create(data) {
    return apiFetch('/lessons', {
      method: 'POST',
      body: JSON.stringify(toLessonWritePayload(data)),
    });
  },
  /** Weekly rolling series: creates template + ~12 weeks of planned lessons. */
  createRecurring(data) {
    return apiFetch('/lessons/recurring', {
      method: 'POST',
      body: JSON.stringify(toLessonWritePayload(data)),
    });
  },
  update(id, data) {
    return apiFetch(`/lessons/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(toLessonWritePayload(data)),
    });
  },
  /**
   * Delete a lesson.
   * - apply_scope `this` (default) | `all` | `series` | `following` — series scopes via DELETE /:id
   * - apply_scope `future` — this + later planned of THIS series (DELETE /:id/future)
   * - apply_scope `series` — all planned of THIS series (DELETE /:id/series)
   */
  delete(id, options = {}) {
    const scope =
      options.apply_scope ?? options.applyScope ?? null;
    if (scope === 'future') {
      return apiFetch(`/lessons/${encodeURIComponent(id)}/future`, {
        method: 'DELETE',
      });
    }
    if (scope === 'series') {
      return apiFetch(`/lessons/${encodeURIComponent(id)}/series`, {
        method: 'DELETE',
      });
    }
    const params = new URLSearchParams();
    if (scope && scope !== 'this') {
      params.set('apply_scope', String(scope));
    }
    const qs = params.toString();
    return apiFetch(
      `/lessons/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`,
      { method: 'DELETE' },
    );
  },

  /** Preview count for DELETE /lessons/:id/future (no mutation). */
  previewFutureDelete(id) {
    return apiFetch(`/lessons/${encodeURIComponent(id)}/future`);
  },

  /** Preview count for DELETE /lessons/:id/series (no mutation). */
  previewSeriesDelete(id) {
    return apiFetch(`/lessons/${encodeURIComponent(id)}/series`);
  },
  updateStudents(id, data) {
    return apiFetch(`/lessons/${id}/students`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  listStudentChanges(id) {
    return apiFetch(`/lessons/${id}/student-changes`);
  },
  attendance,
};
