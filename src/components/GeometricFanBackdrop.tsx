import React from 'react';
import type { AppRunMode } from '../App';

interface GeometricFanBackdropProps {
  appMode?: AppRunMode;
  customImageUrl?: string | null;
  customImageOpacity?: number;
}

/**
 * Pure, minimal translucent-white liquid-glass canvas.
 * Zero images, zero rainbow colors, zero patterns—only optical pearl-white
 * depth and ultra-subtle specular light sheen so embedded frosted glass cards
 * clearly read like crisp glass floating in air.
 */
export const GeometricFanBackdrop: React.FC<GeometricFanBackdropProps> = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-gradient-to-br from-[#F4F7FA] via-[#FFFFFF] to-[#EEF2F6]"
    >
      {/* Ultra-soft optical light reflections (pure white/silver glass depth — zero color clutter) */}
      <div
        className="absolute -top-[18%] -left-[10%] w-[58vw] h-[58vw] rounded-full blur-3xl opacity-80"
        style={{
          background:
            'radial-gradient(circle at center, rgba(255,255,255,0.98) 0%, rgba(226,232,240,0.42) 48%, rgba(255,255,255,0) 74%)',
        }}
      />
      <div
        className="absolute top-[22%] -right-[14%] w-[52vw] h-[52vw] rounded-full blur-3xl opacity-75"
        style={{
          background:
            'radial-gradient(circle at center, rgba(255,255,255,0.95) 0%, rgba(203,213,225,0.34) 46%, rgba(255,255,255,0) 74%)',
        }}
      />
      <div
        className="absolute -bottom-[22%] left-[24%] w-[64vw] h-[48vw] rounded-full blur-3xl opacity-70"
        style={{
          background:
            'radial-gradient(circle at center, rgba(255,255,255,0.96) 0%, rgba(226,232,240,0.45) 50%, rgba(255,255,255,0) 76%)',
        }}
      />
      {/* Whisper-fine diagonal specular glass sheen across the entire viewport */}
      <div
        className="absolute inset-0 opacity-60"
        style={{
          background:
            'linear-gradient(128deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.12) 34%, rgba(255,255,255,0.68) 49%, rgba(255,255,255,0.08) 64%, rgba(255,255,255,0.55) 100%)',
        }}
      />
    </div>
  );
};
