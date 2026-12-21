import React from 'react';
import type { AppRunMode } from '../App';

interface GeometricFanBackdropProps {
  appMode?: AppRunMode;
  customImageUrl?: string | null;
  customImageOpacity?: number;
}

/**
 * Pure, minimal translucent-white application canvas.
 * No background images, geometric rainbow fans, or animated wave overlays—
 * every screen and embedded panel floats cleanly on a crisp white surface.
 */
export const GeometricFanBackdrop: React.FC<GeometricFanBackdropProps> = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none bg-gradient-to-b from-white via-[#FCFDFE] to-[#F7F9FB]"
    />
  );
};
