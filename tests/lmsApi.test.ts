import { describe, expect, it, vi } from 'vitest';
import { LmsJsonRpcClient } from '../src/lms/jsonRpc';
import {
  LiveLmsApi,
  buildXmlBrowserActionCommand,
  buildXmlBrowserBrowseCommand,
  computeQueueWindowStart,
  parseRescanProgress,
} from '../src/lms/lmsApi';
import type { XmlBrowserItem } from '../src/lms/types';

function createMockApi(
  handler: (playerId: string, command: (string | number)[]) => Record<string, unknown>,
) {
  const calls: Array<[string, (string | number)[]]> = [];
  const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as {
      id: number;
      params: [string, (string | number)[]];
    };
    const [playerId, command] = body.params;
    calls.push([playerId, command]);
    const result = handler(playerId, command);
    return new Response(JSON.stringify({ id: body.id, method: 'slim.request', result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;

  const client = new LmsJsonRpcClient({ fetchImpl });
  return { api: new LiveLmsApi(client), calls };
}

describe('LiveLmsApi — Queue Windowing, Sync, Album Context, Rescan & XMLBrowser', () => {
  it('centers queue window around playlist_cur_index for large queues (>100 tracks)', () => {
    expect(computeQueueWindowStart(5, 50, 100)).toBe(0);
    expect(computeQueueWindowStart(40, 300, 100)).toBe(0);
    expect(computeQueueWindowStart(120, 300, 100)).toBe(100);
    expect(computeQueueWindowStart(295, 300, 100)).toBe(200);
  });

  it('fetches centered queue window, decodes muted negative volume, sleep timer, and remoteMeta', async () => {
    const { api, calls } = createMockApi((_playerId, cmd) => {
      if (cmd[0] === 'status' && cmd[1] === 0) {
        return {
          player_name: 'Bridge Deck',
          power: 1,
          mode: 'play',
          time: 82.4,
          duration: 300,
          'mixer volume': -42,
          'playlist shuffle': 1,
          'playlist repeat': 2,
          playlist_tracks: 250,
          playlist_cur_index: 150,
          will_sleep_in: 1199.6,
          sync_master: '02:19:79:00:00:01',
          sync_slaves: '02:19:79:00:00:02',
          playlist_loop: [],
        };
      }
      if (cmd[0] === 'status' && cmd[1] === 130) {
        return {
          playlist_loop: [
            {
              'playlist index': 150,
              id: 'trk-150',
              title: 'The Landing',
              artist: 'Jerry Goldsmith',
              album: 'Alien',
              duration: 300,
              coverid: 'cov999',
              type: 'flc',
              bitrate: '2840kbps',
              samplerate: '96000',
              samplesize: '24',
            },
          ],
        };
      }
      return {};
    });

    const status = await api.getPlayerStatus('02:19:79:00:00:01', 100);
    expect(calls[0][1].slice(0, 3)).toEqual(['status', 0, 100]);
    expect(calls[1][1].slice(0, 3)).toEqual(['status', 130, 100]);
    expect(status.muted).toBe(true);
    expect(status.volume).toBe(42);
    expect(status.sleepRemainingSec).toBe(1200);
    expect(status.queueWindowStart).toBe(130);
    expect(status.currentTrack?.title).toBe('The Landing');
    expect(status.currentTrack?.artworkUrl).toBe('/music/cov999/cover_500x500_o');
    expect(status.currentTrack?.telemetry.codec).toBe('FLAC');
    expect(status.currentTrack?.telemetry.isHiRes).toBe(true);
    expect(status.syncedWith).toEqual(['02:19:79:00:00:02']);
  });

  it('sends exact LMS JSON-RPC commands for sync, unsync, album Track N, queue ops, sleep & rescan', async () => {
    const { api, calls } = createMockApi(() => ({}));
    const p1 = '02:19:79:00:00:01';
    const p2 = '02:19:79:00:00:02';

    await api.syncPlayers(p1, p2);
    await api.unsyncPlayer(p2);
    await api.playAlbumFromTrack(p1, 'alb-42', 3);
    await api.playAlbumFromTrack(p1, 'alb-42', 0);
    await api.moveQueueItem(p1, 5, 1);
    await api.removeQueueIndex(p1, 2);
    await api.clearQueue(p1);
    await api.setSleepTimer(p1, 1800);
    await api.triggerRescan('rescan');
    await api.triggerRescan('wipecache');

    expect(calls).toEqual([
      [p1, ['sync', p2]],
      [p2, ['sync', '-']],
      [p1, ['playlistcontrol', 'cmd:load', 'album_id:alb-42']],
      [p1, ['playlist', 'index', 3]],
      [p1, ['playlistcontrol', 'cmd:load', 'album_id:alb-42']],
      [p1, ['playlist', 'move', 5, 1]],
      [p1, ['playlist', 'delete', 2]],
      [p1, ['playlist', 'clear']],
      [p1, ['sleep', 1800]],
      ['', ['rescan']],
      ['', ['wipecache']],
    ]);
  });

  it('parses rescanprogress payload into structured step progress', () => {
    const parsed = parseRescanProgress({
      rescan: 1,
      totaltime: '00:01:42',
      steps: 'discovering_files,directory,artwork',
      discovering_files: '100',
      directory: '45',
      artwork: '0',
    });

    expect(parsed.rescanning).toBe(true);
    expect(parsed.totalTime).toBe('00:01:42');
    expect(parsed.activeStep).toBe('directory');
    expect(parsed.percent).toBe(45);
    expect(parsed.steps).toEqual([
      { name: 'discovering_files', progress: 100 },
      { name: 'directory', progress: 45 },
      { name: 'artwork', progress: 0 },
    ]);
  });

  it('builds XMLBrowser SlimBrowse (menu:1) commands, substitutes __TAGGEDINPUT__ search, and resolves actions', async () => {
    expect(
      buildXmlBrowserBrowseCommand('pyrrha', {
        itemId: '0.2',
        useMenuMode: true,
        start: 0,
        limit: 50,
      }),
    ).toEqual(['pyrrha', 'items', 0, 50, 'want_url:1', 'menu:1', 'item_id:0.2']);

    // Search item with __TAGGEDINPUT__ placeholder (Pandora/Pyrrha/Spotty style)
    const searchItem: XmlBrowserItem = {
      id: '0.1',
      name: 'Create Station',
      cmd: 'pyrrha',
      kind: 'item',
      type: 'search',
      hasItems: true,
      isAudio: false,
      isSearch: true,
      params: { item_id: '0.1' },
      actions: {
        go: {
          cmd: ['pyrrha', 'items'],
          params: { menu: 1, search: '__TAGGEDINPUT__' },
          itemsParams: 'params',
        },
      },
    };

    expect(
      buildXmlBrowserActionCommand(searchItem, 'go', { searchTerm: 'Vangelis', limit: 40 }),
    ).toEqual([
      'pyrrha',
      'items',
      0,
      40,
      'menu:1',
      'search:Vangelis',
      'item_id:0.1',
      'want_url:1',
    ]);

    // Playable item with baseActions + commonParams + custom itemsParams
    const stationItem: XmlBrowserItem = {
      id: 'station-7',
      name: 'Vangelis Radio',
      cmd: 'pyrrha',
      kind: 'item',
      type: 'audio',
      style: 'itemplay',
      hasItems: false,
      isAudio: true,
      isSearch: false,
      commonParams: { station_token: 'tok-77' },
      namedParamSets: { playParams: { item_id: '0.3' } },
      baseActions: {
        play: {
          cmd: ['pyrrha', 'playlist', 'play'],
          params: { menu: 1 },
          itemsParams: 'playParams',
        },
      },
    };

    expect(buildXmlBrowserActionCommand(stationItem, 'play')).toEqual([
      'pyrrha',
      'playlist',
      'play',
      'menu:1',
      'station_token:tok-77',
      'item_id:0.3',
    ]);

    // End-to-end Jive item_loop response parsing
    const { api, calls } = createMockApi((_playerId, cmd) => {
      if (cmd[0] === 'pyrrha' && cmd[1] === 'items') {
        return {
          title: 'Pyrrha',
          count: 2,
          offset: 0,
          base: {
            actions: {
              go: { cmd: ['pyrrha', 'items'], params: { menu: 1 }, itemsParams: 'params' },
              play: {
                cmd: ['pyrrha', 'playlist', 'play'],
                params: { menu: 1 },
                itemsParams: 'params',
              },
            },
          },
          item_loop: [
            {
              text: 'Search Stations',
              input: { len: 1, title: 'Search Pandora' },
              params: { item_id: '0.0' },
              actions: {
                go: {
                  cmd: ['pyrrha', 'items'],
                  params: { menu: 1, search: '__TAGGEDINPUT__' },
                  itemsParams: 'params',
                },
              },
            },
            {
              text: 'Blade Runner Radio\nPandora Station',
              style: 'itemplay',
              icon: 'plugins/Pyrrha/html/images/icon.png',
              params: { item_id: '0.1' },
            },
          ],
        };
      }
      return {};
    });

    const page = await api.browseXmlBrowser('pyrrha', { playerId: '02:19:79:00:00:01' });
    expect(calls[0]).toEqual([
      '02:19:79:00:00:01',
      ['pyrrha', 'items', 0, 120, 'want_url:1', 'menu:1'],
    ]);
    expect(page.items).toHaveLength(2);
    expect(page.items[0].isSearch).toBe(true);
    expect(page.items[0].inputPrompt).toBe('Search Pandora');
    expect(page.items[1].name).toBe('Blade Runner Radio');
    expect(page.items[1].subtitle).toBe('Pandora Station');
    expect(page.items[1].isAudio).toBe(true);
    expect(page.items[1].icon).toBe('/plugins/Pyrrha/html/images/icon.png');
  });
});
