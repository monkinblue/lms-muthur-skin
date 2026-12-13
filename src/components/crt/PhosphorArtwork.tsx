import React, { useEffect, useState } from 'react';

export interface PhosphorArtworkProps {
  src?: string;
  alt: string;
  phosphorTint: boolean;
  className?: string;
  showBadge?: string;
}

/**
 * Square 1:1 album cover display framed in 1979 MU-TH-UR tactical corner
 * brackets, with optional monochrome phosphor filtering (adapts to P39 Green,
 * P3 Amber, and P4 Lab White profiles) and a geometric vector fallback crest.
 */
export const PhosphorArtwork: React.FC<PhosphorArtworkProps> = ({
  src,
  alt,
  phosphorTint,
  className = '',
  showBadge,
}) => {
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const hasValidImage = Boolean(src && src.trim().length > 0 && !failed);
  const badgeUpper = showBadge?.trim().toUpperCase();
  const isAmberBadge =
    badgeUpper === 'HI-RES' ||
    badgeUpper === 'LIVE' ||
    badgeUpper === 'DSD' ||
    badgeUpper === 'SIM';

  return (
    <div
      className={`relative aspect-square overflow-hidden bg-crt-void border border-p39-border rounded-[2px] select-none ${className}`.trim()}
    >
      {hasValidImage ? (
        <>
          <img
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className={`w-full h-full object-cover block ${
              phosphorTint ? 'muthur-phosphor-art' : ''
            }`.trim()}
          />
          {phosphorTint && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background: 'var(--p39-art-overlay)',
                boxShadow: 'inset 0 0 18px rgba(0, 0, 0, 0.72)',
              }}
            />
          )}
        </>
      ) : (
        <div
          role="img"
          aria-label={alt}
          className="w-full h-full flex flex-col items-center justify-center p-3 bg-crt-panel"
        >
          <svg
            viewBox="0 0 120 120"
            aria-hidden="true"
            className="w-3/4 h-3/4 max-w-[140px] max-h-[140px]"
          >
            {/* Outer targeting ring */}
            <circle
              cx="60"
              cy="60"
              r="46"
              fill="none"
              stroke="var(--p39-border)"
              strokeWidth="1.2"
              strokeDasharray="6 4"
            />
            <circle
              cx="60"
              cy="60"
              r="34"
              fill="none"
              stroke="var(--p39-primary)"
              strokeWidth="1"
              opacity="0.55"
            />
            {/* Crosshair ticks */}
            <line x1="60" y1="6" x2="60" y2="18" stroke="var(--p39-primary)" strokeWidth="1.2" />
            <line x1="60" y1="102" x2="60" y2="114" stroke="var(--p39-primary)" strokeWidth="1.2" />
            <line x1="6" y1="60" x2="18" y2="60" stroke="var(--p39-primary)" strokeWidth="1.2" />
            <line x1="102" y1="60" x2="114" y2="60" stroke="var(--p39-primary)" strokeWidth="1.2" />

            {/* Geometric Weyland-Yutani / Nostromo winged-octagonal audio crest */}
            <polygon
              points="60,26 86,42 86,78 60,94 34,78 34,42"
              fill="var(--crt-panel-elev)"
              stroke="var(--p39-primary)"
              strokeWidth="1.5"
            />
            <path
              d="M 41 50 L 52 70 L 60 56 L 68 70 L 79 50"
              fill="none"
              stroke="var(--p39-bright)"
              strokeWidth="2.2"
              strokeLinecap="square"
              strokeLinejoin="miter"
            />
            <line
              x1="46"
              y1="76"
              x2="74"
              y2="76"
              stroke="var(--p39-secondary)"
              strokeWidth="1.4"
            />
          </svg>
          <span
            aria-hidden="true"
            className="mt-1 font-[var(--font-display)] text-[0.65rem] tracking-[0.14em] uppercase text-p39-secondary"
          >
            MU-TH-UR // VAULT
          </span>
        </div>
      )}

      {/* Tactical CRT corner brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1 left-1 w-3 h-3 border-t-2 border-l-2 border-p39-primary/80"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-1 right-1 w-3 h-3 border-t-2 border-r-2 border-p39-primary/80"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 left-1 w-3 h-3 border-b-2 border-l-2 border-p39-primary/80"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 right-1 w-3 h-3 border-b-2 border-r-2 border-p39-primary/80"
      />

      {/* Optional telemetry codec/quality badge */}
      {badgeUpper && (
        <span
          className={`pointer-events-none absolute top-2 right-2 px-1.5 py-0.5 text-[0.65rem] leading-none font-[var(--font-display)] tracking-[0.1em] uppercase rounded-[2px] border backdrop-blur-[1px] ${
            isAmberBadge
              ? 'bg-[#261402]/90 text-[#FFE48F] border-[#FFB000]'
              : 'bg-crt-bg/90 text-p39-bright border-p39-primary/80'
          }`}
        >
          {badgeUpper}
        </span>
      )}
    </div>
  );
};
