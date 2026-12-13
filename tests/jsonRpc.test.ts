import { describe, expect, it, vi } from 'vitest';
import {
  LmsJsonRpcClient,
  LmsRpcError,
  buildJsonRpcPayload,
  buildRelativeArtworkUrl,
  parseCliCommand,
  tokenizeCliInput,
} from '../src/lms/jsonRpc';

describe('LMS JSON-RPC Transport, Artwork URLs & CLI Parser', () => {
  it('builds standard slim.request JSON-RPC payload and sends same-origin credentials', async () => {
    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({ id: 1, method: 'slim.request', result: { version: '9.0.2' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as unknown as typeof fetch;

    const client = new LmsJsonRpcClient({ fetchImpl: mockFetch });
    expect(client.getEndpoint()).toBe('/jsonrpc.js');

    const res = await client.request('', ['serverstatus', 0, 10]);
    expect(res).toEqual({ version: '9.0.2' });
    expect(capturedUrl).toBe('/jsonrpc.js');
    expect(capturedInit?.method).toBe('POST');
    expect(capturedInit?.credentials).toBe('same-origin');
    expect(JSON.parse(String(capturedInit?.body))).toEqual(
      buildJsonRpcPayload('', ['serverstatus', 0, 10], 1),
    );
  });

  it('classifies HTTP 401 auth errors, RPC errors, and timeouts as LmsRpcError', async () => {
    const authFetch = vi.fn(
      async () => new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' }),
    ) as unknown as typeof fetch;
    const authClient = new LmsJsonRpcClient({ fetchImpl: authFetch });
    await expect(authClient.request('', ['version', '?'])).rejects.toMatchObject({
      name: 'LmsRpcError',
      code: 'AUTH',
      httpStatus: 401,
    });

    const rpcErrFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ id: 1, error: 'Invalid command' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    ) as unknown as typeof fetch;
    const rpcErrClient = new LmsJsonRpcClient({ fetchImpl: rpcErrFetch });
    await expect(rpcErrClient.request('', ['badcmd'])).rejects.toMatchObject({
      name: 'LmsRpcError',
      code: 'RPC',
    });

    const slowFetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    ) as unknown as typeof fetch;
    const timeoutClient = new LmsJsonRpcClient({ fetchImpl: slowFetch, defaultTimeoutMs: 250 });
    await expect(timeoutClient.request('', ['status', 0, 10], 250)).rejects.toBeInstanceOf(
      LmsRpcError,
    );
  });

  it('builds relative-only LMS artwork URLs with zero hardcoded hosts', () => {
    expect(buildRelativeArtworkUrl({ coverId: 'abc123' })).toBe(
      '/music/abc123/cover_300x300_o',
    );
    expect(buildRelativeArtworkUrl({ coverId: 'abc123', size: 600 })).toBe(
      '/music/abc123/cover_600x600_o',
    );
    expect(buildRelativeArtworkUrl({ artworkTrackId: '42', size: 300 })).toBe(
      '/music/42/cover_300x300_o',
    );
    // Ignores '0' coverId
    expect(buildRelativeArtworkUrl({ coverId: '0' })).toBeUndefined();
    // Prefers relative artworkUrl when coverId is negative/unindexed remote
    expect(
      buildRelativeArtworkUrl({
        coverId: '-98765',
        artworkUrl: 'imageproxy/http%3A%2F%2Fimg.test%2Fart.jpg/image.png',
      }),
    ).toBe('/imageproxy/http%3A%2F%2Fimg.test%2Fart.jpg/image.png');
    // Normalizes relative plugin/html paths to leading slash
    expect(
      buildRelativeArtworkUrl({ artworkUrl: './plugins/Pyrrha/html/images/icon.png' }),
    ).toBe('/plugins/Pyrrha/html/images/icon.png');
    // Preserves external https:// and inline data: URIs
    expect(buildRelativeArtworkUrl({ artworkUrl: 'https://cdn.example.com/cover.jpg' })).toBe(
      'https://cdn.example.com/cover.jpg',
    );
    expect(buildRelativeArtworkUrl({ artworkUrl: 'data:image/svg+xml,<svg/>' })).toBe(
      'data:image/svg+xml,<svg/>',
    );
  });

  it('tokenizes CLI input with single quotes, double quotes, escapes, and inline key:"value"', () => {
    expect(tokenizeCliInput(`albums 0 20 search:"Miles Davis" sort:yearalbum`)).toEqual([
      'albums',
      '0',
      '20',
      'search:Miles Davis',
      'sort:yearalbum',
    ]);
    expect(tokenizeCliInput(`name 'Bridge "Main" Deck' "esc \\"quote\\""`)).toEqual([
      'name',
      'Bridge "Main" Deck',
      'esc "quote"',
    ]);
    expect(() => tokenizeCliInput('albums 0 10 "unclosed')).toThrow(/Unterminated quote/);
  });

  it('parses CLI commands for server, active player, explicit MAC/playerId, and JSON tuples', () => {
    const opts = {
      activePlayerId: '02:19:79:00:00:01',
      knownPlayerIds: ['02:19:79:00:00:01', '02:19:79:00:00:02'],
    };

    // Server-scoped implicit command
    expect(parseCliCommand('serverstatus 0 50', opts)).toEqual({
      playerId: '',
      command: ['serverstatus', '0', '50'],
      isServerCommand: true,
      explicitPlayer: false,
    });

    // Player-scoped implicit command targets active player
    expect(parseCliCommand('mixer volume +5', opts)).toEqual({
      playerId: '02:19:79:00:00:01',
      command: ['mixer', 'volume', '+5'],
      isServerCommand: false,
      explicitPlayer: false,
    });

    // Explicit MAC address prefix (including dash or percent-encoded forms)
    expect(parseCliCommand('02-19-79-00-00-02 power 1', opts)).toEqual({
      playerId: '02:19:79:00:00:02',
      command: ['power', '1'],
      isServerCommand: false,
      explicitPlayer: true,
    });
    expect(parseCliCommand('02%3A19%3A79%3A00%3A00%3A02 sync -', opts)).toEqual({
      playerId: '02:19:79:00:00:02',
      command: ['sync', '-'],
      isServerCommand: false,
      explicitPlayer: true,
    });

    // Explicit server override `-` or `@server`
    expect(parseCliCommand('- status 0 5', opts)).toEqual({
      playerId: '',
      command: ['status', '0', '5'],
      isServerCommand: true,
      explicitPlayer: true,
    });

    // Favorites playlist targets active player while favorites items targets server
    expect(parseCliCommand('favorites playlist play item_id:0', opts).playerId).toBe(
      '02:19:79:00:00:01',
    );
    expect(parseCliCommand('favorites items 0 20', opts).playerId).toBe('');

    // Raw JSON tuple shortcut
    expect(parseCliCommand('["02:19:79:00:00:02", ["status", 0, 10]]', opts)).toEqual({
      playerId: '02:19:79:00:00:02',
      command: ['status', 0, 10],
      isServerCommand: false,
      explicitPlayer: true,
    });

    // Rejects bare 1-token prefixes without a command
    expect(() => parseCliCommand('@server', opts)).toThrow(/Missing command/i);
    expect(() => parseCliCommand('@active', opts)).toThrow(/Missing command/i);
    expect(() => parseCliCommand('-', opts)).toThrow(/Missing command/i);

    // 0-player guard: player-scoped command warns instead of silently converting to server command
    const noPlayerCmd = parseCliCommand('mixer volume 50', { activePlayerId: null });
    expect(noPlayerCmd.isServerCommand).toBe(false);
    expect(noPlayerCmd.playerId).toBe('');
    expect(noPlayerCmd.warning).toMatch(/No active player/i);
  });

  it('executes raw CLI commands over /jsonrpc.js, guards 0-player playback CLI, and measures duration', async () => {
    const calls: unknown[] = [];
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const parsed = JSON.parse(String(init?.body));
      calls.push(parsed.params);
      return new Response(JSON.stringify({ id: parsed.id, result: { _volume: 65 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const client = new LmsJsonRpcClient({ fetchImpl: mockFetch });
    const exec = await client.executeRawCliCommand('mixer volume 65', {
      activePlayerId: 'aa:bb:cc:dd:ee:ff',
    });

    expect(calls).toEqual([['aa:bb:cc:dd:ee:ff', ['mixer', 'volume', '65']]]);
    expect(exec.result).toEqual({ _volume: 65 });
    expect(exec.durationMs).toBeGreaterThanOrEqual(0);

    // Guard: executing a player-scoped command with 0 active players throws instead of dispatching ''
    await expect(
      client.executeRawCliCommand('mixer volume 65', { activePlayerId: null }),
    ).rejects.toThrow(/No active player/i);
    expect(calls).toHaveLength(1);
  });
});
