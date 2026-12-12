import React, { useEffect, useId, useRef } from 'react';
import {
  Cpu,
  Eye,
  Monitor,
  Power,
  RotateCcw,
  Sliders,
  Sparkles,
  Tv,
  X,
} from 'lucide-react';
import { useLms } from '@/state';

export interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  onReplayBoot: () => void;
}

const TIMEOUT_OPTIONS: Array<{ label: string; seconds: number | null }> = [
  { label: '30S', seconds: 30 },
  { label: '60S', seconds: 60 },
  { label: '120S', seconds: 120 },
  { label: '300S', seconds: 300 },
  { label: 'OFF', seconds: null },
];

/**
 * Strictly native <dialog> for MU-TH-UR display, CRT optics, screensaver, and uplink preferences.
 * Per Modern Web Guidance (#5): opened via showModal(), aria-labelledby -> <h1>,
 * native close resets returnValue, zero custom focus trap / role="dialog" / body scroll locks.
 */
export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  open,
  onClose,
  onReplayBoot,
}) => {
  const {
    preferences,
    updatePreferences,
    isDemoMode,
    enableDemoMode,
    disableDemoMode,
    engageScreensaver,
  } = useLms();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const headingId = useId();

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.returnValue = '';
        dialog.showModal();
        closeBtnRef.current?.focus();
      }
    } else if (dialog.open) {
      dialog.close('close');
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  const handleEnterTelemetry = () => {
    dialogRef.current?.close('telemetry');
    window.setTimeout(() => {
      engageScreensaver();
    }, 30);
  };

  const handleReplayBoot = () => {
    dialogRef.current?.close('boot');
    window.setTimeout(() => {
      onReplayBoot();
    }, 30);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      className="muthur-dialog w-[min(42rem,calc(100%-1.5rem))] max-h-[90dvh] border border-[#1C5C31] bg-[#050D08] p-0 text-[#9EF7B8] shadow-[0_0_50px_rgba(0,0,0,0.92)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#1C5C31] bg-[#07160D] px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Sliders className="h-4 w-4 text-[#33FF66]" aria-hidden={true} />
          <h1
            id={headingId}
            className="font-display text-base font-bold tracking-widest text-[#33FF66] uppercase"
          >
            DISPLAY &amp; SYSTEM CONFIG // INTERFACE 2037
          </h1>
        </div>
        <button
          ref={closeBtnRef}
          type="button"
          onClick={() => dialogRef.current?.close('close')}
          aria-label="Close display and system settings"
          className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
        >
          <X className="h-4 w-4" aria-hidden={true} />
        </button>
      </div>

      <div className="muthur-scroll max-h-[calc(90dvh-7.5rem)] space-y-5 p-4 text-xs sm:p-5">
        {/* Visual Optics & Motion */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 border-b border-[#1C5C31]/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-[#52B872] uppercase">
            <Monitor className="h-3.5 w-3.5 text-[#33FF66]" aria-hidden={true} />
            CRT OPTICS &amp; MOTION CONTROLS
          </h2>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <ToggleCard
              title="CRT POST-PROCESSING"
              description="Scanlines, phosphor glow, and animated oscilloscope / tape reel motion."
              enabled={preferences.crtEffects}
              onToggle={() => updatePreferences({ crtEffects: !preferences.crtEffects })}
            />
            <ToggleCard
              title="MOLDED PLASTIC BEZEL"
              description="1979 industrial monitor chassis frame (auto-compacts on mobile viewports)."
              enabled={preferences.bezelFrame}
              onToggle={() => updatePreferences({ bezelFrame: !preferences.bezelFrame })}
            />
            <ToggleCard
              title="PHOSPHOR ARTWORK TINT"
              description="Render album covers in monochrome P39 green phosphor or full native color."
              enabled={preferences.phosphorArt}
              onToggle={() => updatePreferences({ phosphorArt: !preferences.phosphorArt })}
            />
            <div className="flex flex-col justify-between gap-2.5 border border-[#1C5C31]/70 bg-[#030805] p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold tracking-wider text-[#9EF7B8] uppercase">
                    STARTUP BOOT SEQUENCE
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-[#52B872]">
                    Brief skippable MU-TH-UR POST screen when launching the terminal.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={preferences.bootSequence}
                  onClick={() => updatePreferences({ bootSequence: !preferences.bootSequence })}
                  className={`muthur-btn shrink-0 px-2.5 py-1 text-[11px] font-semibold uppercase ${
                    preferences.bootSequence ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                  }`}
                >
                  {preferences.bootSequence ? 'ON' : 'OFF'}
                </button>
              </div>
              <button
                type="button"
                onClick={handleReplayBoot}
                className="muthur-btn muthur-btn-ghost inline-flex items-center justify-center gap-1.5 py-1.5 text-[11px] uppercase"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
                [REPLAY BOOT SEQUENCE]
              </button>
            </div>
          </div>
        </section>

        {/* Telemetry Screensaver */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 border-b border-[#1C5C31]/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-[#52B872] uppercase">
            <Tv className="h-3.5 w-3.5 text-[#33FF66]" aria-hidden={true} />
            AMBIENT LIVE DISPLAY / TELEMETRY SCREENSAVER
          </h2>

          <div className="space-y-3 border border-[#1C5C31]/70 bg-[#030805] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold tracking-wider text-[#9EF7B8] uppercase">
                  AUTO-ENGAGE ON INACTIVITY (WHILE PLAYING)
                </div>
                <p className="mt-0.5 text-[11px] text-[#52B872]">
                  Switches to full-screen oscilloscope &amp; oversized Now Playing telemetry.
                </p>
              </div>
              <button
                type="button"
                onClick={handleEnterTelemetry}
                className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold uppercase"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden={true} />
                [ENTER TELEMETRY NOW]
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] tracking-wider text-[#52B872] uppercase">
                INACTIVITY TIMEOUT
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Screensaver inactivity timeout">
                {TIMEOUT_OPTIONS.map((opt) => {
                  const isActive =
                    opt.seconds === null
                      ? !preferences.screensaverEnabled
                      : preferences.screensaverEnabled &&
                        preferences.screensaverTimeoutSec === opt.seconds;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        if (opt.seconds === null) {
                          updatePreferences({ screensaverEnabled: false });
                        } else {
                          updatePreferences({
                            screensaverEnabled: true,
                            screensaverTimeoutSec: opt.seconds,
                          });
                        }
                      }}
                      className={`muthur-btn px-3 py-1.5 text-[11px] font-semibold tabular-nums uppercase ${
                        isActive ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Uplink Source: Live LMS vs Simulation Mode */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 border-b border-[#1C5C31]/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-[#52B872] uppercase">
            <Cpu className="h-3.5 w-3.5 text-[#FFB000]" aria-hidden={true} />
            SERVER UPLINK MODE
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-3 border border-[#1C5C31]/70 bg-[#030805] p-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold tracking-wider text-[#9EF7B8] uppercase">
                {isDemoMode
                  ? 'OFFLINE SIMULATION CORE (DEMO DATA)'
                  : 'LIVE LYRION MUSIC SERVER (/JSONRPC.JS)'}
              </div>
              <p className="mt-0.5 text-[11px] text-[#52B872]">
                {isDemoMode
                  ? 'Running local mock rooms, albums, XMLBrowser stations, and simulated CLI.'
                  : 'Communicating directly with your same-origin LMS instance without external dependencies.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-pressed={!isDemoMode}
                onClick={() => {
                  if (isDemoMode) disableDemoMode();
                }}
                className={`muthur-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold uppercase ${
                  !isDemoMode ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                }`}
              >
                <Power className="h-3.5 w-3.5" aria-hidden={true} />
                LIVE LMS
              </button>
              <button
                type="button"
                aria-pressed={isDemoMode}
                onClick={() => {
                  if (!isDemoMode) enableDemoMode();
                }}
                className={`muthur-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold uppercase ${
                  isDemoMode ? 'muthur-btn-amber' : 'muthur-btn-ghost'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden={true} />
                SIMULATION
              </button>
            </div>
          </div>
        </section>

        {/* Keyboard Shortcuts Legend */}
        <section className="space-y-2">
          <h2 className="border-b border-[#1C5C31]/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-[#52B872] uppercase">
            TERMINAL KEYBOARD SHORTCUTS
          </h2>
          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-[#52B872] sm:grid-cols-3">
            <div>
              <kbd className="border border-[#1C5C31] bg-[#07160D] px-1.5 py-0.5 text-[#33FF66]">
                SPACE
              </kbd>{' '}
              Play / Pause
            </div>
            <div>
              <kbd className="border border-[#1C5C31] bg-[#07160D] px-1.5 py-0.5 text-[#33FF66]">
                ← / →
              </kbd>{' '}
              Seek ±10s
            </div>
            <div>
              <kbd className="border border-[#1C5C31] bg-[#07160D] px-1.5 py-0.5 text-[#33FF66]">
                M
              </kbd>{' '}
              Mute Toggle
            </div>
            <div>
              <kbd className="border border-[#1C5C31] bg-[#07160D] px-1.5 py-0.5 text-[#33FF66]">
                S
              </kbd>{' '}
              Telemetry Screen
            </div>
            <div>
              <kbd className="border border-[#1C5C31] bg-[#07160D] px-1.5 py-0.5 text-[#33FF66]">
                1–5
              </kbd>{' '}
              Switch Deck Tabs
            </div>
          </div>
        </section>
      </div>

      <form
        method="dialog"
        className="flex items-center justify-end border-t border-[#1C5C31] bg-[#030805] px-4 py-3"
      >
        <button
          type="submit"
          value="close"
          className="muthur-btn muthur-btn-primary px-4 py-1.5 text-xs font-semibold tracking-wider uppercase"
        >
          [DONE]
        </button>
      </form>
    </dialog>
  );
};

interface ToggleCardProps {
  title: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}

const ToggleCard: React.FC<ToggleCardProps> = ({ title, description, enabled, onToggle }) => (
  <div className="flex items-start justify-between gap-2.5 border border-[#1C5C31]/70 bg-[#030805] p-3">
    <div className="min-w-0">
      <div className="font-semibold tracking-wider text-[#9EF7B8] uppercase">{title}</div>
      <p className="mt-1 text-[11px] leading-snug text-[#52B872]">{description}</p>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      onClick={onToggle}
      className={`muthur-btn shrink-0 px-2.5 py-1 text-[11px] font-semibold uppercase ${
        enabled ? 'muthur-btn-primary' : 'muthur-btn-ghost'
      }`}
    >
      {enabled ? 'ON' : 'OFF'}
    </button>
  </div>
);
