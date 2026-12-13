import React, { useEffect, useId, useRef } from 'react';
import {
  Cpu,
  Eye,
  Monitor,
  Palette,
  Power,
  RotateCcw,
  Sliders,
  Sparkles,
  Tv,
  Volume2,
  X,
} from 'lucide-react';
import { playTerminalFoley } from '@/lms/muthurAudio';
import type { PhosphorProfile } from '@/lms/types';
import { useLms } from '@/state';
import { SkinSwitcher } from './SkinSwitcher';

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

const PHOSPHOR_PROFILES: Array<{
  id: PhosphorProfile;
  label: string;
  spec: string;
  swatch: string;
}> = [
  { id: 'green', label: 'P39 GREEN', spec: '1979 Nostromo', swatch: '#33FF66' },
  { id: 'amber', label: 'P3 AMBER', spec: 'IBM 3278 Amber', swatch: '#FFB000' },
  { id: 'white', label: 'LAB WHITE', spec: 'P4 Clinical Mono', swatch: '#E2F0E8' },
];

/**
 * Strictly native <dialog> for MU-TH-UR display, CRT phosphor profiles, foley,
 * screensaver, installed-skin switcher, and uplink preferences.
 * Follows Modern Web Guidance (`dialog` + `light-dismiss-a-dialog`): opened via
 * `showModal()`, `closedby="any"` with pointer-bounds fallback, `aria-labelledby` -> `<h1>`,
 * and `returnValue` reset on close.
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
    triggerFoley,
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

    // Fallback backdrop light-dismiss for browsers without native `closedby="any"`
    let cleanupFallback: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close('backdrop');
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, []);

  const handleEnterTelemetry = () => {
    triggerFoley('confirm');
    dialogRef.current?.close('telemetry');
    window.setTimeout(() => {
      engageScreensaver();
    }, 30);
  };

  const handleReplayBoot = () => {
    triggerFoley('boot');
    dialogRef.current?.close('boot');
    window.setTimeout(() => {
      onReplayBoot();
    }, 30);
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={headingId}
      className="muthur-dialog w-[min(44rem,calc(100%-1.5rem))] max-h-[90dvh] border border-p39-border bg-crt-panel p-0 text-p39-bright shadow-[0_0_50px_rgba(0,0,0,0.92)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-p39-border bg-crt-panel-elev px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Sliders className="h-4 w-4 text-p39-primary" aria-hidden={true} />
          <h1
            id={headingId}
            className="font-display text-base font-bold tracking-widest text-p39-primary uppercase"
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
        {/* CRT Phosphor Profiles */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 border-b border-p39-border/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-p39-secondary uppercase">
            <Palette className="h-3.5 w-3.5 text-p39-primary" aria-hidden={true} />
            CRT PHOSPHOR TUBE PROFILE
          </h2>

          <div
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
            role="group"
            aria-label="CRT phosphor color profile"
          >
            {PHOSPHOR_PROFILES.map((profile) => {
              const isSelected = preferences.phosphorProfile === profile.id;
              return (
                <button
                  key={profile.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    triggerFoley('tab');
                    updatePreferences({ phosphorProfile: profile.id });
                  }}
                  className={`muthur-btn flex items-center justify-between gap-2 px-3 py-2 text-left ${
                    isSelected ? 'muthur-btn-primary' : 'muthur-btn-ghost border border-p39-border/70 bg-crt-bg'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-display text-xs font-bold tracking-wider uppercase">
                      {profile.label}
                    </div>
                    <div className="font-mono text-[10px] font-normal tracking-normal opacity-80 normal-case">
                      {profile.spec}
                    </div>
                  </div>
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/70"
                    style={{
                      backgroundColor: profile.swatch,
                      boxShadow: isSelected ? `0 0 10px ${profile.swatch}` : undefined,
                    }}
                  />
                </button>
              );
            })}
          </div>
        </section>

        {/* Visual Optics, Motion & Audio Foley */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 border-b border-p39-border/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-p39-secondary uppercase">
            <Monitor className="h-3.5 w-3.5 text-p39-primary" aria-hidden={true} />
            CRT OPTICS, MOTION &amp; AUDIO FOLEY
          </h2>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <ToggleCard
              title="CRT POST-PROCESSING"
              description="Scanlines, phosphor glow, and animated oscilloscope / tape reel motion."
              enabled={preferences.crtEffects}
              onToggle={() => {
                triggerFoley('keypress');
                updatePreferences({ crtEffects: !preferences.crtEffects });
              }}
            />
            <ToggleCard
              title="MOLDED PLASTIC BEZEL"
              description="1979 industrial monitor chassis frame (auto-compacts on mobile viewports)."
              enabled={preferences.bezelFrame}
              onToggle={() => {
                triggerFoley('keypress');
                updatePreferences({ bezelFrame: !preferences.bezelFrame });
              }}
            />
            <ToggleCard
              title="PHOSPHOR ARTWORK TINT"
              description="Render album covers in active CRT monochrome phosphor or full native color."
              enabled={preferences.phosphorArt}
              onToggle={() => {
                triggerFoley('keypress');
                updatePreferences({ phosphorArt: !preferences.phosphorArt });
              }}
            />
            <div className="flex items-start justify-between gap-2.5 border border-p39-border/70 bg-crt-bg p-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold tracking-wider text-p39-bright uppercase">
                  <Volume2 className="h-3.5 w-3.5 text-p39-primary" aria-hidden={true} />
                  1979 TERMINAL FOLEY
                </div>
                <p className="mt-1 text-[11px] leading-snug text-p39-secondary">
                  Opt-in synthesized Web Audio key clicks, solenoid snaps &amp; confirm chirps.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preferences.terminalFoley}
                onClick={() => {
                  const next = !preferences.terminalFoley;
                  updatePreferences({ terminalFoley: next });
                  if (next) {
                    playTerminalFoley('confirm', true);
                  }
                }}
                className={`muthur-btn shrink-0 px-2.5 py-1 text-[11px] font-semibold uppercase ${
                  preferences.terminalFoley ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                }`}
              >
                {preferences.terminalFoley ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="flex flex-col justify-between gap-2.5 border border-p39-border/70 bg-crt-bg p-3 sm:col-span-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold tracking-wider text-p39-bright uppercase">
                    STARTUP BOOT SEQUENCE
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-p39-secondary">
                    Brief skippable MU-TH-UR POST screen when launching the terminal.
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={handleReplayBoot}
                    className="muthur-btn muthur-btn-ghost inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-[11px] uppercase"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden={true} />
                    [REPLAY]
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={preferences.bootSequence}
                    onClick={() => {
                      triggerFoley('keypress');
                      updatePreferences({ bootSequence: !preferences.bootSequence });
                    }}
                    className={`muthur-btn shrink-0 px-2.5 py-1 text-[11px] font-semibold uppercase ${
                      preferences.bootSequence ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                    }`}
                  >
                    {preferences.bootSequence ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Telemetry Screensaver */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 border-b border-p39-border/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-p39-secondary uppercase">
            <Tv className="h-3.5 w-3.5 text-p39-primary" aria-hidden={true} />
            AMBIENT LIVE DISPLAY / TELEMETRY SCREENSAVER
          </h2>

          <div className="space-y-3 border border-p39-border/70 bg-crt-bg p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold tracking-wider text-p39-bright uppercase">
                  AUTO-ENGAGE ON INACTIVITY (WHILE PLAYING)
                </div>
                <p className="mt-0.5 text-[11px] text-p39-secondary">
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
              <div className="text-[11px] tracking-wider text-p39-secondary uppercase">
                INACTIVITY TIMEOUT
              </div>
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Screensaver inactivity timeout"
              >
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
                        triggerFoley('keypress');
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

        {/* Installed-Skin Quick-Switcher */}
        <SkinSwitcher />

        {/* Uplink Source: Live LMS vs Simulation Mode */}
        <section className="space-y-2.5">
          <h2 className="flex items-center gap-2 border-b border-p39-border/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-p39-secondary uppercase">
            <Cpu className="h-3.5 w-3.5 text-[#FFB000]" aria-hidden={true} />
            SERVER UPLINK MODE
          </h2>

          <div className="flex flex-wrap items-center justify-between gap-3 border border-p39-border/70 bg-crt-bg p-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold tracking-wider text-p39-bright uppercase">
                {isDemoMode
                  ? 'OFFLINE SIMULATION CORE (DEMO DATA)'
                  : 'LIVE LYRION MUSIC SERVER (/JSONRPC.JS)'}
              </div>
              <p className="mt-0.5 text-[11px] text-p39-secondary">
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
                  triggerFoley('tab');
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
                  triggerFoley('tab');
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
          <h2 className="border-b border-p39-border/60 pb-1.5 font-display text-xs font-semibold tracking-widest text-p39-secondary uppercase">
            TERMINAL KEYBOARD SHORTCUTS
          </h2>
          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-p39-secondary sm:grid-cols-3">
            <div>
              <kbd className="border border-p39-border bg-crt-panel-elev px-1.5 py-0.5 text-p39-primary">
                SPACE
              </kbd>{' '}
              Play / Pause
            </div>
            <div>
              <kbd className="border border-p39-border bg-crt-panel-elev px-1.5 py-0.5 text-p39-primary">
                ← / →
              </kbd>{' '}
              Seek ±10s
            </div>
            <div>
              <kbd className="border border-p39-border bg-crt-panel-elev px-1.5 py-0.5 text-p39-primary">
                M
              </kbd>{' '}
              Mute Toggle
            </div>
            <div>
              <kbd className="border border-p39-border bg-crt-panel-elev px-1.5 py-0.5 text-p39-primary">
                S
              </kbd>{' '}
              Telemetry Screen
            </div>
            <div>
              <kbd className="border border-p39-border bg-crt-panel-elev px-1.5 py-0.5 text-p39-primary">
                / or :
              </kbd>{' '}
              INQUIRY&gt; Palette
            </div>
            <div>
              <kbd className="border border-p39-border bg-crt-panel-elev px-1.5 py-0.5 text-p39-primary">
                1–5
              </kbd>{' '}
              Switch Deck Tabs
            </div>
          </div>
        </section>
      </div>

      <form
        method="dialog"
        className="flex items-center justify-end border-t border-p39-border bg-crt-bg px-4 py-3"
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
  <div className="flex items-start justify-between gap-2.5 border border-p39-border/70 bg-crt-bg p-3">
    <div className="min-w-0">
      <div className="font-semibold tracking-wider text-p39-bright uppercase">{title}</div>
      <p className="mt-1 text-[11px] leading-snug text-p39-secondary">{description}</p>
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
