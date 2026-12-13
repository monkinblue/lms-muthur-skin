import { describe, expect, it } from 'vitest';
import {
  buildSyncGroups,
  captureRoomPreset,
  computeProportionalGroupVolumes,
  getSyncedMemberIds,
  planGroupAll,
  planLeaderSwitch,
  planPresetSyncOperations,
  planToggleSyncMember,
  planUngroupAll,
} from '../src/lms/syncMath';
import type { Player, RoomPreset } from '../src/lms/types';

function makePlayer(overrides: Partial<Player> & { id: string; name: string }): Player {
  return {
    model: 'squeezelite',
    modelName: 'Squeezelite',
    ip: '10.19.79.10',
    connected: true,
    power: true,
    isPlaying: false,
    mode: 'stop',
    volume: 50,
    muted: false,
    syncMaster: null,
    syncSlaves: [],
    canPowerOff: true,
    ...overrides,
  };
}

describe('Multi-Room Sync Topology, Proportional Volume & Room Presets', () => {
  it('merges synced players case-insensitively and picks the root playing leader', () => {
    const players: Player[] = [
      makePlayer({
        id: 'aa:bb:cc:00:00:01',
        name: 'Bridge Deck',
        isPlaying: true,
        mode: 'play',
        volume: 60,
        syncSlaves: ['AA:BB:CC:00:00:02', 'aa:bb:cc:00:00:03'],
      }),
      makePlayer({
        id: 'aa:bb:cc:00:00:02',
        name: 'Medbay',
        isPlaying: true,
        mode: 'play',
        volume: 40,
        syncMaster: 'aa:bb:cc:00:00:01',
      }),
      makePlayer({
        id: 'aa:bb:cc:00:00:03',
        name: 'Galley',
        isPlaying: true,
        mode: 'play',
        volume: 50,
        syncMaster: 'aa:bb:cc:00:00:01',
      }),
      makePlayer({
        id: 'aa:bb:cc:00:00:04',
        name: 'Hypersleep',
        isPlaying: false,
        mode: 'stop',
        volume: 30,
      }),
    ];

    const groups = buildSyncGroups(players, 'aa:bb:cc:00:00:01');
    expect(groups).toHaveLength(2);

    const cluster = groups[0];
    expect(cluster.isGroup).toBe(true);
    expect(cluster.leader.id).toBe('aa:bb:cc:00:00:01');
    expect(cluster.members.map((m) => m.name)).toEqual(['Bridge Deck', 'Galley', 'Medbay']);
    expect(cluster.averageVolume).toBe(50);

    expect(groups[1].isGroup).toBe(false);
    expect(groups[1].leader.name).toBe('Hypersleep');
  });

  it('plans toggle sync/unsync preserving leader playback and leader switching cleanly', () => {
    const players: Player[] = [
      makePlayer({
        id: 'p1',
        name: 'Bridge',
        isPlaying: true,
        mode: 'play',
        syncSlaves: ['p2'],
      }),
      makePlayer({ id: 'p2', name: 'Medbay', syncMaster: 'p1' }),
      makePlayer({ id: 'p3', name: 'Engineering' }),
    ];

    // Adding p3 to p1 keeps p1 as leader -> [p1, ['sync', p3]]
    const addPlan = planToggleSyncMember(players, 'p1', 'p3');
    expect(addPlan.toSync).toEqual([{ leaderPlayerId: 'p1', joiningPlayerId: 'p3' }]);
    expect(addPlan.toUnsync).toEqual([]);

    // Removing p2 from p1 -> [p2, ['sync', '-']]
    const removePlan = planToggleSyncMember(players, 'p1', 'p2');
    expect(removePlan.toUnsync).toEqual(['p2']);
    expect(removePlan.toSync).toEqual([]);

    // Switching leader from p1 to p2 preserves active synchronized playback (non-disruptive)
    const switchPlan = planLeaderSwitch(players, ['p1', 'p2'], 'p2');
    expect(switchPlan.effectiveLeaderId).toBe('p2');
    expect(switchPlan.toUnsync).toEqual([]);
    expect(switchPlan.toSync).toEqual([]);

    // Promoting standalone p3 to lead [p1, p2, p3] syncs members onto p3 without unsyncing them first
    const promoteStandalone = planLeaderSwitch(players, ['p1', 'p2', 'p3'], 'p3');
    expect(promoteStandalone.effectiveLeaderId).toBe('p3');
    expect(promoteStandalone.toUnsync).toEqual([]);
    expect(promoteStandalone.toSync).toEqual([
      { leaderPlayerId: 'p3', joiningPlayerId: 'p1' },
      { leaderPlayerId: 'p3', joiningPlayerId: 'p2' },
    ]);

    // buildSyncGroups honors preferredLeaderIds so logical leader reassignment reflects in UI
    const preferredGroups = buildSyncGroups(players, 'p1', new Set(['p2']));
    const syncedCluster = preferredGroups.find((g) => g.isGroup);
    expect(syncedCluster?.leader.id).toBe('p2');
  });

  it('plans Group All and Ungroup All operations cleanly', () => {
    const players: Player[] = [
      makePlayer({
        id: 'p1',
        name: 'Bridge',
        isPlaying: true,
        mode: 'play',
        syncSlaves: ['p2'],
      }),
      makePlayer({ id: 'p2', name: 'Medbay', syncMaster: 'p1' }),
      makePlayer({ id: 'p3', name: 'Engineering' }),
      makePlayer({ id: 'p4', name: 'Shuttle', connected: false }),
    ];

    const groupAll = planGroupAll(players, 'p1');
    expect(groupAll.effectiveLeaderId).toBe('p1');
    expect(groupAll.toSync).toEqual([{ leaderPlayerId: 'p1', joiningPlayerId: 'p3' }]);
    expect(groupAll.missingIds).toEqual(['p4']);

    const ungroupAll = planUngroupAll(players);
    // Leader p1 keeps playing; follower p2 detaches
    expect(ungroupAll.toUnsync).toEqual(['p2']);
  });

  it('scales group volumes proportionally while preserving relative room offsets', () => {
    const base = { bridge: 60, medbay: 30 }; // average = 45

    // Downward scaling by 50%
    expect(computeProportionalGroupVolumes(base, 22.5)).toEqual({
      bridge: 30,
      medbay: 15,
    });

    // Extremes 0 and 100
    expect(computeProportionalGroupVolumes(base, 0)).toEqual({ bridge: 0, medbay: 0 });
    expect(computeProportionalGroupVolumes(base, 100)).toEqual({ bridge: 100, medbay: 100 });

    // Upward scaling preserves relative ordering (bridge > medbay)
    const up = computeProportionalGroupVolumes(base, 72.5);
    expect(up.bridge).toBeGreaterThan(60);
    expect(up.medbay).toBeGreaterThan(30);
    expect(up.bridge).toBeGreaterThan(up.medbay);

    // Recovering from all-zero base raises uniformly
    expect(computeProportionalGroupVolumes({ bridge: 0, medbay: 0 }, 40)).toEqual({
      bridge: 40,
      medbay: 40,
    });

    // Excludes muted members so nudging master UP never slashes unmuted rooms or unmutes muted ones
    const mixedBase = { bridge: 50, medbay: 50, galley: 80 };
    const withMutedGalley = computeProportionalGroupVolumes(mixedBase, 60, ['GALLEY']);
    expect(withMutedGalley).toEqual({ bridge: 60, medbay: 60 });
    expect('galley' in withMutedGalley).toBe(false);

    // buildSyncGroups averageVolume ignores muted rooms unless all rooms are muted
    const groupPlayers: Player[] = [
      makePlayer({ id: 'p1', name: 'Bridge', volume: 40, muted: false, syncSlaves: ['p2'] }),
      makePlayer({ id: 'p2', name: 'Galley', volume: 90, muted: true, syncMaster: 'p1' }),
    ];
    const [group] = buildSyncGroups(groupPlayers, 'p1');
    expect(group.averageVolume).toBe(40);
    expect(group.allMuted).toBe(false);
  });

  it('captures and applies room presets with leader-first sync ordering and offline tracking', () => {
    const players: Player[] = [
      makePlayer({
        id: 'p1',
        name: 'Bridge',
        volume: 64,
        isPlaying: true,
        mode: 'play',
        syncSlaves: ['p2'],
      }),
      makePlayer({ id: 'p2', name: 'Medbay', volume: 48, syncMaster: 'p1' }),
      makePlayer({ id: 'p3', name: 'Engineering', volume: 70 }),
      makePlayer({ id: 'p4', name: 'Airlock', connected: false }),
    ];

    const captured = captureRoomPreset('Deck Alpha', players, 'p1', {
      includeVolumes: true,
      id: 'preset-alpha',
      now: 1000,
    });
    expect(captured).toEqual({
      id: 'preset-alpha',
      name: 'Deck Alpha',
      leaderId: 'p1',
      memberIds: ['p1', 'p2'],
      memberVolumes: { p1: 64, p2: 48 },
      createdAt: 1000,
    });

    const preset: RoomPreset = {
      id: 'preset-2',
      name: 'Bridge + Engineering',
      leaderId: 'p1',
      memberIds: ['p1', 'p3', 'p4'],
      createdAt: 2000,
    };

    expect(Array.from(getSyncedMemberIds(players, 'p1')).sort()).toEqual(['p1', 'p2']);

    const plan = planPresetSyncOperations(players, preset);
    expect(plan.effectiveLeaderId).toBe('p1');
    expect(plan.toUnsync).toEqual(['p2']);
    expect(plan.toSync).toEqual([{ leaderPlayerId: 'p1', joiningPlayerId: 'p3' }]);
    expect(plan.missingIds).toEqual(['p4']);
  });
});
