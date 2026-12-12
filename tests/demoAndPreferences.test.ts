import { describe, expect, it } from 'vitest';
import {
  DEMO_INITIAL_PLAYER_ID,
  DemoLmsApi,
  isDemoQueryParamEnabled,
} from '../src/lms/demoMock';
import { computeReconnectDelayMs } from '../src/state/LmsContext';
import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreferences,
  updatePreferences,
  type StorageLike,
} from '../src/state/preferences';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('Demo Mock Backend, Preferences Persistence & Reconnect Backoff', () => {
  it('activates demo mode ONLY when explicitly requested via ?demo=1 or ?demo=true', () => {
    expect(isDemoQueryParamEnabled('')).toBe(false);
    expect(isDemoQueryParamEnabled('?player=02:19:79:00:00:01')).toBe(false);
    expect(isDemoQueryParamEnabled('?demo=0')).toBe(false);
    expect(isDemoQueryParamEnabled('?demo=1')).toBe(true);
    expect(isDemoQueryParamEnabled('?foo=bar&demo=true')).toBe(true);
  });

  it('simulates multi-room sync, XMLBrowser search/play, and CLI execution in DemoLmsApi', async () => {
    const demo = new DemoLmsApi();
    const srv = await demo.getServerStatus();
    expect(srv.players.length).toBeGreaterThanOrEqual(4);
    expect(srv.libraryStats.totalAlbums).toBeGreaterThanOrEqual(6);

    // Sync Engineering Deck onto Bridge Deck
    const engineeringId = '02:19:79:00:00:04';
    await demo.syncPlayers(DEMO_INITIAL_PLAYER_ID, engineeringId);
    const engStatus = await demo.getPlayerStatus(engineeringId);
    expect(engStatus.syncMaster).toBe(DEMO_INITIAL_PLAYER_ID);
    expect(engStatus.mode).toBe('play');

    // Browse & search Pyrrha/Pandora XMLBrowser
    const pyrrhaRoot = await demo.browseXmlBrowser('pyrrha');
    const searchItem = pyrrhaRoot.items.find((i) => i.isSearch);
    expect(searchItem).toBeDefined();
    const searchResults = await demo.executeXmlBrowserAction(
      DEMO_INITIAL_PLAYER_ID,
      searchItem!,
      'go',
      'Vangelis',
    );
    expect(searchResults && 'items' in searchResults ? searchResults.items.length : 0).toBe(2);

    // Execute raw CLI command
    const cli = await demo.executeRawCli('mixer volume 72', {
      activePlayerId: DEMO_INITIAL_PLAYER_ID,
    });
    expect(cli.result).toEqual({ _volume: 72 });
  });

  it('persists MU-TH-UR preferences safely with defaults and clamping', () => {
    const storage = createMemoryStorage();
    expect(loadPreferences(storage)).toEqual(DEFAULT_PREFERENCES);
    expect(DEFAULT_PREFERENCES.screensaverTimeoutSec).toBe(60);

    const updated = updatePreferences(
      DEFAULT_PREFERENCES,
      {
        crtEffects: false,
        screensaverTimeoutSec: 3, // clamps to >= 10s
        lastPlayerId: '02:19:79:00:00:01',
        roomPresets: [
          {
            id: 'p-1',
            name: 'Bridge All',
            leaderId: '02:19:79:00:00:01',
            memberIds: ['02:19:79:00:00:01', '02:19:79:00:00:02'],
            memberVolumes: { '02:19:79:00:00:01': 65 },
            createdAt: 123,
          },
        ],
      },
      storage,
    );

    expect(updated.crtEffects).toBe(false);
    expect(updated.screensaverTimeoutSec).toBe(10);
    expect(loadPreferences(storage)).toEqual(updated);

    // Corrupted JSON falls back cleanly
    storage.setItem('muthur6000.preferences.v1', '{broken-json');
    expect(loadPreferences(storage)).toEqual(DEFAULT_PREFERENCES);

    savePreferences(updated, storage);
    expect(loadPreferences(storage).lastPlayerId).toBe('02:19:79:00:00:01');
  });

  it('computes exponential reconnect backoff capped at 30s', () => {
    expect(computeReconnectDelayMs(1)).toBe(3000);
    expect(computeReconnectDelayMs(2)).toBe(6000);
    expect(computeReconnectDelayMs(3)).toBe(12000);
    expect(computeReconnectDelayMs(4)).toBe(24000);
    expect(computeReconnectDelayMs(5)).toBe(30000);
    expect(computeReconnectDelayMs(9)).toBe(30000);
  });
});
