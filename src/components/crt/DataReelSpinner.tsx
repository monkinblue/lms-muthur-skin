import React from 'react';
import type { PlaybackMode } from '@/lms/types';

export interface DataReelSpinnerProps {
  mode: PlaybackMode;
  isSeeking?: boolean;
  size?: 'sm' | 'md' | 'lg';
  crtEffectsEnabled?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'w-28 h-12',
  md: 'w-44 h-20',
  lg: 'w-64 h-28',
};

/**
 * 1979 dual-spool mainframe magnetic tape transport telemetry graphic.
 * Purely decorative (`aria-hidden="true"`). Smoothly spins during active
 * playback, shifts into high-speed amber shuttle during seeks, holds stationary
 * on pause/stop or when `crtEffectsEnabled={false}`, and respects `prefers-reduced-motion`.
 */
export const DataReelSpinner: React.FC<DataReelSpinnerProps> = ({
  mode,
  isSeeking = false,
  size = 'md',
  crtEffectsEnabled = true,
  className = '',
}) => {
  const isPlaying = mode === 'play';

  // When crtEffectsEnabled is false, genuinely halt reel & tape rotation
  const leftSpin = !crtEffectsEnabled
    ? 'idle'
    : isSeeking
      ? 'seek'
      : isPlaying
        ? 'play-left'
        : mode === 'pause'
          ? 'paused'
          : 'idle';

  const rightSpin = !crtEffectsEnabled
    ? 'idle'
    : isSeeking
      ? 'seek'
      : isPlaying
        ? 'play-right'
        : mode === 'pause'
          ? 'paused'
          : 'idle';

  const tapeMotion = !crtEffectsEnabled
    ? 'false'
    : isSeeking
      ? 'seek'
      : isPlaying
        ? 'true'
        : 'false';

  const headColor = isSeeking
    ? 'var(--amber-primary)'
    : isPlaying
      ? 'var(--p39-primary)'
      : mode === 'pause'
        ? 'var(--p39-secondary)'
        : 'var(--p39-border)';

  const statusTag = isSeeking
    ? 'SHUTTLE'
    : isPlaying
      ? 'READ'
      : mode === 'pause'
        ? 'HOLD'
        : 'IDLE';

  const glowFilter = crtEffectsEnabled
    ? 'drop-shadow(0 0 6px var(--p39-glow))'
    : undefined;

  const renderReelRotor = (spinState: string, packRadius: number) => (
    <g className="muthur-reel-rotor" data-spin={spinState}>
      {/* Outer flange */}
      <circle
        cx="0"
        cy="0"
        r="31"
        fill="var(--crt-panel)"
        stroke={isSeeking ? 'var(--amber-primary)' : 'var(--p39-primary)'}
        strokeWidth="1.5"
      />
      {/* Concentric magnetic tape pack */}
      <circle
        cx="0"
        cy="0"
        r={packRadius}
        fill="none"
        stroke="var(--p39-border)"
        strokeWidth="3.5"
        strokeDasharray="6 2"
      />
      <circle
        cx="0"
        cy="0"
        r={packRadius - 5}
        fill="none"
        stroke="var(--p39-border-bright)"
        strokeWidth="1"
      />
      {/* Three classic 1979 tape-reel cutout spokes at 0, 120, 240 deg */}
      {[0, 120, 240].map((angle) => (
        <g key={angle} transform={`rotate(${angle})`}>
          <path
            d="M -4 -10 L -8 -25 A 26 26 0 0 1 8 -25 L 4 -10 Z"
            fill="var(--crt-panel-elev)"
            stroke="var(--p39-secondary)"
            strokeWidth="1.1"
          />
          <line
            x1="0"
            y1="-9"
            x2="0"
            y2="-27"
            stroke="var(--p39-primary)"
            strokeWidth="1"
            opacity="0.55"
          />
        </g>
      ))}
      {/* Center locking hub & 3 drive pins */}
      <circle
        cx="0"
        cy="0"
        r="9.5"
        fill="var(--crt-panel-elev)"
        stroke="var(--p39-primary)"
        strokeWidth="1.4"
      />
      <circle cx="0" cy="0" r="3.2" fill="var(--p39-bright)" />
      <circle cx="0" cy="-6.2" r="1.2" fill="var(--p39-primary)" />
      <circle cx="5.4" cy="3.1" r="1.2" fill="var(--p39-primary)" />
      <circle cx="-5.4" cy="3.1" r="1.2" fill="var(--p39-primary)" />
    </g>
  );

  return (
    <div
      aria-hidden="true"
      className={`inline-flex items-center justify-center select-none ${SIZE_CLASSES[size]} ${className}`.trim()}
    >
      <svg
        viewBox="0 0 220 96"
        className="w-full h-full overflow-visible"
        style={{ filter: glowFilter }}
      >
        {/* Recessed transport frame */}
        <rect
          x="2"
          y="3"
          width="216"
          height="90"
          rx="4"
          fill="var(--crt-void)"
          stroke={isSeeking ? 'var(--amber-primary)' : 'var(--p39-border)'}
          strokeWidth="1.2"
        />

        {/* Tactical corner brackets */}
        <path
          d="M 2 13 V 3 H 12 M 208 3 H 218 V 13 M 2 83 V 93 H 12 M 208 93 H 218 V 83"
          fill="none"
          stroke={isSeeking ? 'var(--amber-primary)' : 'var(--p39-primary)'}
          strokeWidth="1.4"
          opacity="0.7"
        />

        {/* Upper tape bridge guide */}
        <line
          x1="78"
          y1="14"
          x2="142"
          y2="14"
          stroke="var(--p39-border)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <text
          x="110"
          y="22"
          textAnchor="middle"
          fill={isSeeking ? 'var(--amber-primary)' : 'var(--p39-muted)'}
          fontSize="6.5"
          fontFamily="var(--font-display)"
          letterSpacing="1.4"
        >
          MAG-TAPE // {statusTag}
        </text>

        {/* Magnetic ribbon path across guide rollers and R/W head */}
        <path
          d="M 48 75 L 82 78 L 96 66 H 124 L 138 78 L 172 75"
          fill="none"
          stroke="var(--p39-border)"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M 48 75 L 82 78 L 96 66 H 124 L 138 78 L 172 75"
          fill="none"
          stroke={isSeeking ? 'var(--amber-primary)' : 'var(--p39-primary)'}
          strokeWidth="1.2"
          strokeDasharray="4 4"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={isPlaying || isSeeking ? 0.9 : 0.3}
          className="muthur-tape-ribbon"
          data-moving={tapeMotion}
        />

        {/* Left supply reel */}
        <g transform="translate(50, 46)">{renderReelRotor(leftSpin, 23)}</g>

        {/* Right take-up reel */}
        <g transform="translate(170, 46)">{renderReelRotor(rightSpin, 20)}</g>

        {/* Guide rollers */}
        <g>
          <circle
            cx="82"
            cy="78"
            r="4.5"
            fill="var(--crt-panel-elev)"
            stroke="var(--p39-secondary)"
            strokeWidth="1.2"
          />
          <circle cx="82" cy="78" r="1.4" fill="var(--p39-primary)" />
          <circle
            cx="138"
            cy="78"
            r="4.5"
            fill="var(--crt-panel-elev)"
            stroke="var(--p39-secondary)"
            strokeWidth="1.2"
          />
          <circle cx="138" cy="78" r="1.4" fill="var(--p39-primary)" />
        </g>

        {/* Center Read/Write magnetic head block */}
        <g>
          <rect
            x="96"
            y="49"
            width="28"
            height="17"
            rx="2"
            fill="var(--crt-panel-elev)"
            stroke="var(--p39-border-bright)"
            strokeWidth="1.1"
          />
          <line
            x1="110"
            y1="52"
            x2="110"
            y2="65"
            stroke={headColor}
            strokeWidth="1.4"
          />
          <circle cx="102.5" cy="57.5" r="2.1" fill={headColor} />
          <circle
            cx="117.5"
            cy="57.5"
            r="2.1"
            fill={isPlaying || isSeeking ? headColor : 'var(--p39-border)'}
          />
          <text
            x="110"
            y="84"
            textAnchor="middle"
            fill="var(--p39-secondary)"
            fontSize="6"
            fontFamily="var(--font-display)"
            letterSpacing="1.1"
          >
            R/W HEAD
          </text>
        </g>
      </svg>
    </div>
  );
};
