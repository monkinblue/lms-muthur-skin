import React, { useMemo } from 'react';
import {
  ArrowRight,
  Disc3,
  Eye,
  Link2,
  ListMusic,
  Palette,
  Play,
  Radio,
  Speaker,
  Star,
  VolumeX,
} from 'lucide-react';
import { DataReelSpinner, OscilloscopeCanvas, PhosphorArtwork } from '@/components/crt';
import type { DeckTabId } from '@/components/deck';
import {
  computeSeekProgress,
  formatDuration,
  formatRemainingTime,
} from '@/lms/seekInterpolation';
import { useLms, usePlaybackClock } from '@/state';

export interface CommandViewProps {
  onNavigateTab: (tab: DeckTabId) => void;
  isScrubbing?: boolean;
}

/**
 * Isolated 4 Hz timecode consumer so the rest of CommandView (artwork, telemetry matrix,
 * up-next list, multi-room readout) NEVER re-renders at 4 Hz!
 */
const CommandTimecodeBar: React.FC<{
  duration: number;
  isLiveStream: boolean;
}> = ({ duration, isLiveStream }) => {
  const { elapsedTime } = usePlaybackClock();
  const progressPct = isLiveStream ? 100 : computeSeekProgress(elapsedTime, duration);

  return (
    <div className="space-y-1 border-t border-p39-border/60 pt-2.5">
      <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider tabular-nums">
        <span className="text-p39-primary">{formatDuration(elapsedTime)}</span>
        <span className="text-p39-secondary">
          {isLiveStream
            ? 'CONTINUOUS LIVE CARRIER'
            : duration > 0
              ? `${formatRemainingTime(elapsedTime, duration)} REM // ${formatDuration(duration)} TOTAL`
              : '00:00'}
        </span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden border border-p39-border bg-crt-bg"
        aria-hidden={true}
      >
        <div
          className="h-full bg-p39-primary transition-[width] duration-200"
          style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
        />
      </div>
    </div>
  );
};

export const CommandView: React.FC<CommandViewProps> = ({
  onNavigateTab,
  isScrubbing = false,
}) => {
  const {
    activePlayer,
    activeGroup,
    players,
    status,
    preferences,
    screensaverActive,
    updatePreferences,
    jumpToQueueIndex,
    engageScreensaver,
    isFavoriteUrl,
    toggleFavorite,
    triggerFoley,
  } = useLms();

  const currentTrack = status?.currentTrack ?? null;
  const mode = status?.mode ?? 'stop';
  const duration = status?.duration ?? currentTrack?.duration ?? 0;
  const isLiveStream =
    Boolean(currentTrack?.telemetry.isLiveStream) ||
    (Boolean(status?.isRemote) && duration <= 0);
  const volume = activePlayer?.volume ?? status?.volume ?? 0;
  const muted = activePlayer?.muted ?? status?.muted ?? false;

  const currentTrackFav = isFavoriteUrl(currentTrack?.url);

  const upNext = useMemo(() => {
    if (!status || status.queue.length === 0) return [];
    const curIndex = status.playlistCurIndex;
    const windowStart = status.queueWindowStart ?? 0;
    return status.queue
      .map((track, idx) => ({
        track,
        queueIndex: track.playlistIndex ?? windowStart + idx,
      }))
      .filter((entry) => entry.queueIndex > curIndex)
      .slice(0, 5);
  }, [status]);

  // Uses exact 'HI-RES' / 'LIVE' badge keys so PhosphorArtwork lights up amber badge styling
  const artworkBadge = useMemo(() => {
    if (!currentTrack) return undefined;
    if (currentTrack.telemetry.isLiveStream || isLiveStream) return 'LIVE';
    if (currentTrack.telemetry.isHiRes) return 'HI-RES';
    if (currentTrack.telemetry.isLossless) return 'LOSSLESS';
    return currentTrack.telemetry.codec !== '---' ? currentTrack.telemetry.codec : undefined;
  }, [currentTrack, isLiveStream]);

  const sourceLabel = useMemo(() => {
    if (!currentTrack) return 'STANDBY';
    if (currentTrack.remote || status?.isRemote) {
      return currentTrack.remoteTitle || 'REMOTE STREAM';
    }
    return 'LOCAL VAULT';
  }, [currentTrack, status?.isRemote]);

  const syncStateLabel = useMemo(() => {
    if (!activeGroup) return 'UNLINKED';
    if (!activeGroup.isGroup) return 'STANDALONE';
    const isLeader =
      activePlayer && activeGroup.leader.id.toLowerCase() === activePlayer.id.toLowerCase();
    return isLeader
      ? `LEADER (${activeGroup.members.length} ROOMS)`
      : `SYNCED TO ${activeGroup.leader.name.toUpperCase()}`;
  }, [activeGroup, activePlayer]);

  // Inline Signal-Path chain readout: [CODEC 24/96] ─▶ [LEADER] ═▶ [FOLLOWERS]
  const signalChain = useMemo(() => {
    const codecParts: string[] = [];
    if (currentTrack) {
      codecParts.push(currentTrack.telemetry.codec !== '---' ? currentTrack.telemetry.codec : 'PCM');
      if (currentTrack.telemetry.bitDepth && currentTrack.telemetry.sampleRateHz) {
        const khz = currentTrack.telemetry.sampleRateHz / 1000;
        const khzStr = Number.isInteger(khz) ? String(khz) : khz.toFixed(1);
        codecParts.push(`${currentTrack.telemetry.bitDepth}/${khzStr}`);
      } else if (currentTrack.telemetry.bitrateKbps) {
        codecParts.push(`${currentTrack.telemetry.bitrateKbps}K`);
      }
      if (isLiveStream) codecParts.push('LIVE');
    }
    const sourceNode = codecParts.length > 0 ? codecParts.join(' ') : 'CARRIER STANDBY';
    const leaderNode = activeGroup?.leader.name ?? activePlayer?.name ?? 'UNASSIGNED';
    const followers =
      activeGroup && activeGroup.isGroup ? activeGroup.members.slice(1).map((m) => m.name) : [];
    return { sourceNode, leaderNode, followers };
  }, [activeGroup, activePlayer?.name, currentTrack, isLiveStream]);

  const telemetryCells = [
    { label: 'CODEC', value: currentTrack?.telemetry.codec ?? '---' },
    { label: 'BITRATE', value: currentTrack?.telemetry.bitrateLabel ?? '---' },
    { label: 'SAMPLE RATE', value: currentTrack?.telemetry.sampleRateLabel ?? '---' },
    { label: 'BIT DEPTH', value: currentTrack?.telemetry.bitDepthLabel ?? '---' },
    { label: 'SOURCE', value: sourceLabel },
    { label: 'PLAYER', value: activePlayer?.name ?? 'NONE' },
    { label: 'SYNC STATE', value: syncStateLabel },
    {
      label: 'DECK STATUS',
      value:
        mode === 'play'
          ? 'PLAYING'
          : mode === 'pause'
            ? 'PAUSED'
            : activePlayer?.power === false
              ? 'POWER OFF'
              : 'STOPPED',
    },
  ];

  const onlinePlayersCount = players.filter((p) => p.connected).length;

  return (
    <div className="space-y-4">
      {/* Inline Signal-Path Telemetry Banner */}
      <div
        aria-label="Audio signal path"
        className="flex flex-wrap items-center gap-x-2 gap-y-1 border border-p39-border/70 bg-crt-panel px-3 py-1.5 font-mono text-[11px] uppercase"
      >
        <span className="font-display text-[10px] tracking-[0.16em] text-p39-muted">
          SIGNAL PATH:
        </span>
        <span
          className={`border px-1.5 py-0.5 font-semibold ${
            currentTrack?.telemetry.isHiRes
              ? 'border-[#FFB000]/70 bg-[#361C04]/70 text-[#FFE48F]'
              : isLiveStream
                ? 'border-[#4CEEFF]/70 bg-[#05181C] text-[#4CEEFF]'
                : 'border-p39-border bg-crt-bg text-p39-primary'
          }`}
        >
          [{signalChain.sourceNode}]
        </span>
        <span className="text-p39-secondary" aria-hidden={true}>
          ─▶
        </span>
        <span className="border border-p39-primary/70 bg-crt-panel-elev px-1.5 py-0.5 font-semibold text-p39-bright">
          [{signalChain.leaderNode}]
        </span>
        {signalChain.followers.length > 0 && (
          <>
            <span className="text-[#4CEEFF]" aria-hidden={true}>
              ═▶
            </span>
            <span className="border border-[#4CEEFF]/60 bg-[#05181C] px-1.5 py-0.5 font-semibold text-[#4CEEFF]">
              [{signalChain.followers.join(' + ')}]
            </span>
          </>
        )}
      </div>

      {/* Hero Split Display */}
      <section
        aria-label="Now Playing Command Deck"
        className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"
      >
        {/* Left: Artwork + Track Metadata + Audio Telemetry Matrix */}
        <div className="muthur-panel flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-4 sm:flex-row">
            {/* Large Cover Art + Quick Phosphor Toggle */}
            <div className="flex w-full shrink-0 flex-col gap-2 sm:w-48 md:w-56">
              <PhosphorArtwork
                src={currentTrack?.artworkUrl}
                alt={
                  currentTrack
                    ? `${currentTrack.album || currentTrack.title} album cover`
                    : 'MU-TH-UR Deck Standby'
                }
                phosphorTint={preferences.phosphorArt}
                showBadge={artworkBadge}
                className="w-full"
              />
              <button
                type="button"
                onClick={() => {
                  triggerFoley('keypress');
                  updatePreferences({ phosphorArt: !preferences.phosphorArt });
                }}
                aria-pressed={preferences.phosphorArt}
                className="muthur-btn muthur-btn-ghost inline-flex items-center justify-center gap-1.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
                title="Toggle monochrome CRT phosphor tint vs full native cover color"
              >
                <Palette className="h-3 w-3 text-p39-primary" aria-hidden={true} />
                {preferences.phosphorArt ? 'ART: PHOSPHOR' : 'ART: FULL COLOR'}
              </button>
            </div>

            {/* Track Identity */}
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold tracking-widest uppercase">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`border px-1.5 py-0.5 ${
                        mode === 'play'
                          ? 'border-p39-primary/70 bg-crt-panel-elev text-p39-primary'
                          : mode === 'pause'
                            ? 'border-[#FFB000]/70 bg-[#361C04]/70 text-[#FFB000]'
                            : 'border-p39-border bg-crt-bg text-p39-secondary'
                      }`}
                    >
                      {mode === 'play'
                        ? '▶ ACTIVE SIGNAL'
                        : mode === 'pause'
                          ? '❚❚ PAUSED'
                          : '■ STANDBY'}
                    </span>
                    {status && status.playlistTracks > 0 && status.playlistCurIndex >= 0 && (
                      <span className="tabular-nums text-p39-secondary">
                        TRK {String(status.playlistCurIndex + 1).padStart(2, '0')} /{' '}
                        {String(status.playlistTracks).padStart(2, '0')}
                      </span>
                    )}
                    {currentTrack?.year && (
                      <span className="tabular-nums text-p39-muted">· {currentTrack.year}</span>
                    )}
                  </div>

                  {/* Read/Write Favorites Star Toggle */}
                  {currentTrack?.url && (
                    <button
                      type="button"
                      aria-pressed={currentTrackFav}
                      aria-label={
                        currentTrackFav
                          ? `Remove "${currentTrack.title}" from Favorites`
                          : `Pin "${currentTrack.title}" to Favorites`
                      }
                      onClick={() => {
                        triggerFoley('confirm');
                        void toggleFavorite({
                          url: currentTrack.url,
                          title: currentTrack.artist
                            ? `${currentTrack.title} — ${currentTrack.artist}`
                            : currentTrack.title,
                          icon: currentTrack.artworkUrl,
                        });
                      }}
                      className={`muthur-btn inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        currentTrackFav ? 'muthur-btn-amber' : 'muthur-btn-ghost'
                      }`}
                      title={currentTrackFav ? 'Pinned in LMS Favorites' : 'Pin to LMS Favorites'}
                    >
                      <Star
                        className={`h-3 w-3 ${currentTrackFav ? 'fill-current' : ''}`}
                        aria-hidden={true}
                      />
                      {currentTrackFav ? 'FAV ★' : 'FAV'}
                    </button>
                  )}
                </div>

                <h1 className="break-words font-display text-xl leading-tight font-bold tracking-wide text-p39-bright sm:text-2xl">
                  {currentTrack?.title || 'MU-TH-UR AUDIO DECK STANDBY'}
                </h1>

                <div className="break-words text-sm font-semibold text-p39-primary sm:text-base">
                  {currentTrack?.artist || (activePlayer ? activePlayer.name : 'NO PLAYER SELECTED')}
                </div>

                <div className="break-words text-xs text-p39-secondary">
                  {currentTrack?.album
                    ? `${currentTrack.album}${currentTrack.genre ? ` // ${currentTrack.genre}` : ''}`
                    : 'Select an album, playlist, or radio relay from the Music Vault to engage playback.'}
                </div>
              </div>

              {/* Isolated 4 Hz Compact Timecode Bar */}
              <CommandTimecodeBar duration={duration} isLiveStream={isLiveStream} />

              {!currentTrack && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      triggerFoley('tab');
                      onNavigateTab('vault');
                    }}
                    className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
                  >
                    <Disc3 className="h-3.5 w-3.5" aria-hidden={true} />
                    [OPEN MUSIC VAULT]
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Full Audio Telemetry Matrix */}
          <div className="space-y-1.5 border-t border-p39-border/70 pt-3">
            <div className="flex items-center justify-between text-[10px] font-semibold tracking-[0.18em] text-p39-secondary uppercase">
              <span>AUDIO SIGNAL TELEMETRY MATRIX</span>
              <span className="tabular-nums text-p39-primary">
                {currentTrack?.telemetry.summary ?? 'NO SIGNAL'}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {telemetryCells.map((cell) => (
                <div
                  key={cell.label}
                  className="border border-p39-border/60 bg-crt-bg px-2.5 py-1.5"
                >
                  <dt className="text-[10px] tracking-widest text-p39-muted uppercase">
                    {cell.label}
                  </dt>
                  <dd className="mt-0.5 truncate text-xs font-semibold tabular-nums text-p39-bright">
                    {cell.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        {/* Right: Large Live Oscilloscope + Dual Tape Data Reels */}
        <div className="muthur-panel flex flex-col justify-between gap-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-p39-primary" aria-hidden={true} />
              <h2 className="font-display text-xs font-bold tracking-[0.16em] text-p39-primary uppercase">
                HARMONIC OSCILLOSCOPE // CH-A
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerFoley('confirm');
                engageScreensaver();
              }}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold tracking-wider uppercase"
            >
              <Eye className="h-3 w-3" aria-hidden={true} />
              [FULL TELEMETRY]
            </button>
          </div>

          <OscilloscopeCanvas
            mode={mode}
            duration={duration}
            volume={volume}
            muted={muted}
            trackId={currentTrack?.id}
            sampleRate={currentTrack?.sampleRate}
            bitrate={currentTrack?.bitrate}
            codec={currentTrack?.telemetry.codec}
            crtEffectsEnabled={preferences.crtEffects}
            phosphorProfile={preferences.phosphorProfile}
            paused={screensaverActive}
            variant="deck"
            className="min-h-[14rem] flex-1"
          />

          {/* Data Reel Transport Assembly (shifts into amber SHUTTLE during TransportBar scrubbing) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border border-p39-border/70 bg-crt-bg px-3 py-2.5">
            <DataReelSpinner
              mode={mode}
              isSeeking={isScrubbing}
              size="md"
              crtEffectsEnabled={preferences.crtEffects}
            />
            <div className="min-w-0 flex-1 space-y-1 text-right text-[11px] tabular-nums">
              <div
                className={`font-display font-semibold tracking-widest uppercase ${
                  isScrubbing ? 'text-[#FFB000]' : 'text-p39-primary'
                }`}
              >
                {isScrubbing
                  ? 'MAGNETIC REEL // HIGH-SPEED SHUTTLE'
                  : mode === 'play'
                    ? 'MAGNETIC REEL // DRIVE LOCKED'
                    : mode === 'pause'
                      ? 'MAGNETIC REEL // BRAKE ENGAGED'
                      : 'MAGNETIC REEL // STANDBY'}
              </div>
              <div className="text-p39-secondary">
                GAIN: {muted ? 'MUTED' : `${Math.round(volume)}%`} · RATE:{' '}
                {currentTrack?.telemetry.sampleRateLabel ?? '---'}
              </div>
              <div className="text-[10px] text-p39-muted uppercase">
                {preferences.crtEffects
                  ? 'CRT OPTICS: ACTIVE'
                  : 'CRT OPTICS: REDUCED / STATIC'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Split: Up-Next Preview & Synced Rooms Readout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* Up-Next Queue Preview */}
        <section className="muthur-panel flex flex-col gap-3 p-4" aria-label="Up Next Preview">
          <div className="flex items-center justify-between gap-2 border-b border-p39-border/60 pb-2">
            <div className="flex items-center gap-2">
              <ListMusic className="h-4 w-4 text-p39-primary" aria-hidden={true} />
              <h2 className="font-display text-xs font-bold tracking-[0.16em] text-p39-primary uppercase">
                UP-NEXT SEQUENCE ({upNext.length} QUEUED)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerFoley('tab');
                onNavigateTab('queue');
              }}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
            >
              FULL QUEUE ({status?.playlistTracks ?? 0})
              <ArrowRight className="h-3 w-3" aria-hidden={true} />
            </button>
          </div>

          {upNext.length === 0 ? (
            <div className="border border-dashed border-p39-border/60 bg-crt-bg px-3 py-5 text-center text-xs text-p39-secondary">
              No subsequent tracks in active playback sequence.
            </div>
          ) : (
            <ol className="divide-y divide-p39-border/40 border border-p39-border/60 bg-crt-bg">
              {upNext.map(({ track, queueIndex }) => (
                <li key={`${track.id}-${queueIndex}`}>
                  <button
                    type="button"
                    onClick={() => {
                      triggerFoley('relay');
                      void jumpToQueueIndex(queueIndex);
                    }}
                    className="group flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-crt-panel-elev focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-p39-primary"
                  >
                    <span className="w-7 shrink-0 text-right text-[11px] font-semibold tabular-nums text-p39-muted group-hover:text-p39-primary">
                      {String(queueIndex + 1).padStart(2, '0')}
                    </span>
                    <Play
                      className="h-3 w-3 shrink-0 text-p39-secondary opacity-60 group-hover:text-p39-primary group-hover:opacity-100"
                      aria-hidden={true}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-p39-bright group-hover:text-p39-primary">
                        {track.title}
                      </div>
                      <div className="truncate text-[11px] text-p39-secondary">
                        {track.artist}
                        {track.album ? ` — ${track.album}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-p39-secondary">
                      {track.duration > 0 ? formatDuration(track.duration) : 'LIVE'}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>

        {/* Synced Rooms Quick Readout */}
        <section className="muthur-panel flex flex-col gap-3 p-4" aria-label="Synced Rooms Status">
          <div className="flex items-center justify-between gap-2 border-b border-p39-border/60 pb-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#4CEEFF]" aria-hidden={true} />
              <h2 className="font-display text-xs font-bold tracking-[0.16em] text-p39-primary uppercase">
                MULTI-ROOM SYNC READOUT
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                triggerFoley('tab');
                onNavigateTab('sync');
              }}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
            >
              SYNC MATRIX
              <ArrowRight className="h-3 w-3" aria-hidden={true} />
            </button>
          </div>

          {!activeGroup ? (
            <div className="border border-dashed border-p39-border/60 bg-crt-bg px-3 py-5 text-center text-xs text-p39-secondary">
              No active LMS players discovered yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border border-p39-border/60 bg-crt-bg px-3 py-2 text-xs">
                <div>
                  <span className="text-[10px] tracking-widest text-p39-muted uppercase">
                    ACTIVE TOPOLOGY:{' '}
                  </span>
                  <span className="font-semibold text-p39-bright">
                    {activeGroup.isGroup
                      ? `SYNC GROUP (${activeGroup.members.length} ROOMS)`
                      : 'SOLO UNIT'}
                  </span>
                </div>
                <span className="text-[11px] tabular-nums text-p39-secondary">
                  {onlinePlayersCount}/{players.length} ONLINE
                </span>
              </div>

              <ul className="space-y-1.5">
                {activeGroup.members.map((member) => {
                  const isLeader =
                    member.id.toLowerCase() === activeGroup.leader.id.toLowerCase();
                  const isActive =
                    activePlayer &&
                    member.id.toLowerCase() === activePlayer.id.toLowerCase();
                  return (
                    <li
                      key={member.id}
                      className={`flex items-center justify-between gap-2 border px-3 py-2 text-xs ${
                        isActive
                          ? 'border-p39-primary/70 bg-crt-panel-elev'
                          : 'border-p39-border/60 bg-crt-bg'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Speaker
                          className={`h-3.5 w-3.5 shrink-0 ${
                            member.mode === 'play' ? 'text-p39-primary' : 'text-p39-secondary'
                          }`}
                          aria-hidden={true}
                        />
                        <span className="truncate font-semibold text-p39-bright">
                          {member.name}
                        </span>
                        {activeGroup.isGroup && isLeader && (
                          <span className="shrink-0 border border-[#FFB000]/70 bg-[#361C04]/80 px-1.5 py-0.5 text-[9px] font-bold tracking-wider text-[#FFB000] uppercase">
                            LEADER
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums">
                        {member.muted ? (
                          <span className="inline-flex items-center gap-1 text-[#FF6247]">
                            <VolumeX className="h-3 w-3" aria-hidden={true} />
                            MUTE
                          </span>
                        ) : (
                          <span className="text-p39-secondary">{Math.round(member.volume)}%</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
