import React from 'react';

interface RingPaletteRow {
  rInner: number;
  rOuter: number;
  colors: string[];
}

// Radial fan geometry inspired by the sky-blue & layered concentric arc-fan theme
const ORIGIN_X = 240;
const ORIGIN_Y = 960;

// 13 angular wedges sweeping from upper-right (-47 deg) down to lower-right (+4 deg)
const WEDGE_BOUNDARIES_DEG = [
  -47, -43.5, -40, -36, -31.8, -27.5, -23.2, -18.8, -14.2, -9.6, -5.0, -0.5, 4.0,
];

// 5 concentric arc tiers with curated color bands matching the layered geometric fan
const RINGS: RingPaletteRow[] = [
  {
    rInner: 140,
    rOuter: 360,
    colors: [
      '#94B6D6',
      '#7B6AA8',
      '#E6B948',
      '#6E377A',
      '#DF7A3B',
      '#2B5052',
      '#E6643C',
      '#7D1F28',
      '#4D6F6C',
      '#D6A03E',
      '#9E76C2',
      '#D8E8F4',
    ],
  },
  {
    rInner: 360,
    rOuter: 610,
    colors: [
      '#F2CFD4',
      '#2B4B85',
      '#8D6EC1',
      '#584434',
      '#E9C74D',
      '#7BC4AE',
      '#2D56C9',
      '#F5EBE2',
      '#C95E77',
      '#467876',
      '#C9DEEE',
      '#86262C',
    ],
  },
  {
    rInner: 610,
    rOuter: 890,
    colors: [
      '#2F5552',
      '#DF5B36',
      '#284982',
      '#D8983B',
      '#8F272E',
      '#D0647B',
      '#E3CAE8',
      '#9B2CA7',
      '#F1CCD1',
      '#DF5A34',
      '#7C402B',
      '#F3CFD5',
    ],
  },
  {
    rInner: 890,
    rOuter: 1180,
    colors: [
      '#92C5DC',
      '#E4B07A',
      '#E27A30',
      '#752081',
      '#F3CFD4',
      '#5B448D',
      '#78C2AC',
      '#ECC54B',
      '#7C2287',
      '#EAB750',
      '#DF5B36',
      '#7B629D',
    ],
  },
  {
    rInner: 1180,
    rOuter: 1520,
    colors: [
      '#99CAE0',
      '#E7B382',
      '#E17830',
      '#731E7F',
      '#F4D2D7',
      '#5F4691',
      '#7BC4AE',
      '#E6BD45',
      '#82268B',
      '#E5AD4B',
      '#DF5D38',
      '#DBEAF5',
    ],
  },
];

function polarToCartesian(cx: number, cy: number, radius: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad),
  };
}

function describeArcSector(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
): string {
  const outerStart = polarToCartesian(cx, cy, rOuter, startDeg);
  const outerEnd = polarToCartesian(cx, cy, rOuter, endDeg);
  const innerEnd = polarToCartesian(cx, cy, rInner, endDeg);
  const innerStart = polarToCartesian(cx, cy, rInner, startDeg);

  return [
    `M ${outerStart.x.toFixed(2)} ${outerStart.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 0 1 ${outerEnd.x.toFixed(2)} ${outerEnd.y.toFixed(2)}`,
    `L ${innerEnd.x.toFixed(2)} ${innerEnd.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 0 0 ${innerStart.x.toFixed(2)} ${innerStart.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const GeometricFanBackdrop: React.FC = () => {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#D6E7F5]"
    >
      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
      >
        <defs>
          {/* Subtle ring shading gradients to give layered paper-fan depth along each concentric arc */}
          {RINGS.map((ring, idx) => (
            <radialGradient
              key={`grad-${idx}`}
              id={`fan-ring-shade-${idx}`}
              cx={ORIGIN_X}
              cy={ORIGIN_Y}
              r={ring.rOuter}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset={Math.max(0, (ring.rInner / ring.rOuter) * 0.99).toFixed(3)} stopColor="#0F172A" stopOpacity="0.22" />
              <stop offset={Math.min(1, (ring.rInner / ring.rOuter) + 0.045).toFixed(3)} stopColor="#0F172A" stopOpacity="0.06" />
              <stop offset={Math.min(1, (ring.rInner / ring.rOuter) + 0.12).toFixed(3)} stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="0.96" stopColor="#FFFFFF" stopOpacity="0.04" />
              <stop offset="1" stopColor="#0F172A" stopOpacity="0.08" />
            </radialGradient>
          ))}
        </defs>

        {/* Pale sky-blue base field */}
        <rect width="1440" height="900" fill="#D6E7F5" />

        {/* Concentric stepped geometric fan bands */}
        {RINGS.map((ring, ringIdx) => (
          <g key={`ring-${ringIdx}`}>
            {WEDGE_BOUNDARIES_DEG.slice(0, -1).map((startDeg, wedgeIdx) => {
              const endDeg = WEDGE_BOUNDARIES_DEG[wedgeIdx + 1];
              const d = describeArcSector(
                ORIGIN_X,
                ORIGIN_Y,
                ring.rInner,
                ring.rOuter,
                startDeg,
                endDeg,
              );
              return (
                <path
                  key={`cell-${ringIdx}-${wedgeIdx}`}
                  d={d}
                  fill={ring.colors[wedgeIdx % ring.colors.length]}
                />
              );
            })}
            {/* Directional arc seam shadow across the entire ring */}
            <path
              d={describeArcSector(
                ORIGIN_X,
                ORIGIN_Y,
                ring.rInner,
                ring.rOuter,
                WEDGE_BOUNDARIES_DEG[0],
                WEDGE_BOUNDARIES_DEG[WEDGE_BOUNDARIES_DEG.length - 1],
              )}
              fill={`url(#fan-ring-shade-${ringIdx})`}
            />
          </g>
        ))}
      </svg>
    </div>
  );
};
