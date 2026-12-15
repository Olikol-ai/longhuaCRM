/**
 * Pick the highest earned Journey achievement by ladder rank, not by award date.
 * Rank: higher threshold first; if tied/missing, higher sortOrder; then code.
 *
 * @param {Array<{
 *   status?: string,
 *   title?: { threshold?: number|null, sortOrder?: number|null, code?: string }|null,
 *   code?: string,
 * }>|null|undefined} achievements
 */
export function pickHighestEarnedAchievement(achievements) {
  const earned = (achievements || []).filter(
    (row) => row?.status === 'earned' && (row.title || row.code),
  );
  if (!earned.length) return null;

  const rank = (row) => {
    const title = row.title || {};
    const threshold =
      title.threshold != null && Number.isFinite(Number(title.threshold))
        ? Number(title.threshold)
        : Number.NEGATIVE_INFINITY;
    const sortOrder =
      title.sortOrder != null && Number.isFinite(Number(title.sortOrder))
        ? Number(title.sortOrder)
        : 0;
    return { threshold, sortOrder, code: String(title.code || row.code || '') };
  };

  return [...earned].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (rb.threshold !== ra.threshold) return rb.threshold - ra.threshold;
    if (rb.sortOrder !== ra.sortOrder) return rb.sortOrder - ra.sortOrder;
    return ra.code.localeCompare(rb.code);
  })[0];
}
