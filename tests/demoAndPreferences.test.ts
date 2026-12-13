import { describe, expect, it } from 'vitest';
import { DemoLmsApi } from '../src/lms/demoMock';
import { LmsRpcError } from '../src/lms/jsonRpc';
import { disposeTerminalFoley, playTerminalFoley } from '../src/lms/muthurAudio';
import {
  DEMO_INITIAL_PLAYER_ID,
  getPlayerQueryParam,
  isDemoQueryParamEnabled,
} from '../src/lms/queryParams';
import { computeReconnectDelayMs, evaluatePollFailure } from '../src/state/LmsContext';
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

    // Parses ?player=<id> startup parameter for cross-skin quick-switching
    expect(getPlayerQueryParam('')).toBeNull();
    expect(getPlayerQueryParam('?player=02%3A19%3A79%3A00%3A00%3A02')).toBe(
      '02:19:79:00:00:02',
    );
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
    expect(updated.phosphorProfile).toBe('green');
    expect(updated.terminalFoley).toBe(false);
    expect(loadPreferences(storage)).toEqual(updated);

    const themed = updatePreferences(
      updated,
      { phosphorProfile: 'amber', terminalFoley: true },
      storage,
    );
    expect(themed.phosphorProfile).toBe('amber');
    expect(themed.terminalFoley).toBe(true);
    expect(loadPreferences(storage)).toEqual(themed);

    // Invalid phosphor profile normalizes safely back to 'green'
    storage.setItem(
      'muthur6000.preferences.v1',
      JSON.stringify({ phosphorProfile: 'ultraviolet', terminalFoley: true }),
    );
    expect(loadPreferences(storage).phosphorProfile).toBe('green');
    expect(loadPreferences(storage).terminalFoley).toBe(true);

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

  it('invalidates poll session on backoff entry and halts retries immediately on HTTP 401/403 AUTH errors', () => {
    const netErr = new LmsRpcError('Network down', 'NETWORK');
    // Transient failures 1 and 2 keep session alive
    expect(evaluatePollFailure(netErr, 0, false)).toEqual({
      kind: 'transient',
      nextFailureCount: 1,
      invalidateSession: false,
      scheduleReconnect: false,
    });
    expect(evaluatePollFailure(netErr, 1, false)).toEqual({
      kind: 'transient',
      nextFailureCount: 2,
      invalidateSession: false,
      scheduleReconnect: false,
    });
    // 3rd consecutive failure invalidates session token BEFORE scheduling backoff (prevents poll storm)
    expect(evaluatePollFailure(netErr, 2, false)).toEqual({
      kind: 'error',
      nextFailureCount: 3,
      invalidateSession: true,
      scheduleReconnect: true,
    });
    // Immediate failure (initial connect) invalidates session and schedules reconnect
    expect(evaluatePollFailure(netErr, 0, true)).toEqual({
      kind: 'error',
      nextFailureCount: 1,
      invalidateSession: true,
      scheduleReconnect: true,
    });

    // HTTP 401/403 AUTH error immediately halts retries and enters auth_error state
    const authErr = new LmsRpcError('Unauthorized', 'AUTH', { httpStatus: 401 });
    expect(evaluatePollFailure(authErr, 0, false)).toEqual({
      kind: 'auth_error',
      nextFailureCount: 1,
      invalidateSession: true,
      scheduleReconnect: false,
    });
  });

  it('keeps 1979 Web Audio terminal foley strictly opt-in and 100% SSR/Node safe', () => {
    expect(playTerminalFoley('keypress', false)).toBe(false);
    // In Node/SSR (no window.AudioContext), enabled calls safely return false without throwing
    expect(playTerminalFoley('confirm', true)).toBe(false);
    expect(() => disposeTerminalFoley()).not.toThrow();
  });
});
