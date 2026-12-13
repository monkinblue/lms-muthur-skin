import type { Player, RoomPreset, SyncGroup, SyncOperationPlan } from './types';

function normId(id: string | null | undefined): string {
  return (id ?? '').trim().toLowerCase();
}

/**
 * Builds connected multi-room sync clusters from LMS `syncMaster` & `syncSlaves` metadata
 * using case-insensitive MAC/playerId matching.
 */
export function buildSyncGroups(
  players: Player[],
  activePlayerId: string | null,
  preferredLeaderIds?: ReadonlySet<string> | string[],
): SyncGroup[] {
  if (players.length === 0) {
    return [];
  }

  const preferredSet = new Set<string>();
  if (preferredLeaderIds) {
    for (const id of preferredLeaderIds) {
      const n = normId(id);
      if (n) preferredSet.add(n);
    }
  }

  const byNorm = new Map<string, Player>();
  for (const player of players) {
    byNorm.set(normId(player.id), player);
  }

  const adj = new Map<string, Set<string>>();
  const masterVotes = new Map<string, number>();

  for (const player of players) {
    const key = normId(player.id);
    if (!adj.has(key)) adj.set(key, new Set());
  }

  const link = (a: string, b: string) => {
    if (!a || !b || a === b) return;
    if (!byNorm.has(a) || !byNorm.has(b)) return;
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };

  for (const player of players) {
    const key = normId(player.id);
    const masterKey = normId(player.syncMaster);
    if (masterKey && masterKey !== key && byNorm.has(masterKey)) {
      link(key, masterKey);
      masterVotes.set(masterKey, (masterVotes.get(masterKey) ?? 0) + 1);
    }
    for (const slave of player.syncSlaves) {
      const slaveKey = normId(slave);
      if (slaveKey && slaveKey !== key && byNorm.has(slaveKey)) {
        link(key, slaveKey);
        masterVotes.set(key, (masterVotes.get(key) ?? 0) + 1);
      }
    }
  }

  const visited = new Set<string>();
  const activeNorm = normId(activePlayerId);
  const groups: SyncGroup[] = [];

  for (const player of players) {
    const startKey = normId(player.id);
    if (visited.has(startKey)) continue;

    // BFS connected component
    const componentKeys: string[] = [];
    const queue: string[] = [startKey];
    visited.add(startKey);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      componentKeys.push(curr);
      const neighbors = adj.get(curr);
      if (neighbors) {
        for (const next of neighbors) {
          if (!visited.has(next)) {
            visited.add(next);
            queue.push(next);
          }
        }
      }
    }

    const componentPlayers = componentKeys
      .map((k) => byNorm.get(k)!)
      .filter(Boolean);

    // Deterministic leader selection:
    // 0. User-selected non-disruptive preferred leader override (if any)
    // 1. Root LMS master (no external syncMaster)
    // 2. Highest master votes
    // 3. Currently playing
    // 4. Active player
    // 5. Connected player, then alphabetical
    const ranked = [...componentPlayers].sort((a, b) => {
      const aNorm = normId(a.id);
      const bNorm = normId(b.id);
      const aPreferred = preferredSet.has(aNorm);
      const bPreferred = preferredSet.has(bNorm);
      if (aPreferred !== bPreferred) return aPreferred ? -1 : 1;

      const aMasterVotes = masterVotes.get(aNorm) ?? 0;
      const bMasterVotes = masterVotes.get(bNorm) ?? 0;

      const aIsRootMaster = !a.syncMaster || normId(a.syncMaster) === aNorm;
      const bIsRootMaster = !b.syncMaster || normId(b.syncMaster) === bNorm;
      if (aIsRootMaster !== bIsRootMaster) return aIsRootMaster ? -1 : 1;

      if (aMasterVotes !== bMasterVotes) return bMasterVotes - aMasterVotes;
      if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
      if ((aNorm === activeNorm) !== (bNorm === activeNorm)) {
        return aNorm === activeNorm ? -1 : 1;
      }
      if (a.connected !== b.connected) return a.connected ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    const leader = ranked[0];
    const followers = ranked.slice(1).sort((a, b) => a.name.localeCompare(b.name));
    const members = [leader, ...followers];

    // Exclude muted members from averageVolume so nudging master UP never slashes unmuted rooms
    const unmutedMembers = members.filter((m) => !m.muted);
    const avgVol =
      unmutedMembers.length > 0
        ? Math.round(
            unmutedMembers.reduce((sum, m) => sum + m.volume, 0) / unmutedMembers.length,
          )
        : 0;
    const allMuted = members.every((m) => m.muted || m.volume === 0);
    const isPlaying = members.some((m) => m.isPlaying || m.mode === 'play');
    const anyPowerOn = members.some((m) => m.power);

    groups.push({
      id: members.map((m) => normId(m.id)).sort().join('|'),
      leader,
      members,
      isGroup: members.length > 1,
      averageVolume: avgVol,
      allMuted,
      isPlaying,
      anyPowerOn,
    });
  }

  return groups.sort((a, b) => {
    const aHasActive = a.members.some((m) => normId(m.id) === activeNorm);
    const bHasActive = b.members.some((m) => normId(m.id) === activeNorm);
    if (aHasActive !== bHasActive) return aHasActive ? -1 : 1;
    if (a.isPlaying !== b.isPlaying) return a.isPlaying ? -1 : 1;
    if (a.isGroup !== b.isGroup) return a.isGroup ? -1 : 1;
    if (a.leader.connected !== b.leader.connected) return a.leader.connected ? -1 : 1;
    return a.leader.name.localeCompare(b.leader.name);
  });
}

/**
 * Returns the canonical player IDs currently synced with `playerId` (always includes `playerId`
 * when found in `players`).
 */
export function getSyncedMemberIds(players: Player[], playerId: string | null): Set<string> {
  const result = new Set<string>();
  if (!playerId) return result;
  const targetNorm = normId(playerId);
  const groups = buildSyncGroups(players, playerId);
  const matching = groups.find((g) => g.members.some((m) => normId(m.id) === targetNorm));
  if (matching) {
    for (const member of matching.members) {
      result.add(member.id);
    }
  } else {
    const direct = players.find((p) => normId(p.id) === targetNorm);
    if (direct) result.add(direct.id);
  }
  return result;
}

/**
 * Plans the minimal LMS sync/unsync commands to add or remove `memberId` relative to `leaderId`
 * while ALWAYS preserving `leaderId`'s playback state and queue (`[leaderId, ['sync', joiningId]]`).
 */
export function planToggleSyncMember(
  players: Player[],
  leaderId: string,
  memberId: string,
): SyncOperationPlan {
  const leader = players.find((p) => normId(p.id) === normId(leaderId));
  const member = players.find((p) => normId(p.id) === normId(memberId));
  if (!leader || !member || normId(leader.id) === normId(member.id)) {
    return { effectiveLeaderId: leader?.id ?? null, toUnsync: [], toSync: [], missingIds: [] };
  }

  const currentMembers = getSyncedMemberIds(players, leader.id);
  const alreadySynced = Array.from(currentMembers).some(
    (id) => normId(id) === normId(member.id),
  );

  if (alreadySynced) {
    return {
      effectiveLeaderId: leader.id,
      toUnsync: [member.id],
      toSync: [],
      missingIds: [],
    };
  }

  return {
    effectiveLeaderId: leader.id,
    toUnsync: [],
    toSync: [{ leaderPlayerId: leader.id, joiningPlayerId: member.id }],
    missingIds: [],
  };
}

/**
 * Plans promoting `newLeaderId` to group leader WITHOUT destructively unsyncing or
 * stopping active synchronized members. Any member already synced with `newLeaderId`
 * continues playing uninterrupted; only members outside `newLeaderId`'s current sync
 * group are synced onto `newLeaderId` via `[newLeaderId, ['sync', memberId]]`.
 */
export function planLeaderSwitch(
  players: Player[],
  currentGroupMemberIds: string[],
  newLeaderId: string,
): SyncOperationPlan {
  const byNorm = new Map<string, Player>();
  for (const player of players) {
    byNorm.set(normId(player.id), player);
  }

  const newLeader = byNorm.get(normId(newLeaderId));
  if (!newLeader || !newLeader.connected) {
    return {
      effectiveLeaderId: null,
      toUnsync: [],
      toSync: [],
      missingIds: [newLeaderId],
    };
  }

  const newLeaderNorm = normId(newLeader.id);
  const seen = new Set<string>([newLeaderNorm]);
  const followers: Player[] = [];
  const missingIds: string[] = [];

  for (const rawId of currentGroupMemberIds) {
    const n = normId(rawId);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    const p = byNorm.get(n);
    if (p && p.connected) {
      followers.push(p);
    } else {
      missingIds.push(rawId);
    }
  }

  // Never destructively unsync members already sharing synchronized playback with newLeader
  const currentLeaderGroup = getSyncedMemberIds(players, newLeader.id);
  const currentLeaderGroupNorms = new Set(Array.from(currentLeaderGroup).map(normId));

  const toSync = followers
    .filter((f) => !currentLeaderGroupNorms.has(normId(f.id)))
    .map((f) => ({
      leaderPlayerId: newLeader.id,
      joiningPlayerId: f.id,
    }));

  return {
    effectiveLeaderId: newLeader.id,
    toUnsync: [],
    toSync,
    missingIds,
  };
}

/**
 * Plans syncing every connected player onto `leaderId` (Group All / Ship-Wide Broadcast),
 * preserving `leaderId`'s playback and queue.
 */
export function planGroupAll(players: Player[], leaderId?: string | null): SyncOperationPlan {
  const connected = players.filter((p) => p.connected);
  if (connected.length === 0) {
    return { effectiveLeaderId: null, toUnsync: [], toSync: [], missingIds: [] };
  }

  const chosenLeader =
    (leaderId ? connected.find((p) => normId(p.id) === normId(leaderId)) : undefined) ??
    connected.find((p) => p.isPlaying) ??
    connected[0];

  const currentMembers = getSyncedMemberIds(players, chosenLeader.id);
  const currentNorms = new Set(Array.from(currentMembers).map(normId));
  const leaderNorm = normId(chosenLeader.id);

  const toSync: Array<{ leaderPlayerId: string; joiningPlayerId: string }> = [];
  for (const player of connected) {
    const pNorm = normId(player.id);
    if (pNorm === leaderNorm || currentNorms.has(pNorm)) continue;
    toSync.push({
      leaderPlayerId: chosenLeader.id,
      joiningPlayerId: player.id,
    });
  }

  return {
    effectiveLeaderId: chosenLeader.id,
    toUnsync: [],
    toSync,
    missingIds: players.filter((p) => !p.connected).map((p) => p.id),
  };
}

/**
 * Plans unsyncing every player that currently belongs to a multi-room sync group (Ungroup All).
 * Keeps each group's leader untouched so its current playback continues uninterrupted while
 * every follower detaches cleanly via `[followerId, ['sync', '-']]`.
 */
export function planUngroupAll(players: Player[]): SyncOperationPlan {
  const groups = buildSyncGroups(players, null);
  const toUnsync: string[] = [];

  for (const group of groups) {
    if (!group.isGroup) continue;
    for (const member of group.members.slice(1)) {
      toUnsync.push(member.id);
    }
  }

  return {
    effectiveLeaderId: null,
    toUnsync,
    toSync: [],
    missingIds: [],
  };
}

/**
 * Computes proportional individual member volumes for a Master Group Volume slider.
 * Preserves relative volume balance/offsets across unmuted rooms while remaining monotonic
 * from 0 to 100. Any IDs in `mutedIds` are excluded so muted rooms are never unmuted or
 * allowed to drag down unmuted room levels.
 */
export function computeProportionalGroupVolumes(
  baseVolumes: Record<string, number>,
  targetMasterVolume: number,
  mutedIds?: ReadonlySet<string> | string[],
): Record<string, number> {
  const mutedSet = new Set<string>();
  if (mutedIds) {
    for (const id of mutedIds) {
      const n = normId(id);
      if (n) mutedSet.add(n);
    }
  }

  const entries = Object.entries(baseVolumes).filter(([id]) => !mutedSet.has(normId(id)));
  if (entries.length === 0) return {};

  const target = Math.max(0, Math.min(100, targetMasterVolume));
  const clampedBase = entries.map(
    ([id, vol]) => [id, Math.max(0, Math.min(100, Number.isFinite(vol) ? vol : 0))] as const,
  );

  const baseAvg =
    clampedBase.reduce((sum, [, vol]) => sum + vol, 0) / clampedBase.length;

  const next: Record<string, number> = {};

  if (target <= 0) {
    for (const [id] of clampedBase) {
      next[id] = 0;
    }
    return next;
  }

  if (baseAvg <= 0) {
    const flat = Math.round(target);
    for (const [id] of clampedBase) {
      next[id] = flat;
    }
    return next;
  }

  if (target <= baseAvg) {
    const ratio = target / baseAvg;
    for (const [id, vol] of clampedBase) {
      next[id] = Math.max(0, Math.min(100, Math.round(vol * ratio)));
    }
    return next;
  }

  // Scale upward toward 100 while preserving proportional headroom & room offsets
  const headroom = Math.max(1, 100 - baseAvg);
  const factor = (target - baseAvg) / headroom;
  for (const [id, vol] of clampedBase) {
    next[id] = Math.max(0, Math.min(100, Math.round(vol + (100 - vol) * factor)));
  }
  return next;
}

/**
 * Captures a RoomPreset snapshot from the active sync group containing `leaderId`.
 */
export function captureRoomPreset(
  name: string,
  players: Player[],
  leaderId: string,
  options?: { includeVolumes?: boolean; id?: string; now?: number },
): RoomPreset | null {
  const trimmedName = name.trim();
  if (!trimmedName) return null;

  const groups = buildSyncGroups(players, leaderId);
  const leaderNorm = normId(leaderId);
  const group = groups.find((g) => g.members.some((m) => normId(m.id) === leaderNorm));
  if (!group) return null;

  const leader =
    group.members.find((m) => normId(m.id) === leaderNorm) ?? group.leader;
  const memberIds = [
    leader.id,
    ...group.members.filter((m) => normId(m.id) !== normId(leader.id)).map((m) => m.id),
  ];

  const memberVolumes = options?.includeVolumes
    ? Object.fromEntries(group.members.map((m) => [m.id, m.volume]))
    : undefined;

  const now = options?.now ?? Date.now();
  return {
    id: options?.id ?? `preset-${now}-${Math.random().toString(36).slice(2, 7)}`,
    name: trimmedName,
    leaderId: leader.id,
    memberIds,
    ...(memberVolumes ? { memberVolumes } : {}),
    createdAt: now,
  };
}

/**
 * Plans the minimal LMS sync/unsync commands to apply a saved RoomPreset while preserving
 * the preset leader's playback queue (`[leaderPlayerId, ['sync', joiningPlayerId]]`).
 */
export function planPresetSyncOperations(
  players: Player[],
  preset: RoomPreset,
): SyncOperationPlan {
  const byNorm = new Map<string, Player>();
  for (const player of players) {
    byNorm.set(normId(player.id), player);
  }

  const desiredConnected: Player[] = [];
  const missingIds: string[] = [];

  for (const rawId of preset.memberIds) {
    const found = byNorm.get(normId(rawId));
    if (found && found.connected) {
      if (!desiredConnected.some((p) => normId(p.id) === normId(found.id))) {
        desiredConnected.push(found);
      }
    } else {
      missingIds.push(rawId);
    }
  }

  if (desiredConnected.length === 0) {
    return { effectiveLeaderId: null, toUnsync: [], toSync: [], missingIds };
  }

  const preferredLeader = desiredConnected.find(
    (p) => normId(p.id) === normId(preset.leaderId),
  );
  const effectiveLeader = preferredLeader ?? desiredConnected[0];
  const effectiveLeaderNorm = normId(effectiveLeader.id);

  const desiredNormSet = new Set(desiredConnected.map((p) => normId(p.id)));
  const currentGroupIds = getSyncedMemberIds(players, effectiveLeader.id);
  const currentGroupNorms = new Set(Array.from(currentGroupIds).map(normId));

  // Unsync any room currently in the leader's group that isn't part of the preset
  const toUnsync: string[] = [];
  for (const memberId of currentGroupIds) {
    const mNorm = normId(memberId);
    if (mNorm !== effectiveLeaderNorm && !desiredNormSet.has(mNorm)) {
      toUnsync.push(memberId);
    }
  }

  // Sync every desired member (except leader) that isn't already in the leader's group
  const toSync: Array<{ leaderPlayerId: string; joiningPlayerId: string }> = [];
  for (const member of desiredConnected) {
    const mNorm = normId(member.id);
    if (mNorm === effectiveLeaderNorm) continue;
    if (!currentGroupNorms.has(mNorm)) {
      toSync.push({
        leaderPlayerId: effectiveLeader.id,
        joiningPlayerId: member.id,
      });
    }
  }

  return {
    effectiveLeaderId: effectiveLeader.id,
    toUnsync,
    toSync,
    missingIds,
  };
}
