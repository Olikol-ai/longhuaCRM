const RARITY_RANK = {
  legendary: 4,
  epic: 3,
  rare: 2,
  common: 1,
};

/**
 * Pick the highest earned Journey achievement.
 * Rank: displayPriority → rarity → threshold → sortOrder → code.
 *
 * @param {Array<{
 *   status?: string,
 *   title?: {
 *     threshold?: number|null,
 *     sortOrder?: number|null,
 *     displayPriority?: number|null,
 *     rarity?: string|null,
 *     code?: string,
 *   }|null,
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
    const displayPriority =
      title.displayPriority != null && Number.isFinite(Number(title.displayPriority))
        ? Number(title.displayPriority)
        : 0;
    const rarity = RARITY_RANK[String(title.rarity || 'common')] || 1;
    const threshold =
      title.threshold != null && Number.isFinite(Number(title.threshold))
        ? Number(title.threshold)
        : Number.NEGATIVE_INFINITY;
    const sortOrder =
      title.sortOrder != null && Number.isFinite(Number(title.sortOrder))
        ? Number(title.sortOrder)
        : 0;
    return {
      displayPriority,
      rarity,
      threshold,
      sortOrder,
      code: String(title.code || row.code || ''),
    };
  };

  return [...earned].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (rb.displayPriority !== ra.displayPriority) {
      return rb.displayPriority - ra.displayPriority;
    }
    if (rb.rarity !== ra.rarity) return rb.rarity - ra.rarity;
    if (rb.threshold !== ra.threshold) return rb.threshold - ra.threshold;
    if (rb.sortOrder !== ra.sortOrder) return rb.sortOrder - ra.sortOrder;
    return ra.code.localeCompare(rb.code);
  })[0];
}
