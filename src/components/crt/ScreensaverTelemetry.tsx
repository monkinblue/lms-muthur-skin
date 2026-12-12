import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildAudioTelemetry,
  computeSeekProgress,
  formatDuration,
  formatRemainingTime,
  formatSleepCountdown,
} from '@/lms/seekInterpolation';
import { useLms } from '@/state';
import { DataReelSpinner } from './DataReelSpinner';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';
import { PhosphorArtwork } from './PhosphorArtwork';

export interface ScreensaverTelemetryProps {
  active: boolean;
  onDismiss: () => void;
}

const POINTER_MOVE_GRACE_MS = 450;
const POINTER_MOVE_THRESHOLD_PX = 12;
const CLICK_GRACE_MS = 350;
const KEY_GRACE_MS = 250;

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
 * Full-viewport read-only Ambient Live Display / Screensaver Mode.
 * Designed for across-the-room legibility on desktop monitors, tablets, and TVs:
 * oversized P39 phosphor oscilloscope, bold Now Playing typography, large cover art,
 * spinning mainframe tape reels, audio telemetry matrix, progress bar, live clock,
 * and multi-room sync matrix strip.
 *
 * Dismisses cleanly on pointer movement (>12px after a 450ms mount grace window),
 * click/tap, or keypress.
 */
export const ScreensaverTelemetry: React.FC<ScreensaverTelemetryProps> = ({
  active,
  onDismiss,
}) => {
  const {
    status,
    elapsedTime,
    activePlayer,
    activeGroup,
    players,
    preferences,
    isDemoMode,
  } = useLms();

  const [now, setNow] = useState<Date>(() => new Date());
  const mountedAtRef = useRef<number>(0);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const onDismissRef = useRef<() => void>(onDismiss);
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

  // Dismissal listeners with 450ms pointer-move grace window & >12px threshold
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

    const handlePointerDown = () => {
      if (Date.now() - mountedAtRef.current < CLICK_GRACE_MS) {
        return;
      }
      onDismissRef.current();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (
        event.key !== 'Escape' &&
        Date.now() - mountedAtRef.current < KEY_GRACE_MS
      ) {
        return;
      }
      if (
        event.key === 'Escape' ||
        event.key === ' ' ||
        event.key === 'Enter'
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
      onDismissRef.current();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown, { capture: true });

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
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

  const trackTitle =
    track?.title || status?.currentTitle || 'NO ACTIVE AUDIO SIGNAL';
  const trackArtist =
    track?.artist || (track ? 'UNKNOWN ARTIST' : 'MU-TH-UR 6000 AUDIO SUBSYSTEM');
  const trackAlbumLine = track
    ? [track.album, track.year ? String(track.year) : null]
        .filter(Boolean)
        .join(' // ')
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
      className={`fixed inset-0 z-[55] grid grid-rows-[auto_minmax(0,1fr)_auto] h-[100dvh] w-full overflow-hidden bg-[#030805] text-[#33FF66] select-none ${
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
      <header className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8 sm:py-4 border-b border-[#1C5C31] bg-[#050D08]/90">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 min-w-0">
          <span
            aria-hidden="true"
            className={`inline-block w-2.5 h-2.5 rounded-full ${
              mode === 'play'
                ? 'bg-[#33FF66] shadow-[0_0_10px_#33FF66]'
                : mode === 'pause'
                  ? 'bg-[#FFB000] shadow-[0_0_8px_#FFB000]'
                  : 'bg-[#4E8A62]'
            }`}
          />
          <span className="muthur-display text-sm sm:text-base text-[#9EF7B8]">
            MU-TH-UR 6000 // LIVE TELEMETRY
          </span>
          <span
            className={`muthur-badge ${
              mode === 'play'
                ? ''
                : mode === 'pause'
                  ? 'muthur-badge-amber'
                  : ''
            }`.trim()}
          >
            {modeBadgeLabel}
          </span>
          {isDemoMode && (
            <span className="muthur-badge muthur-badge-amber">SIMULATION</span>
          )}
          {status && status.sleepRemainingSec > 0 && (
            <span className="muthur-badge muthur-badge-amber muthur-tabular">
              SLEEP {formatSleepCountdown(status.sleepRemainingSec)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-4 sm:gap-5">
          <div className="text-right leading-tight">
            <div className="muthur-display muthur-tabular text-xl sm:text-2xl lg:text-3xl text-[#9EF7B8] leading-none">
              {formatClockTime(now)}
            </div>
            <div className="muthur-display muthur-tabular text-[0.7rem] text-[#52B872] mt-0.5">
              {formatClockDate(now)}
            </div>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
            className="muthur-btn muthur-btn-ghost text-xs border border-[#1C5C31]/80 hidden sm:inline-flex"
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
            alt={track ? `${track.album || track.title} cover artwork` : 'MU-TH-UR audio vault emblem'}
            phosphorTint={preferences.phosphorArt}
            showBadge={artBadge}
            className="w-32 sm:w-48 lg:w-64 xl:w-72 shrink-0 shadow-[0_0_32px_rgba(51,255,102,0.12)]"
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
            <div className="flex flex-wrap items-center gap-2 text-xs muthur-display text-[#52B872]">
              <span>ACTIVE CHANNEL</span>
              <span aria-hidden="true">//</span>
              <span className="text-[#33FF66]">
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

            <h1 className="muthur-display text-2xl sm:text-4xl lg:text-5xl xl:text-[3.35rem] leading-[1.08] text-[#9EF7B8] line-clamp-2 break-words">
              {trackTitle}
            </h1>

            <p className="text-base sm:text-xl lg:text-2xl font-medium text-[#33FF66] truncate">
              {trackArtist}
            </p>

            {trackAlbumLine && (
              <p className="text-xs sm:text-base text-[#52B872] truncate">
                {trackAlbumLine}
              </p>
            )}
          </div>

          {/* Crisp Audio Telemetry Readout Cells */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">CODEC</div>
              <div className="muthur-display text-sm sm:text-base text-[#9EF7B8] truncate mt-0.5">
                {telemetry.codec}
              </div>
            </div>
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">RESOLUTION</div>
              <div className="muthur-display muthur-tabular text-sm sm:text-base text-[#33FF66] truncate mt-0.5">
                {telemetry.bitDepthLabel !== '---' && telemetry.sampleRateLabel !== '---'
                  ? `${telemetry.bitDepthLabel} / ${telemetry.sampleRateLabel}`
                  : telemetry.sampleRateLabel !== '---'
                    ? telemetry.sampleRateLabel
                    : telemetry.bitDepthLabel}
              </div>
            </div>
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">BITRATE</div>
              <div className="muthur-display muthur-tabular text-sm sm:text-base text-[#33FF66] truncate mt-0.5">
                {telemetry.bitrateLabel}
              </div>
            </div>
            <div className="muthur-panel px-3 py-2">
              <div className="muthur-label">OUTPUT GAIN</div>
              <div
                className={`muthur-display muthur-tabular text-sm sm:text-base truncate mt-0.5 ${
                  muted ? 'text-[#FFB000]' : 'text-[#9EF7B8]'
                }`}
              >
                {muted ? `MUTED (${Math.round(volume)}%)` : `${Math.round(volume)}%`}
              </div>
            </div>
          </div>

          {/* Oversized Live P39 Phosphor Oscilloscope */}
          <OscilloscopeCanvas
            mode={mode}
            elapsedTime={elapsedTime}
            duration={duration}
            volume={volume}
            muted={muted}
            trackId={track?.id}
            sampleRate={track?.sampleRate}
            bitrate={track?.bitrate}
            codec={telemetry.codec !== '---' ? telemetry.codec : track?.type}
            crtEffectsEnabled={preferences.crtEffects}
            variant="screensaver"
            className="flex-1 min-h-[130px] sm:min-h-[180px] lg:min-h-[220px]"
          />

          {/* Clean Read-Only Progress Telemetry Bar */}
          <div className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-4 muthur-display muthur-tabular">
              <span className="text-lg sm:text-2xl text-[#9EF7B8]">
                {elapsedLabel}
              </span>
              <span className="text-xs sm:text-sm text-[#52B872] tracking-[0.12em]">
                {isLiveStream ? 'CONTINUOUS STREAM' : `${Math.round(progressPct)}% COMPLETE`}
              </span>
              <span className="text-lg sm:text-2xl text-[#52B872]">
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
              className="w-full h-3 bg-[#07160D] border border-[#2E8B4D] rounded-[2px] overflow-hidden p-[2px]"
            >
              <div
                className="h-full rounded-[1px] bg-[#33FF66] shadow-[0_0_12px_rgba(51,255,102,0.55)] transition-[width] duration-200 ease-linear"
                style={{ width: isLiveStream ? '100%' : `${progressPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Synced Multi-Room Status Strip */}
      <footer className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-8 border-t border-[#1C5C31] bg-[#050D08]/92">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span
            className={`muthur-badge ${
              isMultiRoomGroup ? 'muthur-badge-cyan' : ''
            }`.trim()}
          >
            {isMultiRoomGroup
              ? `SYNC MATRIX // ${syncedMembers.length} ROOMS`
              : 'SINGLE ROOM'}
          </span>

          {syncedMembers.map((member) => {
            const isLeader =
              activeGroup &&
              activeGroup.leader.id.toLowerCase() === member.id.toLowerCase();
            return (
              <span
                key={member.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] border text-xs muthur-display muthur-tabular ${
                  isLeader
                    ? 'border-[#33FF66] bg-[#071D10] text-[#9EF7B8]'
                    : 'border-[#1C5C31] bg-[#040E08] text-[#52B872]'
                }`}
              >
                {isMultiRoomGroup && isLeader && (
                  <span className="text-[#FFB000]" title="Sync Group Leader">
                    LDR
                  </span>
                )}
                <span>{member.name}</span>
                <span className={member.muted ? 'text-[#FFB000]' : 'text-[#33FF66]'}>
                  {member.muted ? 'MUTE' : `${Math.round(member.volume)}%`}
                </span>
              </span>
            );
          })}

          {otherOnlinePlayers.length > 0 && (
            <span className="text-xs muthur-display text-[#4E8A62] ml-1">
              +{otherOnlinePlayers.length} STANDBY{' '}
              {otherOnlinePlayers.length === 1 ? 'UNIT' : 'UNITS'}
            </span>
          )}
        </div>

        <div className="muthur-display text-[0.72rem] text-[#4E8A62] tracking-[0.12em]">
          MOVE POINTER, TAP, OR PRESS ANY KEY TO RESUME COMMAND DECK
        </div>
      </footer>
    </section>
  );
};
