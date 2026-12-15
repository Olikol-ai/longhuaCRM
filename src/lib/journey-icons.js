/**
 * LONGHUA Journey achievement art.
 * Prefer circular medal WebP crops; fall back to square WebP, then legacy SVG.
 */
export function journeyIconSrc(iconKey, { format = 'medal' } = {}) {
  const key = String(iconKey || 'seedling').replace(/[^\w-]/g, '');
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
