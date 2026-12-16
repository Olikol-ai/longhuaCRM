import { OFFLINE_MUTATION_MESSAGE } from './constants.js';
import {
  getOfflineMode,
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
 * Hard-block only for true offline (navigator or mode === 'offline').
 * "degraded" (previous API failure while the browser still reports online)
 * must NOT block — otherwise login / forgot-password show a false
 * "нужен интернет" message after any earlier network glitch.
 */
export function assertOnlineForMutation() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    markNetworkOffline();
    throw new OfflineMutationError();
  }
  if (getOfflineMode() === 'offline') {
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
