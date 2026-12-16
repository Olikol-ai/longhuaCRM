import { OFFLINE_MUTATION_MESSAGE } from './constants.js';
import {
  isLikelyNetworkError,
  markNetworkDegraded,
  markNetworkOffline,
} from './offlineStatus.js';

export class OfflineMutationError extends Error {
  constructor(message = OFFLINE_MUTATION_MESSAGE) {
    super(message);
    this.name = 'OfflineMutationError';
    this.code = 'OFFLINE_MUTATION';
    this.status = 0;
  }
}

/**
 * Pre-flight connectivity check for mutations.
 *
 * Only hard-blocks when the browser itself reports offline right now.
 * Sticky internal mode (`offline` / `degraded` from an earlier failure) must
 * NEVER block — users can be fully online (login, Journey data loaded) while
 * sticky mode still says offline, which produced false
 * «требуется подключение к интернету» on buttons like Journey ack.
 *
 * Real failures come from fetch; successful responses call markNetworkOnline().
 */
export function assertOnlineForMutation() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    markNetworkOffline();
    throw new OfflineMutationError();
  }
}

export function isMutationMethod(method) {
  const m = String(method || 'GET').toUpperCase();
  return m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS';
}

/**
 * Call after a failed fetch to update connectivity mode.
 */
export function noteFetchFailure(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    markNetworkOffline();
    return;
  }
  if (isLikelyNetworkError(err)) {
    markNetworkDegraded();
  }
}
