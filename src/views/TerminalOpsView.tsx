import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Database,
  Moon,
  Power,
  RefreshCw,
  Send,
  Server,
  Sliders,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/deck';
import { formatLibraryDuration, formatSleepCountdown } from '@/lms/seekInterpolation';
import type { CliHistoryEntry, PlayerAudioPrefs } from '@/lms/types';
import { useLms, useSleepCountdown } from '@/state';

const CLI_MACROS: string[] = [
  'status 0 10',
  'serverstatus 0 10',
  'players 0 10',
  'rescanprogress',
  'apps 0 20',
  'radios 0 20',
  'favorites items 0 20',
];

const SLEEP_PRESETS_MIN = [15, 30, 45, 60, 90];

const TRANSITION_TYPES: Array<{ value: 0 | 1 | 2 | 3 | 4; label: string }> = [
  { value: 0, label: '0 // NONE (GAPLESS)' },
  { value: 1, label: '1 // CROSSFADE' },
  { value: 2, label: '2 // FADE IN' },
  { value: 3, label: '3 // FADE OUT' },
  { value: 4, label: '4 // FADE IN & OUT' },
];

const REPLAY_GAIN_MODES: Array<{ value: 0 | 1 | 2 | 3; label: string }> = [
  { value: 0, label: '0 // OFF (UNITY)' },
  { value: 1, label: '1 // TRACK GAIN' },
  { value: 2, label: '2 // ALBUM GAIN' },
  { value: 3, label: '3 // SMART GAIN' },
];

function formatClockTime(ts: number): string {
  const d = new Date(ts);
  return d.toTimeString().slice(0, 8);
}

/**
 * Memoized CLI transcript row so typing in the CLI input never re-runs
 * `JSON.stringify(entry.result, null, 2)` across 100+ history entries.
 */
const CliHistoryRow = React.memo<{ entry: CliHistoryEntry }>(({ entry }) => {
  const formattedJson = useMemo(
    () => (entry.ok ? JSON.stringify(entry.result, null, 2) : ''),
    [entry.ok, entry.result],
  );

  return (
    <div className="space-y-1 border-b border-p39-border/40 pb-2.5 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
        <span className="tabular-nums text-p39-muted">[{formatClockTime(entry.timestamp)}]</span>
        <span className="font-semibold text-[#4CEEFF]">
          {entry.playerId ? entry.playerId : 'SERVER'}
        </span>
        <span className="font-semibold text-p39-primary">&gt; {entry.rawInput}</span>
        <span
          className={`ml-auto font-semibold tabular-nums ${
            entry.ok ? 'text-p39-primary' : 'text-[#FF6247]'
          }`}
        >
          {entry.ok ? 'OK' : 'ERR'} · {entry.durationMs}ms
        </span>
      </div>
      {entry.ok ? (
        <pre className="muthur-scroll max-h-48 overflow-auto border-l-2 border-p39-border bg-crt-panel p-2 text-[11px] leading-snug text-p39-bright">
          {formattedJson}
        </pre>
      ) : (
        <div className="border-l-2 border-[#FF3318] bg-[#400C08]/70 px-2 py-1 text-[11px] text-[#FF8A75]">
          {entry.error}
        </div>
      )}
    </div>
  );
});
CliHistoryRow.displayName = 'CliHistoryRow';

export const TerminalOpsView: React.FC = () => {
  const {
    serverStatus,
    rescanProgress,
    activePlayer,
    status,
    cliHistory,
    cliCommandHistory,
    statusLogs,
    executeCli,
    clearCliHistory,
    clearStatusLogs,
    triggerRescan,
    abortRescan,
    setSleepTimer,
    setPower,
    renamePlayer,
    getPlayerAudioPrefs,
    setPlayerAudioPrefs,
    pushLog,
    triggerFoley,
  } = useLms();

  const [commandInput, setCommandInput] = useState<string>('');
  const [executing, setExecuting] = useState<boolean>(false);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [customSleepMin, setCustomSleepMin] = useState<string>('20');
  const [confirmWipeOpen, setConfirmWipeOpen] = useState<boolean>(false);

  // Unit Calibration state (renamePlayer + all 5 PlayerAudioPrefs controls)
  const [renameDraft, setRenameDraft] = useState<string>('');
  const [renaming, setRenaming] = useState<boolean>(false);
  const [audioPrefs, setAudioPrefs] = useState<PlayerAudioPrefs | null>(null);
  const [prefsLoading, setPrefsLoading] = useState<boolean>(false);
  const [prefsSaving, setPrefsSaving] = useState<boolean>(false);
  const prefsSeqRef = useRef<number>(0);

  const sleepTickSec = useSleepCountdown(status?.sleepRemainingSec, status?.updatedAt, true);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [cliHistory.length]);

  // Sync Unit Calibration controls when activePlayer changes
  useEffect(() => {
    setRenameDraft(activePlayer?.name ?? '');
    if (!activePlayer) {
      setAudioPrefs(null);
      return;
    }
    const seq = ++prefsSeqRef.current;
    setPrefsLoading(true);
    void getPlayerAudioPrefs(activePlayer.id)
      .then((prefs) => {
        if (seq === prefsSeqRef.current) {
          setAudioPrefs(prefs);
        }
      })
      .catch((err) => {
        if (seq === prefsSeqRef.current) {
          pushLog(
            'warn',
            'AUDIO',
            `Could not read player audio prefs: ${err instanceof Error ? err.message : String(err)}`,
            { toast: false },
          );
        }
      })
      .finally(() => {
        if (seq === prefsSeqRef.current) {
          setPrefsLoading(false);
        }
      });
  }, [activePlayer?.id, activePlayer?.name, getPlayerAudioPrefs, pushLog]);

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlayer || !renameDraft.trim() || renaming) return;
    triggerFoley('confirm');
    setRenaming(true);
    try {
      await renamePlayer(activePlayer.id, renameDraft.trim());
    } finally {
      setRenaming(false);
    }
  };

  const handleAudioPrefChange = async (patch: Partial<PlayerAudioPrefs>) => {
    if (!activePlayer || prefsSaving) return;
    triggerFoley('keypress');
    setAudioPrefs((prev) => (prev ? { ...prev, ...patch } : prev));
    setPrefsSaving(true);
    try {
      const updated = await setPlayerAudioPrefs(patch, activePlayer.id);
      setAudioPrefs(updated);
    } catch (err) {
      pushLog(
        'error',
        'AUDIO',
        `Calibration update failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setPrefsSaving(false);
    }
  };

  const runCliCommand = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || executing) return;
    triggerFoley('keypress');
    setExecuting(true);
    setHistoryIdx(-1);
    setCommandInput('');
    try {
      await executeCli(trimmed);
    } finally {
      setExecuting(false);
      inputRef.current?.focus();
    }
  };

  const handleCliKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      if (cliCommandHistory.length === 0) return;
      e.preventDefault();
      const nextIdx = Math.min(cliCommandHistory.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setCommandInput(cliCommandHistory[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      if (cliCommandHistory.length === 0) return;
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setCommandInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCommandInput(cliCommandHistory[nextIdx]);
      }
    }
  };

  const handleCustomSleepSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(customSleepMin);
    if (!Number.isFinite(mins) || mins <= 0) return;
    triggerFoley('confirm');
    void setSleepTimer(Math.round(mins * 60));
  };

  const isScanning = Boolean(
    rescanProgress?.rescanning || serverStatus?.libraryStats.scanning,
  );
  const stats = serverStatus?.libraryStats;

  return (
    <div className="space-y-4">
      {/* Top Grid: Server & Library Utilities + Player Sleep Timer & Power */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {/* Server & Library Scanner Utilities */}
        <section className="muthur-panel space-y-3 p-4" aria-label="Server and Library Utilities">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p39-border/60 pb-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-p39-primary" aria-hidden={true} />
              <h1 className="font-display text-sm font-bold tracking-[0.16em] text-p39-primary uppercase">
                LYRION SERVER &amp; LIBRARY TELEMETRY
              </h1>
            </div>
            <span className="text-[11px] tabular-nums text-p39-secondary">
              {serverStatus
                ? `${serverStatus.serverName} // v${serverStatus.serverVersion || '?'}`
                : 'SERVER UNLINKED'}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <StatCard
              label="TRACKS"
              value={stats ? stats.totalTracks.toLocaleString() : '---'}
            />
            <StatCard
              label="ALBUMS"
              value={stats ? stats.totalAlbums.toLocaleString() : '---'}
            />
            <StatCard
              label="ARTISTS"
              value={stats ? stats.totalArtists.toLocaleString() : '---'}
            />
            <StatCard
              label="GENRES"
              value={stats ? stats.totalGenres.toLocaleString() : '---'}
            />
            <StatCard
              label="TOTAL RUNTIME"
              value={stats ? formatLibraryDuration(stats.totalDuration) : '---'}
            />
            <StatCard
              label="SERVER VERSION"
              value={serverStatus?.serverVersion ? `v${serverStatus.serverVersion}` : '---'}
            />
          </dl>

          {/* Rescan Controls */}
          <div className="flex flex-wrap items-center gap-2 border-t border-p39-border/60 pt-3">
            <button
              type="button"
              onClick={() => {
                triggerFoley('confirm');
                void triggerRescan('rescan');
              }}
              className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden={true} />
              [INCREMENTAL RESCAN]
            </button>

            <button
              type="button"
              onClick={() => setConfirmWipeOpen(true)}
              className="muthur-btn muthur-btn-danger inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
            >
              <Database className="h-3.5 w-3.5" aria-hidden={true} />
              [WIPE &amp; FULL RESCAN]
            </button>

            {isScanning && (
              <button
                type="button"
                onClick={() => {
                  triggerFoley('alert');
                  void abortRescan();
                }}
                className="muthur-btn muthur-btn-amber inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
              >
                <Square className="h-3.5 w-3.5" aria-hidden={true} />
                [ABORT SCAN]
              </button>
            )}
          </div>

          {/* Live Rescan Progress Readout */}
          {isScanning && (
            <div className="space-y-2 border border-[#FFB000]/60 bg-[#361C04]/50 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-semibold tracking-wider text-[#FFB000] uppercase">
                <span>
                  SCANNER ACTIVE
                  {rescanProgress?.activeStep ? ` // ${rescanProgress.activeStep}` : ''}
                </span>
                <span className="tabular-nums">
                  {rescanProgress?.percent !== undefined
                    ? `${Math.round(rescanProgress.percent)}%`
                    : 'RUNNING'}
                  {rescanProgress?.totalTime ? ` · ${rescanProgress.totalTime}` : ''}
                </span>
              </div>

              {rescanProgress?.steps && rescanProgress.steps.length > 0 ? (
                <div className="space-y-1.5">
                  {rescanProgress.steps.map((step) => (
                    <div key={step.name} className="space-y-0.5">
                      <div className="flex items-center justify-between text-[11px] tabular-nums text-[#FFE48F]">
                        <span className="truncate uppercase">{step.name}</span>
                        <span>
                          {step.done !== undefined && step.total !== undefined
                            ? `${step.done}/${step.total} (${Math.round(step.progress)}%)`
                            : `${Math.round(step.progress)}%`}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden border border-[#FFB000]/50 bg-crt-bg">
                        <div
                          className="h-full bg-[#FFB000]"
                          style={{ width: `${Math.min(100, Math.max(0, step.progress))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[11px] text-[#FFE48F]">
                  {serverStatus?.libraryStats.scanProgress || 'Indexing media catalog...'}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Active Player Sleep Timer & Power */}
        <section
          className="muthur-panel flex flex-col justify-between gap-3 p-4"
          aria-label="Player Sleep Timer and Power"
        >
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p39-border/60 pb-2">
              <div className="flex items-center gap-2">
                <Moon className="h-4 w-4 text-[#FFB000]" aria-hidden={true} />
                <h2 className="font-display text-sm font-bold tracking-[0.16em] text-p39-primary uppercase">
                  SLEEP TIMER &amp; POWER
                </h2>
              </div>
              <span className="truncate text-[11px] text-p39-secondary">
                {activePlayer?.name ?? 'NO PLAYER'}
              </span>
            </div>

            {/* Power Status + Sleep Countdown */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center justify-between border border-p39-border/70 bg-crt-bg px-3 py-2">
                <div>
                  <div className="text-[10px] tracking-widest text-p39-muted uppercase">
                    UNIT POWER
                  </div>
                  <div className="mt-0.5 font-semibold text-p39-bright">
                    {activePlayer ? (activePlayer.power ? 'ONLINE' : 'STANDBY') : '---'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!activePlayer}
                  onClick={() => {
                    triggerFoley('relay');
                    if (activePlayer) void setPower(!activePlayer.power);
                  }}
                  aria-label="Toggle active player power"
                  aria-pressed={Boolean(activePlayer?.power)}
                  className={`muthur-btn flex h-8 w-8 items-center justify-center p-0 ${
                    activePlayer?.power ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                  }`}
                >
                  <Power className="h-4 w-4" aria-hidden={true} />
                </button>
              </div>

              <div className="border border-p39-border/70 bg-crt-bg px-3 py-2">
                <div className="text-[10px] tracking-widest text-p39-muted uppercase">
                  SLEEP COUNTDOWN
                </div>
                <div
                  className={`mt-0.5 font-display text-base font-bold tabular-nums ${
                    sleepTickSec > 0 ? 'text-[#FFB000]' : 'text-p39-secondary'
                  }`}
                >
                  {formatSleepCountdown(sleepTickSec)}
                </div>
              </div>
            </div>

            {/* Sleep Quick Preset Chips */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold tracking-wider text-p39-secondary uppercase">
                ARM SLEEP TIMER
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SLEEP_PRESETS_MIN.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    disabled={!activePlayer}
                    onClick={() => {
                      triggerFoley('confirm');
                      void setSleepTimer(mins * 60);
                    }}
                    className="muthur-btn muthur-btn-ghost px-2.5 py-1.5 text-xs font-semibold tabular-nums uppercase"
                  >
                    {mins}M
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!activePlayer || sleepTickSec <= 0}
                  onClick={() => {
                    triggerFoley('keypress');
                    void setSleepTimer(0);
                  }}
                  className="muthur-btn muthur-btn-danger px-2.5 py-1.5 text-xs font-semibold uppercase"
                >
                  [CANCEL SLEEP]
                </button>
              </div>
            </div>

            {/* Custom Minutes Form */}
            <form onSubmit={handleCustomSleepSubmit} className="flex items-center gap-2">
              <label htmlFor="muthur-custom-sleep" className="sr-only">
                Custom sleep timer in minutes
              </label>
              <input
                id="muthur-custom-sleep"
                type="number"
                min={1}
                max={720}
                value={customSleepMin}
                onChange={(e) => setCustomSleepMin(e.target.value)}
                disabled={!activePlayer}
                className="muthur-input w-24 px-2.5 py-1.5 text-xs tabular-nums"
              />
              <span className="text-xs text-p39-secondary">MINUTES</span>
              <button
                type="submit"
                disabled={!activePlayer}
                className="muthur-btn muthur-btn-amber px-3 py-1.5 text-xs font-semibold uppercase"
              >
                [SET CUSTOM]
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* UNIT CALIBRATION Panel (PlayerAudioPrefs all 5 controls + renamePlayer) */}
      <section className="muthur-panel space-y-3 p-4" aria-label="Unit Calibration and Audio Preferences">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p39-border/60 pb-2">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-p39-primary" aria-hidden={true} />
            <h2 className="font-display text-sm font-bold tracking-[0.16em] text-p39-primary uppercase">
              UNIT CALIBRATION // AUDIO DSP &amp; DESIGNATION
            </h2>
          </div>
          <span className="text-[11px] text-p39-secondary">
            {activePlayer
              ? `${activePlayer.name} (${activePlayer.modelName || activePlayer.model})`
              : 'NO ACTIVE UNIT'}
          </span>
        </div>

        {!activePlayer ? (
          <div className="border border-dashed border-p39-border/60 bg-crt-bg px-4 py-6 text-center text-xs text-p39-secondary">
            Select an online LMS player to calibrate audio DSP settings and unit designation.
          </div>
        ) : (
          <div className="space-y-3 text-xs">
            {/* Rename Unit Form */}
            <form
              onSubmit={(e) => void handleRenameSubmit(e)}
              className="flex flex-wrap items-end gap-2 border border-p39-border/60 bg-crt-bg p-3"
            >
              <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                <label
                  htmlFor="muthur-unit-rename"
                  className="text-[10px] font-semibold tracking-wider text-p39-secondary uppercase"
                >
                  UNIT DESIGNATION (PLAYER NAME)
                </label>
                <input
                  id="muthur-unit-rename"
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  disabled={renaming}
                  className="muthur-input px-2.5 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={
                  renaming ||
                  !renameDraft.trim() ||
                  renameDraft.trim() === activePlayer.name
                }
                className="muthur-btn muthur-btn-primary px-3.5 py-1.5 text-xs font-semibold uppercase"
              >
                {renaming ? 'SAVING...' : '[RENAME UNIT]'}
              </button>
            </form>

            {/* All 5 LMS PlayerAudioPrefs Controls */}
            {prefsLoading && !audioPrefs ? (
              <div className="py-4 text-center text-xs tracking-widest text-p39-primary uppercase">
                READING UNIT DSP PARAMETERS...
              </div>
            ) : audioPrefs ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {/* 1. Transition Type */}
                <div className="flex flex-col gap-1.5 border border-p39-border/60 bg-crt-bg p-3">
                  <label
                    htmlFor="muthur-pref-transition-type"
                    className="text-[10px] font-semibold tracking-wider text-p39-secondary uppercase"
                  >
                    TRANSITION MODE
                  </label>
                  <select
                    id="muthur-pref-transition-type"
                    value={audioPrefs.transitionType}
                    disabled={prefsSaving}
                    onChange={(e) =>
                      void handleAudioPrefChange({
                        transitionType: Number(e.target.value) as PlayerAudioPrefs['transitionType'],
                      })
                    }
                    className="muthur-input py-1.5 pr-6 pl-2 text-xs font-semibold"
                  >
                    {TRANSITION_TYPES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Transition Duration */}
                <div className="flex flex-col gap-1.5 border border-p39-border/60 bg-crt-bg p-3">
                  <div className="flex items-center justify-between text-[10px] font-semibold tracking-wider uppercase">
                    <label htmlFor="muthur-pref-transition-dur" className="text-p39-secondary">
                      TRANSITION DURATION
                    </label>
                    <span className="tabular-nums text-p39-bright">
                      {audioPrefs.transitionDuration}S
                    </span>
                  </div>
                  <input
                    id="muthur-pref-transition-dur"
                    type="range"
                    min={0}
                    max={30}
                    step={1}
                    value={audioPrefs.transitionDuration}
                    disabled={prefsSaving}
                    onChange={(e) =>
                      setAudioPrefs((prev) =>
                        prev ? { ...prev, transitionDuration: Number(e.target.value) } : prev,
                      )
                    }
                    onPointerUp={(e) =>
                      void handleAudioPrefChange({
                        transitionDuration: Number((e.target as HTMLInputElement).value),
                      })
                    }
                    onBlur={(e) =>
                      void handleAudioPrefChange({
                        transitionDuration: Number(e.target.value),
                      })
                    }
                    style={
                      {
                        '--slider-progress': `${Math.round((audioPrefs.transitionDuration / 30) * 100)}%`,
                      } as React.CSSProperties
                    }
                    className="muthur-range"
                  />
                </div>

                {/* 3. ReplayGain Mode */}
                <div className="flex flex-col gap-1.5 border border-p39-border/60 bg-crt-bg p-3">
                  <label
                    htmlFor="muthur-pref-replaygain"
                    className="text-[10px] font-semibold tracking-wider text-p39-secondary uppercase"
                  >
                    REPLAYGAIN LEVELING
                  </label>
                  <select
                    id="muthur-pref-replaygain"
                    value={audioPrefs.replayGainMode}
                    disabled={prefsSaving}
                    onChange={(e) =>
                      void handleAudioPrefChange({
                        replayGainMode: Number(e.target.value) as PlayerAudioPrefs['replayGainMode'],
                      })
                    }
                    className="muthur-input py-1.5 pr-6 pl-2 text-xs font-semibold"
                  >
                    {REPLAY_GAIN_MODES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 4. Sync Volume */}
                <div className="flex items-center justify-between gap-2 border border-p39-border/60 bg-crt-bg p-3">
                  <div className="min-w-0">
                    <div className="font-semibold tracking-wider text-p39-bright uppercase">
                      SYNC VOLUME LOCK
                    </div>
                    <div className="mt-0.5 text-[10px] text-p39-secondary">
                      Mirror volume changes across synced LMS peers.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioPrefs.syncVolume}
                    disabled={prefsSaving}
                    onClick={() =>
                      void handleAudioPrefChange({ syncVolume: !audioPrefs.syncVolume })
                    }
                    className={`muthur-btn shrink-0 px-2.5 py-1 text-[11px] font-semibold uppercase ${
                      audioPrefs.syncVolume ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                    }`}
                  >
                    {audioPrefs.syncVolume ? 'ON' : 'OFF'}
                  </button>
                </div>

                {/* 5. Digital Volume Control */}
                <div className="flex items-center justify-between gap-2 border border-p39-border/60 bg-crt-bg p-3 md:col-span-2">
                  <div className="min-w-0">
                    <div className="font-semibold tracking-wider text-p39-bright uppercase">
                      DIGITAL VOLUME ATTENUATION
                    </div>
                    <div className="mt-0.5 text-[10px] text-p39-secondary">
                      Enable software volume attenuation (disable for fixed 100% bit-perfect DAC output).
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={audioPrefs.digitalVolumeControl}
                    disabled={prefsSaving}
                    onClick={() =>
                      void handleAudioPrefChange({
                        digitalVolumeControl: !audioPrefs.digitalVolumeControl,
                      })
                    }
                    className={`muthur-btn shrink-0 px-2.5 py-1 text-[11px] font-semibold uppercase ${
                      audioPrefs.digitalVolumeControl ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                    }`}
                  >
                    {audioPrefs.digitalVolumeControl ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* Live MU-TH-UR CLI / JSON-RPC Console */}
      <section className="muthur-panel space-y-3 p-4" aria-label="MU-TH-UR JSON-RPC CLI Console">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p39-border/60 pb-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-p39-primary" aria-hidden={true} />
            <h2 className="font-display text-sm font-bold tracking-[0.16em] text-p39-primary uppercase">
              MU-TH-UR CLI // LIVE JSON-RPC CONSOLE
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-p39-secondary sm:inline">
              TARGET: {activePlayer?.name ?? 'SERVER'} (PREFIX `-` OR `@server` FOR SERVER)
            </span>
            <button
              type="button"
              disabled={cliHistory.length === 0}
              onClick={clearCliHistory}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold uppercase"
            >
              <Trash2 className="h-3 w-3" aria-hidden={true} />
              [CLEAR CONSOLE]
            </button>
          </div>
        </div>

        {/* Quick Telemetry Macro Chips */}
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="CLI telemetry macros"
        >
          {CLI_MACROS.map((macro) => (
            <button
              key={macro}
              type="button"
              disabled={executing}
              onClick={() => void runCliCommand(macro)}
              className="muthur-btn muthur-btn-ghost px-2 py-1 font-mono text-[11px]"
            >
              {macro}
            </button>
          ))}
        </div>

        {/* Scrollable Transcript (memoized JSON formatting) */}
        <div className="muthur-scroll h-72 space-y-2.5 border border-p39-border bg-crt-void p-3 font-mono text-xs">
          {cliHistory.length === 0 ? (
            <div className="space-y-1 text-p39-secondary">
              <div>MU-TH-UR 6000 // INTERFACE 2037 READY FOR DIRECT JSON-RPC INPUT.</div>
              <div>
                Click a telemetry macro above or type any LMS CLI command (e.g.{' '}
                <code className="text-p39-primary">status 0 10</code>,{' '}
                <code className="text-p39-primary">mixer volume 60</code>,{' '}
                <code className="text-p39-primary">- serverstatus 0 10</code>). Use ↑/↓ for persistent history.
              </div>
            </div>
          ) : (
            cliHistory.map((entry) => <CliHistoryRow key={entry.id} entry={entry} />)
          )}
          <div ref={transcriptEndRef} />
        </div>

        {/* Interactive Prompt */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runCliCommand(commandInput);
          }}
          className="flex items-center gap-2"
        >
          <label
            htmlFor="muthur-cli-input"
            className="shrink-0 font-display text-xs font-bold text-p39-primary"
          >
            MU-TH-UR&gt;
          </label>
          <input
            ref={inputRef}
            id="muthur-cli-input"
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            onKeyDown={handleCliKeyDown}
            placeholder="ENTER LMS CLI COMMAND (↑/↓ HISTORY)..."
            autoComplete="off"
            spellCheck={false}
            className="muthur-input min-w-0 flex-1 px-3 py-2 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={!commandInput.trim() || executing}
            className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold uppercase"
          >
            <Send className="h-3.5 w-3.5" aria-hidden={true} />
            [EXEC]
          </button>
        </form>
      </section>

      {/* System Activity Log */}
      {statusLogs.length > 0 && (
        <section className="muthur-panel space-y-2 p-4" aria-label="System Activity Log">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-bold tracking-[0.16em] text-p39-secondary uppercase">
              TERMINAL EVENT LOG ({statusLogs.length})
            </h2>
            <button
              type="button"
              onClick={clearStatusLogs}
              className="muthur-btn muthur-btn-ghost px-2 py-0.5 text-[10px] uppercase"
            >
              [CLEAR LOG]
            </button>
          </div>
          <ul className="muthur-scroll max-h-36 space-y-1 border border-p39-border/60 bg-crt-bg p-2.5 font-mono text-[11px]">
            {[...statusLogs].reverse().map((log) => (
              <li key={log.id} className="flex items-start gap-2">
                <span className="shrink-0 tabular-nums text-p39-muted">
                  {formatClockTime(log.timestamp)}
                </span>
                <span
                  className={`shrink-0 font-semibold ${
                    log.level === 'error'
                      ? 'text-[#FF6247]'
                      : log.level === 'warn'
                        ? 'text-[#FFB000]'
                        : log.level === 'success'
                          ? 'text-p39-primary'
                          : 'text-p39-secondary'
                  }`}
                >
                  [{log.source}]
                </span>
                <span className="break-words text-p39-bright">{log.message}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmDialog
        open={confirmWipeOpen}
        title="WIPE CACHE & FULL RESCAN?"
        message="Purge the Lyrion Music Server database cache and rebuild the entire music library from disk?"
        detail="Full library rebuilds can take several minutes on large collections and temporarily reset artwork cache."
        confirmLabel="WIPE & REBUILD"
        cancelLabel="CANCEL"
        tone="danger"
        onConfirm={() => {
          triggerFoley('alert');
          setConfirmWipeOpen(false);
          void triggerRescan('wipecache');
        }}
        onCancel={() => setConfirmWipeOpen(false)}
      />
    </div>
  );
};

const StatCard: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="border border-p39-border/60 bg-crt-bg px-3 py-2">
    <dt className="text-[10px] tracking-widest text-p39-muted uppercase">{label}</dt>
    <dd className="mt-0.5 truncate font-display text-sm font-bold tabular-nums text-p39-bright">
      {value}
    </dd>
  </div>
);
