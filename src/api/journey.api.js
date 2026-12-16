import { apiFetch } from './http';
import { snakeToCamel } from './domain-client';

/** Deep-convert snake_case API payloads to camelCase for Journey UI. */
function keysToCamel(value) {
  if (Array.isArray(value)) {
    return value.map((item) => keysToCamel(item));
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const [key, nested] of Object.entries(value)) {
      out[snakeToCamel(key)] = keysToCamel(nested);
    }
    return out;
  }
  return value;
}

async function journeyFetch(path, options) {
  const data = await apiFetch(path, options);
  return keysToCamel(data);
}

export const journey = {
  me() {
    return journeyFetch('/journey/me');
  },
  history() {
    return journeyFetch('/journey/me/history');
  },
  ackNotifications(awardIds) {
    return journeyFetch('/journey/me/ack-notifications', {
      method: 'POST',
      body: JSON.stringify(awardIds?.length ? { awardIds } : {}),
    });
  },
  adminOverview() {
    return journeyFetch('/journey/admin/overview');
  },
  adminTeacher(id) {
    return journeyFetch(`/journey/admin/teachers/${id}`);
  },
  adminStudent(id) {
    return journeyFetch(`/journey/admin/students/${id}`);
  },
  manualAward(payload) {
    return journeyFetch('/journey/admin/manual-award', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  titles() {
    return journeyFetch('/journey/admin/titles');
  },
  updateTitle(code, payload) {
    return journeyFetch(`/journey/admin/titles/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  backfill({ dryRun = true } = {}) {
    const q = dryRun ? 'true' : 'false';
    return journeyFetch(`/journey/admin/backfill?dryRun=${q}`, { method: 'POST' });
  },
  createOfficeVisit(payload) {
    return journeyFetch('/journey/admin/office-visits', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  listOfficeVisits(limit = 50) {
    return journeyFetch(`/journey/admin/office-visits?limit=${limit}`);
  },
  listOutbox(limit = 50) {
    return journeyFetch(`/journey/admin/outbox?limit=${limit}`);
  },
  processOutbox(limit = 20) {
    return journeyFetch(`/journey/admin/outbox/process?limit=${limit}`, {
      method: 'POST',
    });
  },
};
