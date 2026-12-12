import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Disc3,
  Link2,
  ListMusic,
  Terminal,
} from 'lucide-react';
import {
  BootSequenceOverlay,
  CrtMonitorShell,
  ScreensaverTelemetry,
} from '@/components/crt';
import {
  ConnectionBanner,
  SettingsDialog,
  ToastAnnouncer,
  TopTelemetryBar,
  TransportBar,
  type DeckTabId,
} from '@/components/deck';
import {
  CommandView,
  QueueView,
  SyncMatrixView,
  TerminalOpsView,
  VaultView,
} from '@/views';
import { useLms } from '@/state';

interface DeckTabConfig {
  id: DeckTabId;
  keyNum: string;
  label: string;
  shortLabel: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

const DECK_TABS: DeckTabConfig[] = [
  { id: 'command', keyNum: '1', label: 'COMMAND DECK', shortLabel: 'DECK', Icon: Activity },
  { id: 'vault', keyNum: '2', label: 'MUSIC VAULT', shortLabel: 'VAULT', Icon: Disc3 },
  { id: 'sync', keyNum: '3', label: 'SYNC MATRIX', shortLabel: 'SYNC', Icon: Link2 },
  { id: 'queue', keyNum: '4', label: 'PLAY QUEUE', shortLabel: 'QUEUE', Icon: ListMusic },
  { id: 'ops', keyNum: '5', label: 'TERMINAL OPS', shortLabel: 'OPS', Icon: Terminal },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export default function App() {
  const {
    connectionStatus,
    isDemoMode,
    rescanProgress,
    serverStatus,
    activePlayer,
    activeGroup,
    status,
    elapsedTime,
    preferences,
    updatePreferences,
    screensaverActive,
    engageScreensaver,
    dismissScreensaver,
    playbackControl,
    seek,
    setMute,
    setGroupMute,
  } = useLms();

  const [activeTab, setActiveTab] = useState<DeckTabId>('command');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [bootActive, setBootActive] = useState<boolean>(() => preferences.bootSequence);

  const handleCompleteBoot = useCallback(() => {
    setBootActive(false);
  }, []);

  const handleDisableFutureBoot = useCallback(() => {
    updatePreferences({ bootSequence: false });
    setBootActive(false);
  }, [updatePreferences]);

  const handleReplayBoot = useCallback(() => {
    setBootActive(true);
  }, []);

  const alertState = useMemo<'normal' | 'amber' | 'red'>(() => {
    if (!isDemoMode && (connectionStatus === 'error' || connectionStatus === 'disconnected')) {
      return 'red';
    }
    if (
      isDemoMode ||
      rescanProgress?.rescanning ||
      serverStatus?.libraryStats.scanning ||
      connectionStatus === 'connecting'
    ) {
      return 'amber';
    }
    return 'normal';
  }, [
    connectionStatus,
    isDemoMode,
    rescanProgress?.rescanning,
    serverStatus?.libraryStats.scanning,
  ]);

  const statusLedActive =
    isDemoMode || connectionStatus === 'connected' || Boolean(activePlayer?.power);

  // Global keyboard shortcuts (strictly guarded against form inputs, open <dialog>, boot & screensaver)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (bootActive || screensaverActive) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;
      if (isEditableElement(e.target)) return;

      const targetEl = e.target instanceof HTMLElement ? e.target : null;

      // Space: Play / Pause (do not hijack Space when user is activating a focused button or link)
      if (e.code === 'Space' || e.key === ' ') {
        if (targetEl && (targetEl.tagName === 'BUTTON' || targetEl.tagName === 'A')) {
          return;
        }
        e.preventDefault();
        if (activePlayer) {
          void playbackControl('toggle');
        }
        return;
      }

      // ArrowLeft / ArrowRight: Seek ±10s
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const duration = status?.duration ?? status?.currentTrack?.duration ?? 0;
        if (!activePlayer || duration <= 0) return;
        e.preventDefault();
        const delta = e.key === 'ArrowLeft' ? -10 : 10;
        const targetSec = Math.max(0, Math.min(duration, Math.round(elapsedTime + delta)));
        void seek(targetSec);
        return;
      }

      // M: Mute toggle (group-aware when synced)
      if (e.key === 'm' || e.key === 'M') {
        if (!activePlayer) return;
        e.preventDefault();
        if (activeGroup && activeGroup.isGroup && activeGroup.members.length > 1) {
          void setGroupMute(
            activeGroup.members.map((m) => m.id),
            !activeGroup.allMuted,
          );
        } else {
          void setMute('toggle');
        }
        return;
      }

      // S: Engage Telemetry Screensaver
      if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        engageScreensaver();
        return;
      }

      // 1-5: Switch Command Deck tabs
      const tabByKey = DECK_TABS.find((t) => t.keyNum === e.key);
      if (tabByKey) {
        e.preventDefault();
        setActiveTab(tabByKey.id);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeGroup,
    activePlayer,
    bootActive,
    elapsedTime,
    engageScreensaver,
    playbackControl,
    screensaverActive,
    seek,
    setGroupMute,
    setMute,
    status?.currentTrack?.duration,
    status?.duration,
  ]);

  const queueCount = status?.playlistTracks ?? 0;
  const syncedRoomsCount = activeGroup?.isGroup ? activeGroup.members.length : 0;

  return (
    <>
      <CrtMonitorShell
        bezelEnabled={preferences.bezelFrame}
        crtEffectsEnabled={preferences.crtEffects}
        alertState={alertState}
        statusLedActive={statusLedActive}
      >
        <div
          className={
            preferences.bezelFrame
              ? 'flex h-[100dvh] flex-col overflow-hidden md:h-auto md:min-h-0 md:flex-1'
              : 'flex h-[100dvh] flex-col overflow-hidden'
          }
        >
          {/* Top Telemetry Header Landmark */}
          <TopTelemetryBar
            onOpenSettings={() => setSettingsOpen(true)}
            onNavigateTab={setActiveTab}
          />

          {/* Diagnostic Connection / Simulation Mode Banner */}
          <ConnectionBanner />

          {/* Command Deck Tab Navigation Landmark */}
          <nav
            aria-label="Command Deck"
            className="grid shrink-0 grid-cols-5 gap-1 border-b border-[#1C5C31] bg-[#030805] px-1.5 py-1 sm:flex sm:items-center sm:gap-1.5 sm:overflow-x-auto sm:px-4 sm:py-1.5"
          >
            {DECK_TABS.map(({ id, keyNum, label, shortLabel, Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`muthur-btn inline-flex min-w-0 shrink-0 items-center justify-center gap-1 px-1 py-1.5 text-[10px] font-semibold tracking-normal uppercase sm:gap-1.5 sm:px-3 sm:text-[11px] sm:tracking-wider ${
                    isActive ? 'muthur-btn-primary' : 'muthur-btn-ghost'
                  }`}
                >
                  <span className="hidden text-[10px] opacity-70 md:inline">[{keyNum}]</span>
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />
                  <span className="hidden sm:inline">{label}</span>
                  <span className="truncate sm:hidden">{shortLabel}</span>
                  {id === 'queue' && queueCount > 0 && (
                    <span className="hidden border border-current/40 px-1 py-0 text-[9px] tabular-nums sm:inline">
                      {queueCount}
                    </span>
                  )}
                  {id === 'sync' && syncedRoomsCount > 1 && (
                    <span className="hidden border border-[#4CEEFF]/70 bg-[#05181C] px-1 py-0 text-[9px] tabular-nums text-[#4CEEFF] sm:inline">
                      x{syncedRoomsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Scrollable Primary Workspace Landmark */}
          <main className="muthur-scroll min-h-0 flex-1 p-3 sm:p-4">
            <div className="mx-auto w-full max-w-[92rem]">
              {activeTab === 'command' && <CommandView onNavigateTab={setActiveTab} />}
              {activeTab === 'vault' && <VaultView />}
              {activeTab === 'sync' && <SyncMatrixView />}
              {activeTab === 'queue' && <QueueView />}
              {activeTab === 'ops' && <TerminalOpsView />}
            </div>
          </main>

          {/* Persistent Bottom Transport Bar Landmark (<footer>) */}
          <TransportBar onNavigateTab={setActiveTab} />
        </div>
      </CrtMonitorShell>

      {/* Centralized Polite Toast Announcer */}
      <ToastAnnouncer />

      {/* Native <dialog> Settings Modal */}
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onReplayBoot={handleReplayBoot}
      />

      {/* Optional Skippable Boot Sequence Overlay */}
      <BootSequenceOverlay
        active={bootActive}
        onComplete={handleCompleteBoot}
        onDisableFuture={handleDisableFutureBoot}
      />

      {/* Full-Viewport Ambient Live Telemetry Screensaver */}
      <ScreensaverTelemetry active={screensaverActive} onDismiss={dismissScreensaver} />
    </>
  );
}
