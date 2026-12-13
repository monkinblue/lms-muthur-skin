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
import { useLms, usePlaybackClock } from '@/state';
import type { DeckTabId } from './TopTelemetryBar';

export interface TransportBarProps {
  onNavigateTab: (tab: DeckTabId) => void;
  onScrubbingChange?: (scrubbing: boolean) => void;
}

const VOLUME_THROTTLE_MS = 85;

export const TransportBar: React.FC<TransportBarProps> = ({
  onNavigateTab,
  onScrubbingChange,
}) => {
  const {
    activePlayer,
    activeGroup,
    status,
    preferences,
    playbackControl,
    seek,
    setVolume,
    setMute,
    setGroupMasterVolume,
    setGroupMute,
    cycleShuffle,
    cycleRepeat,
    triggerFoley,
  } = useLms();
  const { elapsedTime } = usePlaybackClock();

  const currentTrack = status?.currentTrack ?? null;
  const mode = status?.mode ?? 'stop';
  const duration = status?.duration ?? currentTrack?.duration ?? 0;
  const isLiveStream =
    Boolean(currentTrack?.telemetry.isLiveStream) ||
    (Boolean(status?.isRemote) && duration <= 0);
  const canSeek = Boolean(activePlayer) && duration > 0 && !isLiveStream;

  // --- Smooth Seek Scrubbing State (zero press-and-release rewind, global pointerup) ---
  const [scrubValue, setScrubValue] = useState<number | null>(null);
  const isPointerSeekingRef = useRef<boolean>(false);
  const seekChangedRef = useRef<boolean>(false);
  const scrubValueRef = useRef<number | null>(null);
  const keyboardSeekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seekGlobalCleanupRef = useRef<(() => void) | null>(null);

  const isScrubbing = scrubValue !== null;
  useEffect(() => {
    onScrubbingChange?.(isScrubbing);
  }, [isScrubbing, onScrubbingChange]);

  useEffect(() => {
    return () => {
      onScrubbingChange?.(false);
    };
  }, [onScrubbingChange]);

  const detachSeekGlobalListeners = useCallback(() => {
    seekGlobalCleanupRef.current?.();
    seekGlobalCleanupRef.current = null;
  }, []);

  useEffect(() => {
    detachSeekGlobalListeners();
    setScrubValue(null);
    scrubValueRef.current = null;
    isPointerSeekingRef.current = false;
    seekChangedRef.current = false;
  }, [currentTrack?.id, activePlayer?.id, detachSeekGlobalListeners]);

  useEffect(() => {
    return () => {
      detachSeekGlobalListeners();
      if (keyboardSeekTimerRef.current) {
        clearTimeout(keyboardSeekTimerRef.current);
      }
    };
  }, [detachSeekGlobalListeners]);

  const displayedElapsed = scrubValue !== null ? scrubValue : elapsedTime;
  const seekPct = canSeek ? computeSeekProgress(displayedElapsed, duration) : 0;

  const commitSeek = useCallback(
    (seconds: number) => {
      const clamped = Math.max(0, Math.min(duration, Math.round(seconds)));
      detachSeekGlobalListeners();
      setScrubValue(null);
      scrubValueRef.current = null;
      isPointerSeekingRef.current = false;
      seekChangedRef.current = false;
      void seek(clamped);
    },
    [detachSeekGlobalListeners, duration, seek],
  );

  const handleSeekCommitPointer = useCallback(() => {
    detachSeekGlobalListeners();
    if (!isPointerSeekingRef.current) return;
    const didChange = seekChangedRef.current;
    const target = scrubValueRef.current;
    isPointerSeekingRef.current = false;
    seekChangedRef.current = false;

    // Only commit seek if user actually changed position (fixes press-and-release rewind)
    if (didChange && target !== null) {
      commitSeek(target);
    } else {
      setScrubValue(null);
      scrubValueRef.current = null;
    }
  }, [commitSeek, detachSeekGlobalListeners]);

  const handleSeekPointerDown = () => {
    if (!canSeek) return;
    isPointerSeekingRef.current = true;
    seekChangedRef.current = false;
    setScrubValue(elapsedTime);
    scrubValueRef.current = elapsedTime;

    detachSeekGlobalListeners();
    if (typeof window !== 'undefined') {
      const onGlobalEnd = () => {
        handleSeekCommitPointer();
      };
      window.addEventListener('pointerup', onGlobalEnd, { once: true });
      window.addEventListener('pointercancel', onGlobalEnd, { once: true });
      seekGlobalCleanupRef.current = () => {
        window.removeEventListener('pointerup', onGlobalEnd);
        window.removeEventListener('pointercancel', onGlobalEnd);
      };
    }
  };

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canSeek) return;
    const next = Number(e.target.value);
    seekChangedRef.current = true;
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
  const lastDispatchedVolRef = useRef<number | null>(null);
  const volGlobalCleanupRef = useRef<(() => void) | null>(null);

  const detachVolGlobalListeners = useCallback(() => {
    volGlobalCleanupRef.current?.();
    volGlobalCleanupRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      detachVolGlobalListeners();
      if (volumeThrottleRef.current) {
        clearTimeout(volumeThrottleRef.current);
      }
    };
  }, [detachVolGlobalListeners]);

  const snapshotBaseVolumes = useCallback(() => {
    if (!isSyncedGroup || !activeGroup) {
      baseVolumesSnapshotRef.current = null;
      return;
    }
    // Exclude muted members from proportional scaling baseline
    const snap: Record<string, number> = {};
    for (const member of activeGroup.members) {
      if (!member.muted) {
        snap[member.id] = member.volume;
      }
    }
    baseVolumesSnapshotRef.current = snap;
  }, [activeGroup, isSyncedGroup]);

  const dispatchVolumeUpdate = useCallback(
    (targetVol: number) => {
      lastDispatchedVolRef.current = targetVol;
      if (isSyncedGroup) {
        const snap =
          baseVolumesSnapshotRef.current ??
          Object.fromEntries(
            (activeGroup?.members ?? []).filter((m) => !m.muted).map((m) => [m.id, m.volume]),
          );
        void setGroupMasterVolume(snap, targetVol);
      } else {
        void setVolume(targetVol);
      }
    },
    [activeGroup, isSyncedGroup, setGroupMasterVolume, setVolume],
  );

  const handleVolumeCommit = useCallback(() => {
    detachVolGlobalListeners();
    if (volumeThrottleRef.current) {
      clearTimeout(volumeThrottleRef.current);
      volumeThrottleRef.current = null;
    }
    // Eliminate duplicate trailing volume commit when throttled flush already sent this value
    if (
      pendingVolumeValRef.current !== null &&
      pendingVolumeValRef.current !== lastDispatchedVolRef.current
    ) {
      dispatchVolumeUpdate(pendingVolumeValRef.current);
    }
    pendingVolumeValRef.current = null;
    lastDispatchedVolRef.current = null;
    setDragVolume(null);
    baseVolumesSnapshotRef.current = null;
  }, [detachVolGlobalListeners, dispatchVolumeUpdate]);

  const handleVolumePointerDown = () => {
    snapshotBaseVolumes();
    lastDispatchedVolRef.current = null;
    detachVolGlobalListeners();
    if (typeof window !== 'undefined') {
      const onGlobalEnd = () => {
        handleVolumeCommit();
      };
      window.addEventListener('pointerup', onGlobalEnd, { once: true });
      window.addEventListener('pointercancel', onGlobalEnd, { once: true });
      volGlobalCleanupRef.current = () => {
        window.removeEventListener('pointerup', onGlobalEnd);
        window.removeEventListener('pointercancel', onGlobalEnd);
      };
    }
  };

  const handleVolumeFocus = () => {
    if (!baseVolumesSnapshotRef.current) {
      snapshotBaseVolumes();
    }
  };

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
        if (
          pendingVolumeValRef.current !== null &&
          pendingVolumeValRef.current !== lastDispatchedVolRef.current
        ) {
          const val = pendingVolumeValRef.current;
          pendingVolumeValRef.current = null;
          dispatchVolumeUpdate(val);
        }
      }, VOLUME_THROTTLE_MS);
    }
  };

  const handleMuteToggle = () => {
    if (!activePlayer) return;
    triggerFoley('relay');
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

  const volumeAriaText = isMuted ? `${displayedVolume}% (Muted)` : `${displayedVolume}%`;

  const hasPlayer = Boolean(activePlayer);

  return (
    <footer className="muthur-safe-bottom sticky bottom-0 z-20 shrink-0 border-t border-p39-border bg-crt-panel pt-1.5 sm:pt-2">
      <div className="grid grid-cols-1 items-center gap-1.5 sm:gap-2 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.7fr)_minmax(14rem,0.95fr)] lg:gap-4">
        {/* Track Identity & Telemetry */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerFoley('tab');
              onNavigateTab('command');
            }}
            className="h-9 w-9 shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-p39-primary sm:h-13 sm:w-13"
            aria-label="Open Now Playing Command Deck"
          >
            <PhosphorArtwork
              src={currentTrack?.artworkUrl}
              alt={
                currentTrack ? `${currentTrack.album || currentTrack.title} cover art` : 'Standby'
              }
              phosphorTint={preferences.phosphorArt}
              className="h-full w-full"
            />
          </button>

          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-xs font-bold tracking-wide text-p39-bright sm:text-sm">
              {currentTrack?.title ||
                (hasPlayer ? 'DECK STANDBY — NO TRACK LOADED' : 'NO ACTIVE PLAYER')}
            </div>
            <div className="truncate text-[11px] text-p39-secondary sm:text-xs">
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
                      : 'text-p39-primary'
                }`}
              >
                {currentTrack ? currentTrack.telemetry.summary : 'CARRIER IDLE'}
              </span>
            </div>
          </div>

          <div className="hidden shrink-0 xl:block">
            <DataReelSpinner
              mode={mode}
              isSeeking={isScrubbing}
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
              onClick={() => {
                triggerFoley('keypress');
                void cycleShuffle();
              }}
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
              onClick={() => {
                triggerFoley('relay');
                void playbackControl('prev');
              }}
              aria-label="Previous track"
              className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
              title="Previous Track"
            >
              <SkipBack className="h-4 w-4" aria-hidden={true} />
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => {
                triggerFoley('relay');
                void playbackControl('toggle');
              }}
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
              onClick={() => {
                triggerFoley('relay');
                void playbackControl('stop');
              }}
              aria-label="Stop playback"
              className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
              title="Stop"
            >
              <Square className="h-3.5 w-3.5" aria-hidden={true} />
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => {
                triggerFoley('relay');
                void playbackControl('next');
              }}
              aria-label="Next track"
              className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
              title="Next Track"
            >
              <SkipForward className="h-4 w-4" aria-hidden={true} />
            </button>

            <button
              type="button"
              disabled={!hasPlayer}
              onClick={() => {
                triggerFoley('keypress');
                void cycleRepeat();
              }}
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
          <div className="flex items-center gap-2 text-[11px] tabular-nums text-p39-secondary">
            <span className="w-11 shrink-0 text-right font-semibold text-p39-bright">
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
        <div className="flex min-w-0 items-center gap-2 border-t border-p39-border/50 pt-1 sm:pt-2 lg:border-t-0 lg:pt-0">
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
              <span className={isSyncedGroup ? 'text-[#4CEEFF]' : 'text-p39-secondary'}>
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
                  isMuted ? 'text-[#FF6247]' : 'text-p39-bright'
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
              onPointerDown={handleVolumePointerDown}
              onFocus={handleVolumeFocus}
              onPointerUp={handleVolumeCommit}
              onPointerCancel={handleVolumeCommit}
              onBlur={handleVolumeCommit}
              onChange={handleVolumeChange}
              style={
                {
                  '--slider-progress': `${Math.round(effectiveSliderVolume)}%`,
                } as React.CSSProperties
              }
              className={`muthur-range min-w-0 flex-1 sm:w-full ${
                isSyncedGroup ? 'muthur-range-amber' : ''
              }`}
            />
            <span
              className={`w-9 shrink-0 text-right text-[10px] font-semibold tabular-nums sm:hidden ${
                isMuted ? 'text-[#FF6247]' : 'text-p39-bright'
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
