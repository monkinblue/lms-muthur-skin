import React, { useEffect, useState } from 'react';
import {
  Activity,
  Link2,
  Moon,
  RefreshCw,
  Sliders,
  Speaker,
  Tv,
} from 'lucide-react';
import { formatSleepCountdown } from '@/lms/seekInterpolation';
import { useLms } from '@/state';

export type DeckTabId = 'command' | 'vault' | 'sync' | 'queue' | 'ops';

export interface TopTelemetryBarProps {
  onOpenSettings: () => void;
  onNavigateTab: (tab: DeckTabId) => void;
}

export const TopTelemetryBar: React.FC<TopTelemetryBarProps> = ({
  onOpenSettings,
  onNavigateTab,
}) => {
  const {
    connectionStatus,
    isDemoMode,
    serverStatus,
    rescanProgress,
    players,
    syncGroups,
    activePlayerId,
    activeGroup,
    status,
    selectPlayer,
    engageScreensaver,
  } = useLms();

  // Local 1s tick for sleep timer countdown smoothness between LMS status polls
  const [sleepTickSec, setSleepTickSec] = useState<number>(0);

  useEffect(() => {
    const baseSleep = status?.sleepRemainingSec ?? 0;
    const baseUpdatedAt = status?.updatedAt ?? Date.now();
    if (baseSleep <= 0) {
      setSleepTickSec(0);
      return;
    }

    const computeRemaining = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - baseUpdatedAt) / 1000));
      return Math.max(0, Math.round(baseSleep) - elapsed);
    };

    setSleepTickSec(computeRemaining());
    const timer = window.setInterval(() => {
      setSleepTickSec(computeRemaining());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status?.sleepRemainingSec, status?.updatedAt]);

  const isScanning = Boolean(
    rescanProgress?.rescanning || serverStatus?.libraryStats.scanning,
  );
  const scanPercent = rescanProgress?.percent;
  const scanStep = rescanProgress?.activeStep || serverStatus?.libraryStats.scanProgress;

  const linkBadge = (() => {
    if (isDemoMode) {
      return {
        label: 'SIM',
        dotClass: 'bg-[#FFB000] shadow-[0_0_8px_#FFB000]',
        textClass: 'text-[#FFB000] border-[#FFB000]/60 bg-[#361C04]/70',
      };
    }
    if (connectionStatus === 'connected') {
      return {
        label: 'LINK OK',
        dotClass: 'bg-[#33FF66] shadow-[0_0_8px_#33FF66]',
        textClass: 'text-[#33FF66] border-[#1C5C31] bg-[#07160D]',
      };
    }
    if (connectionStatus === 'connecting') {
      return {
        label: 'LINKING',
        dotClass: 'bg-[#FFB000]',
        textClass: 'text-[#FFB000] border-[#FFB000]/50 bg-[#361C04]/70',
      };
    }
    return {
      label: 'OFFLINE',
      dotClass: 'bg-[#FF3318] shadow-[0_0_8px_#FF3318]',
      textClass: 'text-[#FF6247] border-[#FF3318]/70 bg-[#400C08]/85',
    };
  })();

  const getPlayerSyncTag = (playerId: string): string => {
    const group = syncGroups.find((g) =>
      g.members.some((m) => m.id.toLowerCase() === playerId.toLowerCase()),
    );
    if (!group || !group.isGroup) return '';
    const isLeader = group.leader.id.toLowerCase() === playerId.toLowerCase();
    return isLeader
      ? ` [SYNC LEADER · ${group.members.length}]`
      : ` [SYNCED · ${group.members.length}]`;
  };

  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b border-[#1C5C31] bg-[#050D08] px-2.5 py-1.5 sm:gap-2 sm:px-4 sm:py-2">
      {/* Left: Terminal Identity + Server Link LED */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={() => onNavigateTab('command')}
          className="group flex min-w-0 items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#33FF66]"
          aria-label="MU-TH-UR 6000 Home — Command Deck"
        >
          <span
            className="flex h-7 w-7 shrink-0 items-center justify-center border border-[#33FF66]/70 bg-[#07160D] text-[#33FF66]"
            aria-hidden={true}
          >
            <Activity className="h-4 w-4" />
          </span>
          <div className="min-w-0 leading-tight">
            <div className="font-display text-sm font-bold tracking-[0.14em] text-[#33FF66] uppercase sm:text-base sm:tracking-[0.16em]">
              MU-TH-UR 6000
            </div>
            <div className="hidden text-[10px] tracking-[0.2em] text-[#52B872] uppercase md:block">
              INTERFACE 2037 // {serverStatus?.serverName?.toUpperCase() || 'LYRION CORE'}
            </div>
          </div>
        </button>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase ${linkBadge.textClass}`}
          title={
            isDemoMode
              ? 'Simulation core active'
              : serverStatus
                ? `LMS v${serverStatus.serverVersion}`
                : 'Connection state'
          }
        >
          <span
            className={`inline-block h-2 w-2 rounded-full ${linkBadge.dotClass}`}
            aria-hidden={true}
          />
          {linkBadge.label}
        </span>
      </div>

      {/* Center: Active Player Switcher + Sync Indicator (wraps to full width on < sm) */}
      <div className="flex min-w-0 basis-full items-center justify-start gap-2 sm:basis-auto sm:flex-1 sm:justify-center">
        <div className="flex w-full min-w-0 items-center gap-1.5 sm:max-w-xs md:max-w-sm">
          <Speaker className="h-3.5 w-3.5 shrink-0 text-[#52B872]" aria-hidden={true} />
          <label htmlFor="muthur-player-select" className="sr-only">
            Active LMS Player
          </label>
          <select
            id="muthur-player-select"
            value={activePlayerId ?? ''}
            onChange={(e) => {
              if (e.target.value) {
                selectPlayer(e.target.value);
              }
            }}
            disabled={players.length === 0}
            className="muthur-input min-w-0 flex-1 truncate py-1 pr-6 pl-2 text-xs font-semibold tracking-wide text-[#9EF7B8]"
          >
            {players.length === 0 ? (
              <option value="">NO PLAYERS DETECTED</option>
            ) : (
              players.map((player) => {
                const modeGlyph =
                  player.mode === 'play' ? '▶ ' : !player.power ? '⏻ ' : '■ ';
                const syncTag = getPlayerSyncTag(player.id);
                const offlineTag = player.connected ? '' : ' (OFFLINE)';
                return (
                  <option key={player.id} value={player.id}>
                    {modeGlyph}
                    {player.name}
                    {syncTag}
                    {offlineTag}
                  </option>
                );
              })
            )}
          </select>
        </div>

        {activeGroup && activeGroup.isGroup && (
          <button
            type="button"
            onClick={() => onNavigateTab('sync')}
            title="Active player is in a synchronized multi-room group. Open Sync Matrix."
            className="muthur-btn hidden shrink-0 items-center gap-1 border-[#4CEEFF]/60 bg-[#05181C] px-2 py-1 text-[10px] font-semibold tracking-wider text-[#4CEEFF] uppercase md:inline-flex"
          >
            <Link2 className="h-3 w-3" aria-hidden={true} />
            SYNC x{activeGroup.members.length}
          </button>
        )}
      </div>

      {/* Right: Telemetry Pills (Rescan, Sleep) + Screensaver + Settings */}
      <div className="flex w-full flex-wrap items-center justify-end gap-1.5 sm:w-auto">
        {isScanning && (
          <button
            type="button"
            onClick={() => onNavigateTab('ops')}
            className="muthur-btn muthur-btn-amber inline-flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold tracking-wider tabular-nums uppercase"
            title="Library scan in progress — open Terminal Ops for detailed progress"
          >
            <RefreshCw className="h-3 w-3 shrink-0" aria-hidden={true} />
            <span>
              SCAN{scanPercent !== undefined ? ` ${Math.round(scanPercent)}%` : ''}
            </span>
            {scanStep && (
              <span className="hidden max-w-[7rem] truncate lg:inline">· {scanStep}</span>
            )}
          </button>
        )}

        {sleepTickSec > 0 && (
          <button
            type="button"
            onClick={() => onNavigateTab('ops')}
            className="muthur-btn muthur-btn-amber inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold tracking-wider tabular-nums uppercase"
            title="Active sleep timer countdown — open Terminal Ops to adjust or cancel"
          >
            <Moon className="h-3 w-3 shrink-0" aria-hidden={true} />
            <span>SLEEP {formatSleepCountdown(sleepTickSec)}</span>
          </button>
        )}

        <button
          type="button"
          onClick={engageScreensaver}
          className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold tracking-wider uppercase sm:px-2.5 sm:text-[11px]"
          title="Engage Ambient Live Telemetry Display (Shortcut: S)"
        >
          <Tv className="h-3.5 w-3.5 text-[#33FF66]" aria-hidden={true} />
          <span>[TELEMETRY]</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-2 py-1 text-[10px] font-semibold tracking-wider uppercase sm:px-2.5 sm:text-[11px]"
          title="Display Optics, Screensaver & System Configuration"
        >
          <Sliders className="h-3.5 w-3.5" aria-hidden={true} />
          <span className="hidden sm:inline">[DISPLAY / SYS]</span>
          <span className="sm:hidden">[SYS]</span>
        </button>
      </div>
    </header>
  );
};
