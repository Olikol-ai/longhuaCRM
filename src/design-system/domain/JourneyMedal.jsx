import { useEffect, useState } from 'react';
import {
  journeyIconFallbackSrc,
  journeyIconSrc,
  journeyIconSvgFallbackSrc,
  journeyMedalTone,
  resolveJourneyIconKey,
} from '@/lib/journey-icons';
import { cn } from '@/lib/utils';

const SIZE = {
  sm: 'h-10 w-10',
  md: 'h-[4.5rem] w-[4.5rem]',
  lg: 'h-24 w-24',
};

const TONE = {
  gold: {
    ring: 'from-[#fff1a8] via-[#d4af37] to-[#7a5a10]',
    glow: 'shadow-[0_2px_10px_rgba(201,162,39,0.4)]',
    inset: 'shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),inset_0_-1px_2px_rgba(0,0,0,0.35)]',
  },
  silver: {
    ring: 'from-[#ffffff] via-[#b0b7c3] to-[#4b5563]',
    glow: 'shadow-[0_2px_10px_rgba(75,85,99,0.32)]',
    inset: 'shadow-[inset_0_1px_1px_rgba(255,255,255,0.65),inset_0_-1px_2px_rgba(0,0,0,0.3)]',
  },
  bronze: {
    ring: 'from-[#f0d0a8] via-[#cd7f32] to-[#5c3412]',
    glow: 'shadow-[0_2px_10px_rgba(184,115,51,0.36)]',
    inset: 'shadow-[inset_0_1px_1px_rgba(255,230,200,0.45),inset_0_-1px_2px_rgba(0,0,0,0.35)]',
  },
};

/** Rarity rim overrides threshold metal when provided (not colour-only). */
const RARITY = {
  common: {
    ring: 'from-[#d7d2c8] via-[#9a9488] to-[#4a453c]',
    glow: 'shadow-[0_2px_8px_rgba(74,69,60,0.28)]',
    etch: 'ring-1 ring-inset ring-white/20',
  },
  rare: {
    ring: 'from-[#c8e7ff] via-[#3b82c4] to-[#1e3a5f]',
    glow: 'shadow-[0_3px_12px_rgba(59,130,196,0.42)]',
    etch: 'ring-1 ring-inset ring-sky-200/40',
  },
  epic: {
    ring: 'from-[#e9d5ff] via-[#7c3aed] to-[#3b0764]',
    glow: 'shadow-[0_4px_16px_rgba(124,58,237,0.48)]',
    etch: 'ring-2 ring-inset ring-violet-200/35',
  },
  legendary: {
    ring: 'from-[#fff7d6] via-[#d4af37] to-[#7a3b0a]',
    glow: 'shadow-[0_5px_20px_rgba(212,175,55,0.55)]',
    etch: 'ring-2 ring-inset ring-amber-100/50',
  },
};

/**
 * Circular metal-framed achievement medal.
 * Image is clipped to a perfect circle; metal rim never overflows the medal.
 * Rarity changes rim metal + etch + glow intensity (not colour-only).
 */
export function JourneyMedal({
  iconKey,
  titleCode = null,
  threshold = null,
  rarity = null,
  earned = true,
  size = 'md',
  className,
  alt = '',
}) {
  const resolvedKey = resolveJourneyIconKey(iconKey, titleCode);
  const [src, setSrc] = useState(() => journeyIconSrc(resolvedKey));
  const [stage, setStage] = useState(0);
  const rarityKey = String(rarity || '').toLowerCase();
  const rarityStyle = RARITY[rarityKey] || null;
  const tone = TONE[journeyMedalTone(threshold)] || TONE.silver;
  const ring = rarityStyle?.ring || tone.ring;
  const glow = rarityStyle?.glow || tone.glow;
  const inset = tone.inset;

  useEffect(() => {
    setSrc(journeyIconSrc(resolvedKey));
    setStage(0);
  }, [resolvedKey]);

  const onError = () => {
    if (stage === 0) {
      setStage(1);
      setSrc(journeyIconFallbackSrc(resolvedKey));
      return;
    }
    if (stage === 1) {
      setStage(2);
      setSrc(journeyIconSvgFallbackSrc(resolvedKey));
    }
  };

  return (
    <div
      className={cn(
        'journey-medal relative shrink-0 aspect-square rounded-full p-[3px]',
        'bg-gradient-to-br',
        ring,
        inset,
        earned ? glow : 'opacity-95',
        SIZE[size] || SIZE.md,
        className,
      )}
      data-testid="journey-medal"
      data-earned={earned ? 'true' : 'false'}
      data-tone={journeyMedalTone(threshold)}
      data-rarity={rarityKey || 'common'}
      aria-hidden={alt ? undefined : true}
    >
      <div
        className={cn(
          'relative h-full w-full rounded-full overflow-hidden',
          'ring-1 ring-inset ring-black/25',
          earned ? 'bg-[hsl(30_14%_12%)]' : 'bg-[hsl(32_12%_22%)]',
          rarityStyle?.etch,
        )}
      >
        <div
          className="pointer-events-none absolute inset-[1px] rounded-full ring-1 ring-inset ring-white/25"
          aria-hidden
        />
        <img
          src={src}
          alt={alt}
          width={96}
          height={96}
          className={cn(
            'h-full w-full object-cover object-center select-none',
            // Locked: muted but still readable — not a solid black disc.
            !earned && 'grayscale-[0.55] contrast-95 brightness-[0.92] opacity-80',
          )}
          onError={onError}
          draggable={false}
        />
      </div>
    </div>
  );
}
