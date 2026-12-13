import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Crown,
  Link2,
  Power,
  RefreshCw,
  Save,
  Speaker,
  Trash2,
  Unlink2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Player, SyncGroup } from '@/lms/types';
import { useLms } from '@/state';

const VOLUME_THROTTLE_MS = 85;

export const SyncMatrixView: React.FC = () => {
  const {
    players,
    syncGroups,
    activePlayer,
    activeGroup,
    status,
    preferences,
    selectPlayer,
    toggleRoomSync,
    switchGroupLeader,
    groupAllRooms,
    ungroupAllRooms,
    setGroupMasterVolume,
    setGroupMute,
    setVolume,
    setMute,
    setPower,
    saveRoomPreset,
    applyRoomPreset,
    deleteRoomPreset,
    refreshNow,
  } = useLms();

  const [groupAllLeaderId, setGroupAllLeaderId] = useState<string>('');
  const [presetName, setPresetName] = useState<string>('');
  const [includeVolumes, setIncludeVolumes] = useState<boolean>(true);
  const [presetLeaderId, setPresetLeaderId] = useState<string>('');

  const multiRoomGroups = useMemo(
    () => syncGroups.filter((g) => g.isGroup && g.members.length > 1),
    [syncGroups],
  );
  const standaloneGroups = useMemo(
    () => syncGroups.filter((g) => !g.isGroup || g.members.length <= 1),
    [syncGroups],
  );

  // Default leader for Group All & Sync-to-Leader actions
  const defaultLeaderId = useMemo(() => {
    if (activeGroup?.leader?.id) return activeGroup.leader.id;
    if (activePlayer?.id) return activePlayer.id;
    return players.find((p) => p.connected)?.id ?? players[0]?.id ?? '';
  }, [activeGroup, activePlayer, players]);

  useEffect(() => {
    if (!groupAllLeaderId || !players.some((p) => p.id === groupAllLeaderId)) {
      setGroupAllLeaderId(defaultLeaderId);
    }
    if (!presetLeaderId || !players.some((p) => p.id === presetLeaderId)) {
      setPresetLeaderId(defaultLeaderId);
    }
  }, [defaultLeaderId, groupAllLeaderId, players, presetLeaderId]);

  const effectiveLeaderPlayer = useMemo(
    () => players.find((p) => p.id === groupAllLeaderId) ?? activeGroup?.leader ?? activePlayer,
    [activeGroup, activePlayer, groupAllLeaderId, players],
  );

  const playerMap = useMemo(() => {
    const map = new Map<string, Player>();
    for (const p of players) {
      map.set(p.id.toLowerCase(), p);
    }
    return map;
  }, [players]);

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = presetName.trim();
    if (!cleaned) return;
    const saved = saveRoomPreset(cleaned, presetLeaderId || defaultLeaderId, includeVolumes);
    if (saved) {
      setPresetName('');
    }
  };

  const getTrackHintForPlayer = (player: Player): string | null => {
    if (!status?.currentTrack) return null;
    if (status.playerId.toLowerCase() === player.id.toLowerCase()) {
      return `${status.currentTrack.title} — ${status.currentTrack.artist}`;
    }
    if (
      activeGroup?.isGroup &&
      activeGroup.members.some((m) => m.id.toLowerCase() === player.id.toLowerCase())
    ) {
      return `${status.currentTrack.title} — ${status.currentTrack.artist}`;
    }
    return null;
  };

  return (
    <div className="space-y-4">
      {/* Global Multi-Room Toolbar */}
      <section className="muthur-panel space-y-3 p-4" aria-label="Multi-Room Sync Controls">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Link2 className="h-5 w-5 text-[#4CEEFF]" aria-hidden={true} />
            <div>
              <h1 className="font-display text-base font-bold tracking-[0.16em] text-p39-primary uppercase">
                MULTI-ROOM SYNC MATRIX
              </h1>
              <div className="text-xs tabular-nums text-p39-secondary">
                {players.length} PLAYERS · {multiRoomGroups.length} SYNC GROUP
                {multiRoomGroups.length === 1 ? '' : 'S'} · {standaloneGroups.length} STANDALONE
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="muthur-group-all-leader"
                className="text-[10px] font-semibold tracking-wider text-p39-secondary uppercase"
              >
                LEADER:
              </label>
              <select
                id="muthur-group-all-leader"
                value={groupAllLeaderId}
                onChange={(e) => setGroupAllLeaderId(e.target.value)}
                disabled={players.length === 0}
                className="muthur-input max-w-[12rem] py-1 pr-6 pl-2 text-xs font-semibold"
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={players.length < 2}
              onClick={() => void groupAllRooms(groupAllLeaderId || undefined)}
              className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden={true} />
              [GROUP ALL]
            </button>

            <button
              type="button"
              disabled={multiRoomGroups.length === 0}
              onClick={() => void ungroupAllRooms()}
              className="muthur-btn muthur-btn-amber inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold uppercase"
            >
              <Unlink2 className="h-3.5 w-3.5" aria-hidden={true} />
              [UNGROUP ALL]
            </button>

            <button
              type="button"
              onClick={() => void refreshNow()}
              className="muthur-btn muthur-btn-ghost inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold uppercase"
              title="Refresh room sync topology"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden={true} />
              <span className="hidden sm:inline">REFRESH</span>
            </button>
          </div>
        </div>
      </section>

      {players.length === 0 ? (
        <div className="muthur-panel px-4 py-10 text-center text-xs text-p39-secondary">
          No LMS players detected. Connect a player or engage Simulation Mode to test Multi-Room Sync.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Active Multi-Room Sync Groups */}
          {multiRoomGroups.map((group) => (
            <SyncGroupCard
              key={group.id}
              group={group}
              activePlayerId={activePlayer?.id ?? null}
              getTrackHint={getTrackHintForPlayer}
              onSelectPlayer={selectPlayer}
              onMakeLeader={(memberIds, newLeaderId) =>
                void switchGroupLeader(memberIds, newLeaderId)
              }
              onUnsyncMember={(leaderId, memberId) => void toggleRoomSync(leaderId, memberId)}
              onSetGroupMasterVolume={setGroupMasterVolume}
              onSetGroupMute={(memberIds, muted) => void setGroupMute(memberIds, muted)}
              onSetRoomVolume={(vol, playerId) => void setVolume(vol, playerId)}
              onToggleRoomMute={(playerId) => void setMute('toggle', playerId)}
              onToggleRoomPower={(power, playerId) => void setPower(power, playerId)}
            />
          ))}

          {/* Standalone Units */}
          {standaloneGroups.length > 0 && (
            <section className="muthur-panel space-y-3 p-4" aria-label="Standalone Players">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p39-border/60 pb-2">
                <h2 className="font-display text-xs font-bold tracking-[0.16em] text-p39-secondary uppercase">
                  STANDALONE UNITS ({standaloneGroups.length})
                </h2>
                {effectiveLeaderPlayer && (
                  <span className="text-[11px] text-p39-muted">
                    JOIN TARGET LEADER:{' '}
                    <strong className="text-p39-bright">{effectiveLeaderPlayer.name}</strong>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {standaloneGroups.map((group) => {
                  const player = group.leader;
                  const canSyncToLeader =
                    Boolean(effectiveLeaderPlayer) &&
                    effectiveLeaderPlayer!.id.toLowerCase() !== player.id.toLowerCase();
                  return (
                    <PlayerUnitRow
                      key={player.id}
                      player={player}
                      isActive={
                        Boolean(activePlayer) &&
                        activePlayer!.id.toLowerCase() === player.id.toLowerCase()
                      }
                      isLeader={false}
                      isInGroup={false}
                      trackHint={getTrackHintForPlayer(player)}
                      syncTargetName={canSyncToLeader ? effectiveLeaderPlayer!.name : null}
                      onSelect={() => selectPlayer(player.id)}
                      onSyncToLeader={() => {
                        if (effectiveLeaderPlayer) {
                          void toggleRoomSync(effectiveLeaderPlayer.id, player.id);
                        }
                      }}
                      onSetVolume={(v) => void setVolume(v, player.id)}
                      onToggleMute={() => void setMute('toggle', player.id)}
                      onTogglePower={() => void setPower(!player.power, player.id)}
                    />
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Local Room Presets */}
      <section className="muthur-panel space-y-3 p-4" aria-label="Local Room Presets">
        <div className="flex items-center gap-2 border-b border-p39-border/60 pb-2">
          <Bookmark className="h-4 w-4 text-[#FFB000]" aria-hidden={true} />
          <h2 className="font-display text-xs font-bold tracking-[0.16em] text-p39-primary uppercase">
            LOCAL ROOM SYNC PRESETS ({preferences.roomPresets.length})
          </h2>
        </div>

        <form
          onSubmit={handleSavePreset}
          className="flex flex-wrap items-end gap-2.5 border border-p39-border/60 bg-crt-bg p-3 text-xs"
        >
          <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
            <label
              htmlFor="muthur-preset-name"
              className="text-[10px] font-semibold tracking-wider text-p39-secondary uppercase"
            >
              PRESET NAME
            </label>
            <input
              id="muthur-preset-name"
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="e.g. ALL DECKS, BRIDGE + GALLEY..."
              className="muthur-input px-2.5 py-1.5 text-xs"
            />
          </div>

          <div className="flex min-w-[10rem] flex-col gap-1">
            <label
              htmlFor="muthur-preset-leader"
              className="text-[10px] font-semibold tracking-wider text-p39-secondary uppercase"
            >
              CAPTURE GROUP OF
            </label>
            <select
              id="muthur-preset-leader"
              value={presetLeaderId}
              onChange={(e) => setPresetLeaderId(e.target.value)}
              disabled={players.length === 0}
              className="muthur-input py-1.5 pr-6 pl-2 text-xs"
            >
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <label className="flex cursor-pointer items-center gap-2 py-1.5 text-xs text-p39-bright">
            <input
              type="checkbox"
              checked={includeVolumes}
              onChange={(e) => setIncludeVolumes(e.target.checked)}
              className="h-4 w-4 accent-[var(--p39-primary)]"
            />
            <span>Include Room Volumes</span>
          </label>

          <button
            type="submit"
            disabled={!presetName.trim() || players.length === 0}
            className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold uppercase"
          >
            <Save className="h-3.5 w-3.5" aria-hidden={true} />
            [SAVE PRESET]
          </button>
        </form>

        {preferences.roomPresets.length === 0 ? (
          <div className="border border-dashed border-p39-border/60 bg-crt-bg px-4 py-6 text-center text-xs text-p39-secondary">
            No local room presets saved yet. Group your desired rooms above and save a preset for one-click recall.
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {preferences.roomPresets.map((preset) => {
              const leaderName =
                playerMap.get(preset.leaderId.toLowerCase())?.name ?? preset.leaderId;
              const memberNames = preset.memberIds.map(
                (id) => playerMap.get(id.toLowerCase())?.name ?? id,
              );
              return (
                <li
                  key={preset.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 border border-p39-border/70 bg-crt-bg p-3 text-xs"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-p39-bright">
                        {preset.name}
                      </span>
                      {preset.memberVolumes && (
                        <span className="border border-p39-border bg-crt-panel-elev px-1.5 py-0.5 text-[9px] font-semibold text-p39-primary uppercase">
                          +VOLUMES
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-p39-secondary">
                      LEADER: <span className="text-[#FFB000]">{leaderName}</span> · ROOMS:{' '}
                      {memberNames.join(', ')}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void applyRoomPreset(preset.id)}
                      className="muthur-btn muthur-btn-primary px-2.5 py-1 text-[11px] font-semibold uppercase"
                    >
                      [APPLY]
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteRoomPreset(preset.id)}
                      aria-label={`Delete preset ${preset.name}`}
                      className="muthur-btn muthur-btn-danger inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold uppercase"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden={true} />
                      [DELETE]
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

interface SyncGroupCardProps {
  group: SyncGroup;
  activePlayerId: string | null;
  getTrackHint: (player: Player) => string | null;
  onSelectPlayer: (playerId: string) => void;
  onMakeLeader: (memberIds: string[], newLeaderId: string) => void;
  onUnsyncMember: (leaderId: string, memberId: string) => void;
  onSetGroupMasterVolume: (
    baseVolumes: Record<string, number>,
    targetMasterVolume: number,
  ) => Promise<void>;
  onSetGroupMute: (memberIds: string[], muted: boolean) => void;
  onSetRoomVolume: (volume: number, playerId: string) => void;
  onToggleRoomMute: (playerId: string) => void;
  onToggleRoomPower: (power: boolean, playerId: string) => void;
}

const SyncGroupCard: React.FC<SyncGroupCardProps> = ({
  group,
  activePlayerId,
  getTrackHint,
  onSelectPlayer,
  onMakeLeader,
  onUnsyncMember,
  onSetGroupMasterVolume,
  onSetGroupMute,
  onSetRoomVolume,
  onToggleRoomMute,
  onToggleRoomPower,
}) => {
  const [dragMaster, setDragMaster] = useState<number | null>(null);
  const baseVolumesRef = useRef<Record<string, number> | null>(null);
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingValRef = useRef<number | null>(null);
  const lastDispatchedRef = useRef<number | null>(null);
  const globalCleanupRef = useRef<(() => void) | null>(null);

  const detachGlobalListeners = useCallback(() => {
    globalCleanupRef.current?.();
    globalCleanupRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      detachGlobalListeners();
      if (throttleRef.current) clearTimeout(throttleRef.current);
    };
  }, [detachGlobalListeners]);

  const memberIds = useMemo(() => group.members.map((m) => m.id), [group.members]);

  const snapshotBaseVolumes = useCallback(() => {
    // Exclude muted members from proportional scaling baseline
    const snap: Record<string, number> = {};
    for (const m of group.members) {
      if (!m.muted) {
        snap[m.id] = m.volume;
      }
    }
    baseVolumesRef.current = snap;
  }, [group.members]);

  const flushMasterVolume = useCallback(
    (target: number) => {
      lastDispatchedRef.current = target;
      const snap =
        baseVolumesRef.current ??
        Object.fromEntries(group.members.filter((m) => !m.muted).map((m) => [m.id, m.volume]));
      void onSetGroupMasterVolume(snap, target);
    },
    [group.members, onSetGroupMasterVolume],
  );

  const handleMasterCommit = useCallback(() => {
    detachGlobalListeners();
    if (throttleRef.current) {
      clearTimeout(throttleRef.current);
      throttleRef.current = null;
    }
    if (pendingValRef.current !== null && pendingValRef.current !== lastDispatchedRef.current) {
      flushMasterVolume(pendingValRef.current);
    }
    pendingValRef.current = null;
    lastDispatchedRef.current = null;
    setDragMaster(null);
    baseVolumesRef.current = null;
  }, [detachGlobalListeners, flushMasterVolume]);

  const handleMasterPointerDown = () => {
    snapshotBaseVolumes();
    lastDispatchedRef.current = null;
    detachGlobalListeners();
    if (typeof window !== 'undefined') {
      const onGlobalEnd = () => handleMasterCommit();
      window.addEventListener('pointerup', onGlobalEnd, { once: true });
      window.addEventListener('pointercancel', onGlobalEnd, { once: true });
      globalCleanupRef.current = () => {
        window.removeEventListener('pointerup', onGlobalEnd);
        window.removeEventListener('pointercancel', onGlobalEnd);
      };
    }
  };

  const handleMasterFocus = () => {
    if (!baseVolumesRef.current) {
      snapshotBaseVolumes();
    }
  };

  const handleMasterChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Math.min(100, Math.max(0, Number(e.target.value)));
    if (!baseVolumesRef.current) {
      snapshotBaseVolumes();
    }
    setDragMaster(next);
    pendingValRef.current = next;
    if (!throttleRef.current) {
      throttleRef.current = setTimeout(() => {
        throttleRef.current = null;
        if (
          pendingValRef.current !== null &&
          pendingValRef.current !== lastDispatchedRef.current
        ) {
          const val = pendingValRef.current;
          pendingValRef.current = null;
          flushMasterVolume(val);
        }
      }, VOLUME_THROTTLE_MS);
    }
  };

  const displayedMaster = dragMaster !== null ? dragMaster : group.averageVolume;
  const sliderVal = group.allMuted && dragMaster === null ? 0 : displayedMaster;

  return (
    <section
      className="muthur-panel space-y-3 border-[#4CEEFF]/50 p-4"
      aria-label={`Sync group led by ${group.leader.name}`}
    >
      {/* Group Header & Proportional Master Gain */}
      <div className="flex flex-col gap-3 border-b border-p39-border/70 pb-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="border border-[#4CEEFF]/70 bg-[#05181C] px-2 py-0.5 text-[10px] font-bold tracking-widest text-[#4CEEFF] uppercase">
              SYNC GROUP · {group.members.length} ROOMS
            </span>
            <span className="inline-flex items-center gap-1 border border-[#FFB000]/70 bg-[#361C04]/80 px-2 py-0.5 text-[10px] font-bold tracking-wider text-[#FFB000] uppercase">
              <Crown className="h-3 w-3" aria-hidden={true} />
              LEADER: {group.leader.name}
            </span>
            {group.isPlaying && (
              <span className="text-[10px] font-semibold tracking-wider text-p39-primary uppercase">
                ▶ PLAYING
              </span>
            )}
          </div>
        </div>

        {/* Master Proportional Volume Control */}
        <div className="flex min-w-0 items-center gap-2.5 md:w-80">
          <button
            type="button"
            onClick={() => onSetGroupMute(memberIds, !group.allMuted)}
            aria-label={
              group.allMuted
                ? `Unmute all rooms in ${group.leader.name} group`
                : `Mute all rooms in ${group.leader.name} group`
            }
            aria-pressed={group.allMuted}
            className={`muthur-btn flex h-8 w-8 shrink-0 items-center justify-center p-0 ${
              group.allMuted ? 'muthur-btn-danger' : 'muthur-btn-ghost'
            }`}
          >
            {group.allMuted ? (
              <VolumeX className="h-4 w-4" aria-hidden={true} />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden={true} />
            )}
          </button>

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center justify-between text-[10px] font-semibold tracking-wider uppercase">
              <span className="text-[#4CEEFF]">MASTER GROUP GAIN</span>
              <span className="tabular-nums text-p39-bright">
                {group.allMuted ? 'MUTE' : `${Math.round(displayedMaster)}%`}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={Math.round(sliderVal)}
              aria-label={`Master proportional group volume for ${group.leader.name} sync group`}
              aria-valuetext={
                group.allMuted ? `${Math.round(displayedMaster)}% (Muted)` : `${Math.round(displayedMaster)}%`
              }
              onPointerDown={handleMasterPointerDown}
              onFocus={handleMasterFocus}
              onPointerUp={handleMasterCommit}
              onPointerCancel={handleMasterCommit}
              onBlur={handleMasterCommit}
              onChange={handleMasterChange}
              style={{ '--slider-progress': `${Math.round(sliderVal)}%` } as React.CSSProperties}
              className="muthur-range muthur-range-amber w-full"
            />
          </div>
        </div>
      </div>

      {/* Group Member Cards */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {group.members.map((member) => {
          const isLeader = member.id.toLowerCase() === group.leader.id.toLowerCase();
          return (
            <PlayerUnitRow
              key={member.id}
              player={member}
              isActive={
                Boolean(activePlayerId) &&
                activePlayerId!.toLowerCase() === member.id.toLowerCase()
              }
              isLeader={isLeader}
              isInGroup={true}
              trackHint={getTrackHint(member)}
              syncTargetName={null}
              onSelect={() => onSelectPlayer(member.id)}
              onMakeLeader={() => onMakeLeader(memberIds, member.id)}
              onUnsync={() => onUnsyncMember(group.leader.id, member.id)}
              onSetVolume={(v) => onSetRoomVolume(v, member.id)}
              onToggleMute={() => onToggleRoomMute(member.id)}
              onTogglePower={() => onToggleRoomPower(!member.power, member.id)}
            />
          );
        })}
      </div>
    </section>
  );
};

interface PlayerUnitRowProps {
  player: Player;
  isActive: boolean;
  isLeader: boolean;
  isInGroup: boolean;
  trackHint: string | null;
  syncTargetName: string | null;
  onSelect: () => void;
  onMakeLeader?: () => void;
  onUnsync?: () => void;
  onSyncToLeader?: () => void;
  onSetVolume: (volume: number) => void;
  onToggleMute: () => void;
  onTogglePower: () => void;
}

const PlayerUnitRow: React.FC<PlayerUnitRowProps> = ({
  player,
  isActive,
  isLeader,
  isInGroup,
  trackHint,
  syncTargetName,
  onSelect,
  onMakeLeader,
  onUnsync,
  onSyncToLeader,
  onSetVolume,
  onToggleMute,
  onTogglePower,
}) => {
  const [localVol, setLocalVol] = useState<number | null>(null);
  const throttleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<number | null>(null);
  const lastDispatchedRef = useRef<number | null>(null);
  const globalCleanupRef = useRef<(() => void) | null>(null);

  const detachGlobalListeners = useCallback(() => {
    globalCleanupRef.current?.();
    globalCleanupRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      detachGlobalListeners();
      if (throttleRef.current) clearTimeout(throttleRef.current);
    };
  }, [detachGlobalListeners]);

  const handleVolCommit = useCallback(() => {
    detachGlobalListeners();
    if (throttleRef.current) {
      clearTimeout(throttleRef.current);
      throttleRef.current = null;
    }
    if (pendingRef.current !== null && pendingRef.current !== lastDispatchedRef.current) {
      lastDispatchedRef.current = pendingRef.current;
      onSetVolume(pendingRef.current);
    }
    pendingRef.current = null;
    lastDispatchedRef.current = null;
    setLocalVol(null);
  }, [detachGlobalListeners, onSetVolume]);

  const handleVolPointerDown = () => {
    lastDispatchedRef.current = null;
    detachGlobalListeners();
    if (typeof window !== 'undefined') {
      const onGlobalEnd = () => handleVolCommit();
      window.addEventListener('pointerup', onGlobalEnd, { once: true });
      window.addEventListener('pointercancel', onGlobalEnd, { once: true });
      globalCleanupRef.current = () => {
        window.removeEventListener('pointerup', onGlobalEnd);
        window.removeEventListener('pointercancel', onGlobalEnd);
      };
    }
  };

  const handleVolChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = Math.min(100, Math.max(0, Number(e.target.value)));
    setLocalVol(next);
    pendingRef.current = next;
    if (!throttleRef.current) {
      throttleRef.current = setTimeout(() => {
        throttleRef.current = null;
        if (pendingRef.current !== null && pendingRef.current !== lastDispatchedRef.current) {
          const val = pendingRef.current;
          pendingRef.current = null;
          lastDispatchedRef.current = val;
          onSetVolume(val);
        }
      }, VOLUME_THROTTLE_MS);
    }
  };

  const displayedVol = localVol !== null ? localVol : player.volume;
  const effectiveVol = player.muted && localVol === null ? 0 : displayedVol;

  return (
    <article
      className={`flex flex-col gap-2.5 border p-3 text-xs ${
        isActive
          ? 'border-p39-primary/80 bg-crt-panel-elev'
          : 'border-p39-border/70 bg-crt-bg'
      }`}
    >
      {/* Top Info + Power & Sync Actions */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Speaker
              className={`h-3.5 w-3.5 shrink-0 ${
                player.mode === 'play'
                  ? 'text-p39-primary'
                  : player.power
                    ? 'text-p39-secondary'
                    : 'text-p39-muted'
              }`}
              aria-hidden={true}
            />
            <button
              type="button"
              onClick={onSelect}
              className="truncate text-left font-display text-sm font-bold text-p39-bright hover:text-p39-primary focus-visible:outline-2 focus-visible:outline-p39-primary"
              title="Select as active deck player"
            >
              {player.name}
            </button>
            {isActive && (
              <span className="border border-p39-primary/70 bg-crt-bg px-1.5 py-0.5 text-[9px] font-bold text-p39-primary uppercase">
                ACTIVE
              </span>
            )}
            {isLeader && (
              <span className="border border-[#FFB000]/70 bg-[#361C04]/80 px-1.5 py-0.5 text-[9px] font-bold text-[#FFB000] uppercase">
                LEADER
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] tabular-nums text-p39-secondary">
            <span>{player.modelName || player.model}</span>
            {player.ip && <span>· {player.ip}</span>}
            <span>· {player.mode.toUpperCase()}</span>
            {!player.connected && <span className="text-[#FF6247]">· OFFLINE</span>}
          </div>
          {trackHint && (
            <div className="mt-1 truncate text-[11px] text-p39-bright/85">▶ {trackHint}</div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {player.canPowerOff && (
            <button
              type="button"
              onClick={onTogglePower}
              aria-label={`Toggle power for ${player.name} (currently ${player.power ? 'on' : 'off'})`}
              aria-pressed={player.power}
              className={`muthur-btn flex h-7 w-7 items-center justify-center p-0 ${
                player.power ? 'muthur-btn-primary' : 'muthur-btn-ghost'
              }`}
              title={player.power ? 'Power: ON' : 'Power: OFF'}
            >
              <Power className="h-3.5 w-3.5" aria-hidden={true} />
            </button>
          )}

          {isInGroup ? (
            <>
              {!isLeader && onMakeLeader && (
                <button
                  type="button"
                  onClick={onMakeLeader}
                  className="muthur-btn muthur-btn-amber px-2 py-1 text-[10px] font-semibold uppercase"
                >
                  [MAKE LEADER]
                </button>
              )}
              {onUnsync && (
                <button
                  type="button"
                  onClick={onUnsync}
                  className="muthur-btn muthur-btn-ghost px-2 py-1 text-[10px] font-semibold uppercase"
                >
                  [UNSYNC]
                </button>
              )}
            </>
          ) : (
            syncTargetName &&
            onSyncToLeader && (
              <button
                type="button"
                onClick={onSyncToLeader}
                className="muthur-btn muthur-btn-primary px-2.5 py-1 text-[10px] font-semibold uppercase"
                title={`Sync ${player.name} to ${syncTargetName} preserving leader playback`}
              >
                [SYNC TO LEADER]
              </button>
            )
          )}
        </div>
      </div>

      {/* Individual Room Volume Slider + Mute */}
      <div className="flex items-center gap-2 border-t border-p39-border/45 pt-2">
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={player.muted ? `Unmute ${player.name}` : `Mute ${player.name}`}
          aria-pressed={player.muted}
          className={`muthur-btn flex h-7 w-7 shrink-0 items-center justify-center p-0 ${
            player.muted ? 'muthur-btn-danger' : 'muthur-btn-ghost'
          }`}
        >
          {player.muted ? (
            <VolumeX className="h-3.5 w-3.5" aria-hidden={true} />
          ) : (
            <Volume2 className="h-3.5 w-3.5" aria-hidden={true} />
          )}
        </button>

        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(effectiveVol)}
          aria-label={`${player.name} volume`}
          aria-valuetext={
            player.muted
              ? `${Math.round(displayedVol)}% (Muted)`
              : `${Math.round(displayedVol)}%`
          }
          onPointerDown={handleVolPointerDown}
          onChange={handleVolChange}
          onPointerUp={handleVolCommit}
          onPointerCancel={handleVolCommit}
          onBlur={handleVolCommit}
          style={{ '--slider-progress': `${Math.round(effectiveVol)}%` } as React.CSSProperties}
          className="muthur-range min-w-0 flex-1"
        />

        <span
          className={`w-10 shrink-0 text-right text-[11px] font-semibold tabular-nums ${
            player.muted ? 'text-[#FF6247]' : 'text-p39-bright'
          }`}
        >
          {player.muted ? 'MUTE' : `${Math.round(displayedVol)}%`}
        </span>
      </div>
    </article>
  );
};
