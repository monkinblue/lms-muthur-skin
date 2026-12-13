import {
  ARTWORK_SIZE_GRID,
  ARTWORK_SIZE_NOW_PLAYING,
  LmsJsonRpcClient,
  buildRelativeArtworkUrl,
  type JsonRpcClientOptions,
  type LmsRpcCommand,
  type ParseCliOptions,
  type RawCliExecutionResult,
  type RawRecord,
} from './jsonRpc';
import { buildAudioTelemetry } from './seekInterpolation';
import type {
  Album,
  AlbumQueryOptions,
  Artist,
  Favorite,
  Genre,
  LibraryStats,
  MusicFolderItem,
  PagedResult,
  PlaybackAction,
  PlaybackMode,
  PlaybackStatus,
  Player,
  PlayerAudioPrefs,
  Playlist,
  QueueCommand,
  RepeatMode,
  RescanProgress,
  RescanStep,
  SearchResults,
  ServerStatus,
  ShuffleMode,
  Track,
  XmlBrowserActionKind,
  XmlBrowserActionSpec,
  XmlBrowserActions,
  XmlBrowserItem,
  XmlBrowserPage,
} from './types';

export const TRACK_TAGS = 'tags:acdefgiIjKlmnopqrstuvwxzyT';
export const DEFAULT_QUEUE_WINDOW_SIZE = 100;

export interface XmlBrowserBrowseOptions {
  playerId?: string;
  itemId?: string;
  searchTerm?: string;
  start?: number;
  limit?: number;
  useMenuMode?: boolean;
  actionSpec?: XmlBrowserActionSpec;
  itemParams?: Record<string, string | number>;
  commonParams?: Record<string, string | number>;
}

export interface LmsApi {
  // Server & Players
  getServerStatus(): Promise<ServerStatus>;
  getPlayers(): Promise<Player[]>;
  getPlayerStatus(
    playerId: string,
    queueLimit?: number,
    hintWindowStart?: number,
  ): Promise<PlaybackStatus>;
  getQueueSlice(playerId: string, start: number, limit?: number): Promise<Track[]>;
  getRescanProgress(): Promise<RescanProgress>;
  triggerRescan(mode?: 'rescan' | 'wipecache'): Promise<void>;
  abortRescan(): Promise<void>;

  // Transport & Player Controls
  playbackControl(playerId: string, action: PlaybackAction): Promise<void>;
  seek(playerId: string, seconds: number): Promise<void>;
  setVolume(playerId: string, volume: number): Promise<void>;
  adjustVolume(playerId: string, delta: number): Promise<void>;
  setMute(playerId: string, muted: boolean | 'toggle'): Promise<void>;
  setPower(playerId: string, power: boolean): Promise<void>;
  setShuffle(playerId: string, mode: ShuffleMode): Promise<void>;
  setRepeat(playerId: string, mode: RepeatMode): Promise<void>;
  setSleepTimer(playerId: string, seconds: number): Promise<void>;
  renamePlayer(playerId: string, name: string): Promise<void>;
  getPlayerAudioPrefs(playerId: string): Promise<PlayerAudioPrefs>;
  setPlayerAudioPrefs(
    playerId: string,
    patch: Partial<PlayerAudioPrefs>,
  ): Promise<PlayerAudioPrefs>;

  // Multi-Room Sync
  syncPlayers(leaderPlayerId: string, joiningPlayerId: string): Promise<void>;
  unsyncPlayer(playerId: string): Promise<void>;

  // Library / Vault
  getAlbums(options?: AlbumQueryOptions): Promise<PagedResult<Album>>;
  getAlbumTracks(albumId: string): Promise<Track[]>;
  getArtists(start?: number, limit?: number, search?: string): Promise<PagedResult<Artist>>;
  getGenres(start?: number, limit?: number): Promise<PagedResult<Genre>>;
  getPlaylists(start?: number, limit?: number): Promise<PagedResult<Playlist>>;
  getPlaylistTracks(playlistId: string): Promise<Track[]>;
  getFavorites(itemId?: string): Promise<Favorite[]>;
  addFavorite(url: string, title: string, icon?: string): Promise<void>;
  deleteFavorite(itemId: string): Promise<void>;
  getMusicFolder(folderId?: string): Promise<MusicFolderItem[]>;
  search(term: string, limit?: number): Promise<SearchResults>;

  // Queue & Playback Mutations
  queueAlbum(playerId: string, albumId: string, cmd?: QueueCommand): Promise<void>;
  playAlbumFromTrack(playerId: string, albumId: string, trackIndex: number): Promise<void>;
  playPlaylistFromTrack(playerId: string, playlistId: string, trackIndex: number): Promise<void>;
  queueArtist(playerId: string, artistId: string, cmd?: QueueCommand): Promise<void>;
  queueGenre(playerId: string, genreId: string, cmd?: QueueCommand): Promise<void>;
  queueTrack(playerId: string, trackId: string, cmd?: QueueCommand): Promise<void>;
  queuePlaylist(playerId: string, playlistId: string, cmd?: QueueCommand): Promise<void>;
  playFavorite(playerId: string, favoriteId: string, cmd?: QueueCommand): Promise<void>;
  playFolderItem(
    playerId: string,
    item: MusicFolderItem,
    cmd?: QueueCommand,
  ): Promise<void>;
  jumpToQueueIndex(playerId: string, index: number): Promise<void>;
  moveQueueItem(playerId: string, fromIndex: number, toIndex: number): Promise<void>;
  removeQueueIndex(playerId: string, index: number): Promise<void>;
  clearQueue(playerId: string): Promise<void>;
  saveQueueAsPlaylist(playerId: string, name: string): Promise<void>;

  // XMLBrowser / Apps / Radios (Pyrrha/Pandora, Internet Radio, Spotty, etc.)
  getAppsAndRadios(playerId?: string): Promise<XmlBrowserItem[]>;
  browseXmlBrowser(cmd: string, options?: XmlBrowserBrowseOptions): Promise<XmlBrowserPage>;
  executeXmlBrowserAction(
    playerId: string,
    item: XmlBrowserItem,
    action: XmlBrowserActionKind,
    searchTerm?: string,
  ): Promise<XmlBrowserPage | void>;

  // Raw CLI / JSON-RPC Console
  executeRawCli(rawInput: string, options?: ParseCliOptions): Promise<RawCliExecutionResult>;
  rawRequest<T = RawRecord>(playerId: string, command: LmsRpcCommand): Promise<T>;
}

// ----------------------------------------------------------------------------
// Coercion & Parsing Helpers
// ----------------------------------------------------------------------------

function isRecord(value: unknown): value is RawRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getArrayProp(obj: RawRecord, key: string): RawRecord[] {
  const value = obj[key];
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

function toBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    return trimmed === '1' || trimmed === 'true' || trimmed === 'yes';
  }
  return false;
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function toOptionalPositiveInt(value: unknown): number | undefined {
  const parsed = Math.floor(toNumber(value, 0));
  return parsed > 0 ? parsed : undefined;
}

function toOptionalPositiveNumber(value: unknown): number | undefined {
  const parsed = toNumber(value, 0);
  return parsed > 0 ? parsed : undefined;
}

function toOptionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const str = String(value).trim();
  return str.length > 0 ? str : undefined;
}

function toPlaybackMode(value: unknown, isPlayingFallback = false): PlaybackMode {
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'play' || lower === 'pause' || lower === 'stop') {
      return lower;
    }
  }
  return isPlayingFallback ? 'play' : 'stop';
}

function toTriState(value: unknown): 0 | 1 | 2 {
  const num = Math.floor(toNumber(value, 0));
  if (num === 1) return 1;
  if (num === 2) return 2;
  return 0;
}

function parsePlayerIp(rawIp: unknown): string {
  const str = toOptionalString(rawIp) ?? '';
  const ipv4PortMatch = /^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/.exec(str);
  return ipv4PortMatch ? ipv4PortMatch[1] : str;
}

function parseSyncSlaves(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function parseVolumeAndMute(
  rawVolume: unknown,
  rawMuting?: unknown,
): { volume: number; muted: boolean } {
  const numeric = toNumber(rawVolume, 0);
  const muted = numeric < 0 || toBoolean(rawMuting);
  const volume = Math.min(100, Math.max(0, Math.round(Math.abs(numeric))));
  return { volume, muted };
}

function parseScalarParams(raw: unknown): Record<string, string | number> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' || typeof v === 'number') {
      out[k] = v;
    } else if (typeof v === 'boolean') {
      out[k] = v ? 1 : 0;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseXmlBrowserActionSpec(raw: unknown): XmlBrowserActionSpec | undefined {
  if (!isRecord(raw)) return undefined;
  const rawCmd = raw.cmd;
  if (!Array.isArray(rawCmd) || rawCmd.length === 0) return undefined;
  const cmd = rawCmd.map((part) => String(part)).filter((part) => part.length > 0);
  if (cmd.length === 0) return undefined;

  return {
    cmd,
    params: parseScalarParams(raw.params),
    itemsParams: toOptionalString(raw.itemsParams),
    player: raw.player !== undefined ? Math.floor(toNumber(raw.player, 0)) : undefined,
    nextWindow: toOptionalString(raw.nextWindow),
  };
}

function parseXmlBrowserActions(raw: unknown): XmlBrowserActions | undefined {
  if (!isRecord(raw)) return undefined;
  const go = parseXmlBrowserActionSpec(raw.go) ?? parseXmlBrowserActionSpec(raw.do);
  const play = parseXmlBrowserActionSpec(raw.play);
  const add = parseXmlBrowserActionSpec(raw.add);
  const insert =
    parseXmlBrowserActionSpec(raw['add-hold']) ?? parseXmlBrowserActionSpec(raw.insert);
  const more = parseXmlBrowserActionSpec(raw.more);

  if (!go && !play && !add && !insert && !more) return undefined;
  return {
    ...(go ? { go } : {}),
    ...(play ? { play } : {}),
    ...(add ? { add } : {}),
    ...(insert ? { insert } : {}),
    ...(more ? { more } : {}),
  };
}

// ----------------------------------------------------------------------------
// Pure Command Builders & Windowing Helpers (Exported for Unit Testing)
// ----------------------------------------------------------------------------

/**
 * Computes the optimal queue window start index for large LMS playlists (> windowSize)
 * so the currently playing track plus generous "Up Next" lookahead stay visible.
 */
export function computeQueueWindowStart(
  playlistCurIndex: number,
  playlistTracks: number,
  windowSize = DEFAULT_QUEUE_WINDOW_SIZE,
): number {
  const safeSize = Math.max(1, Math.floor(windowSize));
  const safeTotal = Math.max(0, Math.floor(playlistTracks));
  const safeCur = Math.floor(playlistCurIndex);

  if (safeTotal <= safeSize || safeCur < 0) {
    return 0;
  }

  // Keep ~20 earlier tracks for context and ~80 upcoming tracks when possible
  const leadContext = Math.min(20, Math.floor(safeSize * 0.2));
  if (safeCur < safeSize - leadContext) {
    return 0;
  }

  const maxStart = Math.max(0, safeTotal - safeSize);
  return Math.min(maxStart, Math.max(0, safeCur - leadContext));
}

function serializeParams(params: Record<string, string | number>): string[] {
  const result: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (!key) continue;
    result.push(`${key}:${value}`);
  }
  return result;
}

/**
 * Builds an LMS XMLBrowser `items` browse command for Apps, Radios, Pandora/Pyrrha,
 * TuneIn, Spotty, Favorites, and recursive `item_id` traversal with optional search input.
 */
export function buildXmlBrowserBrowseCommand(
  cmd: string,
  options?: Omit<XmlBrowserBrowseOptions, 'playerId'>,
): LmsRpcCommand {
  const start = Math.max(0, Math.floor(options?.start ?? 0));
  const limit = Math.max(1, Math.floor(options?.limit ?? 120));
  const searchTerm = options?.searchTerm?.trim();

  if (options?.actionSpec) {
    const spec = options.actionSpec;
    const mergedParams: Record<string, string | number> = {
      ...(spec.params ?? {}),
      ...(options.commonParams ?? {}),
      ...(options.itemParams ?? {}),
    };

    if (
      options.itemId &&
      mergedParams.item_id === undefined &&
      mergedParams.album_id === undefined &&
      mergedParams.artist_id === undefined &&
      mergedParams.playlist_id === undefined &&
      mergedParams.track_id === undefined
    ) {
      mergedParams.item_id = options.itemId;
    }

    let replacedTaggedInput = false;
    if (searchTerm) {
      for (const [key, val] of Object.entries(mergedParams)) {
        if (val === '__TAGGEDINPUT__') {
          mergedParams[key] = searchTerm;
          replacedTaggedInput = true;
        }
      }
      if (!replacedTaggedInput) {
        mergedParams.search = searchTerm;
      }
    }

    if (mergedParams.want_url === undefined) {
      mergedParams.want_url = 1;
    }

    return [...spec.cmd, start, limit, ...serializeParams(mergedParams)];
  }

  const command: LmsRpcCommand = [cmd, 'items', start, limit, 'want_url:1'];
  if (options?.useMenuMode) {
    command.push('menu:1');
  }
  if (options?.itemId !== undefined && options.itemId !== '') {
    command.push(`item_id:${options.itemId}`);
  }
  if (searchTerm) {
    command.push(`search:${searchTerm}`);
  }
  const extraParams: Record<string, string | number> = {
    ...(options?.commonParams ?? {}),
    ...(options?.itemParams ?? {}),
  };
  for (const [k, v] of Object.entries(extraParams)) {
    if (k === 'item_id' && options?.itemId) continue;
    if (k === 'search' && searchTerm) continue;
    if (k === 'want_url') continue;
    if (k === 'menu' && options?.useMenuMode) continue;
    command.push(`${k}:${v}`);
  }
  return command;
}

/**
 * Builds the LMS JSON-RPC command for an XMLBrowser item action (`go`, `play`, `add`, `insert`).
 * Prefers plugin-supplied Jive `actions` / `baseActions` specs (substituting `__TAGGEDINPUT__`
 * when a search term is supplied) and cleanly falls back to standard `<cmd> items` /
 * `<cmd> playlist <play|add|insert>` commands.
 */
export function buildXmlBrowserActionCommand(
  item: XmlBrowserItem,
  action: XmlBrowserActionKind,
  options?: { searchTerm?: string; start?: number; limit?: number },
): LmsRpcCommand {
  const start = Math.max(0, Math.floor(options?.start ?? 0));
  const limit = Math.max(1, Math.floor(options?.limit ?? 120));
  const searchTerm = options?.searchTerm?.trim();

  const spec: XmlBrowserActionSpec | undefined =
    item.actions?.[action] ?? item.baseActions?.[action];

  if (spec) {
    const itemsParamsKey = spec.itemsParams ?? 'params';
    const selectedItemParams =
      (itemsParamsKey !== 'params'
        ? item.namedParamSets?.[itemsParamsKey]
        : item.params) ??
      item.params ??
      {};

    const mergedParams: Record<string, string | number> = {
      ...(spec.params ?? {}),
      ...(item.commonParams ?? {}),
      ...selectedItemParams,
    };

    let replacedTaggedInput = false;
    if (searchTerm) {
      for (const [k, v] of Object.entries(mergedParams)) {
        if (v === '__TAGGEDINPUT__') {
          mergedParams[k] = searchTerm;
          replacedTaggedInput = true;
        }
      }
      if (!replacedTaggedInput) {
        mergedParams.search = searchTerm;
      }
    }

    const isBrowseCmd =
      action === 'go' &&
      (spec.cmd.includes('items') ||
        spec.cmd.includes('albums') ||
        spec.cmd.includes('tracks') ||
        spec.cmd.includes('artists') ||
        spec.cmd.includes('titles'));

    if (
      item.id &&
      mergedParams.item_id === undefined &&
      mergedParams.track_id === undefined &&
      mergedParams.album_id === undefined &&
      mergedParams.artist_id === undefined &&
      mergedParams.playlist_id === undefined &&
      (spec.cmd.includes('items') || spec.cmd.includes('playlist'))
    ) {
      mergedParams.item_id = item.id;
    }

    if (isBrowseCmd) {
      if (mergedParams.want_url === undefined) {
        mergedParams.want_url = 1;
      }
      return [...spec.cmd, start, limit, ...serializeParams(mergedParams)];
    }

    return [...spec.cmd, ...serializeParams(mergedParams)];
  }

  if (action === 'go') {
    return buildXmlBrowserBrowseCommand(item.cmd, {
      itemId: item.kind === 'item' ? item.id : undefined,
      searchTerm,
      start,
      limit,
      useMenuMode: true,
      itemParams: item.params,
    });
  }

  const verb = action === 'play' ? 'play' : action === 'insert' ? 'insert' : 'add';
  if (item.id && item.cmd) {
    return [item.cmd, 'playlist', verb, `item_id:${item.id}`];
  }
  if (item.url) {
    return ['playlist', verb, item.url];
  }
  return [item.cmd, 'playlist', verb];
}

/**
 * Parses LMS `rescanprogress` JSON-RPC responses into structured step progress.
 */
export function parseRescanProgress(raw: RawRecord): RescanProgress {
  const rescanning = toBoolean(raw.rescan);
  const totalTime = toOptionalString(raw.totaltime);
  const steps: RescanStep[] = [];

  const metaKeys = new Set([
    'rescan',
    'totaltime',
    'steps',
    'fullname',
    'info',
    'progressname',
    'progressdone',
    'progresstotal',
  ]);
  const declaredSteps =
    typeof raw.steps === 'string' && raw.steps.trim()
      ? raw.steps
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const candidateKeys =
    declaredSteps.length > 0
      ? declaredSteps
      : Object.keys(raw).filter(
          (k) => !metaKeys.has(k) && !k.endsWith('_done') && !k.endsWith('_total'),
        );

  const globalProgressName = toOptionalString(raw.progressname)?.toLowerCase();
  const globalDone = toOptionalPositiveNumber(raw.progressdone);
  const globalTotal = toOptionalPositiveNumber(raw.progresstotal);

  let activeStep: string | undefined;
  let activePercent: number | undefined;

  for (const key of candidateKeys) {
    const val = raw[key];
    if (val === undefined || val === null) continue;
    const strVal = String(val).trim();
    if (!strVal) continue;

    let progress = 0;
    let done: number | undefined;
    let total: number | undefined;

    const fractionMatch = /^(\d+)\s*(?:\/|of)\s*(\d+)$/i.exec(strVal);
    if (strVal.toLowerCase() === 'done') {
      progress = 100;
    } else if (fractionMatch) {
      done = Number(fractionMatch[1]);
      total = Number(fractionMatch[2]);
      progress = total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0;
    } else {
      const numeric = Number(strVal.replace(/%$/, ''));
      if (Number.isFinite(numeric)) {
        progress = Math.max(0, Math.min(100, Math.round(numeric)));
      }
    }

    // Check companion `${key}_done` / `${key}_total` or global `progressdone` / `progresstotal`
    if (done === undefined || total === undefined) {
      const stepDone = toOptionalPositiveNumber(raw[`${key}_done`]);
      const stepTotal = toOptionalPositiveNumber(raw[`${key}_total`]);
      if (stepDone !== undefined && stepTotal !== undefined) {
        done = Math.floor(stepDone);
        total = Math.floor(stepTotal);
      } else if (
        globalDone !== undefined &&
        globalTotal !== undefined &&
        ((globalProgressName && key.toLowerCase() === globalProgressName) ||
          (progress < 100 && activeStep === undefined))
      ) {
        done = Math.floor(globalDone);
        total = Math.floor(globalTotal);
      }
    }

    const stepObj: RescanStep = {
      name: key,
      progress,
      ...(done !== undefined && total !== undefined ? { done, total } : {}),
    };
    steps.push(stepObj);
    if (progress < 100 && activeStep === undefined) {
      activeStep = key;
      activePercent = progress;
    }
  }

  if (activeStep === undefined && steps.length > 0) {
    const last = steps[steps.length - 1];
    activeStep = last.name;
    activePercent = last.progress;
  }

  return {
    rescanning,
    totalTime,
    activeStep,
    percent: activePercent,
    steps,
    raw,
  };
}

// ----------------------------------------------------------------------------
// Live Same-Origin LMS API Implementation
// ----------------------------------------------------------------------------

export class LiveLmsApi implements LmsApi {
  readonly rpc: LmsJsonRpcClient;
  private cachedLibraryName: string | null = null;

  constructor(clientOrOptions?: LmsJsonRpcClient | JsonRpcClientOptions) {
    this.rpc =
      clientOrOptions instanceof LmsJsonRpcClient
        ? clientOrOptions
        : new LmsJsonRpcClient(clientOrOptions);
  }

  /** Resets cached server metadata (e.g. when re-establishing a connection). */
  resetServerCache(): void {
    this.cachedLibraryName = null;
  }

  // --------------------------------------------------------------------------
  // Server & Player Status
  // --------------------------------------------------------------------------

  async getServerStatus(): Promise<ServerStatus> {
    const res = await this.rpc.request<RawRecord>('', ['serverstatus', 0, 100]);

    const scanning = toBoolean(res.rescan);
    const progressName = toOptionalString(res.progressname);
    const progressDone = toOptionalPositiveNumber(res.progressdone);
    const progressTotal = toOptionalPositiveNumber(res.progresstotal);
    let scanProgress: string | undefined;
    if (scanning) {
      if (progressName && progressDone !== undefined && progressTotal !== undefined) {
        scanProgress = `${progressName} (${progressDone}/${progressTotal})`;
      } else if (progressName) {
        scanProgress = progressName;
      } else if (progressDone !== undefined && progressTotal !== undefined) {
        scanProgress = `${progressDone}/${progressTotal}`;
      }
    }

    const libraryStats: LibraryStats = {
      totalTracks: Math.floor(toNumber(res['info total songs'], 0)),
      totalAlbums: Math.floor(toNumber(res['info total albums'], 0)),
      totalArtists: Math.floor(toNumber(res['info total artists'], 0)),
      totalGenres: Math.floor(toNumber(res['info total genres'], 0)),
      totalDuration: toNumber(res['info total duration'], 0),
      scanning,
      ...(scanProgress ? { scanProgress } : {}),
    };

    const rawPlayers = getArrayProp(res, 'players_loop');
    const basePlayers: Player[] = rawPlayers.map((item) => {
      const id = String(item.playerid ?? '');
      const isPlaying = toBoolean(item.isplaying);
      const connected = toBoolean(item.connected ?? 1);
      const power = toBoolean(item.power ?? 0);

      return {
        id,
        name: toOptionalString(item.name) ?? id,
        model: toOptionalString(item.model) ?? 'unknown',
        modelName: toOptionalString(item.modelname) ?? toOptionalString(item.model) ?? 'Player',
        ip: parsePlayerIp(item.ip),
        connected,
        power,
        isPlaying,
        mode: isPlaying ? 'play' : 'stop',
        volume: 50,
        muted: false,
        syncMaster: null,
        syncSlaves: [],
        canPowerOff: toBoolean(item.canpoweroff ?? 1),
        displayType: toOptionalString(item.displaytype),
        firmware: toOptionalString(item.firmware),
      };
    });

    // Enrich connected players in parallel with live volume, mute, mode, and sync topology
    const enrichedPlayers = await Promise.all(
      basePlayers.map(async (player): Promise<Player> => {
        if (!player.id || !player.connected) {
          return player;
        }
        try {
          const status = await this.rpc.request<RawRecord>(player.id, ['status', 0, 0], 4000);
          const { volume, muted } = parseVolumeAndMute(
            status['mixer volume'],
            status['mixer muting'],
          );
          const mode = toPlaybackMode(status.mode, player.isPlaying);
          const syncMaster = toOptionalString(status.sync_master) ?? null;
          const syncSlaves = parseSyncSlaves(status.sync_slaves);

          return {
            ...player,
            power: status.power !== undefined ? toBoolean(status.power) : player.power,
            mode,
            isPlaying: mode === 'play',
            volume,
            muted,
            syncMaster,
            syncSlaves,
          };
        } catch {
          return player;
        }
      }),
    );

    let serverName =
      toOptionalString(res.server_name) ??
      toOptionalString(res.libraryname) ??
      '';

    if (serverName) {
      this.cachedLibraryName = serverName;
    } else if (this.cachedLibraryName !== null) {
      serverName = this.cachedLibraryName;
    } else {
      try {
        const prefRes = await this.rpc.request<RawRecord>('', ['pref', 'libraryname', '?'], 2500);
        serverName = toOptionalString(prefRes._p2) ?? '';
        this.cachedLibraryName = serverName;
      } catch {
        // Optional lookup failure falls back cleanly (retry next poll if needed)
      }
    }

    let rescanProgress: RescanProgress | undefined;
    if (scanning) {
      try {
        rescanProgress = await this.getRescanProgress();
      } catch {
        // Ignore transient rescanprogress failure
      }
    }

    return {
      serverName: serverName || 'Lyrion Music Server',
      serverVersion: toOptionalString(res.version) ?? '',
      serverUuid: toOptionalString(res.uuid) ?? '',
      ip: toOptionalString(res.ip),
      httpPort: toOptionalPositiveInt(res.httpport),
      libraryStats,
      players: enrichedPlayers,
      ...(rescanProgress ? { rescanProgress } : {}),
      updatedAt: Date.now(),
    };
  }

  async getPlayers(): Promise<Player[]> {
    const status = await this.getServerStatus();
    return status.players;
  }

  async getPlayerStatus(
    playerId: string,
    queueLimit = DEFAULT_QUEUE_WINDOW_SIZE,
    hintWindowStart?: number,
  ): Promise<PlaybackStatus> {
    const initialStart =
      hintWindowStart !== undefined &&
      Number.isFinite(hintWindowStart) &&
      hintWindowStart > 0
        ? Math.floor(hintWindowStart)
        : 0;

    const res = await this.rpc.request<RawRecord>(playerId, [
      'status',
      initialStart,
      queueLimit,
      TRACK_TAGS,
    ]);

    const mode = toPlaybackMode(res.mode);
    const power = toBoolean(res.power ?? 0);
    const { volume, muted } = parseVolumeAndMute(res['mixer volume'], res['mixer muting']);
    const shuffle = toTriState(res['playlist shuffle']);
    const repeat = toTriState(res['playlist repeat']);
    const playlistTracks = Math.floor(toNumber(res.playlist_tracks, 0));

    const hasCurIndex =
      res.playlist_cur_index !== undefined &&
      res.playlist_cur_index !== null &&
      String(res.playlist_cur_index).trim() !== '';
    const parsedCurIndex = hasCurIndex ? Math.floor(toNumber(res.playlist_cur_index, -1)) : -1;
    const playlistCurIndex = Number.isFinite(parsedCurIndex) ? parsedCurIndex : -1;

    let rawQueue = getArrayProp(res, 'playlist_loop');
    let windowStart = initialStart;

    // For large queues (> queueLimit), center the window around playlistCurIndex.
    // Reusing `hintWindowStart` eliminates redundant double 200-track RPCs on steady-state polls.
    const desiredStart =
      playlistTracks > queueLimit && playlistCurIndex >= 0
        ? computeQueueWindowStart(playlistCurIndex, playlistTracks, queueLimit)
        : 0;

    if (desiredStart !== initialStart || (initialStart > 0 && rawQueue.length === 0 && playlistTracks > 0)) {
      try {
        const centeredRes = await this.rpc.request<RawRecord>(
          playerId,
          ['status', desiredStart, queueLimit, TRACK_TAGS],
          5000,
        );
        const centeredLoop = getArrayProp(centeredRes, 'playlist_loop');
        if (centeredLoop.length > 0 || desiredStart === 0) {
          rawQueue = centeredLoop;
          windowStart = desiredStart;
        }
      } catch {
        // Keep initial slice on transient error
      }
    }

    const isRemote = toBoolean(res.remote);
    const queue: Track[] = rawQueue.map((item, idx) =>
      this.parseTrack(item, windowStart + idx, isRemote, ARTWORK_SIZE_GRID),
    );

    let currentTrack: Track | null = null;
    if (playlistCurIndex >= 0) {
      const curRaw =
        rawQueue.find((item, idx) => {
          const rawIdx = item['playlist index'];
          const resolved =
            rawIdx !== undefined && rawIdx !== null && String(rawIdx) !== ''
              ? Math.floor(toNumber(rawIdx, windowStart + idx))
              : windowStart + idx;
          return resolved === playlistCurIndex;
        }) ??
        (playlistCurIndex - windowStart >= 0 && playlistCurIndex - windowStart < rawQueue.length
          ? rawQueue[playlistCurIndex - windowStart]
          : undefined);
      if (curRaw) {
        currentTrack = this.parseTrack(
          curRaw,
          playlistCurIndex,
          isRemote,
          ARTWORK_SIZE_NOW_PLAYING,
        );
      }
    }

    // Fallback: fetch exact current track if outside window
    if (!currentTrack && playlistCurIndex >= 0 && playlistTracks > 0) {
      try {
        const currentRes = await this.rpc.request<RawRecord>(
          playerId,
          ['status', '-', 1, TRACK_TAGS],
          4000,
        );
        const currentLoop = getArrayProp(currentRes, 'playlist_loop');
        if (currentLoop.length > 0) {
          currentTrack = this.parseTrack(
            currentLoop[0],
            playlistCurIndex,
            isRemote,
            ARTWORK_SIZE_NOW_PLAYING,
          );
        }
      } catch {
        // Fall through to remoteMeta / queue[0]
      }
    }

    const remoteMeta = isRecord(res.remoteMeta) ? res.remoteMeta : null;
    const remoteMetaTitle = remoteMeta ? toOptionalString(remoteMeta.title) : undefined;
    const currentStreamTitle = toOptionalString(res.current_title);

    if (remoteMeta) {
      const parsedRemote = this.parseTrack(
        remoteMeta,
        playlistCurIndex >= 0 ? playlistCurIndex : 0,
        true,
        ARTWORK_SIZE_NOW_PLAYING,
      );
      if (!currentTrack) {
        currentTrack = parsedRemote;
      } else {
        const mergedBitrate = parsedRemote.bitrate ?? currentTrack.bitrate;
        const mergedSampleRate = parsedRemote.sampleRate ?? currentTrack.sampleRate;
        const mergedSampleSize = parsedRemote.sampleSize ?? currentTrack.sampleSize;
        const mergedType = parsedRemote.type ?? currentTrack.type;
        const mergedDuration = parsedRemote.duration || currentTrack.duration;
        currentTrack = {
          ...currentTrack,
          title: remoteMetaTitle ?? currentStreamTitle ?? currentTrack.title,
          artist: toOptionalString(remoteMeta.artist) ?? currentTrack.artist,
          album: toOptionalString(remoteMeta.album) ?? currentTrack.album,
          duration: mergedDuration,
          artworkUrl: parsedRemote.artworkUrl ?? currentTrack.artworkUrl,
          coverId: parsedRemote.coverId ?? currentTrack.coverId,
          bitrate: mergedBitrate,
          sampleRate: mergedSampleRate,
          sampleSize: mergedSampleSize,
          type: mergedType,
          remote: true,
          remoteTitle: toOptionalString(remoteMeta.remote_title) ?? currentTrack.remoteTitle,
          telemetry: buildAudioTelemetry({
            type: mergedType,
            bitrate: mergedBitrate,
            sampleRate: mergedSampleRate,
            sampleSize: mergedSampleSize,
            duration: mergedDuration,
            remote: true,
          }),
        };
      }
    } else if (!currentTrack && rawQueue.length > 0) {
      currentTrack = this.parseTrack(
        rawQueue[0],
        windowStart,
        isRemote,
        ARTWORK_SIZE_NOW_PLAYING,
      );
    }

    // Prefer structured remoteMeta.title over combined ICY "Artist - Title" current_title
    if (currentTrack && currentStreamTitle && isRemote && !remoteMetaTitle) {
      currentTrack = {
        ...currentTrack,
        title: currentStreamTitle,
      };
    }

    const syncMaster = toOptionalString(res.sync_master) ?? null;
    const syncSlaves = parseSyncSlaves(res.sync_slaves);
    const selfLower = playerId.toLowerCase();
    const syncedSet = new Set<string>();
    if (syncMaster && syncMaster.toLowerCase() !== selfLower) {
      syncedSet.add(syncMaster);
    }
    for (const slave of syncSlaves) {
      if (slave.toLowerCase() !== selfLower) {
        syncedSet.add(slave);
      }
    }

    const time = Math.max(0, toNumber(res.time, 0));
    const duration = Math.max(0, toNumber(res.duration, currentTrack?.duration ?? 0));
    const rate = res.rate !== undefined ? toNumber(res.rate, 1) : mode === 'play' ? 1 : 0;
    const rawSleep = toNumber(res.will_sleep_in, 0);
    const sleepRemainingSec = rawSleep > 0 ? Math.round(rawSleep) : 0;

    return {
      playerId,
      playerName: toOptionalString(res.player_name) ?? playerId,
      power,
      mode,
      time,
      duration,
      volume,
      muted,
      shuffle,
      repeat,
      playlistTracks,
      playlistCurIndex,
      queueWindowStart: windowStart,
      currentTrack,
      queue,
      syncedWith: Array.from(syncedSet),
      syncMaster,
      syncSlaves,
      rate,
      isRemote,
      currentTitle: currentStreamTitle,
      sleepRemainingSec,
      updatedAt: Date.now(),
    };
  }

  async getQueueSlice(
    playerId: string,
    start: number,
    limit = DEFAULT_QUEUE_WINDOW_SIZE,
  ): Promise<Track[]> {
    const safeStart = Math.max(0, Math.floor(start));
    const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
    const res = await this.rpc.request<RawRecord>(playerId, [
      'status',
      safeStart,
      safeLimit,
      TRACK_TAGS,
    ]);
    return getArrayProp(res, 'playlist_loop').map((item, idx) =>
      this.parseTrack(item, safeStart + idx),
    );
  }

  async getRescanProgress(): Promise<RescanProgress> {
    const res = await this.rpc.request<RawRecord>('', ['rescanprogress']);
    return parseRescanProgress(res);
  }

  async triggerRescan(mode: 'rescan' | 'wipecache' = 'rescan'): Promise<void> {
    await this.rpc.request('', [mode === 'wipecache' ? 'wipecache' : 'rescan']);
  }

  async abortRescan(): Promise<void> {
    await this.rpc.request('', ['abortscan']);
  }

  // --------------------------------------------------------------------------
  // Transport & Player Controls
  // --------------------------------------------------------------------------

  async playbackControl(playerId: string, action: PlaybackAction): Promise<void> {
    let command: LmsRpcCommand;
    switch (action) {
      case 'play':
        command = ['play'];
        break;
      case 'pause':
        command = ['pause', '1'];
        break;
      case 'toggle':
        command = ['pause'];
        break;
      case 'stop':
        command = ['stop'];
        break;
      case 'next':
        command = ['playlist', 'index', '+1'];
        break;
      case 'prev':
        command = ['playlist', 'index', '-1'];
        break;
    }
    await this.rpc.request(playerId, command);
  }

  async seek(playerId: string, seconds: number): Promise<void> {
    const target = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
    await this.rpc.request(playerId, ['time', target]);
  }

  async setVolume(playerId: string, volume: number): Promise<void> {
    const clamped = Math.min(100, Math.max(0, Math.round(volume)));
    await this.rpc.request(playerId, ['mixer', 'volume', clamped]);
  }

  async adjustVolume(playerId: string, delta: number): Promise<void> {
    const rounded = Math.round(delta);
    const formatted = rounded >= 0 ? `+${rounded}` : `${rounded}`;
    await this.rpc.request(playerId, ['mixer', 'volume', formatted]);
  }

  async setMute(playerId: string, muted: boolean | 'toggle'): Promise<void> {
    const arg = muted === 'toggle' ? 'toggle' : muted ? 1 : 0;
    await this.rpc.request(playerId, ['mixer', 'muting', arg]);
  }

  async setPower(playerId: string, power: boolean): Promise<void> {
    await this.rpc.request(playerId, ['power', power ? 1 : 0]);
  }

  async setShuffle(playerId: string, mode: ShuffleMode): Promise<void> {
    await this.rpc.request(playerId, ['playlist', 'shuffle', mode]);
  }

  async setRepeat(playerId: string, mode: RepeatMode): Promise<void> {
    await this.rpc.request(playerId, ['playlist', 'repeat', mode]);
  }

  async setSleepTimer(playerId: string, seconds: number): Promise<void> {
    const clamped = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    await this.rpc.request(playerId, ['sleep', clamped]);
  }

  async renamePlayer(playerId: string, name: string): Promise<void> {
    await this.rpc.request(playerId, ['name', name.trim()]);
  }

  async getPlayerAudioPrefs(playerId: string): Promise<PlayerAudioPrefs> {
    const readPref = async (key: string): Promise<unknown> => {
      try {
        const res = await this.rpc.request<RawRecord>(playerId, ['playerpref', key, '?'], 4000);
        return res._p2;
      } catch {
        return undefined;
      }
    };

    const [tType, tDur, rgMode, syncVol, digVol] = await Promise.all([
      readPref('transitionType'),
      readPref('transitionDuration'),
      readPref('replayGainMode'),
      readPref('syncVolume'),
      readPref('digitalVolumeControl'),
    ]);

    return {
      transitionType: Math.max(0, Math.min(4, Math.floor(toNumber(tType, 0)))) as
        | 0
        | 1
        | 2
        | 3
        | 4,
      transitionDuration: Math.max(0, Math.min(30, Math.floor(toNumber(tDur, 10)))),
      replayGainMode: Math.max(0, Math.min(3, Math.floor(toNumber(rgMode, 0)))) as
        | 0
        | 1
        | 2
        | 3,
      syncVolume: toBoolean(syncVol ?? 0),
      digitalVolumeControl: digVol !== undefined ? toBoolean(digVol) : true,
    };
  }

  async setPlayerAudioPrefs(
    playerId: string,
    patch: Partial<PlayerAudioPrefs>,
  ): Promise<PlayerAudioPrefs> {
    const ops: Promise<unknown>[] = [];
    if (patch.transitionType !== undefined) {
      const clamped = Math.max(0, Math.min(4, Math.floor(patch.transitionType)));
      ops.push(this.rpc.request(playerId, ['playerpref', 'transitionType', clamped]));
    }
    if (patch.transitionDuration !== undefined) {
      const clamped = Math.max(0, Math.min(30, Math.floor(patch.transitionDuration)));
      ops.push(this.rpc.request(playerId, ['playerpref', 'transitionDuration', clamped]));
    }
    if (patch.replayGainMode !== undefined) {
      const clamped = Math.max(0, Math.min(3, Math.floor(patch.replayGainMode)));
      ops.push(this.rpc.request(playerId, ['playerpref', 'replayGainMode', clamped]));
    }
    if (patch.syncVolume !== undefined) {
      ops.push(this.rpc.request(playerId, ['playerpref', 'syncVolume', patch.syncVolume ? 1 : 0]));
    }
    if (patch.digitalVolumeControl !== undefined) {
      ops.push(
        this.rpc.request(playerId, [
          'playerpref',
          'digitalVolumeControl',
          patch.digitalVolumeControl ? 1 : 0,
        ]),
      );
    }

    if (ops.length > 0) {
      await Promise.all(ops);
    }
    return this.getPlayerAudioPrefs(playerId);
  }

  // --------------------------------------------------------------------------
  // Multi-Room Sync (Leader-Preserving LMS Convention)
  // --------------------------------------------------------------------------

  /**
   * Adds `joiningPlayerId` into `leaderPlayerId`'s sync group so `leaderPlayerId`'s
   * playback state and queue are preserved: `[leaderPlayerId, ['sync', joiningPlayerId]]`.
   */
  async syncPlayers(leaderPlayerId: string, joiningPlayerId: string): Promise<void> {
    await this.rpc.request(leaderPlayerId, ['sync', joiningPlayerId]);
  }

  /**
   * Removes `playerId` from its current sync group: `[playerId, ['sync', '-']]`.
   */
  async unsyncPlayer(playerId: string): Promise<void> {
    await this.rpc.request(playerId, ['sync', '-']);
  }

  // --------------------------------------------------------------------------
  // Library / Vault Queries
  // --------------------------------------------------------------------------

  async getAlbums(options?: AlbumQueryOptions): Promise<PagedResult<Album>> {
    const start = Math.max(0, Math.floor(options?.start ?? 0));
    const limit = Math.max(1, Math.floor(options?.limit ?? 60));

    const command: LmsRpcCommand = ['albums', start, limit, 'tags:aljytSS'];

    if (options?.sort) command.push(`sort:${options.sort}`);
    if (options?.search?.trim()) command.push(`search:${options.search.trim()}`);
    if (options?.artistId) command.push(`artist_id:${options.artistId}`);
    if (options?.genreId) command.push(`genre_id:${options.genreId}`);
    if (options?.year) command.push(`year:${options.year}`);

    const res = await this.rpc.request<RawRecord>('', command);
    const items = getArrayProp(res, 'albums_loop').map((item) => this.parseAlbum(item));
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getAlbumTracks(albumId: string): Promise<Track[]> {
    const res = await this.rpc.request<RawRecord>('', [
      'tracks',
      0,
      250,
      `album_id:${albumId}`,
      TRACK_TAGS,
      'sort:tracknum',
    ]);
    const rows = getArrayProp(res, 'titles_loop');
    const source = rows.length > 0 ? rows : getArrayProp(res, 'tracks_loop');
    return source.map((item, idx) => this.parseTrack(item, idx));
  }

  async getArtists(start = 0, limit = 100, search?: string): Promise<PagedResult<Artist>> {
    const command: LmsRpcCommand = [
      'artists',
      Math.max(0, Math.floor(start)),
      Math.max(1, Math.floor(limit)),
    ];
    if (search?.trim()) {
      command.push(`search:${search.trim()}`);
    }

    const res = await this.rpc.request<RawRecord>('', command);
    const items: Artist[] = getArrayProp(res, 'artists_loop').map((item) => ({
      id: String(item.id ?? ''),
      name: toOptionalString(item.artist) ?? toOptionalString(item.name) ?? 'Unknown Artist',
      albumCount: toOptionalPositiveInt(item.albums),
    }));
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getGenres(start = 0, limit = 100): Promise<PagedResult<Genre>> {
    const res = await this.rpc.request<RawRecord>('', [
      'genres',
      Math.max(0, Math.floor(start)),
      Math.max(1, Math.floor(limit)),
    ]);
    const items: Genre[] = getArrayProp(res, 'genres_loop').map((item) => ({
      id: String(item.id ?? ''),
      name: toOptionalString(item.genre) ?? toOptionalString(item.name) ?? 'Unknown Genre',
      albumCount: toOptionalPositiveInt(item.albums),
    }));
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getPlaylists(start = 0, limit = 100): Promise<PagedResult<Playlist>> {
    const res = await this.rpc.request<RawRecord>('', [
      'playlists',
      Math.max(0, Math.floor(start)),
      Math.max(1, Math.floor(limit)),
      'tags:u',
    ]);
    const items = getArrayProp(res, 'playlists_loop').map((item) => this.parsePlaylist(item));
    const total = Math.floor(toNumber(res.count, items.length));
    return { items, total };
  }

  async getPlaylistTracks(playlistId: string): Promise<Track[]> {
    const res = await this.rpc.request<RawRecord>('', [
      'playlists',
      'tracks',
      0,
      500,
      `playlist_id:${playlistId}`,
      TRACK_TAGS,
    ]);
    const rows = getArrayProp(res, 'playlisttracks_loop');
    const source = rows.length > 0 ? rows : getArrayProp(res, 'titles_loop');
    return source.map((item, idx) => this.parseTrack(item, idx));
  }

  async getFavorites(itemId?: string): Promise<Favorite[]> {
    const command: LmsRpcCommand = ['favorites', 'items', 0, 200, 'want_url:1'];
    if (itemId !== undefined && itemId !== '') {
      command.push(`item_id:${itemId}`);
    }
    const res = await this.rpc.request<RawRecord>('', command);
    return getArrayProp(res, 'loop_loop').map((item) => {
      const rawImage = toOptionalString(item.image) ?? toOptionalString(item.icon);
      return {
        id: String(item.id ?? ''),
        name: toOptionalString(item.name) ?? toOptionalString(item.title) ?? 'Favorite',
        type: toOptionalString(item.type) ?? 'unknown',
        image: rawImage ? buildRelativeArtworkUrl({ artworkUrl: rawImage }) : undefined,
        hasItems: toBoolean(item.hasitems ?? 0),
        isAudio: toBoolean(item.isaudio ?? 0),
        url: toOptionalString(item.url),
      };
    });
  }

  async addFavorite(url: string, title: string, icon?: string): Promise<void> {
    const cleanUrl = url.trim();
    const cleanTitle = title.trim();
    if (!cleanUrl || !cleanTitle) {
      throw new Error('Favorite URL and title are required');
    }
    const command: LmsRpcCommand = ['favorites', 'add', `url:${cleanUrl}`, `title:${cleanTitle}`];
    if (icon?.trim()) {
      command.push(`icon:${icon.trim()}`);
    }
    await this.rpc.request('', command);
  }

  async deleteFavorite(itemId: string): Promise<void> {
    const cleanId = itemId.trim();
    if (!cleanId) {
      throw new Error('Favorite item_id is required');
    }
    await this.rpc.request('', ['favorites', 'delete', `item_id:${cleanId}`]);
  }

  async getMusicFolder(folderId?: string): Promise<MusicFolderItem[]> {
    const command: LmsRpcCommand = ['musicfolder', 0, 250, 'tags:u'];
    if (folderId !== undefined && folderId !== '') {
      command.push(`folder_id:${folderId}`);
    }
    const res = await this.rpc.request<RawRecord>('', command);
    return getArrayProp(res, 'folder_loop').map((item) => {
      const rawType = (toOptionalString(item.type) ?? '').toLowerCase();
      const type: MusicFolderItem['type'] =
        rawType === 'folder'
          ? 'folder'
          : rawType === 'track'
            ? 'track'
            : rawType === 'playlist'
              ? 'playlist'
              : 'unknown';
      return {
        id: String(item.id ?? ''),
        name: toOptionalString(item.filename) ?? toOptionalString(item.title) ?? 'Item',
        type,
        url: toOptionalString(item.url),
      };
    });
  }

  async search(term: string, limit = 25): Promise<SearchResults> {
    const trimmed = term.trim();
    if (!trimmed) {
      return { albums: [], artists: [], tracks: [], playlists: [] };
    }

    const maxItems = Math.max(1, Math.floor(limit));
    const [albumsRes, artistsRes, tracksRes, playlistsRes] = await Promise.allSettled([
      this.getAlbums({ start: 0, limit: maxItems, search: trimmed }),
      this.getArtists(0, maxItems, trimmed),
      this.rpc.request<RawRecord>('', ['tracks', 0, maxItems, `search:${trimmed}`, TRACK_TAGS]),
      this.rpc.request<RawRecord>('', ['playlists', 0, maxItems, `search:${trimmed}`, 'tags:u']),
    ]);

    if (
      albumsRes.status === 'rejected' &&
      artistsRes.status === 'rejected' &&
      tracksRes.status === 'rejected' &&
      playlistsRes.status === 'rejected'
    ) {
      throw albumsRes.reason;
    }

    const albums = albumsRes.status === 'fulfilled' ? albumsRes.value.items : [];
    const artists = artistsRes.status === 'fulfilled' ? artistsRes.value.items : [];
    const tracks =
      tracksRes.status === 'fulfilled'
        ? getArrayProp(tracksRes.value, 'titles_loop').map((item, idx) =>
            this.parseTrack(item, idx),
          )
        : [];
    const playlists =
      playlistsRes.status === 'fulfilled'
        ? getArrayProp(playlistsRes.value, 'playlists_loop').map((item) =>
            this.parsePlaylist(item),
          )
        : [];

    return { albums, artists, tracks, playlists };
  }

  // --------------------------------------------------------------------------
  // Queue & Playback Loading
  // --------------------------------------------------------------------------

  async queueAlbum(playerId: string, albumId: string, cmd: QueueCommand = 'load'): Promise<void> {
    await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `album_id:${albumId}`]);
  }

  async playAlbumFromTrack(
    playerId: string,
    albumId: string,
    trackIndex: number,
  ): Promise<void> {
    const safeIdx = Math.max(0, Math.floor(trackIndex));
    await this.rpc.request(playerId, [
      'playlistcontrol',
      'cmd:load',
      `album_id:${albumId}`,
      `play_index:${safeIdx}`,
    ]);
  }

  async playPlaylistFromTrack(
    playerId: string,
    playlistId: string,
    trackIndex: number,
  ): Promise<void> {
    const safeIdx = Math.max(0, Math.floor(trackIndex));
    await this.rpc.request(playerId, [
      'playlistcontrol',
      'cmd:load',
      `playlist_id:${playlistId}`,
      `play_index:${safeIdx}`,
    ]);
  }

  async queueArtist(playerId: string, artistId: string, cmd: QueueCommand = 'load'): Promise<void> {
    await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `artist_id:${artistId}`]);
  }

  async queueGenre(playerId: string, genreId: string, cmd: QueueCommand = 'load'): Promise<void> {
    await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `genre_id:${genreId}`]);
  }

  async queueTrack(playerId: string, trackId: string, cmd: QueueCommand = 'load'): Promise<void> {
    await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `track_id:${trackId}`]);
  }

  async queuePlaylist(
    playerId: string,
    playlistId: string,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `playlist_id:${playlistId}`]);
  }

  async playFavorite(
    playerId: string,
    favoriteId: string,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    const favoriteAction = cmd === 'load' ? 'play' : cmd;
    await this.rpc.request(playerId, [
      'favorites',
      'playlist',
      favoriteAction,
      `item_id:${favoriteId}`,
    ]);
  }

  async playFolderItem(
    playerId: string,
    item: MusicFolderItem,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    if (item.type === 'folder') {
      await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `folder_id:${item.id}`]);
      return;
    }
    if (item.type === 'track' && item.id) {
      await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `track_id:${item.id}`]);
      return;
    }
    if (item.url) {
      const playlistVerb = cmd === 'load' ? 'play' : cmd === 'insert' ? 'insert' : 'add';
      await this.rpc.request(playerId, ['playlist', playlistVerb, item.url]);
      return;
    }
    await this.rpc.request(playerId, ['playlistcontrol', `cmd:${cmd}`, `folder_id:${item.id}`]);
  }

  async jumpToQueueIndex(playerId: string, index: number): Promise<void> {
    await this.rpc.request(playerId, ['playlist', 'index', Math.max(0, Math.floor(index))]);
  }

  async moveQueueItem(playerId: string, fromIndex: number, toIndex: number): Promise<void> {
    const from = Math.max(0, Math.floor(fromIndex));
    const to = Math.max(0, Math.floor(toIndex));
    if (from === to) return;
    await this.rpc.request(playerId, ['playlist', 'move', from, to]);
  }

  async removeQueueIndex(playerId: string, index: number): Promise<void> {
    await this.rpc.request(playerId, ['playlist', 'delete', Math.max(0, Math.floor(index))]);
  }

  async clearQueue(playerId: string): Promise<void> {
    await this.rpc.request(playerId, ['playlist', 'clear']);
  }

  async saveQueueAsPlaylist(playerId: string, name: string): Promise<void> {
    await this.rpc.request(playerId, ['playlist', 'save', name.trim()]);
  }

  // --------------------------------------------------------------------------
  // XMLBrowser / Apps / Radios (Pyrrha/Pandora, Internet Radio, Spotty, etc.)
  // --------------------------------------------------------------------------

  async getAppsAndRadios(playerId = ''): Promise<XmlBrowserItem[]> {
    const [appsRes, radiosRes] = await Promise.allSettled([
      this.rpc.request<RawRecord>(playerId, ['apps', 0, 100]),
      this.rpc.request<RawRecord>(playerId, ['radios', 0, 100]),
    ]);

    const items: XmlBrowserItem[] = [];

    if (appsRes.status === 'fulfilled') {
      const rows = getArrayProp(appsRes.value, 'appss_loop');
      const source = rows.length > 0 ? rows : getArrayProp(appsRes.value, 'apps_loop');
      for (const row of source) {
        const cmd = toOptionalString(row.cmd);
        if (!cmd) continue;
        const rawIcon = toOptionalString(row.icon) ?? toOptionalString(row.image);
        items.push({
          id: cmd,
          name: toOptionalString(row.name) ?? cmd,
          cmd,
          kind: 'app',
          type: toOptionalString(row.type) ?? 'xmlbrowser',
          icon: rawIcon ? buildRelativeArtworkUrl({ artworkUrl: rawIcon }) : undefined,
          hasItems: true,
          isAudio: false,
          isSearch: false,
        });
      }
    }

    if (radiosRes.status === 'fulfilled') {
      const rows = getArrayProp(radiosRes.value, 'radioss_loop');
      const source = rows.length > 0 ? rows : getArrayProp(radiosRes.value, 'radios_loop');
      for (const row of source) {
        const cmd = toOptionalString(row.cmd);
        if (!cmd) continue;
        const rawIcon = toOptionalString(row.icon) ?? toOptionalString(row.image);
        items.push({
          id: cmd,
          name: toOptionalString(row.name) ?? cmd,
          cmd,
          kind: 'radio',
          type: toOptionalString(row.type) ?? 'xmlbrowser',
          icon: rawIcon ? buildRelativeArtworkUrl({ artworkUrl: rawIcon }) : undefined,
          hasItems: true,
          isAudio: false,
          isSearch: false,
        });
      }
    }

    return items;
  }

  async browseXmlBrowser(
    cmd: string,
    options?: XmlBrowserBrowseOptions,
  ): Promise<XmlBrowserPage> {
    const targetPlayer = options?.playerId ?? '';
    const start = Math.max(0, Math.floor(options?.start ?? 0));
    const limit = Math.max(1, Math.floor(options?.limit ?? 120));

    const command = buildXmlBrowserBrowseCommand(cmd, {
      itemId: options?.itemId,
      searchTerm: options?.searchTerm,
      start,
      limit,
      useMenuMode: options?.useMenuMode ?? true,
      actionSpec: options?.actionSpec,
      itemParams: options?.itemParams,
      commonParams: options?.commonParams,
    });

    const res = await this.rpc.request<RawRecord>(targetPlayer, command);
    return this.parseXmlBrowserPage(cmd, res, {
      itemId: options?.itemId,
      searchTerm: options?.searchTerm,
      offset: start,
      actionSpec: options?.actionSpec,
      itemParams: options?.itemParams,
      commonParams: options?.commonParams,
    });
  }

  async executeXmlBrowserAction(
    playerId: string,
    item: XmlBrowserItem,
    action: XmlBrowserActionKind,
    searchTerm?: string,
  ): Promise<XmlBrowserPage | void> {
    if (action !== 'go' && !playerId.trim()) {
      throw new Error('No active LMS player available for playback action');
    }

    const command = buildXmlBrowserActionCommand(item, action, { searchTerm });
    const res = await this.rpc.request<RawRecord>(playerId, command);

    if (action === 'go') {
      const hasLoop =
        Array.isArray(res.item_loop) ||
        Array.isArray(res.loop_loop) ||
        Array.isArray(res.titles_loop) ||
        Array.isArray(res.albums_loop);
      if (hasLoop) {
        const goSpec = item.actions?.go ?? item.baseActions?.go;
        const itemsParamsKey = goSpec?.itemsParams ?? 'params';
        const selectedItemParams =
          (itemsParamsKey !== 'params'
            ? item.namedParamSets?.[itemsParamsKey]
            : item.params) ?? item.params;

        return this.parseXmlBrowserPage(item.cmd, res, {
          itemId: item.kind === 'item' ? item.id : undefined,
          searchTerm,
          offset: 0,
          actionSpec: goSpec,
          itemParams: selectedItemParams,
          commonParams: item.commonParams,
        });
      }
    }
  }

  // --------------------------------------------------------------------------
  // Raw CLI / JSON-RPC Console
  // --------------------------------------------------------------------------

  async executeRawCli(
    rawInput: string,
    options?: ParseCliOptions,
  ): Promise<RawCliExecutionResult> {
    return this.rpc.executeRawCliCommand(rawInput, options);
  }

  async rawRequest<T = RawRecord>(playerId: string, command: LmsRpcCommand): Promise<T> {
    return this.rpc.request<T>(playerId, command);
  }

  // --------------------------------------------------------------------------
  // Internal Parsers
  // --------------------------------------------------------------------------

  private parseXmlBrowserPage(
    cmd: string,
    res: RawRecord,
    meta: {
      itemId?: string;
      searchTerm?: string;
      offset: number;
      actionSpec?: XmlBrowserActionSpec;
      itemParams?: Record<string, string | number>;
      commonParams?: Record<string, string | number>;
    },
  ): XmlBrowserPage {
    const baseObj = isRecord(res.base) ? res.base : undefined;
    const baseActions = parseXmlBrowserActions(baseObj?.actions);
    const title =
      toOptionalString(res.title) ??
      (isRecord(res.window) ? toOptionalString(res.window.text) : undefined) ??
      cmd.toUpperCase();

    const jiveLoop = getArrayProp(res, 'item_loop');
    const classicLoop = getArrayProp(res, 'loop_loop');
    const titlesLoop = getArrayProp(res, 'titles_loop');
    const albumsLoop = getArrayProp(res, 'albums_loop');

    let items: XmlBrowserItem[];

    if (jiveLoop.length > 0 || classicLoop.length > 0) {
      const source = jiveLoop.length > 0 ? jiveLoop : classicLoop;
      const isJive = jiveLoop.length > 0;

      items = source.map((raw, idx) => {
        const rawText =
          toOptionalString(raw.text) ??
          toOptionalString(raw.name) ??
          toOptionalString(raw.title) ??
          'Item';

        const [firstLine, ...restLines] = rawText.split('\n');
        const name = firstLine.trim() || rawText;
        // Ignore raw.textkey (alphabet jump letter) — never suppress real subtitles
        const subtitle =
          restLines.length > 0
            ? restLines.join(' · ').trim()
            : toOptionalString(raw.subtitle) ?? toOptionalString(raw.artist);

        const itemParams = parseScalarParams(raw.params);
        const commonParams = parseScalarParams(raw.commonParams);
        const itemActions = parseXmlBrowserActions(raw.actions);
        const rawType = toOptionalString(raw.type)?.toLowerCase();
        const style = toOptionalString(raw.style)?.toLowerCase();
        const goAction = toOptionalString(raw.goAction)?.toLowerCase();

        // Capture any custom itemsParams object referenced by item or base actions (e.g. playParams)
        const namedParamSets: Record<string, Record<string, string | number>> = {};
        const candidateSpecs = [
          itemActions?.go,
          itemActions?.play,
          itemActions?.add,
          itemActions?.insert,
          baseActions?.go,
          baseActions?.play,
          baseActions?.add,
          baseActions?.insert,
        ];
        for (const spec of candidateSpecs) {
          const key = spec?.itemsParams;
          if (key && key !== 'params' && !(key in namedParamSets)) {
            const parsedSet = parseScalarParams(raw[key]);
            if (parsedSet) {
              namedParamSets[key] = parsedSet;
            }
          }
        }

        const inputObj = isRecord(raw.input) ? raw.input : undefined;
        const hasTaggedSearchParam = [
          itemActions?.go?.params,
          baseActions?.go?.params,
          itemParams,
          commonParams,
        ].some((bag) => bag && Object.values(bag).some((v) => v === '__TAGGEDINPUT__'));
        const isSearch =
          rawType === 'search' || Boolean(inputObj) || hasTaggedSearchParam;

        const iconId = toOptionalString(raw['icon-id']) ?? toOptionalString(raw.coverid);
        const rawIcon =
          toOptionalString(raw.icon) ??
          toOptionalString(raw.image) ??
          (isRecord(raw.window) ? toOptionalString(raw.window.icon) : undefined);

        const resolvedIcon = buildRelativeArtworkUrl({
          coverId: iconId,
          artworkUrl: rawIcon,
          size: ARTWORK_SIZE_GRID,
        });

        const resolvedId =
          toOptionalString(raw.id) ??
          (itemParams?.item_id !== undefined ? String(itemParams.item_id) : undefined) ??
          (commonParams?.item_id !== undefined ? String(commonParams.item_id) : undefined) ??
          (itemActions?.go?.params?.item_id !== undefined
            ? String(itemActions.go.params.item_id)
            : undefined) ??
          (itemActions?.play?.params?.item_id !== undefined
            ? String(itemActions.play.params.item_id)
            : undefined) ??
          String(meta.offset + idx);

        const presetParams = isRecord(raw.presetParams) ? raw.presetParams : undefined;
        const url =
          toOptionalString(raw.url) ?? toOptionalString(presetParams?.favorites_url);

        const rawHasItems = toBoolean(raw.hasitems);
        const rawIsAudio = toBoolean(raw.isaudio);
        const isDirectPlayLeaf =
          goAction === 'play' ||
          style === 'itemplay' ||
          rawType === 'audio' ||
          (rawIsAudio && !rawHasItems);

        const isAudio =
          goAction === 'play' ||
          style === 'itemplay' ||
          rawIsAudio ||
          rawType === 'audio' ||
          rawType === 'playlist' ||
          Boolean(itemActions?.play) ||
          Boolean(presetParams?.favorites_url);

        // In Jive (menu:1) mode, DO NOT gate hasItems on !isAudio: albums/artists/playlists
        // frequently carry both actions.go (drill-down) AND actions.play / favorites_url.
        const hasItems = isJive
          ? rawType !== 'text' &&
            style !== 'itemnoaction' &&
            (rawHasItems ||
              isSearch ||
              rawType === 'link' ||
              rawType === 'opml' ||
              rawType === 'xmlbrowser' ||
              rawType === 'playlist' ||
              (Boolean(itemActions?.go) && goAction !== 'play') ||
              (Boolean(baseActions?.go) && !isDirectPlayLeaf))
          : rawHasItems || isSearch || rawType === 'link' || rawType === 'opml';

        const inputPrompt =
          toOptionalString(inputObj?.title) ??
          toOptionalString(inputObj?.initialText) ??
          (isSearch ? `Enter search query for ${name}` : undefined);

        return {
          id: resolvedId,
          name,
          ...(subtitle ? { subtitle } : {}),
          cmd,
          kind: 'item',
          type: rawType,
          ...(style ? { style } : {}),
          ...(goAction ? { goAction } : {}),
          icon: resolvedIcon,
          hasItems,
          isAudio,
          isSearch,
          ...(inputPrompt ? { inputPrompt } : {}),
          url,
          params: itemParams,
          ...(commonParams ? { commonParams } : {}),
          ...(Object.keys(namedParamSets).length > 0 ? { namedParamSets } : {}),
          actions: itemActions,
          baseActions,
          nextWindow: toOptionalString(raw.nextWindow),
          isContextMenu: toBoolean(raw.isContextMenu),
        };
      });
    } else if (titlesLoop.length > 0) {
      items = titlesLoop.map((raw, idx) => {
        const trackId =
          toOptionalString(raw.id) ??
          toOptionalString(raw.track_id) ??
          String(meta.offset + idx);
        const name = toOptionalString(raw.title) ?? toOptionalString(raw.track) ?? 'Track';
        const subtitle = [toOptionalString(raw.artist), toOptionalString(raw.album)]
          .filter(Boolean)
          .join(' · ');
        const resolvedIcon = buildRelativeArtworkUrl({
          coverId: toOptionalString(raw.coverid),
          artworkTrackId: toOptionalString(raw.artwork_track_id),
          artworkUrl: toOptionalString(raw.artwork_url),
          size: ARTWORK_SIZE_GRID,
        });
        return {
          id: trackId,
          name,
          ...(subtitle ? { subtitle } : {}),
          cmd,
          kind: 'item',
          type: 'audio',
          icon: resolvedIcon,
          hasItems: false,
          isAudio: true,
          isSearch: false,
          url: toOptionalString(raw.url),
          params: { track_id: trackId },
          actions: baseActions
            ? undefined
            : {
                play: { cmd: ['playlistcontrol', 'cmd:load'], params: { track_id: trackId } },
                add: { cmd: ['playlistcontrol', 'cmd:add'], params: { track_id: trackId } },
                insert: { cmd: ['playlistcontrol', 'cmd:insert'], params: { track_id: trackId } },
              },
          baseActions,
        };
      });
    } else if (albumsLoop.length > 0) {
      items = albumsLoop.map((raw, idx) => {
        const albumId =
          toOptionalString(raw.id) ??
          toOptionalString(raw.album_id) ??
          String(meta.offset + idx);
        const name = toOptionalString(raw.album) ?? toOptionalString(raw.title) ?? 'Album';
        const year = toOptionalPositiveInt(raw.year);
        const subtitle = [toOptionalString(raw.artist), year ? String(year) : undefined]
          .filter(Boolean)
          .join(' · ');
        const resolvedIcon = buildRelativeArtworkUrl({
          artworkTrackId: toOptionalString(raw.artwork_track_id),
          coverId: toOptionalString(raw.coverid),
          artworkUrl: toOptionalString(raw.artwork_url),
          size: ARTWORK_SIZE_GRID,
        });
        return {
          id: albumId,
          name,
          ...(subtitle ? { subtitle } : {}),
          cmd,
          kind: 'item',
          type: 'link',
          icon: resolvedIcon,
          hasItems: true,
          isAudio: true,
          isSearch: false,
          params: { album_id: albumId },
          actions: baseActions
            ? undefined
            : {
                go: {
                  cmd: ['tracks'],
                  params: { album_id: albumId, sort: 'tracknum', tags: 'acdefgiIjKlmnopqrstuvwxzyT' },
                },
                play: { cmd: ['playlistcontrol', 'cmd:load'], params: { album_id: albumId } },
                add: { cmd: ['playlistcontrol', 'cmd:add'], params: { album_id: albumId } },
                insert: { cmd: ['playlistcontrol', 'cmd:insert'], params: { album_id: albumId } },
              },
          baseActions,
        };
      });
    } else {
      items = [];
    }

    const total = Math.floor(toNumber(res.count, items.length));
    const offset = Math.floor(toNumber(res.offset, meta.offset));

    return {
      cmd,
      title,
      itemId: meta.itemId,
      searchTerm: meta.searchTerm,
      items,
      total,
      offset,
      baseActions,
      ...(meta.actionSpec ? { actionSpec: meta.actionSpec } : {}),
      ...(meta.itemParams ? { itemParams: meta.itemParams } : {}),
      ...(meta.commonParams ? { commonParams: meta.commonParams } : {}),
    };
  }

  private parseAlbum(raw: RawRecord): Album {
    const artworkTrackId = toOptionalString(raw.artwork_track_id);
    const rawArtworkUrl = toOptionalString(raw.artwork_url);

    return {
      id: String(raw.id ?? ''),
      title: toOptionalString(raw.album) ?? toOptionalString(raw.title) ?? 'Unknown Album',
      artist: toOptionalString(raw.artist) ?? 'Various Artists',
      artistId: toOptionalString(raw.artist_id),
      year: toOptionalPositiveInt(raw.year),
      artworkTrackId,
      artworkUrl: buildRelativeArtworkUrl({
        artworkTrackId,
        artworkUrl: rawArtworkUrl,
        size: ARTWORK_SIZE_GRID,
      }),
      trackCount: toOptionalPositiveInt(raw.track_count ?? raw.tracks),
      compilation: raw.compilation !== undefined ? toBoolean(raw.compilation) : undefined,
    };
  }

  private parsePlaylist(raw: RawRecord): Playlist {
    return {
      id: String(raw.id ?? ''),
      name: toOptionalString(raw.playlist) ?? toOptionalString(raw.name) ?? 'Untitled Playlist',
      url: toOptionalString(raw.url),
      trackCount: toOptionalPositiveInt(raw.tracks),
    };
  }

  private parseTrack(
    raw: RawRecord,
    fallbackIndex?: number,
    remoteFallback = false,
    artworkSize = ARTWORK_SIZE_GRID,
  ): Track {
    const coverId = toOptionalString(raw.coverid);
    const artworkTrackId = toOptionalString(raw.artwork_track_id);
    const rawArtworkUrl = toOptionalString(raw.artwork_url);

    const rawPlaylistIndex = raw['playlist index'];
    const playlistIndex =
      rawPlaylistIndex !== undefined && rawPlaylistIndex !== null && String(rawPlaylistIndex) !== ''
        ? Math.floor(toNumber(rawPlaylistIndex, fallbackIndex ?? 0))
        : fallbackIndex;

    const id =
      toOptionalString(raw.id) ??
      toOptionalString(raw.track_id) ??
      toOptionalString(raw.url) ??
      String(playlistIndex ?? '');

    const duration = Math.max(0, toNumber(raw.duration, 0));
    const bitrate = toOptionalString(raw.bitrate);
    const sampleRate = toOptionalPositiveNumber(raw.samplerate);
    const sampleSize = toOptionalPositiveNumber(raw.samplesize);
    const type = toOptionalString(raw.type);
    const remote = raw.remote !== undefined ? toBoolean(raw.remote) : remoteFallback;

    return {
      id,
      title: toOptionalString(raw.title) ?? toOptionalString(raw.track) ?? 'Unknown Title',
      artist:
        toOptionalString(raw.artist) ??
        toOptionalString(raw.trackartist) ??
        toOptionalString(raw.albumartist) ??
        toOptionalString(raw.composer) ??
        'Unknown Artist',
      album: toOptionalString(raw.album) ?? '',
      albumId: toOptionalString(raw.album_id),
      artistId: toOptionalString(raw.artist_id),
      genre: toOptionalString(raw.genre),
      year: toOptionalPositiveInt(raw.year),
      trackNumber: toOptionalPositiveInt(raw.tracknum),
      discNumber: toOptionalPositiveInt(raw.disc),
      duration,
      coverId: coverId ?? artworkTrackId,
      artworkUrl: buildRelativeArtworkUrl({
        coverId,
        artworkTrackId,
        artworkUrl: rawArtworkUrl,
        size: artworkSize,
      }),
      bitrate,
      sampleRate,
      sampleSize,
      type,
      url: toOptionalString(raw.url),
      playlistIndex,
      remote,
      remoteTitle: toOptionalString(raw.remote_title),
      telemetry: buildAudioTelemetry({
        type,
        bitrate,
        sampleRate,
        sampleSize,
        duration,
        remote,
      }),
    };
  }
}
