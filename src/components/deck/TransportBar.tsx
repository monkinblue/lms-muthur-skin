import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DataReelSpinner, PhosphorArtwork } from '@/components/crt';
import {
  computeSeekProgress,
  formatDuration,
  formatRemainingTime,
} from '@/lms/seekInterpolation';
import { useLms } from '@/state';
import type { DeckTabId } from './TopTelemetryBar';

export interface TransportBarProps {
  onNavigateTab: (tab: DeckTabId) => void;
}

const VOLUME_THROTTLE_MS = 85;

export const TransportBar: React.FC<TransportBarProps> = ({ onNavigateTab }) => {
  const {
    activePlayer,
    activeGroup,
    status,
    elapsedTime,
    preferences,
    playbackControl,
    seek,
    setVolume,
    setMute,
    setGroupMasterVolume,
    setGroupMute,
    cycleShuffle,
    cycleRepeat,
  } = useLms();

  const currentTrack = status?.currentTrack ?? null;
  const mode = status?.mode ?? 'stop';
  const duration = status?.duration ?? currentTrack?.duration ?? 0;
  const isLiveStream = Boolean(currentTrack?.telemetry.isLiveStream) || (Boolean(status?.isRemote) && duration <= 0);
  const canSeek = Boolean(activePlayer) && duration > 0 && !isLiveStream;

  // --- Smooth Seek Scrubbing State ---
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const isPointerSeekingRef = useRef<boolean>(false);
  const scrubValueRef = useRef<number | null>(null);
  const keyboardSeekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Reset local scrub when track or player switches
    setScrubValue(null);
    scrubValueRef.current = null;
    isPointerSeekingRef.current = false;
  }, [currentTrack?.id, activePlayer?.id]);

  useEffect(() => {
    return () => {
      if (keyboardSeekTimerRef.current) {
        clearTimeout(keyboardSeekTimerRef.current);
      }
    };
  }, []);

  const displayedElapsed = scrubValue !== null ? scrubValue : elapsedTime;
  const seekPct = canSeek ? computeSeekProgress(displayedElapsed, duration) : 0;

  const commitSeek = useCallback(
    (seconds: number) => {
      const clamped = Math.max(0, Math.min(duration, Math.round(seconds)));
      setScrubValue(null);
      scrubValueRef.current = null;
      isPointerSeekingRef.current = false;
      void seek(clamped);
    },
    [duration, seek],
  );

  const handleSeekPointerDown = () => {
    if (!canSeek) return;
    isPointerSeekingRef.current = true;
    setScrubValue(elapsedTime);
    scrubValueRef.current = elapsedTime;
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canSeek) return;
    const next = Number(e.target.value);
    setScrubValue(next);
    scrubValueRef.current = next;

    // For keyboard adjustments (ArrowLeft/ArrowRight/Home/End) where pointer isn't held
    if (!isPointerSeekingRef.current) {
      if (keyboardSeekTimerRef.current) {
        clearTimeout(keyboardSeekTimerRef.current);
      }
      keyboardSeekTimerRef.current = setTimeout(() => {
        keyboardSeekTimerRef.current = null;
        if (scrubValueRef.current !== null && !isPointerSeekingRef.current) {
          commitSeek(scrubValueRef.current);
        }
      }, 220);
    }
  };

  const handleSeekCommitPointer = () => {
    if (!isPointerSeekingRef.current) return;
    const target = scrubValueRef.current;
    if (target !== null) {
      commitSeek(target);
    } else {
      isPointerSeekingRef.current = false;
      setScrubValue(null);
    }
  };

  // --- Master Gain (Group Proportional vs Solo Room) ---
  const isSyncedGroup = Boolean(
    activeGroup && activeGroup.isGroup && activeGroup.members.length > 1,
  );
  const groupMemberIds = useMemo(
    () => (activeGroup ? activeGroup.members.map((m) => m.id) : []),
    [activeGroup],
  );
  const liveVolume = isSyncedGroup
    ? (activeGroup?.averageVolume ?? 0)
    : (activePlayer?.volume ?? status?.volume ?? 0);
  const isMuted = isSyncedGroup
    ? Boolean(activeGroup?.allMuted)
    : Boolean(activePlayer?.muted ?? status?.muted);

  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const baseVolumesSnapshotRef = useRef<Record<string, number> | null>(null);
  const volumeThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingVolumeValRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (volumeThrottleRef.current) {
        clearTimeout(volumeThrottleRef.current);
      }
    };
  }, []);

  const snapshotBaseVolumes = useCallback(() => {
    if (!isSyncedGroup || !activeGroup) {
      baseVolumesSnapshotRef.current = null;
      return;
    }
    const snap: Record<string, number> = {};
    for (const member of activeGroup.members) {
      snap[member.id] = member.volume;
    }
    baseVolumesSnapshotRef.current = snap;
  }, [activeGroup, isSyncedGroup]);

  const dispatchVolumeUpdate = useCallback(
    (targetVol: number) => {
      if (isSyncedGroup) {
        const snap =
          baseVolumesSnapshotRef.current ??
          Object.fromEntries((activeGroup?.members ?? []).map((m) => [m.id, m.volume]));
        void setGroupMasterVolume(snap, targetVol);
      } else {
        void setVolume(targetVol);
      }
    },
    [activeGroup, isSyncedGroup, setGroupMasterVolume, setVolume],
  );

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Math.min(100, Math.max(0, Number(e.target.value)));
    if (isSyncedGroup && !baseVolumesSnapshotRef.current) {
      snapshotBaseVolumes();
    }
    setDragVolume(next);
    pendingVolumeValRef.current = next;

    if (!volumeThrottleRef.current) {
      volumeThrottleRef.current = setTimeout(() => {
        volumeThrottleRef.current = null;
        if (pendingVolumeValRef.current !== null) {
          dispatchVolumeUpdate(pendingVolumeValRef.current);
        }
      }, VOLUME_THROTTLE_MS);
    }
  };

  const handleVolumeCommit = () => {
    if (volumeThrottleRef.current) {
      clearTimeout(volumeThrottleRef.current);
      volumeThrottleRef.current = null;
    }
    if (pendingVolumeValRef.current !== null) {
      dispatchVolumeUpdate(pendingVolumeValRef.current);
      pendingVolumeValRef.current = null;
    }
    setDragVolume(null);
    baseVolumesSnapshotRef.current = null;
  };

  const handleMuteToggle = () => {
    if (!activePlayer) return;
    if (isSyncedGroup && groupMemberIds.length > 0) {
      void setGroupMute(groupMemberIds, !isMuted);
    } else {
      void setMute('toggle');
    }
  };

  const displayedVolume = dragVolume !== null ? dragVolume : liveVolume;
  const effectiveSliderVolume = isMuted && dragVolume === null ? 0 : displayedVolume;

  const shuffle = status?.shuffle ?? 0;
  const repeat = status?.repeat ?? 0;

  const shuffleLabel = shuffle === 2 ? 'ALB' : shuffle === 1 ? 'TRK' : 'OFF';
  const repeatLabel = repeat === 2 ? 'ALL' : repeat === 1 ? 'ONE' : 'OFF';

  const seekAriaText = isLiveStream
    ? 'Live stream'
    : duration > 0
      ? `${formatDuration(displayedElapsed)} of ${formatDuration(duration)}`
      : 'No active track';

  const volumeAriaText = isMuted
    ? `${displayedVolume}% (Muted)`
    : `${displayedVolume}%`;

  const hasPlayer = Boolean(activePlayer);

  return (
    <footer className="sticky bottom-0 z-20 shrink-0 border-t border-[#1C5C31] bg-[#050D08] px-2.5 py-1.5 sm:px-4 sm:py-2">
      <div className="grid grid-cols-1 items-center gap-1.5 sm:gap-2 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.7fr)_minmax(14rem,0.95fr)] lg:gap-4">
        {/* Track Identity & Telemetry */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => onNavigateTab('command')}
            className="h-9 w-9 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#33FF66] sm:h-13 sm:w-13"
            aria-label="Open Now Playing Command Deck"
          >
            <PhosphorArtwork
              src={currentTrack?.artworkUrl}
              alt={currentTrack ? `${currentTrack.album || currentTrack.title} cover art` : 'Standby'}
              phosphorTint={preferences.phosphorArt}
              className="h-full w-full"
            />
          </button>

          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-xs font-bold tracking-wide text-[#9EF7B8] sm:text-sm">
              {currentTrack?.title || (hasPlayer ? 'DECK STANDBY — NO TRACK LOADED' : 'NO ACTIVE PLAYER')}
            </div>
            <div className="truncate text-[11px] text-[#52B872] sm:text-xs">
              {currentTrack
                ? [currentTrack.artist, currentTrack.album].filter(Boolean).join(' // ')
                : activePlayer?.name || 'SELECT OR CONNECT AN LMS PLAYER'}
            </div>
            <div className="mt-0.5 hidden items-center gap-2 text-[10px] tracking-wider tabular-nums uppercase sm:flex">
              <span
                className={`truncate font-semibold ${
                  currentTrack?.telemetry.isHiRes
                    ? 'text-[#FFB000]'
                    : currentTrack?.telemetry.isLiveStream
                      ? 'text-[#4CEEFF]'
                      : 'text-[#33FF66]'
                }`}
              >
                {currentTrack ? currentTrack.telemetry.summary : 'CARRIER IDLE'}
              </span>
            </div>
          </div>

          <div className="hidden shrink-0 xl:block">
            <DataReelSpinner
              mode={mode}
              isSeeking={scrubValue !== null}
              size="sm"
              crtEffectsEnabled={preferences.crtEffects}
            />
          </div>
        </div>

        {/* Transport Buttons + Smooth Native Seek Bar */}
        <div className="flex min-w-0 flex-col gap-0.5 sm:gap-1">
          <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5">
            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => void cycleShuffle()}
              aria-label={`Shuffle mode: ${shuffleLabel}. Click to cycle.`}
              aria-pressed={shuffle > 0}
              className={`muthur-btn inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold tracking-wider uppercase ${
                shuffle > 0 ? 'muthur-btn-amber' : 'muthur-btn-ghost'
              }`}
              title={`Shuffle: ${shuffleLabel}`}
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden={true} />
              <span className="hidden sm:inline">{shuffleLabel}</span>
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => void playbackControl('prev')}
              aria-label="Previous track"
              className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
              title="Previous Track"
            >
              <SkipBack className="h-4 w-4" aria-hidden={true} />
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => void playbackControl('toggle')}
              aria-label={mode === 'play' ? 'Pause playback' : 'Play'}
              className="muthur-btn muthur-btn-primary flex h-9 w-11 items-center justify-center p-0"
              title="Play / Pause (Space)"
            >
              {mode === 'play' ? (
                <Pause className="h-4 w-4" aria-hidden={true} />
              ) : (
                <Play className="h-4 w-4" aria-hidden={true} />
              )}
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => void playbackControl('stop')}
              aria-label="Stop playback"
              className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
              title="Stop"
            >
              <Square className="h-3.5 w-3.5" aria-hidden={true} />
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => void playbackControl('next')}
              aria-label="Next track"
              className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
              title="Next Track"
            >
              <SkipForward className="h-4 w-4" aria-hidden={true} />
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => void cycleRepeat()}
              aria-label={`Repeat mode: ${repeatLabel}. Click to cycle.`}
              aria-pressed={repeat > 0}
              className={`muthur-btn inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold tracking-wider uppercase ${
                repeat > 0 ? 'muthur-btn-amber' : 'muthur-btn-ghost'
              }`}
              title={`Repeat: ${repeatLabel}`}
            >
              {repeat === 1 ? (
                <Repeat1 className="h-3.5 w-3.5" aria-hidden={true} />
              ) : (
                <Repeat className="h-3.5 w-3.5" aria-hidden={true} />
              )}
              <span className="hidden sm:inline">{repeatLabel}</span>
            </button>
          </div>

          {/* Native Seek Slider */}
          <div className="flex items-center gap-2 text-[11px] tabular-nums text-[#52B872]">
            <span className="w-11 shrink-0 text-right font-semibold text-[#9EF7B8]">
              {formatDuration(displayedElapsed)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(1, Math.round(duration))}
              step={1}
              value={canSeek ? Math.min(Math.round(duration), Math.round(displayedElapsed)) : 0}
              disabled={!canSeek}
              aria-label="Seek playback position"
              aria-valuetext={seekAriaText}
              onPointerDown={handleSeekPointerDown}
              onPointerUp={handleSeekCommitPointer}
              onPointerCancel={handleSeekCommitPointer}
              onBlur={handleSeekCommitPointer}
              onChange={handleSeekChange}
              style={{ '--slider-progress': `${seekPct.toFixed(2)}%` } as React.CSSProperties}
              className="muthur-range min-w-0 flex-1"
            />
            <span className="w-12 shrink-0 text-left">
              {isLiveStream
                ? 'LIVE'
                : duration > 0
                  ? formatRemainingTime(displayedElapsed, duration)
                  : '00:00'}
            </span>
          </div>
        </div>

        {/* Master Gain (Group Proportional or Solo Room) + Mute */}
        <div className="flex min-w-0 items-center gap-2 border-t border-[#1C5C31]/50 pt-1 sm:pt-2 lg:border-t-0 lg:pt-0">
          <button
            type="button"
            disabled={!hasPlayer}
            onClick={handleMuteToggle}
            aria-label={
              isSyncedGroup
                ? isMuted
                  ? 'Unmute synced room group'
                  : 'Mute synced room group'
                : isMuted
                  ? 'Unmute active player'
                  : 'Mute active player'
            }
            aria-pressed={isMuted}
            className={`muthur-btn flex h-8 w-8 shrink-0 items-center justify-center p-0 ${
              isMuted ? 'muthur-btn-danger' : 'muthur-btn-ghost'
            }`}
            title="Toggle Mute (M)"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4" aria-hidden={true} />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden={true} />
            )}
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-col sm:items-stretch sm:gap-0">
            <div className="flex shrink-0 items-center justify-between gap-1.5 text-[10px] font-semibold tracking-wider uppercase sm:w-full">
              <span className={isSyncedGroup ? 'text-[#4CEEFF]' : 'text-[#52B872]'}>
                {isSyncedGroup ? (
                  <>
                    <span className="hidden sm:inline">
                      GRP GAIN ({activeGroup?.members.length ?? 0})
                    </span>
                    <span className="sm:hidden">GRP ({activeGroup?.members.length ?? 0})</span>
                  </>
                ) : (
                  <>
                    <span className="hidden sm:inline">ROOM GAIN</span>
                    <span className="sm:hidden">GAIN</span>
                  </>
                )}
              </span>
              <span
                className={`hidden tabular-nums sm:inline ${
                  isMuted ? 'text-[#FF6247]' : 'text-[#9EF7B8]'
                }`}
              >
                {isMuted ? 'MUTE' : `${Math.round(displayedVolume)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(effectiveSliderVolume)}
              disabled={!hasPlayer}
              aria-label={
                isSyncedGroup
                  ? `Synced group master volume (${activeGroup?.members.length ?? 0} rooms)`
                  : 'Active player volume'
              }
              aria-valuetext={volumeAriaText}
              onPointerDown={snapshotBaseVolumes}
              onFocus={snapshotBaseVolumes}
              onPointerUp={handleVolumeCommit}
              onPointerCancel={handleVolumeCommit}
              onKeyUp={handleVolumeCommit}
              onBlur={handleVolumeCommit}
              onChange={handleVolumeChange}
              style={
                {
                  '--slider-progress': `${Math.round(effectiveSliderVolume)}%`,
                } as React.CSSProperties
              }
              className={`muthur-range min-w-0 flex-1 sm:w-full ${isSyncedGroup ? 'muthur-range-amber' : ''}`}
            />
            <span
              className={`w-9 shrink-0 text-right text-[10px] font-semibold tabular-nums sm:hidden ${
                isMuted ? 'text-[#FF6247]' : 'text-[#9EF7B8]'
              }`}
            >
              {isMuted ? 'MUTE' : `${Math.round(displayedVolume)}%`}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
};
