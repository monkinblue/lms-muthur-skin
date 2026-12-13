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
    expect(status.currentTrack?.artworkUrl).toBe('/music/cov999/cover_600x600_o');
    expect(status.queue[0]?.artworkUrl).toBe('/music/cov999/cover_300x300_o');
    expect(status.currentTrack?.telemetry.codec).toBe('FLAC');
    expect(status.currentTrack?.telemetry.isHiRes).toBe(true);
    expect(status.syncedWith).toEqual(['02:19:79:00:00:02']);

    // Passing hintWindowStart eliminates double status fetch on >100-track queues
    const hintCallsBefore = calls.length;
    const hinted = await api.getPlayerStatus('02:19:79:00:00:01', 100, 130);
    expect(calls.length - hintCallsBefore).toBe(1);
    expect(calls[calls.length - 1][1].slice(0, 3)).toEqual(['status', 130, 100]);
    expect(hinted.queueWindowStart).toBe(130);
  });

  it('merges remoteMeta preserving duration and preferring remoteMeta.title over ICY current_title', async () => {
    const { api } = createMockApi(() => ({
      player_name: 'Bridge Deck',
      power: 1,
      mode: 'play',
      time: 42,
      duration: 215,
      'mixer volume': 55,
      playlist_tracks: 1,
      playlist_cur_index: 0,
      current_title: 'Vangelis - Blade Runner Blues',
      remoteMeta: {
        id: 'rem-77',
        title: 'Blade Runner Blues',
        artist: 'Vangelis',
        album: 'Blade Runner OST',
        coverid: 'cov555',
        type: 'flc',
        samplerate: '44100',
        samplesize: '16',
        bitrate: '910kbps',
      },
      playlist_loop: [
        {
          'playlist index': 0,
          id: 'trk-0',
          title: 'Radio Stream',
          artist: 'Station',
          duration: 215,
          remote: 1,
        },
      ],
    }));

    const status = await api.getPlayerStatus('02:19:79:00:00:01');
    expect(status.currentTrack?.title).toBe('Blade Runner Blues');
    expect(status.currentTrack?.artist).toBe('Vangelis');
    expect(status.currentTrack?.duration).toBe(215);
    expect(status.currentTrack?.artworkUrl).toBe('/music/cov555/cover_600x600_o');
  });

  it('caches libraryname once per connection across getServerStatus calls', async () => {
    const { api, calls } = createMockApi((_playerId, cmd) => {
      if (cmd[0] === 'serverstatus') {
        return { version: '9.0.3', player_count: 0, players_loop: [] };
      }
      if (cmd[0] === 'pref' && cmd[1] === 'libraryname') {
        return { _p2: 'NOSTROMO VAULT' };
      }
      return {};
    });

    const first = await api.getServerStatus();
    const second = await api.getServerStatus();
    expect(first.serverName).toBe('NOSTROMO VAULT');
    expect(second.serverName).toBe('NOSTROMO VAULT');
    const prefCalls = calls.filter(([, cmd]) => cmd[0] === 'pref' && cmd[1] === 'libraryname');
    expect(prefCalls).toHaveLength(1);

    api.resetServerCache();
    await api.getServerStatus();
    const prefCallsAfterReset = calls.filter(
      ([, cmd]) => cmd[0] === 'pref' && cmd[1] === 'libraryname',
    );
    expect(prefCallsAfterReset).toHaveLength(2);
  });

  it('sends exact LMS JSON-RPC commands for sync, atomic album/playlist play_index, favorites, queue ops, sleep & rescan', async () => {
    const { api, calls } = createMockApi(() => ({}));
    const p1 = '02:19:79:00:00:01';
    const p2 = '02:19:79:00:00:02';

    await api.syncPlayers(p1, p2);
    await api.unsyncPlayer(p2);
    await api.playAlbumFromTrack(p1, 'alb-42', 3);
    await api.playAlbumFromTrack(p1, 'alb-42', 0);
    await api.playPlaylistFromTrack(p1, 'pl-9', 4);
    await api.addFavorite('file:///music/alien.flac', 'Main Title', '/music/c1/cover.jpg');
    await api.deleteFavorite('fav-7');
    await api.moveQueueItem(p1, 5, 1);
    await api.removeQueueIndex(p1, 2);
    await api.clearQueue(p1);
    await api.setSleepTimer(p1, 1800);
    await api.triggerRescan('rescan');
    await api.triggerRescan('wipecache');

    expect(calls).toEqual([
      [p1, ['sync', p2]],
      [p2, ['sync', '-']],
      [p1, ['playlistcontrol', 'cmd:load', 'album_id:alb-42', 'play_index:3']],
      [p1, ['playlistcontrol', 'cmd:load', 'album_id:alb-42', 'play_index:0']],
      [p1, ['playlistcontrol', 'cmd:load', 'playlist_id:pl-9', 'play_index:4']],
      ['', ['favorites', 'add', 'url:file:///music/alien.flac', 'title:Main Title', 'icon:/music/c1/cover.jpg']],
      ['', ['favorites', 'delete', 'item_id:fav-7']],
      [p1, ['playlist', 'move', 5, 1]],
      [p1, ['playlist', 'delete', 2]],
      [p1, ['playlist', 'clear']],
      [p1, ['sleep', 1800]],
      ['', ['rescan']],
      ['', ['wipecache']],
    ]);
  });

  it('parses rescanprogress payload into structured step progress including done/total counters', () => {
    const parsed = parseRescanProgress({
      rescan: 1,
      totaltime: '00:01:42',
      steps: 'discovering_files,directory,artwork',
      discovering_files: '100',
      directory: '45',
      artwork: '0',
      progressname: 'directory',
      progressdone: '450',
      progresstotal: '1000',
    });

    expect(parsed.rescanning).toBe(true);
    expect(parsed.totalTime).toBe('00:01:42');
    expect(parsed.activeStep).toBe('directory');
    expect(parsed.percent).toBe(45);
    expect(parsed.steps).toEqual([
      { name: 'discovering_files', progress: 100 },
      { name: 'directory', progress: 45, done: 450, total: 1000 },
      { name: 'artwork', progress: 0 },
    ]);

    const fractionParsed = parseRescanProgress({
      rescan: 1,
      steps: 'artwork',
      artwork: '120/400',
    });
    expect(fractionParsed.steps).toEqual([{ name: 'artwork', progress: 30, done: 120, total: 400 }]);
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

  it('keeps Jive dual play+browse items browsable, ignores textkey, parses titles_loop/albums_loop, persists actionSpec pagination, and guards 0-player playback', async () => {
    const { api, calls } = createMockApi((_playerId, cmd) => {
      if (cmd[0] === 'spotty' && cmd[1] === 'items') {
        return {
          title: 'Spotty Albums',
          count: 1,
          offset: 0,
          item_loop: [
            {
              text: 'Blade Runner',
              artist: 'Vangelis',
              textkey: 'B',
              params: { item_id: 'alb.1' },
              presetParams: { favorites_url: 'spotify:album:123' },
              actions: {
                go: {
                  cmd: ['spotty', 'tracks'],
                  params: { album_id: '123', menu: 1 },
                  itemsParams: 'params',
                },
                play: {
                  cmd: ['spotty', 'playlist', 'play'],
                  params: { album_id: '123' },
                },
              },
            },
          ],
        };
      }
      if (cmd[0] === 'spotty' && cmd[1] === 'tracks') {
        return {
          title: 'Blade Runner Tracks',
          count: 25,
          offset: Number(cmd[2] ?? 0),
          titles_loop: [
            {
              id: 't-1',
              title: 'Main Titles',
              artist: 'Vangelis',
              album: 'Blade Runner',
              duration: 222,
              coverid: 'c10',
              url: 'spotify:track:1',
            },
          ],
        };
      }
      if (cmd[0] === 'qobuz' && cmd[1] === 'items') {
        return {
          title: 'Qobuz Albums',
          count: 1,
          offset: 0,
          albums_loop: [
            {
              id: 'qa-1',
              album: 'Nostromo Suite',
              artist: 'Jerry Goldsmith',
              artwork_track_id: '99',
            },
          ],
        };
      }
      return {};
    });

    const p1 = '02:19:79:00:00:01';
    const rootPage = await api.browseXmlBrowser('spotty', { playerId: p1 });
    const dualItem = rootPage.items[0];
    // Jive album has BOTH actions.go AND actions.play/favorites_url — must remain browsable!
    expect(dualItem.hasItems).toBe(true);
    expect(dualItem.isAudio).toBe(true);
    // textkey: 'B' must NOT suppress real subtitle ('Vangelis')
    expect(dualItem.subtitle).toBe('Vangelis');
    expect(dualItem.url).toBe('spotify:album:123');

    // Navigating into dualItem parses titles_loop and persists actionSpec for Load More pagination
    const tracksPage = await api.executeXmlBrowserAction(p1, dualItem, 'go');
    expect(tracksPage).toBeDefined();
    expect(tracksPage!.items).toHaveLength(1);
    expect(tracksPage!.items[0].name).toBe('Main Titles');
    expect(tracksPage!.items[0].isAudio).toBe(true);
    expect(tracksPage!.actionSpec?.cmd).toEqual(['spotty', 'tracks']);

    // Load More replays exact actionSpec command with start offset 1
    await api.browseXmlBrowser('spotty', {
      playerId: p1,
      start: 1,
      limit: 50,
      actionSpec: tracksPage!.actionSpec,
      itemParams: tracksPage!.itemParams,
      commonParams: tracksPage!.commonParams,
    });
    expect(calls[calls.length - 1]).toEqual([
      p1,
      ['spotty', 'tracks', 1, 50, 'album_id:123', 'menu:1', 'item_id:alb.1', 'want_url:1'],
    ]);

    // Parses albums_loop fallback cleanly
    const qobuzPage = await api.browseXmlBrowser('qobuz', { playerId: p1 });
    expect(qobuzPage.items[0].name).toBe('Nostromo Suite');
    expect(qobuzPage.items[0].subtitle).toBe('Jerry Goldsmith');
    expect(qobuzPage.items[0].hasItems).toBe(true);

    // 0-player guard throws on playback actions instead of sending '' with fake success
    await expect(api.executeXmlBrowserAction('', dualItem, 'play')).rejects.toThrow(
      /No active LMS player/i,
    );
  });
});
