import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAudioTelemetry,
  computeSeekProgress,
  formatDuration,
  formatRemainingTime,
  formatSleepCountdown,
} from '@/lms/seekInterpolation';
import { useLms, usePlaybackClock, useSleepCountdown } from '@/state';
import { DataReelSpinner } from './DataReelSpinner';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';
import { PhosphorArtwork } from './PhosphorArtwork';

export interface ScreensaverTelemetryProps {
  active: boolean;
  onDismiss: (options?: { immediate?: boolean }) => void;
}

const POINTER_MOVE_GRACE_MS = 450;
const POINTER_MOVE_THRESHOLD_PX = 12;
const CLICK_GRACE_MS = 350;
const KEY_GRACE_MS = 250;
const GHOST_CLICK_SWALLOW_MS = 420;

function formatClockTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function formatClockDate(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Prevents trailing touch/mouse click events from bleeding through to underlying
 * Command Deck controls right after dismissing the full-screen screensaver.
 */
function swallowGhostClick(): void {
  if (typeof window === 'undefined') return;
  const interceptor = (ev: MouseEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation?.();
  };
  window.addEventListener('click', interceptor, { capture: true, once: true });
  window.setTimeout(() => {
    window.removeEventListener('click', interceptor, { capture: true });
  }, GHOST_CLICK_SWALLOW_MS);
}

/**
 * Full-viewport read-only Ambient Live Display / Screensaver Mode.
 * - Reads `usePlaybackClock()` and 1 Hz `useSleepCountdown()` ticker.
 * - Dismisses cleanly on pointer movement (>12px), wheel, tap/click (with ghost-click swallow),
 *   or keypress (with instant `Escape` dismissal bypassing grace window).
 */
export const ScreensaverTelemetry: React.FC<ScreensaverTelemetryProps> = ({
  active,
  onDismiss,
}) => {
  const {
    status,
    activePlayer,
    activeGroup,
    players,
    preferences,
    isDemoMode,
  } = useLms();
  const { elapsedTime } = usePlaybackClock();
  const sleepTickSec = useSleepCountdown(status?.sleepRemainingSec, status?.updatedAt, active);

  const [now, setNow] = useState<Date>(() => new Date());
  const mountedAtRef = useRef<number>(0);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const onDismissRef = useRef<(options?: { immediate?: boolean }) => void>(onDismiss);
  onDismissRef.current = onDismiss;

  // Live 1Hz system wall clock while screensaver is mounted
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const interval = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(interval);
  }, [active]);

  // Dismissal listeners: pointermove (>12px), wheel, pointerdown (consumes ghost click), keydown (instant Escape)
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    mountedAtRef.current = Date.now();
    pointerOriginRef.current = null;

    const handlePointerMove = (event: PointerEvent) => {
      if (Date.now() - mountedAtRef.current < POINTER_MOVE_GRACE_MS) {
        return;
      }
      if (!pointerOriginRef.current) {
        pointerOriginRef.current = { x: event.clientX, y: event.clientY };
        return;
      }
      const dx = event.clientX - pointerOriginRef.current.x;
      const dy = event.clientY - pointerOriginRef.current.y;
      if (Math.hypot(dx, dy) > POINTER_MOVE_THRESHOLD_PX) {
        onDismissRef.current();
      }
    };

    const handleWheel = () => {
      if (Date.now() - mountedAtRef.current < POINTER_MOVE_GRACE_MS) {
        return;
      }
      onDismissRef.current();
    };

    const handlePointerDown = (event: PointerEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (Date.now() - mountedAtRef.current < CLICK_GRACE_MS) {
        return;
      }
      swallowGhostClick();
      onDismissRef.current();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const isEscape = event.key === 'Escape';
      if (!isEscape && Date.now() - mountedAtRef.current < KEY_GRACE_MS) {
        return;
      }
      if (isEscape || event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
      }
      onDismissRef.current({ immediate: isEscape });
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('wheel', handleWheel, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { capture: true });
    window.addEventListener('keydown', handleKeyDown, { capture: true });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [active]);

  const track = status?.currentTrack ?? null;
  const mode = status?.mode ?? 'stop';
  const duration = status?.duration ?? track?.duration ?? 0;
  const volume = status?.volume ?? activePlayer?.volume ?? 0;
  const muted = status?.muted ?? activePlayer?.muted ?? false;

  const telemetry = useMemo(() => {
    if (track?.telemetry) return track.telemetry;
    if (!track) {
      return buildAudioTelemetry({});
    }
    return buildAudioTelemetry({
      type: track.type,
      bitrate: track.bitrate,
      sampleRate: track.sampleRate,
      sampleSize: track.sampleSize,
      duration: track.duration,
      remote: track.remote,
    });
  }, [track]);

  if (!active) {
    return null;
  }

  const progressPct = computeSeekProgress(elapsedTime, duration);
  const isLiveStream = telemetry.isLiveStream || (Boolean(status?.isRemote) && duration <= 0);
  const elapsedLabel = formatDuration(elapsedTime);
  const remainingLabel = formatRemainingTime(elapsedTime, duration);
  const totalLabel = duration > 0 ? formatDuration(duration) : 'LIVE';

  const modeBadgeLabel =
    mode === 'play'
      ? 'TRANSMITTING'
      : mode === 'pause'
        ? 'PAUSED // HOLD'
        : 'STANDBY // IDLE';

  const artBadge = telemetry.isHiRes
    ? 'HI-RES'
    : isLiveStream
      ? 'LIVE'
      : telemetry.isLossless
        ? telemetry.codec
        : telemetry.codec !== '---'
          ? telemetry.codec
          : undefined;

  const trackTitle = track?.title || status?.currentTitle || 'NO ACTIVE AUDIO SIGNAL';
  const trackArtist =
    track?.artist || (track ? 'UNKNOWN ARTIST' : 'MU-TH-UR 6000 AUDIO SUBSYSTEM');
  const trackAlbumLine = track
    ? [track.album, track.year ? String(track.year) : null].filter(Boolean).join(' // ')
    : activePlayer
      ? `${activePlayer.name} (${activePlayer.modelName || activePlayer.model})`
      : 'AWAITING PLAYER TELEMETRY';

  const syncedMembers = activeGroup?.members ?? (activePlayer ? [activePlayer] : []);
  const isMultiRoomGroup = Boolean(activeGroup?.isGroup && syncedMembers.length > 1);
  const syncedMemberIdSet = new Set(syncedMembers.map((m) => m.id.toLowerCase()));
  const otherOnlinePlayers = players.filter(
    (p) => p.connected && !syncedMemberIdSet.has(p.id.toLowerCase()),
  );

  return (
    <section
      aria-label="MU-TH-UR 6000 Live Telemetry Display"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className={`fixed inset-0 z-[55] grid grid-rows-[auto_minmax(0,1fr)_auto] h-[100dvh] w-full overflow-hidden bg-crt-bg text-p39-primary select-none ${
        preferences.crtEffects ? 'muthur-crt-overlay-active' : ''
      }`.trim()}
    >
      {/* Optional CRT scanlines + vignette */}
      {preferences.crtEffects && (
        <>
          <div className="muthur-crt-scanlines" aria-hidden="true" />
          <div className="muthur-crt-vignette" aria-hidden="true" />
        </>
      )}

      {/* Top Telemetry Bar */}
      <header className="muthur-safe-top relative z-10 flex flex-wrap items-center justify-between gap-3 border-b border-p39-border bg-crt-panel/90 sm:px-8 sm:py-4">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
          <span
            aria-hidden="true"
            className={`inline-block w-2.5 h-2.5 rounded-full ${
              mode === 'play'
                ? 'bg-p39-primary shadow-[0_0_10px_var(--p39-primary)]'
                : mode === 'pause'
                  ? 'bg-[#FFB000] shadow-[0_0_8px_#FFB000]'
                  : 'bg-p39-muted'
            }`}
          />
          <span className="muthur-display text-sm sm:text-base text-p39-bright">
            MU-TH-UR 6000 // LIVE TELEMETRY
          </span>
          <span
            className={`muthur-badge ${
              mode === 'play' ? '' : mode === 'pause' ? 'muthur-badge-amber' : ''
            }`.trim()}
          >
            {modeBadgeLabel}
          </span>
          {isDemoMode && <span className="muthur-badge muthur-badge-amber">SIMULATION</span>}
          {sleepTickSec > 0 && (
            <span className="muthur-badge muthur-badge-amber muthur-tabular">
              SLEEP {formatSleepCountdown(sleepTickSec)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-4 sm:gap-5">
          <div className="text-right leading-tight">
            <div className="muthur-display muthur-tabular text-xl sm:text-2xl lg:text-3xl text-p39-bright leading-none">
              {formatClockTime(now)}
            </div>
            <div className="muthur-display muthur-tabular text-[0.7rem] text-p39-secondary mt-0.5">
              {formatClockDate(now)}
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDismiss({ immediate: true });
            }}
            className="muthur-btn muthur-btn-ghost text-xs border border-p39-border/80 hidden sm:inline-flex"
          >
            RETURN TO DECK
          </button>
        </div>
      </header>

      {/* Main Across-The-Room Hero Stage */}
      <div className="relative z-10 min-h-0 px-5 py-4 sm:px-8 sm:py-6 lg:px-12 lg:py-8 grid grid-cols-1 lg:grid-cols-[auto_minmax(0,1fr)] gap-6 lg:gap-10 items-center overflow-hidden">
        {/* Left Visual Column: Cover Art + Dual Data Reels */}
        <div className="flex flex-row lg:flex-col items-center justify-center gap-4 sm:gap-6">
          <PhosphorArtwork
            src={track?.artworkUrl}
            alt={
              track ? `${track.album || track.title} cover artwork` : 'MU-TH-UR audio vault emblem'
            }
            phosphorTint={preferences.phosphorArt}
            showBadge={artBadge}
            className="w-32 sm:w-48 lg:w-64 xl:w-72 shrink-0 shadow-[0_0_32px_var(--p39-tint)]"
          />

          <div className="hidden sm:flex flex-col items-center gap-1.5">
            <DataReelSpinner
              mode={mode}
              size="lg"
              crtEffectsEnabled={preferences.crtEffects}
              className="w-44 h-20 lg:w-64 lg:h-28"
            />
            <span className="muthur-label text-[0.68rem] tracking-[0.16em]">
              TAPE TRANSPORT // {mode === 'play' ? 'ACTIVE FEED' : 'STANDBY'}
            </span>
          </div>
        </div>

        {/* Right Telemetry Column: Oversized Metadata, Audio Matrix, Oscilloscope, Progress */}
        <div className="min-w-0 h-full max-h-[680px] flex flex-col justify-between gap-4 sm:gap-5">
          {/* Bold Track Identity */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs muthur-display text-p39-secondary">
              <span>ACTIVE CHANNEL</span>
              <span aria-hidden="true">//</span>
              <span className="text-p39-primary">
                {activePlayer?.name || status?.playerName || 'UNASSIGNED UNIT'}
              </span>
              {status && status.playlistTracks > 0 && (
                <>
                  <span aria-hidden="true">//</span>
                  <span className="muthur-tabular">
                    TRK {Math.max(1, status.playlistCurIndex + 1)} OF {status.playlistTracks}
                  </span>
                </>
              )}
            </div>

            <h1 className="muthur-display text-2xl sm:text-4xl lg:text-5xl xl:text-[3.35rem] leading-[1.08] text-p39-bright line-clamp-2 break-words">
              {trackTitle}
            </h1>

            <p className="text-base sm:text-xl lg:text-2xl font-medium text-p39-primary truncate">
              {trackArtist}
            </p>

            {trackAlbumLine && (
              <p className="text-xs sm:text-base text-p39-secondary truncate">{trackAlbumLine}</p>
            )}
          </div>

          {/* Crisp Audio Telemetry Readout Cells */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">CODEC</div>
              <div className="muthur-display text-sm sm:text-base text-p39-bright truncate mt-0.5">
                {telemetry.codec}
              </div>
            </div>
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">RESOLUTION</div>
              <div className="muthur-display muthur-tabular text-sm sm:text-base text-p39-primary truncate mt-0.5">
                {telemetry.bitDepthLabel !== '---' && telemetry.sampleRateLabel !== '---'
                  ? `${telemetry.bitDepthLabel} / ${telemetry.sampleRateLabel}`
                  : telemetry.sampleRateLabel !== '---'
                    ? telemetry.sampleRateLabel
                    : telemetry.bitDepthLabel}
              </div>
            </div>
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">BITRATE</div>
              <div className="muthur-display muthur-tabular text-sm sm:text-base text-p39-primary truncate mt-0.5">
                {telemetry.bitrateLabel}
              </div>
            </div>
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">OUTPUT GAIN</div>
              <div
                className={`muthur-display muthur-tabular text-sm sm:text-base truncate mt-0.5 ${
                  muted ? 'text-[#FFB000]' : 'text-p39-bright'
                }`}
              >
                {muted ? `MUTED (${Math.round(volume)}%)` : `${Math.round(volume)}%`}
              </div>
            </div>
          </div>

          {/* Oversized Live Phosphor Oscilloscope */}
          <OscilloscopeCanvas
            mode={mode}
            duration={duration}
            volume={volume}
            muted={muted}
            trackId={track?.id}
            sampleRate={track?.sampleRate}
            bitrate={track?.bitrate}
            codec={telemetry.codec !== '---' ? telemetry.codec : track?.type}
            crtEffectsEnabled={preferences.crtEffects}
            phosphorProfile={preferences.phosphorProfile}
            variant="screensaver"
            className="flex-1 min-h-[130px] sm:min-h-[180px] lg:min-h-[220px]"
          />

          {/* Clean Read-Only Progress Telemetry Bar */}
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-4 muthur-display muthur-tabular">
              <span className="text-lg sm:text-2xl text-p39-bright">{elapsedLabel}</span>
              <span className="text-xs sm:text-sm text-p39-secondary tracking-[0.12em]">
                {isLiveStream ? 'CONTINUOUS STREAM' : `${Math.round(progressPct)}% COMPLETE`}
              </span>
              <span className="text-lg sm:text-2xl text-p39-secondary">
                {isLiveStream ? 'LIVE' : `${remainingLabel} / ${totalLabel}`}
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Track playback progress"
              aria-valuemin={0}
              aria-valuemax={duration > 0 ? Math.round(duration) : 100}
              aria-valuenow={duration > 0 ? Math.round(elapsedTime) : 0}
              aria-valuetext={
                isLiveStream
                  ? `Live stream, elapsed ${elapsedLabel}`
                  : `${elapsedLabel} of ${totalLabel}`
              }
              className="w-full h-3 bg-crt-panel-elev border border-p39-border rounded-[2px] overflow-hidden p-[2px]"
            >
              <div
                className="h-full rounded-[1px] bg-p39-primary shadow-[0_0_12px_var(--p39-glow-strong)] transition-[width] duration-200 ease-linear"
                style={{ width: isLiveStream ? '100%' : `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Synced Multi-Room Status Strip */}
      <footer className="muthur-safe-bottom relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-p39-border bg-crt-panel/92 sm:px-8 sm:py-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`muthur-badge ${isMultiRoomGroup ? 'muthur-badge-cyan' : ''}`.trim()}
          >
            {isMultiRoomGroup ? `SYNC MATRIX // ${syncedMembers.length} ROOMS` : 'SINGLE ROOM'}
          </span>

          {syncedMembers.map((member) => {
            const isLeader =
              activeGroup && activeGroup.leader.id.toLowerCase() === member.id.toLowerCase();
            return (
              <span
                key={member.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-xs muthur-display muthur-tabular ${
                  isLeader
                    ? 'border-p39-primary bg-crt-panel-elev text-p39-bright'
                    : 'border-p39-border bg-crt-void text-p39-secondary'
                }`}
              >
                {isMultiRoomGroup && isLeader && (
                  <span className="text-[#FFB000]" title="Sync Group Leader">
                    LDR
                  </span>
                )}
                <span>{member.name}</span>
                <span className={member.muted ? 'text-[#FFB000]' : 'text-p39-primary'}>
                  {member.muted ? 'MUTE' : `${Math.round(member.volume)}%`}
                </span>
              </span>
            );
          })}

          {otherOnlinePlayers.length > 0 && (
            <span className="text-xs muthur-display text-p39-muted ml-1">
              +{otherOnlinePlayers.length} STANDBY{' '}
              {otherOnlinePlayers.length === 1 ? 'UNIT' : 'UNITS'}
            </span>
          )}
        </div>

        <div className="muthur-display text-[0.72rem] text-p39-muted tracking-[0.12em]">
          MOVE POINTER, SCROLL, TAP, OR PRESS ANY KEY TO RESUME COMMAND DECK
        </div>
      </footer>
    </section>
  );
};
