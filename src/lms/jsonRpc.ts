// ============================================================================
// MU-TH-UR 6000 // Same-Origin LMS JSON-RPC Transport, Artwork URLs & CLI Parser
// ============================================================================

export type LmsRpcCommand = (string | number)[];
export type RawRecord = Record<string, unknown>;

export type LmsRpcErrorCode =
  | 'TIMEOUT'
  | 'ABORTED'
  | 'AUTH'
  | 'HTTP'
  | 'RPC'
  | 'NETWORK';

export class LmsRpcError extends Error {
  readonly code: LmsRpcErrorCode;
  readonly httpStatus?: number;
  readonly rpcPayload?: unknown;

  constructor(
    message: string,
    code: LmsRpcErrorCode,
    options?: { httpStatus?: number; rpcPayload?: unknown; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'LmsRpcError';
    this.code = code;
    this.httpStatus = options?.httpStatus;
    this.rpcPayload = options?.rpcPayload;
  }
}

export interface JsonRpcRequestPayload {
  id: number;
  method: 'slim.request';
  params: [string, LmsRpcCommand];
}

export interface JsonRpcClientOptions {
  /** Defaults to same-origin '/jsonrpc.js' so LAN/HTTP-auth works with zero CORS. */
  endpoint?: string;
  /** Default per-request timeout in ms. */
  defaultTimeoutMs?: number;
  /** Optional fetch implementation override (useful for unit tests). */
  fetchImpl?: typeof fetch;
}

export interface JsonRpcRequestOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ArtworkUrlParams {
  coverId?: string;
  artworkTrackId?: string;
  artworkUrl?: string;
  size?: number;
}

export interface ParsedCliCommand {
  playerId: string;
  command: LmsRpcCommand;
  isServerCommand: boolean;
  explicitPlayer: boolean;
  warning?: string;
}

export interface ParseCliOptions {
  activePlayerId?: string | null;
  knownPlayerIds?: string[];
}

export interface RawCliExecutionResult {
  playerId: string;
  command: LmsRpcCommand;
  result: RawRecord;
  durationMs: number;
}

const DEFAULT_ENDPOINT = '/jsonrpc.js';
const DEFAULT_TIMEOUT_MS = 8000;
/** Matches Plugin.pm `artworkspec` precache specs (`300x300_o` grid, `600x600_o` Now Playing). */
export const ARTWORK_SIZE_GRID = 300;
export const ARTWORK_SIZE_NOW_PLAYING = 600;
const DEFAULT_ARTWORK_SIZE = ARTWORK_SIZE_GRID;

const MAC_ADDRESS_RE = /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
const DASH_MAC_RE = /^(?:[0-9a-f]{2}-){5}[0-9a-f]{2}$/i;

/**
 * LMS CLI commands that are strictly server-scoped (`playerId === ""`) when no explicit
 * player prefix is typed by the user.
 */
const SERVER_SCOPED_COMMANDS = new Set([
  'serverstatus',
  'version',
  'players',
  'player',
  'rescan',
  'rescanprogress',
  'wipecache',
  'abortscan',
  'info',
  'pref',
  'albums',
  'artists',
  'contributors',
  'genres',
  'years',
  'titles',
  'tracks',
  'playlists',
  'musicfolder',
  'favorites',
  'radios',
  'apps',
  'search',
  'globalsearch',
  'libraries',
  'can',
  'debug',
  'getstring',
  'artworkspec',
  'extensions',
  'firmwareupgrade',
  'login',
  'logout',
]);

/**
 * Builds the standard LMS JSON-RPC 1.x / `slim.request` payload envelope.
 */
export function buildJsonRpcPayload(
  playerId: string,
  command: LmsRpcCommand,
  id = 1,
): JsonRpcRequestPayload {
  return {
    id,
    method: 'slim.request',
    params: [playerId, command],
  };
}

/**
 * Builds a relative-only LMS artwork URL so HTTP Basic Auth, reverse proxies, and
 * arbitrary LAN IP/hostnames work seamlessly with zero CORS or hardcoded hosts.
 *
 * External `http(s)://` and `data:` URLs (such as Internet Radio / Pandora icons) are
 * preserved intact. Local LMS paths always start with `/`.
 */
export function buildRelativeArtworkUrl(params: ArtworkUrlParams): string | undefined {
  const rawUrl = params.artworkUrl?.trim();
  const rawId = (params.artworkTrackId ?? params.coverId)?.trim();
  const validId = rawId && rawId !== '0' ? rawId : undefined;
  const size =
    params.size !== undefined && Number.isFinite(params.size) && params.size > 0
      ? Math.round(params.size)
      : DEFAULT_ARTWORK_SIZE;

  // Preserve external remote stream artwork URLs and inline data URIs
  if (rawUrl && (/^https?:\/\//i.test(rawUrl) || /^data:/i.test(rawUrl))) {
    return rawUrl;
  }

  const normalizeLocalPath = (path: string): string => {
    const cleaned = path.replace(/^\.\//, '');
    return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  };

  // For negative/unindexed remote coverIds where LMS supplies a relative artwork_url
  // (such as imageproxy/... or plugins/...), resolve the relative artwork_url directly.
  if (rawUrl && (!validId || validId.startsWith('-'))) {
    return normalizeLocalPath(rawUrl);
  }

  if (validId) {
    return `/music/${encodeURIComponent(validId)}/cover_${size}x${size}_o`;
  }

  if (rawUrl) {
    return normalizeLocalPath(rawUrl);
  }

  return undefined;
}

/**
 * Tokenizes a CLI input string supporting single quotes, double quotes, inline
 * `key:"quoted value"` arguments, and backslash escapes inside double quotes.
 */
export function tokenizeCliInput(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let hasToken = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (inDouble) {
      if (ch === '\\' && i + 1 < input.length) {
        const next = input[i + 1];
        if (next === '"' || next === '\\') {
          current += next;
          i += 1;
          continue;
        }
      }
      if (ch === '"') {
        inDouble = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      hasToken = true;
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      hasToken = true;
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (inSingle || inDouble) {
    throw new Error('Unterminated quote in CLI command');
  }

  if (hasToken) {
    tokens.push(current);
  }

  return tokens;
}

function tryNormalizeMacToken(token: string): string | null {
  let decoded = token;
  if (token.includes('%3A') || token.includes('%3a')) {
    try {
      decoded = decodeURIComponent(token);
    } catch {
      decoded = token;
    }
  }
  if (MAC_ADDRESS_RE.test(decoded)) {
    return decoded.toLowerCase();
  }
  if (DASH_MAC_RE.test(decoded)) {
    return decoded.replace(/-/g, ':').toLowerCase();
  }
  return null;
}

/**
 * Parses a raw MU-TH-UR CLI / JSON-RPC console command line into `[playerId, command]`.
 *
 * Supported forms:
 * - JSON tuple shortcut: `["aa:bb:cc:dd:ee:ff", ["status", 0, 10]]`
 * - Explicit server prefix: `- serverstatus 0 20` or `@server rescan`
 * - Explicit active player prefix: `@active status 0 10`
 * - Explicit MAC or known playerId prefix: `aa:bb:cc:dd:ee:ff mixer volume 50`
 * - Implicit server commands: `serverstatus 0 50`, `albums 0 20 search:"Miles Davis"`
 * - Implicit player commands: `status 0 10`, `mixer volume +5`, `playlist index +1`
 */
export function parseCliCommand(
  rawInput: string,
  options?: ParseCliOptions,
): ParsedCliCommand {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('CLI command is empty');
  }

  const activePlayerId = options?.activePlayerId?.trim() ?? '';
  const knownMap = new Map<string, string>();
  for (const id of options?.knownPlayerIds ?? []) {
    if (id.trim()) {
      knownMap.set(id.trim().toLowerCase(), id.trim());
    }
  }

  // Power-user raw JSON tuple form: ["playerId", ["cmd", ...]]
  if (trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Invalid JSON array command syntax');
    }
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 2 ||
      typeof parsed[0] !== 'string' ||
      !Array.isArray(parsed[1]) ||
      parsed[1].length === 0
    ) {
      throw new Error('JSON CLI tuple must match ["<playerId>", ["<cmd>", ...]]');
    }
    const playerId = parsed[0];
    const command = parsed[1].map((arg) =>
      typeof arg === 'number' ? arg : String(arg),
    );
    return {
      playerId,
      command,
      isServerCommand: playerId === '',
      explicitPlayer: true,
    };
  }

  const tokens = tokenizeCliInput(trimmed);
  if (tokens.length === 0) {
    throw new Error('CLI command is empty');
  }

  const first = tokens[0];
  const firstLower = first.toLowerCase();

  // Explicit server prefix: `- <cmd>` or `@server <cmd>`
  if (first === '-' || firstLower === '@server' || first === '') {
    if (tokens.length < 2) {
      throw new Error(`Missing command after "${first || '-'}" server prefix`);
    }
    return {
      playerId: '',
      command: tokens.slice(1),
      isServerCommand: true,
      explicitPlayer: true,
    };
  }

  // Explicit active player prefix: `@active <cmd>`
  if (firstLower === '@active') {
    if (tokens.length < 2) {
      throw new Error('Missing command after "@active" player prefix');
    }
    if (!activePlayerId) {
      throw new Error('No active player selected for @active command');
    }
    return {
      playerId: activePlayerId,
      command: tokens.slice(1),
      isServerCommand: false,
      explicitPlayer: true,
    };
  }

  // Explicit MAC address or known player ID prefix
  if (tokens.length >= 2) {
    const knownMatch = knownMap.get(firstLower);
    if (knownMatch) {
      return {
        playerId: knownMatch,
        command: tokens.slice(1),
        isServerCommand: false,
        explicitPlayer: true,
      };
    }

    const normalizedMac = tryNormalizeMacToken(first);
    if (normalizedMac) {
      return {
        playerId: knownMap.get(normalizedMac) ?? normalizedMac,
        command: tokens.slice(1),
        isServerCommand: false,
        explicitPlayer: true,
      };
    }
  }

  // Special case: `favorites playlist ...` is player-scoped whereas `favorites items ...` is server-scoped
  if (firstLower === 'favorites' && tokens[1]?.toLowerCase() === 'playlist') {
    return {
      playerId: activePlayerId,
      command: tokens,
      isServerCommand: false,
      explicitPlayer: false,
      ...(!activePlayerId
        ? {
            warning:
              'No active player selected for player-scoped command (prefix with "-" or "@server" for server scope)',
          }
        : {}),
    };
  }

  // Special case: `player count ?` / `player id ...` are server queries; `playerpref` is player-scoped
  if (SERVER_SCOPED_COMMANDS.has(firstLower)) {
    return {
      playerId: '',
      command: tokens,
      isServerCommand: true,
      explicitPlayer: false,
    };
  }

  return {
    playerId: activePlayerId,
    command: tokens,
    isServerCommand: false,
    explicitPlayer: false,
    ...(!activePlayerId
      ? {
          warning:
            'No active player selected for player-scoped command (prefix with "-" or "@server" for server scope)',
        }
      : {}),
  };
}

/**
 * Pure browser-compatible same-origin LMS JSON-RPC client (`/jsonrpc.js`).
 */
export class LmsJsonRpcClient {
  private readonly endpoint: string;
  private readonly defaultTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private requestCounter = 0;

  constructor(options?: JsonRpcClientOptions) {
    this.endpoint = options?.endpoint ?? DEFAULT_ENDPOINT;
    this.defaultTimeoutMs = options?.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl =
      options?.fetchImpl ??
      ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  }

  getEndpoint(): string {
    return this.endpoint;
  }

  async request<T = RawRecord>(
    playerId: string,
    command: LmsRpcCommand,
    options?: JsonRpcRequestOptions | number,
  ): Promise<T> {
    const timeoutMs =
      typeof options === 'number'
        ? options
        : (options?.timeoutMs ?? this.defaultTimeoutMs);
    const externalSignal = typeof options === 'object' ? options?.signal : undefined;

    if (externalSignal?.aborted) {
      throw new LmsRpcError('LMS JSON-RPC request aborted', 'ABORTED');
    }

    const controller = new AbortController();
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(250, timeoutMs));

    const onExternalAbort = () => controller.abort();
    externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    this.requestCounter = (this.requestCounter + 1) % 1_000_000 || 1;
    const payload = buildJsonRpcPayload(playerId, command, this.requestCounter);

    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        throw new LmsRpcError(
          `LMS authentication required (HTTP ${response.status})`,
          'AUTH',
          { httpStatus: response.status },
        );
      }

      if (!response.ok) {
        throw new LmsRpcError(
          `LMS JSON-RPC HTTP error ${response.status} ${response.statusText}`.trim(),
          'HTTP',
          { httpStatus: response.status },
        );
      }

      const body = (await response.json()) as { result?: T; error?: unknown };
      if (body.error !== undefined && body.error !== null) {
        const errMsg =
          typeof body.error === 'string' ? body.error : JSON.stringify(body.error);
        throw new LmsRpcError(`LMS JSON-RPC error: ${errMsg}`, 'RPC', {
          rpcPayload: body.error,
        });
      }

      return (body.result ?? {}) as T;
    } catch (err) {
      if (err instanceof LmsRpcError) {
        throw err;
      }
      if (timedOut) {
        throw new LmsRpcError(
          `LMS JSON-RPC request timed out after ${timeoutMs}ms`,
          'TIMEOUT',
          { cause: err },
        );
      }
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        throw new LmsRpcError('LMS JSON-RPC request aborted', 'ABORTED', {
          cause: err,
        });
      }
      const message = err instanceof Error ? err.message : String(err);
      throw new LmsRpcError(`LMS network error: ${message}`, 'NETWORK', {
        cause: err,
      });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  /**
   * Parses and executes a raw CLI command line via `/jsonrpc.js`.
   */
  async executeRawCliCommand(
    rawInput: string,
    options?: ParseCliOptions & JsonRpcRequestOptions,
  ): Promise<RawCliExecutionResult> {
    const parsed = parseCliCommand(rawInput, options);
    if (!parsed.isServerCommand && !parsed.playerId) {
      throw new Error(
        parsed.warning ??
          'No active player selected for player-scoped command (prefix with "-" or "@server" for server scope)',
      );
    }
    const startedAt = Date.now();
    const result = await this.request<RawRecord>(parsed.playerId, parsed.command, {
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
    });
    return {
      playerId: parsed.playerId,
      command: parsed.command,
      result,
      durationMs: Math.max(0, Date.now() - startedAt),
    };
  }
}
