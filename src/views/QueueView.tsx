import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  ListMusic,
  Play,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/deck';
import { formatDuration } from '@/lms/seekInterpolation';
import type { Track } from '@/lms/types';
import { useLms } from '@/state';

const QUEUE_SLICE_SIZE = 100;

export const QueueView: React.FC = () => {
  const {
    activePlayer,
    status,
    jumpToQueueIndex,
    moveQueueItem,
    removeQueueIndex,
    clearQueue,
    saveQueueAsPlaylist,
    loadQueueSlice,
    pushLog,
    triggerFoley,
  } = useLms();

  // When customSlice is null, render the live centered window from status.queue
  const [customSlice, setCustomSlice] = useState<{
    start: number;
    tracks: Track[];
  } | null>(null);
  const [sliceLoading, setSliceLoading] = useState<boolean>(false);
  const [mutating, setMutating] = useState<boolean>(false);
  const [playlistName, setPlaylistName] = useState<string>('');
  const [savingPlaylist, setSavingPlaylist] = useState<boolean>(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState<boolean>(false);
  const sliceSeqRef = useRef<number>(0);

  // Reset custom slice when switching active player
  useEffect(() => {
    sliceSeqRef.current += 1;
    setCustomSlice(null);
  }, [activePlayer?.id]);

  const totalTracks = status?.playlistTracks ?? 0;
  const curIndex = status?.playlistCurIndex ?? -1;
  const liveWindowStart = status?.queueWindowStart ?? 0;

  // Auto-clamp or clear stale customSlice when queue shrinks/empties
  useEffect(() => {
    if (!customSlice) return;
    if (totalTracks === 0 || customSlice.start >= totalTracks) {
      setCustomSlice(null);
    }
  }, [customSlice, totalTracks]);

  const displayedTracks = customSlice ? customSlice.tracks : (status?.queue ?? []);
  const windowStart = customSlice ? customSlice.start : liveWindowStart;
  const windowEnd =
    displayedTracks.length > 0 ? windowStart + displayedTracks.length : windowStart;

  const fetchCustomWindow = useCallback(
    async (nextStart: number) => {
      if (!activePlayer) return;
      const clampedStart = Math.max(0, nextStart);
      const seq = ++sliceSeqRef.current;
      setSliceLoading(true);
      try {
        const tracks = await loadQueueSlice(clampedStart, QUEUE_SLICE_SIZE);
        if (seq !== sliceSeqRef.current) return;
        setCustomSlice({ start: clampedStart, tracks });
      } catch (err) {
        if (seq === sliceSeqRef.current) {
          pushLog(
            'error',
            'QUEUE',
            `Failed loading queue slice: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      } finally {
        if (seq === sliceSeqRef.current) {
          setSliceLoading(false);
        }
      }
    },
    [activePlayer, loadQueueSlice, pushLog],
  );

  const handleLoadPrev = () => {
    const prevStart = Math.max(0, windowStart - QUEUE_SLICE_SIZE);
    void fetchCustomWindow(prevStart);
  };

  const handleLoadNext = () => {
    const nextStart = windowStart + QUEUE_SLICE_SIZE;
    if (nextStart >= totalTracks) return;
    void fetchCustomWindow(nextStart);
  };

  const handleCenterOnActive = () => {
    sliceSeqRef.current += 1;
    setCustomSlice(null);
  };

  const refreshIfCustom = async (expectedTotal?: number) => {
    if (!customSlice) return;
    const effectiveTotal = expectedTotal ?? totalTracks;
    if (effectiveTotal <= 0) {
      setCustomSlice(null);
      return;
    }
    const clampedStart =
      customSlice.start >= effectiveTotal
        ? Math.max(0, Math.floor((effectiveTotal - 1) / QUEUE_SLICE_SIZE) * QUEUE_SLICE_SIZE)
        : customSlice.start;
    await fetchCustomWindow(clampedStart);
  };

  const handleMove = async (fromIndex: number, toIndex: number) => {
    if (mutating || toIndex < 0 || toIndex >= totalTracks) return;
    triggerFoley('keypress');
    setMutating(true);
    try {
      await moveQueueItem(fromIndex, toIndex);
      await refreshIfCustom();
    } finally {
      setMutating(false);
    }
  };

  const handleRemove = async (index: number) => {
    if (mutating) return;
    triggerFoley('keypress');
    setMutating(true);
    try {
      await removeQueueIndex(index);
      await refreshIfCustom(Math.max(0, totalTracks - 1));
    } finally {
      setMutating(false);
    }
  };

  const handleSavePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = playlistName.trim();
    if (!trimmed || totalTracks === 0) return;
    triggerFoley('confirm');
    setSavingPlaylist(true);
    try {
      await saveQueueAsPlaylist(trimmed);
      setPlaylistName('');
    } finally {
      setSavingPlaylist(false);
    }
  };

  const canLoadPrev = windowStart > 0;
  const canLoadNext = windowEnd < totalTracks;

  return (
    <div className="space-y-4">
      {/* Queue Header & Controls */}
      <section className="muthur-panel space-y-3 p-4" aria-label="Playback Queue Controls">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ListMusic className="h-5 w-5 text-p39-primary" aria-hidden={true} />
            <div>
              <h1 className="font-display text-base font-bold tracking-[0.16em] text-p39-primary uppercase">
                ACTIVE PLAYBACK QUEUE
              </h1>
              <div className="text-xs tabular-nums text-p39-secondary">
                {totalTracks === 0
                  ? 'QUEUE EMPTY — 0 TRACKS'
                  : `SHOWING ${windowStart + 1}–${Math.min(totalTracks, windowEnd)} OF ${totalTracks} TRACKS`}
                {curIndex >= 0 && totalTracks > 0 ? ` · ACTIVE #${curIndex + 1}` : ''}
                {customSlice ? ' · DETACHED SLICE' : ''}
              </div>
            </div>
          </div>

          {/* Window Pagination Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!canLoadPrev || sliceLoading || mutating}
              onClick={handleLoadPrev}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold uppercase"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden={true} />
              [LOAD PREV]
            </button>

            <button
              type="button"
              disabled={(!customSlice && curIndex < 0) || mutating}
              onClick={handleCenterOnActive}
              className={`muthur-btn inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold uppercase ${
                customSlice ? 'muthur-btn-amber' : 'muthur-btn-ghost'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" aria-hidden={true} />
              [CENTER ON ACTIVE]
            </button>

            <button
              type="button"
              disabled={!canLoadNext || sliceLoading || mutating}
              onClick={handleLoadNext}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold uppercase"
            >
              [LOAD NEXT]
              <ChevronRight className="h-3.5 w-3.5" aria-hidden={true} />
            </button>
          </div>
        </div>

        {/* Save Playlist Form + Guarded Clear Queue */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-p39-border/60 pt-3">
          <form
            onSubmit={(e) => void handleSavePlaylist(e)}
            className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:max-w-md"
          >
            <label htmlFor="muthur-save-playlist-input" className="sr-only">
              Save current queue as playlist name
            </label>
            <input
              id="muthur-save-playlist-input"
              type="text"
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="SAVE QUEUE AS PLAYLIST..."
              disabled={totalTracks === 0 || savingPlaylist}
              className="muthur-input min-w-[11rem] flex-1 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              disabled={!playlistName.trim() || totalTracks === 0 || savingPlaylist}
              className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
            >
              <Save className="h-3.5 w-3.5" aria-hidden={true} />
              [SAVE]
            </button>
          </form>

          <button
            type="button"
            disabled={!activePlayer || totalTracks === 0 || mutating}
            onClick={() => setConfirmClearOpen(true)}
            className="muthur-btn muthur-btn-danger inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
            [CLEAR QUEUE]
          </button>
        </div>
      </section>

      {/* Queue List */}
      <section className="muthur-panel overflow-hidden" aria-label="Queued Tracks">
        {sliceLoading ? (
          <div className="px-4 py-8 text-center text-xs tracking-widest text-p39-primary uppercase">
            FETCHING QUEUE WINDOW...
          </div>
        ) : displayedTracks.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-p39-secondary">
            No tracks loaded in active player queue.
          </div>
        ) : (
          <ol className="divide-y divide-p39-border/40">
            {displayedTracks.map((track, rowIdx) => {
              const queueIdx = track.playlistIndex ?? windowStart + rowIdx;
              const isCurrent = queueIdx === curIndex;
              return (
                <li
                  key={`${track.id}-${queueIdx}`}
                  className={`flex flex-wrap items-center gap-2 px-3 py-2 text-xs transition-colors sm:flex-nowrap sm:gap-3 ${
                    isCurrent
                      ? 'bg-crt-panel-elev ring-1 ring-inset ring-p39-primary/60'
                      : 'hover:bg-crt-panel-elev/70'
                  }`}
                >
                  {/* Jump button spanning index + track metadata */}
                  <button
                    type="button"
                    disabled={mutating}
                    onClick={() => {
                      triggerFoley('relay');
                      void jumpToQueueIndex(queueIdx);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-p39-primary"
                    aria-current={isCurrent ? 'true' : undefined}
                  >
                    <span
                      className={`w-8 shrink-0 text-right font-semibold tabular-nums ${
                        isCurrent ? 'text-p39-primary' : 'text-p39-muted'
                      }`}
                    >
                      {isCurrent ? '▶' : String(queueIdx + 1).padStart(2, '0')}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`truncate font-semibold ${
                            isCurrent ? 'text-p39-primary' : 'text-p39-bright'
                          }`}
                        >
                          {track.title}
                        </span>
                        {isCurrent && (
                          <span className="shrink-0 border border-p39-primary/70 bg-crt-bg px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-p39-primary uppercase">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <div className="truncate text-[11px] text-p39-secondary">
                        {track.artist}
                        {track.album ? ` // ${track.album}` : ''}
                      </div>
                    </div>
                  </button>

                  {/* Codec + Duration */}
                  <div className="hidden shrink-0 items-center gap-2 text-[10px] tabular-nums sm:flex">
                    {track.telemetry.codec !== '---' && (
                      <span className="border border-p39-border/70 bg-crt-bg px-1.5 py-0.5 text-p39-secondary">
                        {track.telemetry.codec}
                      </span>
                    )}
                    <span className="w-11 text-right text-p39-bright">
                      {track.duration > 0 ? formatDuration(track.duration) : 'LIVE'}
                    </span>
                  </div>

                  {/* Row Actions: Play / Move Up / Move Down / Remove (mutation-locked) */}
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() => {
                        triggerFoley('relay');
                        void jumpToQueueIndex(queueIdx);
                      }}
                      aria-label={`Play track ${queueIdx + 1}: ${track.title}`}
                      className="muthur-btn muthur-btn-ghost flex h-7 w-7 items-center justify-center p-0"
                      title="Jump to Track"
                    >
                      <Play className="h-3 w-3" aria-hidden={true} />
                    </button>
                    <button
                      type="button"
                      disabled={mutating || queueIdx <= 0}
                      onClick={() => void handleMove(queueIdx, queueIdx - 1)}
                      aria-label={`Move ${track.title} up`}
                      className="muthur-btn muthur-btn-ghost flex h-7 w-7 items-center justify-center p-0"
                      title="Move Up"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden={true} />
                    </button>
                    <button
                      type="button"
                      disabled={mutating || queueIdx >= totalTracks - 1}
                      onClick={() => void handleMove(queueIdx, queueIdx + 1)}
                      aria-label={`Move ${track.title} down`}
                      className="muthur-btn muthur-btn-ghost flex h-7 w-7 items-center justify-center p-0"
                      title="Move Down"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden={true} />
                    </button>
                    <button
                      type="button"
                      disabled={mutating}
                      onClick={() => void handleRemove(queueIdx)}
                      aria-label={`Remove ${track.title} from queue`}
                      className="muthur-btn muthur-btn-danger flex h-7 w-7 items-center justify-center p-0"
                      title="Remove from Queue"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden={true} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <ConfirmDialog
        open={confirmClearOpen}
        title="PURGE PLAYBACK QUEUE?"
        message={`Remove all ${totalTracks} tracks from "${activePlayer?.name ?? 'active player'}" and halt current sequence?`}
        detail="This clears the active LMS playlist buffer immediately. Saved playlists in the Music Vault are unaffected."
        confirmLabel="PURGE QUEUE"
        cancelLabel="CANCEL"
        tone="danger"
        onConfirm={() => {
          triggerFoley('alert');
          setConfirmClearOpen(false);
          setCustomSlice(null);
          void clearQueue();
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
};
