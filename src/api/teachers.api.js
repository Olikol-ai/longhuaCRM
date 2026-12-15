import { apiFetch } from './http';
import { createDomainClient } from './domain-client';

const client = createDomainClient('/teachers');

export const teachers = {
  ...client,

  /** Canonical active teachers (linked active User with role=teacher). */
  listActive() {
    return apiFetch('/teachers/active');
  },

  /**
   * Advisory list of teachers free for the given lesson slot.
   * @param {{ date: string, start_time: string, duration?: number }} params
   */
  getAvailable({ date, start_time, duration }) {
    const query = new URLSearchParams();
    query.set('date', date);
    query.set('startTime', start_time);
    if (duration != null && duration !== '') {
      query.set('duration', String(duration));
    }
    return apiFetch(`/teachers/available?${query.toString()}`);
  },

  /**
   * Conducted (completed) lesson counts for current + previous calendar months.
   * Teachers: own profile. Admins may pass teacherId.
   * @param {{ teacherId?: string }} [params]
   */
  getCompletedLessonMonthStats(params = {}) {
    const query = new URLSearchParams();
    if (params.teacherId) {
      query.set('teacherId', params.teacherId);
    }
    const qs = query.toString();
    return apiFetch(
      `/teachers/me/completed-lesson-month-stats${qs ? `?${qs}` : ''}`,
    );
  },
};
