import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface BootSequenceOverlayProps {
  active: boolean;
  onComplete: () => void;
  onDisableFuture?: () => void;
}

interface BootLine {
  text: string;
  tag?: string;
  tone?: 'bright' | 'normal' | 'amber';
}

const BOOT_LINES: BootLine[] = [
  {
    text: 'WEYLAND-YUTANI CORP // COMMERCIAL TOWING VEHICLE NOSTROMO',
    tone: 'bright',
  },
  {
    text: 'MU-TH-UR 6000 MAINFRAME // INTERFACE 2037 // ROM REV 79.06',
    tone: 'normal',
  },
  {
    text: 'CORE MEMORY DIAGNOSTIC (64K BANKS)',
    tag: '[ OK ]',
    tone: 'normal',
  },
  {
    text: 'P39 PHOSPHOR CATHODE RAY TUBE CALIBRATION',
    tag: '[ OK ]',
    tone: 'normal',
  },
  {
    text: 'LYRION AUDIO SUBSYSTEM // JSON-RPC UPLINK',
    tag: '[ OK ]',
    tone: 'normal',
  },
  {
    text: 'MULTI-ROOM SYNC MATRIX CONTROLLER',
    tag: '[ OK ]',
    tone: 'normal',
  },
  {
    text: 'MAGNETIC DATA REEL & OSCILLOSCOPE TELEMETRY',
    tag: '[ OK ]',
    tone: 'normal',
  },
  {
    text: 'SPECIAL ORDER 937 // LOSSLESS AUDIO FIDELITY PRIORITY',
    tag: '[ ENGAGED ]',
    tone: 'amber',
  },
  {
    text: '> INTERFACE READY. TRANSFERRING CONTROL TO COMMAND DECK',
    tone: 'bright',
  },
];

const LINE_INTERVAL_MS = 230;
const FINAL_HOLD_MS = 520;
const REDUCED_MOTION_HOLD_MS = 1100;

/**
 * Optional skippable 1979 MU-TH-UR 6000 mainframe POST/boot screen (~2.6s).
 * Respects `prefers-reduced-motion` (zero strobe/flicker, immediate static
 * readout) and allows instant skip via click, Space, Enter, Escape, or buttons.
 */
export const BootSequenceOverlay: React.FC<BootSequenceOverlayProps> = ({
  active,
  onComplete,
  onDisableFuture,
}) => {
  const [visibleCount, setVisibleCount] = useState<number>(0);
  const completedRef = useRef<boolean>(false);
  const onCompleteRef = useRef<() => void>(onComplete);
  onCompleteRef.current = onComplete;

  const finish = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    onCompleteRef.current();
  }, []);

  useEffect(() => {
    if (!active) {
      completedRef.current = false;
      setVisibleCount(0);
      return;
    }

    completedRef.current = false;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setVisibleCount(BOOT_LINES.length);
      const timer = setTimeout(() => {
        finish();
      }, REDUCED_MOTION_HOLD_MS);
      return () => clearTimeout(timer);
    }

    setVisibleCount(1);
    const timers: ReturnType<typeof setTimeout>[] = [];

    for (let i = 2; i <= BOOT_LINES.length; i += 1) {
      timers.push(
        setTimeout(() => {
          setVisibleCount(i);
        }, (i - 1) * LINE_INTERVAL_MS),
      );
    }

    const totalMs = (BOOT_LINES.length - 1) * LINE_INTERVAL_MS + FINAL_HOLD_MS;
    timers.push(
      setTimeout(() => {
        finish();
      }, totalMs),
    );

    return () => {
      for (const timer of timers) {
        clearTimeout(timer);
      }
    };
  }, [active, finish]);

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' ||
        event.key === 'Enter' ||
        event.key === ' '
      ) {
        event.preventDefault();
        event.stopPropagation();
        finish();
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [active, finish]);

  if (!active) {
    return null;
  }

  const progressPct = Math.round(
    (Math.min(visibleCount, BOOT_LINES.length) / BOOT_LINES.length) * 100,
  );

  return (
    <div
      role="region"
      aria-label="MU-TH-UR 6000 mainframe boot diagnostics"
      data-muthur-boot="active"
      onClick={finish}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-8 bg-crt-bg text-p39-primary muthur-crt-overlay-active cursor-pointer select-none"
    >
      <div className="muthur-crt-scanlines" aria-hidden="true" />
      <div className="muthur-crt-vignette" aria-hidden="true" />

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-2xl muthur-panel p-5 sm:p-7 flex flex-col gap-5 cursor-default"
      >
        {/* Header bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p39-border pb-3">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="inline-block w-2.5 h-2.5 rounded-full bg-p39-primary shadow-[0_0_8px_var(--p39-primary)]"
            />
            <span className="muthur-display text-sm sm:text-base text-p39-bright">
              MU-TH-UR 6000 // SYSTEM POST
            </span>
          </div>
          <span className="muthur-display text-xs text-p39-secondary muthur-tabular">
            SEQ {String(visibleCount).padStart(2, '0')}/
            {String(BOOT_LINES.length).padStart(2, '0')} // {progressPct}%
          </span>
        </div>

        {/* Diagnostic line stream */}
        <div
          aria-live="polite"
          className="font-mono text-xs sm:text-sm space-y-2 min-h-[15.5rem]"
        >
          {BOOT_LINES.slice(0, visibleCount).map((line, index) => {
            const isLast = index === visibleCount - 1;
            const toneClass =
              line.tone === 'amber'
                ? 'text-[#FFB000]'
                : line.tone === 'bright'
                  ? 'text-p39-bright'
                  : 'text-p39-primary';

            return (
              <div
                key={line.text}
                className={`flex items-baseline justify-between gap-3 ${toneClass}`}
              >
                <span className="min-w-0 break-words">
                  {line.text}
                  {isLast && (
                    <span
                      aria-hidden="true"
                      className="muthur-cursor ml-1.5"
                    />
                  )}
                </span>
                {line.tag && (
                  <span
                    className={`shrink-0 muthur-display text-xs ${
                      line.tone === 'amber'
                        ? 'text-[#FFE48F]'
                        : 'text-p39-bright'
                    }`}
                  >
                    {line.tag}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Progress track */}
        <div className="space-y-1.5">
          <div
            aria-hidden="true"
            className="w-full h-2 bg-crt-panel-elev border border-p39-border rounded-[2px] overflow-hidden"
          >
            <div
              className="h-full bg-p39-primary transition-[width] duration-200 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="text-[0.7rem] text-p39-secondary muthur-display">
            PRESS SPACE, ENTER, ESC, OR CLICK ANYWHERE TO BYPASS POST
          </p>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1 border-t border-p39-border/70">
          {onDisableFuture && (
            <button
              type="button"
              onClick={() => {
                onDisableFuture();
                finish();
              }}
              className="muthur-btn muthur-btn-ghost text-xs"
            >
              DISABLE ON LAUNCH
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={finish}
            className="muthur-btn muthur-btn-primary text-xs"
          >
            SKIP BOOT
          </button>
        </div>
      </div>
    </div>
  );
};
