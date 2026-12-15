/**
 * LONGHUA Journey achievement art.
 * Prefer WebP collectible icons; fall back to legacy SVG glyphs.
 */
export function journeyIconSrc(iconKey, { format = 'webp' } = {}) {
  const key = String(iconKey || 'seedling').replace(/[^\w-]/g, '');
  if (format === 'svg') return `/brand/journey/${key}.svg`;
  return `/brand/journey/${key}.webp`;
}

export function journeyIconFallbackSrc(iconKey) {
  return journeyIconSrc(iconKey, { format: 'svg' });
}
