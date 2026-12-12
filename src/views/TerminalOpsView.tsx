import React, { useEffect, useRef, useState } from 'react';
import {
  Database,
  Moon,
  Power,
  RefreshCw,
  Send,
  Server,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '@/components/deck';
import { formatLibraryDuration, formatSleepCountdown } from '@/lms/seekInterpolation';
import { useLms } from '@/state';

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

function formatClockTime(ts: number): string {
  const d = new Date(ts);
  return d.toTimeString().slice(0, 8);
}

export const TerminalOpsView: React.FC = () => {
  const {
    serverStatus,
    rescanProgress,
    activePlayer,
    status,
    cliHistory,
    statusLogs,
    executeCli,
    clearCliHistory,
    clearStatusLogs,
    triggerRescan,
    abortRescan,
    setSleepTimer,
    setPower,
  } = useLms();

  const [commandInput, setCommandInput] = useState<string>('');
  const [executing, setExecuting] = useState<boolean>(false);
  const [sentCommands, setSentCommands] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [customSleepMin, setCustomSleepMin] = useState<string>('20');
  const [confirmWipeOpen, setConfirmWipeOpen] = useState<boolean>(false);
  const [sleepTickSec, setSleepTickSec] = useState<number>(0);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [cliHistory.length]);

  useEffect(() => {
    const baseSleep = status?.sleepRemainingSec ?? 0;
    const baseUpdatedAt = status?.updatedAt ?? Date.now();
    if (baseSleep <= 0) {
      setSleepTickSec(0);
      return;
    }
    const compute = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - baseUpdatedAt) / 1000));
      return Math.max(0, Math.round(baseSleep) - elapsed);
    };
    setSleepTickSec(compute());
    const timer = window.setInterval(() => setSleepTickSec(compute()), 1000);
    return () => window.clearInterval(timer);
  }, [status?.sleepRemainingSec, status?.updatedAt]);

  const runCliCommand = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed || executing) return;
    setExecuting(true);
    setSentCommands((prev) => [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 60));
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
      if (sentCommands.length === 0) return;
      e.preventDefault();
      const nextIdx = Math.min(sentCommands.length - 1, historyIdx + 1);
      setHistoryIdx(nextIdx);
      setCommandInput(sentCommands[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      if (sentCommands.length === 0) return;
      e.preventDefault();
      if (historyIdx <= 0) {
        setHistoryIdx(-1);
        setCommandInput('');
      } else {
        const nextIdx = historyIdx - 1;
        setHistoryIdx(nextIdx);
        setCommandInput(sentCommands[nextIdx]);
      }
    }
  };

  const handleCustomSleepSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(customSleepMin);
    if (!Number.isFinite(mins) || mins <= 0) return;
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
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2">
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 text-[#33FF66]" aria-hidden={true} />
              <h1 className="font-display text-sm font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                LYRION SERVER &amp; LIBRARY TELEMETRY
              </h1>
            </div>
            <span className="text-[11px] tabular-nums text-[#52B872]">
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
          <div className="flex flex-wrap items-center gap-2 border-t border-[#1C5C31]/60 pt-3">
            <button
              type="button"
              onClick={() => void triggerRescan('rescan')}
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
                onClick={() => void abortRescan()}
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
                      <div className="h-1.5 w-full overflow-hidden border border-[#FFB000]/50 bg-[#030805]">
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
        <section className="muthur-panel flex flex-col justify-between gap-3 p-4" aria-label="Player Sleep Timer and Power">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2">
              <div className="flex items-center gap-2">
                <Moon className="h-4 w-4 text-[#FFB000]" aria-hidden={true} />
                <h2 className="font-display text-sm font-bold tracking-[0.16em] text-[#33FF66] uppercase">
                  SLEEP TIMER &amp; POWER
                </h2>
              </div>
              <span className="truncate text-[11px] text-[#52B872]">
                {activePlayer?.name ?? 'NO PLAYER'}
              </span>
            </div>

            {/* Power Status + Sleep Countdown */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center justify-between border border-[#1C5C31]/70 bg-[#030805] px-3 py-2">
                <div>
                  <div className="text-[10px] tracking-widest text-[#4E8A62] uppercase">
                    UNIT POWER
                  </div>
                  <div className="mt-0.5 font-semibold text-[#9EF7B8]">
                    {activePlayer ? (activePlayer.power ? 'ONLINE' : 'STANDBY') : '---'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!activePlayer}
                  onClick={() => {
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

              <div className="border border-[#1C5C31]/70 bg-[#030805] px-3 py-2">
                <div className="text-[10px] tracking-widest text-[#4E8A62] uppercase">
                  SLEEP COUNTDOWN
                </div>
                <div
                  className={`mt-0.5 font-display text-base font-bold tabular-nums ${
                    sleepTickSec > 0 ? 'text-[#FFB000]' : 'text-[#52B872]'
                  }`}
                >
                  {formatSleepCountdown(sleepTickSec)}
                </div>
              </div>
            </div>

            {/* Sleep Quick Preset Chips */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold tracking-wider text-[#52B872] uppercase">
                ARM SLEEP TIMER
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SLEEP_PRESETS_MIN.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    disabled={!activePlayer}
                    onClick={() => void setSleepTimer(mins * 60)}
                    className="muthur-btn muthur-btn-ghost px-2.5 py-1.5 text-xs font-semibold tabular-nums uppercase"
                  >
                    {mins}M
                  </button>
                ))}
                <button
                  type="button"
                  disabled={!activePlayer || sleepTickSec <= 0}
                  onClick={() => void setSleepTimer(0)}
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
              <span className="text-xs text-[#52B872]">MINUTES</span>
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

      {/* Live MU-TH-UR CLI / JSON-RPC Console */}
      <section className="muthur-panel space-y-3 p-4" aria-label="MU-TH-UR JSON-RPC CLI Console">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1C5C31]/60 pb-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[#33FF66]" aria-hidden={true} />
            <h2 className="font-display text-sm font-bold tracking-[0.16em] text-[#33FF66] uppercase">
              MU-TH-UR CLI // LIVE JSON-RPC CONSOLE
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden text-[11px] text-[#52B872] sm:inline">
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
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="CLI telemetry macros">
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

        {/* Scrollable Transcript */}
        <div className="muthur-scroll h-72 space-y-2.5 border border-[#1C5C31] bg-[#030A05] p-3 font-mono text-xs">
          {cliHistory.length === 0 ? (
            <div className="space-y-1 text-[#52B872]">
              <div>MU-TH-UR 6000 // INTERFACE 2037 READY FOR DIRECT JSON-RPC INPUT.</div>
              <div>
                Click a telemetry macro above or type any LMS CLI command (e.g.{' '}
                <code className="text-[#33FF66]">status 0 10</code>,{' '}
                <code className="text-[#33FF66]">mixer volume 60</code>,{' '}
                <code className="text-[#33FF66]">- serverstatus 0 10</code>). Use ↑/↓ for history.
              </div>
            </div>
          ) : (
            cliHistory.map((entry) => (
              <div
                key={entry.id}
                className="space-y-1 border-b border-[#1C5C31]/40 pb-2.5 last:border-b-0"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                  <span className="tabular-nums text-[#4E8A62]">
                    [{formatClockTime(entry.timestamp)}]
                  </span>
                  <span className="font-semibold text-[#4CEEFF]">
                    {entry.playerId ? entry.playerId : 'SERVER'}
                  </span>
                  <span className="font-semibold text-[#33FF66]">&gt; {entry.rawInput}</span>
                  <span
                    className={`ml-auto font-semibold tabular-nums ${
                      entry.ok ? 'text-[#33FF66]' : 'text-[#FF6247]'
                    }`}
                  >
                    {entry.ok ? 'OK' : 'ERR'} · {entry.durationMs}ms
                  </span>
                </div>
                {entry.ok ? (
                  <pre className="muthur-scroll max-h-48 overflow-auto border-l-2 border-[#1C5C31] bg-[#050D08] p-2 text-[11px] leading-snug text-[#9EF7B8]">
                    {JSON.stringify(entry.result, null, 2)}
                  </pre>
                ) : (
                  <div className="border-l-2 border-[#FF3318] bg-[#400C08]/70 px-2 py-1 text-[11px] text-[#FF8A75]">
                    {entry.error}
                  </div>
                )}
              </div>
            ))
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
          <label htmlFor="muthur-cli-input" className="shrink-0 font-display text-xs font-bold text-[#33FF66]">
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
            <h2 className="font-display text-xs font-bold tracking-[0.16em] text-[#52B872] uppercase">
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
          <ul className="muthur-scroll max-h-36 space-y-1 border border-[#1C5C31]/60 bg-[#030805] p-2.5 font-mono text-[11px]">
            {[...statusLogs].reverse().map((log) => (
              <li key={log.id} className="flex items-start gap-2">
                <span className="shrink-0 tabular-nums text-[#4E8A62]">
                  {formatClockTime(log.timestamp)}
                </span>
                <span
                  className={`shrink-0 font-semibold ${
                    log.level === 'error'
                      ? 'text-[#FF6247]'
                      : log.level === 'warn'
                        ? 'text-[#FFB000]'
                        : log.level === 'success'
                          ? 'text-[#33FF66]'
                          : 'text-[#52B872]'
                  }`}
                >
                  [{log.source}]
                </span>
                <span className="break-words text-[#9EF7B8]">{log.message}</span>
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
          setConfirmWipeOpen(false);
          void triggerRescan('wipecache');
        }}
        onCancel={() => setConfirmWipeOpen(false)}
      />
    </div>
  );
};

const StatCard: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="border border-[#1C5C31]/60 bg-[#030805] px-3 py-2">
    <dt className="text-[10px] tracking-widest text-[#4E8A62] uppercase">{label}</dt>
    <dd className="mt-0.5 truncate font-display text-sm font-bold tabular-nums text-[#9EF7B8]">
      {value}
    </dd>
  </div>
);
