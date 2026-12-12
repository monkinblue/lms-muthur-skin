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
  VolumeX,
} from 'lucide-react';
import { DataReelSpinner, OscilloscopeCanvas, PhosphorArtwork } from '@/components/crt';
import type { DeckTabId } from '@/components/deck';
import {
  computeSeekProgress,
  formatDuration,
  formatRemainingTime,
} from '@/lms/seekInterpolation';
import { useLms } from '@/state';

export interface CommandViewProps {
  onNavigateTab: (tab: DeckTabId) => void;
}

export const CommandView: React.FC<CommandViewProps> = ({ onNavigateTab }) => {
  const {
    activePlayer,
    activeGroup,
    players,
    status,
    elapsedTime,
    preferences,
    updatePreferences,
    jumpToQueueIndex,
    engageScreensaver,
  } = useLms();

  const currentTrack = status?.currentTrack ?? null;
  const mode = status?.mode ?? 'stop';
  const duration = status?.duration ?? currentTrack?.duration ?? 0;
  const isLiveStream =
    Boolean(currentTrack?.telemetry.isLiveStream) || (Boolean(status?.isRemote) && duration <= 0);
  const volume = activePlayer?.volume ?? status?.volume ?? 0;
  const muted = activePlayer?.muted ?? status?.muted ?? false;

  const progressPct = isLiveStream ? 100 : computeSeekProgress(elapsedTime, duration);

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

  const artworkBadge = useMemo(() => {
    if (!currentTrack) return undefined;
    if (currentTrack.telemetry.isLiveStream) return 'LIVE RELAY';
    if (currentTrack.telemetry.isHiRes) return 'HI-RES PCM';
    if (currentTrack.telemetry.isLossless) return 'LOSSLESS';
    return currentTrack.telemetry.codec !== '---' ? currentTrack.telemetry.codec : undefined;
  }, [currentTrack]);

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
                onClick={() => updatePreferences({ phosphorArt: !preferences.phosphorArt })}
                aria-pressed={preferences.phosphorArt}
                className="muthur-btn muthur-btn-ghost inline-flex items-center justify-center gap-1.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
                title="Toggle P39 Green Phosphor tint vs full native cover color"
              >
                <Palette className="h-3 w-3 text-[#33FF66]" aria-hidden={true} />
                {preferences.phosphorArt ? 'ART: PHOSPHOR' : 'ART: FULL COLOR'}
              </button>
            </div>

            {/* Track Identity */}
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-widest uppercase">
                  <span
                    className={`border px-1.5 py-0.5 ${
                      mode === 'play'
                        ? 'border-[#33FF66]/70 bg-[#07160D] text-[#33FF66]'
                        : mode === 'pause'
                          ? 'border-[#FFB000]/70 bg-[#361C04]/70 text-[#FFB000]'
                          : 'border-[#1C5C31] bg-[#030805] text-[#52B872]'
                    }`}
                  >
                    {mode === 'play' ? '▶ ACTIVE SIGNAL' : mode === 'pause' ? '❚❚ PAUSED' : '■ STANDBY'}
                  </span>
                  {status && status.playlistTracks > 0 && status.playlistCurIndex >= 0 && (
                    <span className="tabular-nums text-[#52B872]">
                      TRK {String(status.playlistCurIndex + 1).padStart(2, '0')} /{' '}
                      {String(status.playlistTracks).padStart(2, '0')}
                    </span>
                  )}
                  {currentTrack?.year && (
                    <span className="tabular-nums text-[#4E8A62]">· {currentTrack.year}</span>
                  )}
                </div>

                <h1 className="break-words font-display text-xl leading-tight font-bold tracking-wide text-[#9EF7B8] sm:text-2xl">
                  {currentTrack?.title || 'MU-TH-UR AUDIO DECK STANDBY'}
                </h1>

                <div className="break-words text-sm font-semibold text-[#33FF66] sm:text-base">
                  {currentTrack?.artist || (activePlayer ? activePlayer.name : 'NO PLAYER SELECTED')}
                </div>

                <div className="break-words text-xs text-[#52B872]">
                  {currentTrack?.album
                    ? `${currentTrack.album}${currentTrack.genre ? ` // ${currentTrack.genre}` : ''}`
                    : 'Select an album, playlist, or radio relay from the Music Vault to engage playback.'}
                </div>
              </div>

              {/* Compact Timecode Bar */}
              <div className="space-y-1 border-t border-[#1C5C31]/60 pt-2.5">
                <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider tabular-nums">
                  <span className="text-[#33FF66]">{formatDuration(elapsedTime)}</span>
                  <span className="text-[#52B872]">
                    {isLiveStream
                      ? 'CONTINUOUS LIVE CARRIER'
                      : duration > 0
                        ? `${formatRemainingTime(elapsedTime, duration)} REM // ${formatDuration(duration)} TOTAL`
                        : '00:00'}
                  </span>
                </div>
                <div
                  className="h-1.5 w-full overflow-hidden border border-[#1C5C31] bg-[#030805]"
                  aria-hidden={true}
                >
                  <div
                    className="h-full bg-[#33FF66] transition-[width] duration-200"
                    style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
                  />
                </div>
              </div>

              {!currentTrack && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onNavigateTab('vault')}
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
          <div className="space-y-1.5 border-t border-[#1C5C31]/70 pt-3">
            <div className="flex items-center justify-between text-[10px] font-semibold tracking-[0.18em] text-[#52B872] uppercase">
              <span>AUDIO SIGNAL TELEMETRY MATRIX</span>
              <span className="tabular-nums text-[#33FF66]">
                {currentTrack?.telemetry.summary ?? 'NO SIGNAL'}
              </span>
            </div>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {telemetryCells.map((cell) => (
                <div
                  key={cell.label}
                  className="border border-[#1C5C31]/60 bg-[#030805] px-2.5 py-1.5"
                >
                  <dt className="text-[10px] tracking-widest text-[#4E8A62] uppercase">
                    {cell.label}
                  </dt>
                  <dd className="mt-0.5 truncate text-xs font-semibold tabular-nums text-[#9EF7B8]">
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
              <Radio className="h-4 w-4 text-[#33FF66]" aria-hidden={true} />
              <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                P39 HARMONIC OSCILLOSCOPE // CH-A
              </h2>
            </div>
            <button
              type="button"
              onClick={engageScreensaver}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold tracking-wider uppercase"
            >
              <Eye className="h-3 w-3" aria-hidden={true} />
              [FULL TELEMETRY]
            </button>
          </div>

          <OscilloscopeCanvas
            mode={mode}
            elapsedTime={elapsedTime}
            duration={duration}
            volume={volume}
            muted={muted}
            trackId={currentTrack?.id}
            sampleRate={currentTrack?.sampleRate}
            bitrate={currentTrack?.bitrate}
            codec={currentTrack?.telemetry.codec}
            crtEffectsEnabled={preferences.crtEffects}
            variant="deck"
            className="min-h-[14rem] flex-1"
          />

          {/* Data Reel Transport Assembly */}
          <div className="flex flex-wrap items-center justify-between gap-3 border border-[#1C5C31]/70 bg-[#030805] px-3 py-2.5">
            <DataReelSpinner
              mode={mode}
              size="md"
              crtEffectsEnabled={preferences.crtEffects}
            />
            <div className="min-w-0 flex-1 space-y-1 text-right text-[11px] tabular-nums">
              <div className="font-display font-semibold tracking-widest text-[#33FF66] uppercase">
                {mode === 'play'
                  ? 'MAGNETIC REEL // DRIVE LOCKED'
                  : mode === 'pause'
                    ? 'MAGNETIC REEL // BRAKE ENGAGED'
                    : 'MAGNETIC REEL // STANDBY'}
              </div>
              <div className="text-[#52B872]">
                GAIN: {muted ? 'MUTED' : `${Math.round(volume)}%`} · RATE:{' '}
                {currentTrack?.telemetry.sampleRateLabel ?? '---'}
              </div>
              <div className="text-[10px] text-[#4E8A62] uppercase">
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
          <div className="flex items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2">
            <div className="flex items-center gap-2">
              <ListMusic className="h-4 w-4 text-[#33FF66]" aria-hidden={true} />
              <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                UP-NEXT SEQUENCE ({upNext.length} QUEUED)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('queue')}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
            >
              FULL QUEUE ({status?.playlistTracks ?? 0})
              <ArrowRight className="h-3 w-3" aria-hidden={true} />
            </button>
          </div>

          {upNext.length === 0 ? (
            <div className="border border-dashed border-[#1C5C31]/60 bg-[#030805] px-3 py-5 text-center text-xs text-[#52B872]">
              No subsequent tracks in active playback sequence.
            </div>
          ) : (
            <ol className="divide-y divide-[#1C5C31]/40 border border-[#1C5C31]/60 bg-[#030805]">
              {upNext.map(({ track, queueIndex }) => (
                <li key={`${track.id}-${queueIndex}`}>
                  <button
                    type="button"
                    onClick={() => void jumpToQueueIndex(queueIndex)}
                    className="group flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-[#07160D] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#33FF66]"
                  >
                    <span className="w-7 shrink-0 text-right text-[11px] font-semibold tabular-nums text-[#4E8A62] group-hover:text-[#33FF66]">
                      {String(queueIndex + 1).padStart(2, '0')}
                    </span>
                    <Play
                      className="h-3 w-3 shrink-0 text-[#52B872] opacity-60 group-hover:text-[#33FF66] group-hover:opacity-100"
                      aria-hidden={true}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[#9EF7B8] group-hover:text-[#33FF66]">
                        {track.title}
                      </div>
                      <div className="truncate text-[11px] text-[#52B872]">
                        {track.artist}
                        {track.album ? ` — ${track.album}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-[#52B872]">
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
          <div className="flex items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2">
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-[#4CEEFF]" aria-hidden={true} />
              <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                MULTI-ROOM SYNC READOUT
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('sync')}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold tracking-wider uppercase"
            >
              SYNC MATRIX
              <ArrowRight className="h-3 w-3" aria-hidden={true} />
            </button>
          </div>

          {!activeGroup ? (
            <div className="border border-dashed border-[#1C5C31]/60 bg-[#030805] px-3 py-5 text-center text-xs text-[#52B872]">
              No active LMS players discovered yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border border-[#1C5C31]/60 bg-[#030805] px-3 py-2 text-xs">
                <div>
                  <span className="text-[10px] tracking-widest text-[#4E8A62] uppercase">
                    ACTIVE TOPOLOGY:{' '}
                  </span>
                  <span className="font-semibold text-[#9EF7B8]">
                    {activeGroup.isGroup
                      ? `SYNC GROUP (${activeGroup.members.length} ROOMS)`
                      : 'SOLO UNIT'}
                  </span>
                </div>
                <span className="text-[11px] tabular-nums text-[#52B872]">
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
                          ? 'border-[#33FF66]/70 bg-[#07160D]'
                          : 'border-[#1C5C31]/60 bg-[#030805]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Speaker
                          className={`h-3.5 w-3.5 shrink-0 ${
                            member.mode === 'play' ? 'text-[#33FF66]' : 'text-[#52B872]'
                          }`}
                          aria-hidden={true}
                        />
                        <span className="truncate font-semibold text-[#9EF7B8]">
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
                          <span className="text-[#52B872]">{Math.round(member.volume)}%</span>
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
