import React from 'react';
import type { AppRunMode } from '../App';

interface RingPaletteRow {
  rInner: number;
  rOuter: number;
  colors: string[];
}

interface ModeThemeSpec {
  baseBg: string;
  waveStrokeA: string;
  waveStrokeB: string;
  watermarkColor: string;
  watermarkOpacity: string;
  rings: RingPaletteRow[];
}

const ORIGIN_X = 240;
const ORIGIN_Y = 960;

const WEDGE_BOUNDARIES_DEG = [
  -47, -43.5, -40, -36, -31.8, -27.5, -23.2, -18.8, -14.2, -9.6, -5.0, -0.5, 4.0,
];

const DEV_RINGS: RingPaletteRow[] = [
  {
    rInner: 140,
    rOuter: 360,
    colors: ['#94B6D6', '#7B6AA8', '#E6B948', '#6E377A', '#DF7A3B', '#2B5052', '#E6643C', '#7D1F28', '#4D6F6C', '#D6A03E', '#9E76C2', '#D8E8F4'],
  },
  {
    rInner: 360,
    rOuter: 610,
    colors: ['#F2CFD4', '#2B4B85', '#8D6EC1', '#584434', '#E9C74D', '#7BC4AE', '#2D56C9', '#F5EBE2', '#C95E77', '#467876', '#C9DEEE', '#86262C'],
  },
  {
    rInner: 610,
    rOuter: 890,
    colors: ['#2F5552', '#DF5B36', '#284982', '#D8983B', '#8F272E', '#D0647B', '#E3CAE8', '#9B2CA7', '#F1CCD1', '#DF5A34', '#7C402B', '#F3CFD5'],
  },
  {
    rInner: 890,
    rOuter: 1180,
    colors: ['#92C5DC', '#E4B07A', '#E27A30', '#752081', '#F3CFD4', '#5B448D', '#78C2AC', '#ECC54B', '#7C2287', '#EAB750', '#DF5B36', '#7B629D'],
  },
  {
    rInner: 1180,
    rOuter: 1520,
    colors: ['#99CAE0', '#E7B382', '#E17830', '#731E7F', '#F4D2D7', '#5F4691', '#7BC4AE', '#E6BD45', '#82268B', '#E5AD4B', '#DF5D38', '#DBEAF5'],
  },
];

const TEST_RINGS: RingPaletteRow[] = [
  {
    rInner: 140,
    rOuter: 360,
    colors: ['#E9CFA6', '#D4A15A', '#C87A45', '#E8BD6B', '#8E9F8B', '#B86A3D', '#E2B472', '#7E5E42', '#A6B59C', '#DF994E', '#C98A55', '#F1E2CC'],
  },
  {
    rInner: 360,
    rOuter: 610,
    colors: ['#F5E4C8', '#C97B3F', '#DFB66D', '#6D543E', '#E8B84E', '#97B39B', '#B86335', '#F6EDE1', '#D6945C', '#7F947E', '#ECDCB8', '#9D5031'],
  },
  {
    rInner: 610,
    rOuter: 890,
    colors: ['#7B8C72', '#D97B38', '#A86234', '#E0AC4F', '#8F4D2D', '#D9A16B', '#EFE0C6', '#BA6D3A', '#E7CBA2', '#D48341', '#6E5238', '#F2E2C9'],
  },
  {
    rInner: 890,
    rOuter: 1180,
    colors: ['#E4BF87', '#DA9F58', '#C87539', '#8C5B35', '#F0DFC4', '#98A889', '#D69C53', '#ECC86E', '#B46F3F', '#E2B364', '#CE7F42', '#EFE1CC'],
  },
  {
    rInner: 1180,
    rOuter: 1520,
    colors: ['#EAD1A8', '#DFAC6C', '#CE8143', '#96653D', '#F4E5CE', '#A6B598', '#DCAA62', '#F0CF7F', '#BE7B47', '#E5BC74', '#D78A4E', '#F7ECDD'],
  },
];

const PROD_RINGS: RingPaletteRow[] = [
  {
    rInner: 140,
    rOuter: 360,
    colors: ['#B8A3C7', '#6B4275', '#C2677E', '#4F365E', '#9E5470', '#3C4866', '#B55B73', '#6A2742', '#5A617A', '#B87A90', '#7D588F', '#E2D4E6'],
  },
  {
    rInner: 360,
    rOuter: 610,
    colors: ['#ECD5DF', '#4A4E78', '#8B5F9E', '#573B4E', '#C47E8F', '#6B8894', '#5A4A7E', '#F0E4EA', '#B4536D', '#4A6270', '#D7C5DB', '#7D2C47'],
  },
  {
    rInner: 610,
    rOuter: 890,
    colors: ['#455469', '#B95B6E', '#43436E', '#A86B86', '#7A2844', '#C47892', '#DECBE3', '#7E3C7A', '#E8CFD8', '#AF536A', '#5E3A4C', '#ECDAE2'],
  },
  {
    rInner: 890,
    rOuter: 1180,
    colors: ['#C2B2CF', '#C98FA1', '#B5637A', '#6D3566', '#EBD5DF', '#655180', '#7F96A1', '#CC93A3', '#7E3C70', '#BE8398', '#B85F77', '#89719B'],
  },
  {
    rInner: 1180,
    rOuter: 1520,
    colors: ['#CFC0DC', '#D4A0B0', '#C07188', '#75416E', '#F1DFE7', '#735F8E', '#8EA4AF', '#D5A2B2', '#8B4A7E', '#C892A6', '#C36E86', '#E8DFEC'],
  },
];

const MODE_THEMES: Record<AppRunMode, ModeThemeSpec> = {
  dev: {
    baseBg: '#D6E7F5',
    waveStrokeA: '#0F766E',
    waveStrokeB: '#1E3A8A',
    watermarkColor: '#0F766E',
    watermarkOpacity: '0.075',
    rings: DEV_RINGS,
  },
  test: {
    baseBg: '#F3EADF',
    waveStrokeA: '#B45309',
    waveStrokeB: '#78350F',
    watermarkColor: '#92400E',
    watermarkOpacity: '0.07',
    rings: TEST_RINGS,
  },
  prod: {
    baseBg: '#EAE2EC',
    waveStrokeA: '#9F1239',
    waveStrokeB: '#581C87',
    watermarkColor: '#881337',
    watermarkOpacity: '0.07',
    rings: PROD_RINGS,
  },
};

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

interface GeometricFanBackdropProps {
  appMode?: AppRunMode;
  customImageUrl?: string | null;
  customImageOpacity?: number;
}

export const GeometricFanBackdrop: React.FC<GeometricFanBackdropProps> = ({
  appMode = 'dev',
  customImageUrl = null,
  customImageOpacity = 0.22,
}) => {
  const theme = MODE_THEMES[appMode] ?? MODE_THEMES.dev;
  const [imageFailed, setImageFailed] = React.useState(false);

  React.useEffect(() => {
    setImageFailed(false);
  }, [customImageUrl]);

  const showCustomImage = Boolean(customImageUrl && !imageFailed);
  const clampedOpacity = Math.max(0.06, Math.min(0.55, customImageOpacity));

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden transition-colors duration-500"
      style={{ backgroundColor: showCustomImage ? '#F8FAFC' : theme.baseBg }}
    >
      {showCustomImage && customImageUrl && (
        <img
          src={customImageUrl}
          alt=""
          loading="eager"
          decoding="async"
          onError={() => setImageFailed(true)}
          className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500"
          style={{ opacity: clampedOpacity }}
        />
      )}

      <svg
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        className="relative w-full h-full block"
      >
        <defs>
          {theme.rings.map((ring, idx) => (
            <radialGradient
              key={`grad-${idx}`}
              id={`fan-ring-shade-${appMode}-${idx}`}
              cx={ORIGIN_X}
              cy={ORIGIN_Y}
              r={ring.rOuter}
              gradientUnits="userSpaceOnUse"
            >
              <stop offset={Math.max(0, (ring.rInner / ring.rOuter) * 0.99).toFixed(3)} stopColor="#0F172A" stopOpacity="0.2" />
              <stop offset={Math.min(1, ring.rInner / ring.rOuter + 0.045).toFixed(3)} stopColor="#0F172A" stopOpacity="0.05" />
              <stop offset={Math.min(1, ring.rInner / ring.rOuter + 0.12).toFixed(3)} stopColor="#FFFFFF" stopOpacity="0" />
              <stop offset="0.96" stopColor="#FFFFFF" stopOpacity="0.04" />
              <stop offset="1" stopColor="#0F172A" stopOpacity="0.07" />
            </radialGradient>
          ))}
          <path
            id="fb-watermark-wave-1"
            d="M -220 260 C 120 175, 420 345, 760 250 C 1100 155, 1380 325, 1740 240"
          />
          <path
            id="fb-watermark-wave-2"
            d="M -220 520 C 140 610, 440 430, 780 530 C 1120 630, 1400 450, 1740 540"
          />
          <path
            id="fb-watermark-wave-3"
            d="M -220 770 C 160 695, 460 845, 800 755 C 1140 665, 1420 825, 1740 740"
          />
        </defs>

        {!showCustomImage && (
          <>
            <rect width="1440" height="900" fill={theme.baseBg} />

            {/* Default layered geometric fan (hidden when a custom image is active) */}
            <g opacity="0.72">
              {theme.rings.map((ring, ringIdx) => (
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
                  <path
                    d={describeArcSector(
                      ORIGIN_X,
                      ORIGIN_Y,
                      ring.rInner,
                      ring.rOuter,
                      WEDGE_BOUNDARIES_DEG[0],
                      WEDGE_BOUNDARIES_DEG[WEDGE_BOUNDARIES_DEG.length - 1],
                    )}
                    fill={`url(#fan-ring-shade-${appMode}-${ringIdx})`}
                  />
                </g>
              ))}
            </g>
          </>
        )}

        {/* Animated mild Fresh Breath wave ribbons & translucent watermark */}
        <g className="fb-wave-drift-a">
          <path
            d="M -260 280 C 100 185, 420 365, 760 265 C 1100 165, 1390 345, 1760 250"
            fill="none"
            stroke={theme.waveStrokeA}
            strokeWidth="1.5"
            strokeOpacity="0.09"
          />
          <text
            fill={theme.watermarkColor}
            fillOpacity={theme.watermarkOpacity}
            fontSize="44"
            fontWeight="700"
            letterSpacing="8"
            className="select-none"
            fontFamily="Plus Jakarta Sans, DM Sans, sans-serif"
          >
            <textPath href="#fb-watermark-wave-1" startOffset="2%">
              Fresh Breath &nbsp;&nbsp; Fresh Breath &nbsp;&nbsp; Fresh Breath &nbsp;&nbsp; Fresh Breath
            </textPath>
          </text>
          <text
            fill={theme.watermarkColor}
            fillOpacity={theme.watermarkOpacity}
            fontSize="40"
            fontWeight="600"
            letterSpacing="8"
            className="select-none"
            fontFamily="Plus Jakarta Sans, DM Sans, sans-serif"
          >
            <textPath href="#fb-watermark-wave-3" startOffset="6%">
              Fresh Breath &nbsp;&nbsp; Fresh Breath &nbsp;&nbsp; Fresh Breath &nbsp;&nbsp; Fresh Breath
            </textPath>
          </text>
        </g>

        <g className="fb-wave-drift-b">
          <path
            d="M -260 540 C 140 625, 440 445, 780 545 C 1120 645, 1400 465, 1760 555"
            fill="none"
            stroke={theme.waveStrokeB}
            strokeWidth="1.5"
            strokeOpacity="0.08"
          />
          <text
            fill={theme.watermarkColor}
            fillOpacity={theme.watermarkOpacity}
            fontSize="52"
            fontWeight="700"
            letterSpacing="10"
            className="select-none"
            fontFamily="Plus Jakarta Sans, DM Sans, sans-serif"
          >
            <textPath href="#fb-watermark-wave-2" startOffset="0%">
              Fresh Breath &nbsp;&nbsp; Fresh Breath &nbsp;&nbsp; Fresh Breath &nbsp;&nbsp; Fresh Breath
            </textPath>
          </text>
        </g>
      </svg>
    </div>
  );
};
