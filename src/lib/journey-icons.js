/**
 * LONGHUA Journey achievement art.
 * Prefer circular medal WebP crops; fall back to square WebP, then legacy SVG.
 *
 * Unique medals are reserved for the teacher completed-lessons career ladder.
 * Every other achievement uses the shared WoW-style journey_common medal.
 */

export const JOURNEY_COMMON_ICON_KEY = 'journey_common';

/** Teacher career ladder codes that keep individual illustrations. */
export const JOURNEY_MAIN_TEACHER_LADDER_CODES = new Set([
  'teacher_panda_novice',
  'teacher_brush_tamer',
  'teacher_dragon_trainer',
  'teacher_bamboo_keeper',
  'teacher_five_tones',
  'teacher_sky_dragon',
  'teacher_longhua_legend',
]);

/**
 * Resolve which art key to load.
 * @param {string|null|undefined} iconKey
 * @param {string|null|undefined} titleCode
 */
export function resolveJourneyIconKey(iconKey, titleCode) {
  const code = String(titleCode || '');
  if (code && JOURNEY_MAIN_TEACHER_LADDER_CODES.has(code)) {
    return String(iconKey || 'panda_novice').replace(/[^\w-]/g, '') || 'panda_novice';
  }
  return JOURNEY_COMMON_ICON_KEY;
}

export function journeyIconSrc(iconKey, { format = 'medal' } = {}) {
  const key = String(iconKey || JOURNEY_COMMON_ICON_KEY).replace(/[^\w-]/g, '');
  if (format === 'svg') return `/brand/journey/${key}.svg`;
  if (format === 'square') return `/brand/journey/${key}.webp`;
  return `/brand/journey/medals/${key}.webp`;
}

export function journeyIconFallbackSrc(iconKey) {
  return journeyIconSrc(iconKey, { format: 'square' });
}

export function journeyIconSvgFallbackSrc(iconKey) {
  return journeyIconSrc(iconKey, { format: 'svg' });
}

/** Metal rim tone by rank threshold (teacher/student ladders). */
export function journeyMedalTone(threshold) {
  const n = Number(threshold);
  if (!Number.isFinite(n)) return 'silver';
  if (n >= 1000) return 'gold';
  if (n >= 100) return 'bronze';
  return 'silver';
}
