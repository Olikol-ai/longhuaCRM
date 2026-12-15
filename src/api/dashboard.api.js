import { apiFetch } from './http';

export const dashboard = {
  adminSummary() {
    return apiFetch('/dashboard/admin', {
      headers: { 'Cache-Control': 'no-store' },
    });
  },

  /** Admin Analytics SSOT (SQL aggregates). */
  adminAnalytics() {
    return apiFetch('/dashboard/admin/analytics', {
      headers: { 'Cache-Control': 'no-store' },
    });
  },
};
