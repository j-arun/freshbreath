import React from 'react';
import type { AppRunMode, AppThemeId } from '../App';

interface GeometricFanBackdropProps {
  appMode?: AppRunMode;
  appTheme?: AppThemeId;
  customImageUrl?: string | null;
  customImageOpacity?: number;
}

/**
 * Theme-aware liquid-glass backdrop with an always-visible, understated
 * "Fresh Breathe" watermark layer shining softly behind translucent glass panels.
 */
export const GeometricFanBackdrop: React.FC<GeometricFanBackdropProps> = ({
  appTheme = 'sky-breeze',
}) => {
  const isMono = appTheme === 'mono';
  const isMistTeal = appTheme === 'mist-teal';

  const bgGradientClass = isMono
    ? 'bg-gradient-to-br from-[#FFFFFF] via-[#F7F7F8] to-[#EFEFF1]'
    : isMistTeal
      ? 'bg-gradient-to-br from-[#E6FAF3] via-[#F1FCF9] to-[#E2F3FD]'
      : 'bg-gradient-to-br from-[#E3F7EC] via-[#E8F4FE] to-[#D8ECFD]';

  const orb1 = isMono
    ? 'radial-gradient(circle at center, rgba(255,255,255,0.95) 0%, rgba(212,212,216,0.28) 50%, rgba(255,255,255,0) 76%)'
    : isMistTeal
      ? 'radial-gradient(circle at center, rgba(153,246,228,0.52) 0%, rgba(204,251,241,0.32) 48%, rgba(255,255,255,0) 76%)'
      : 'radial-gradient(circle at center, rgba(167,243,208,0.58) 0%, rgba(186,230,253,0.38) 48%, rgba(255,255,255,0) 76%)';

  const orb2 = isMono
    ? 'radial-gradient(circle at center, rgba(228,228,231,0.38) 0%, rgba(244,244,245,0.20) 48%, rgba(255,255,255,0) 75%)'
    : isMistTeal
      ? 'radial-gradient(circle at center, rgba(186,230,253,0.55) 0%, rgba(204,251,241,0.26) 46%, rgba(255,255,255,0) 75%)'
      : 'radial-gradient(circle at center, rgba(147,197,253,0.52) 0%, rgba(186,230,253,0.34) 46%, rgba(255,255,255,0) 75%)';

  const orb3 = isMono
    ? 'radial-gradient(circle at center, rgba(255,255,255,0.92) 0%, rgba(212,212,216,0.28) 52%, rgba(255,255,255,0) 76%)'
    : isMistTeal
      ? 'radial-gradient(circle at center, rgba(167,243,208,0.45) 0%, rgba(224,242,254,0.34) 50%, rgba(255,255,255,0) 76%)'
      : 'radial-gradient(circle at center, rgba(186,230,253,0.62) 0%, rgba(167,243,208,0.32) 52%, rgba(255,255,255,0) 76%)';

  const watermarkColorClass = isMono
    ? 'text-neutral-900/[0.06]'
    : isMistTeal
      ? 'text-teal-900/[0.07]'
      : 'text-sky-900/[0.075]';

  const centerWatermarkColorClass = isMono
    ? 'text-neutral-900/[0.055]'
    : isMistTeal
      ? 'text-teal-900/[0.065]'
      : 'text-sky-900/[0.07]';

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-0 pointer-events-none select-none overflow-hidden ${bgGradientClass}`}
    >
      {/* Soft ambient light orbs giving authentic liquid-glass depth */}
      <div
        className="absolute -top-[18%] -left-[10%] w-[60vw] h-[60vw] rounded-full blur-3xl opacity-85"
        style={{ background: orb1 }}
      />
      <div
        className="absolute top-[18%] -right-[14%] w-[56vw] h-[56vw] rounded-full blur-3xl opacity-80"
        style={{ background: orb2 }}
      />
      <div
        className="absolute -bottom-[22%] left-[18%] w-[66vw] h-[50vw] rounded-full blur-3xl opacity-80"
        style={{ background: orb3 }}
      />

      {/* Specular glass sheen across the viewport */}
      <div
        className="absolute inset-0 opacity-50"
        style={{
          background:
            'linear-gradient(128deg, rgba(255,255,255,0.65) 0%, rgba(255,255,255,0.08) 36%, rgba(255,255,255,0.48) 50%, rgba(255,255,255,0.05) 66%, rgba(255,255,255,0.42) 100%)',
        }}
      />

      {/* Always-visible centered hero "Fresh Breathe" watermark */}
      <div className="absolute inset-0 flex items-center justify-center">
        <span
          className={`font-display font-extrabold tracking-[0.22em] uppercase text-[clamp(2.5rem,9vw,8rem)] -rotate-12 whitespace-nowrap ${centerWatermarkColorClass}`}
        >
          Fresh Breathe
        </span>
      </div>

      {/* Subtle corner/diagonal tiled "Fresh Breathe" watermarks so it shows through every panel */}
      <div className="absolute inset-0 -rotate-12 scale-125 grid grid-cols-3 grid-rows-3 place-items-center gap-12">
        {Array.from({ length: 9 }).map((_, idx) => (
          <span
            key={idx}
            className={`font-display font-bold tracking-[0.2em] uppercase text-sm sm:text-lg whitespace-nowrap ${watermarkColorClass} ${
              idx === 4 ? 'opacity-0' : ''
            }`}
          >
            Fresh Breathe
          </span>
        ))}
      </div>
    </div>
  );
};

