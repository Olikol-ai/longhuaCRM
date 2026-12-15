import { useEffect, useState } from 'react';
import {
  journeyIconFallbackSrc,
  journeyIconSrc,
  journeyIconSvgFallbackSrc,
  journeyMedalTone,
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

/**
 * Circular metal-framed achievement medal.
 * Image is clipped to a perfect circle; metal rim never overflows the medal.
 */
export function JourneyMedal({
  iconKey,
  threshold = null,
  earned = true,
  size = 'md',
  className,
  alt = '',
}) {
  const [src, setSrc] = useState(() => journeyIconSrc(iconKey));
  const [stage, setStage] = useState(0);
  const tone = TONE[journeyMedalTone(threshold)] || TONE.silver;

  useEffect(() => {
    setSrc(journeyIconSrc(iconKey));
    setStage(0);
  }, [iconKey]);

  const onError = () => {
    if (stage === 0) {
      setStage(1);
      setSrc(journeyIconFallbackSrc(iconKey));
      return;
    }
    if (stage === 1) {
      setStage(2);
      setSrc(journeyIconSvgFallbackSrc(iconKey));
    }
  };

  return (
    <div
      className={cn(
        'journey-medal relative shrink-0 aspect-square rounded-full p-[3px]',
        'bg-gradient-to-br',
        tone.ring,
        tone.inset,
        earned ? tone.glow : 'opacity-95',
        SIZE[size] || SIZE.md,
        className,
      )}
      data-testid="journey-medal"
      data-earned={earned ? 'true' : 'false'}
      data-tone={journeyMedalTone(threshold)}
      aria-hidden={alt ? undefined : true}
    >
      <div
        className={cn(
          'relative h-full w-full rounded-full overflow-hidden',
          'ring-1 ring-inset ring-black/30',
          'bg-[hsl(30_14%_10%)]',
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
            !earned && 'grayscale contrast-90 brightness-[0.72] opacity-65',
          )}
          onError={onError}
          draggable={false}
        />
      </div>
    </div>
  );
}
