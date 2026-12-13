import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { LmsRpcError, parseCliCommand } from '../lms/jsonRpc';
import { LiveLmsApi, type LmsApi, type XmlBrowserBrowseOptions } from '../lms/lmsApi';
import { playTerminalFoley, type FoleyKind } from '../lms/muthurAudio';
import {
  DEMO_INITIAL_PLAYER_ID,
  getPlayerQueryParam,
  isDemoQueryParamEnabled,
} from '../lms/queryParams';
import {
  createSeekClockState,
  reconcileSeekHeartbeat,
  recordPendingSeek,
  sampleSeekClock,
  type SeekClockState,
} from '../lms/seekInterpolation';
import {
  buildSyncGroups,
  captureRoomPreset,
  computeProportionalGroupVolumes,
  planGroupAll,
  planLeaderSwitch,
  planPresetSyncOperations,
  planToggleSyncMember,
  planUngroupAll,
} from '../lms/syncMath';
import type {
  Album,
  AlbumQueryOptions,
  Artist,
  CliHistoryEntry,
  ConnectionStatus,
  Favorite,
  Genre,
  MusicFolderItem,
  MuthurPreferences,
  PagedResult,
  PlaybackAction,
  PlaybackStatus,
  Player,
  PlayerAudioPrefs,
  Playlist,
  QueueCommand,
  RepeatMode,
  RescanProgress,
  RoomPreset,
  SearchResults,
  ServerStatus,
  ShuffleMode,
  StatusLogEntry,
  StatusLogLevel,
  SyncGroup,
  SyncOperationPlan,
  Track,
  XmlBrowserActionKind,
  XmlBrowserItem,
  XmlBrowserPage,
} from '../lms/types';
import { PlaybackClockProvider } from './PlaybackClockContext';
import {
  loadPreferences,
  updatePreferences as persistUpdatedPreferences,
} from './preferences';

const POLL_STATUS_PLAYING_MS = 2500;
const POLL_STATUS_IDLE_MS = 5000;
const POLL_SERVER_NORMAL_MS = 10000;
const POLL_SERVER_SCANNING_MS = 2500;
const MAX_CONSECUTIVE_POLL_FAILURES = 3;
const INITIAL_RECONNECT_DELAY_MS = 3000;
const MAX_RECONNECT_DELAY_MS = 30000;
const MAX_CLI_HISTORY = 120;
const MAX_CLI_COMMAND_HISTORY = 60;
const MAX_STATUS_LOGS = 80;
const MAX_TOASTS = 4;
const TOAST_TTL_MS = 4500;
const SCREENSAVER_ENGAGE_GRACE_MS = 350;
const ACTIVITY_THROTTLE_MS = 300;

export function computeReconnectDelayMs(attempt: number): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  return Math.min(
    MAX_RECONNECT_DELAY_MS,
    INITIAL_RECONNECT_DELAY_MS * Math.pow(2, safeAttempt - 1),
  );
}

export interface PollFailureDecision {
  kind: 'auth_error' | 'error' | 'transient';
  nextFailureCount: number;
  invalidateSession: boolean;
  scheduleReconnect: boolean;
}

/**
 * Pure decision function for poll failure handling (exported for deterministic unit testing).
 * - HTTP 401/403 (`LmsRpcError` with `code === 'AUTH'`) immediately invalidates the active
 *   poll session, transitions to `'auth_error'`, and halts auto-retry timers.
 * - Reaching `MAX_CONSECUTIVE_POLL_FAILURES` (or `immediate === true`) invalidates the active
 *   poll session BEFORE scheduling backoff so `.finally()` never re-arms polls during offline backoff.
 */
export function evaluatePollFailure(
  err: unknown,
  currentFailures: number,
  immediate = false,
): PollFailureDecision {
  if (err instanceof LmsRpcError && err.code === 'AUTH') {
    return {
      kind: 'auth_error',
      nextFailureCount: currentFailures + 1,
      invalidateSession: true,
      scheduleReconnect: false,
    };
  }
  const nextFailureCount = currentFailures + 1;
  if (immediate || nextFailureCount >= MAX_CONSECUTIVE_POLL_FAILURES) {
    return {
      kind: 'error',
      nextFailureCount,
      invalidateSession: true,
      scheduleReconnect: true,
    };
  }
  return {
    kind: 'transient',
    nextFailureCount,
    invalidateSession: false,
    scheduleReconnect: false,
  };
}

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function trackKeyFromStatus(status: PlaybackStatus | null): string {
  if (!status?.currentTrack) return '';
  const t = status.currentTrack;
  return `${t.id}|${t.title}|${t.playlistIndex ?? ''}`;
}

function isFocusedElementEditable(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return Boolean(el.closest('[contenteditable="true"]'));
}

export interface FavoriteToggleTarget {
  url?: string;
  title: string;
  icon?: string;
}

export interface LmsContextValue {
  // Connection & Server
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  isDemoMode: boolean;
  reconnectAttempt: number;
  nextRetryAt: number | null;
  serverStatus: ServerStatus | null;
  rescanProgress: RescanProgress | null;
  enableDemoMode: () => void;
  disableDemoMode: () => void;
  retryConnection: () => Promise<void>;
  refreshNow: () => Promise<void>;

  // Players & Multi-Room Sync
  players: Player[];
  syncGroups: SyncGroup[];
  activePlayerId: string | null;
  activePlayer: Player | null;
  activeGroup: SyncGroup | null;
  selectPlayer: (playerId: string) => void;
  syncRoomToLeader: (leaderId: string, joiningId: string) => Promise<void>;
  unsyncRoom: (playerId: string) => Promise<void>;
  toggleRoomSync: (leaderId: string, memberId: string) => Promise<void>;
  switchGroupLeader: (memberIds: string[], newLeaderId: string) => Promise<void>;
  groupAllRooms: (leaderId?: string) => Promise<void>;
  ungroupAllRooms: () => Promise<void>;
  setGroupMasterVolume: (
    baseVolumes: Record<string, number>,
    targetMasterVolume: number,
  ) => Promise<void>;
  setGroupMute: (memberIds: string[], muted: boolean) => Promise<void>;
  saveRoomPreset: (
    name: string,
    leaderId?: string,
    includeVolumes?: boolean,
  ) => RoomPreset | null;
  applyRoomPreset: (presetId: string) => Promise<void>;
  deleteRoomPreset: (presetId: string) => void;
  renamePlayer: (playerId: string, name: string) => Promise<void>;

  // Active Playback & Smooth Seek (elapsedTime lives in PlaybackClockContext)
  status: PlaybackStatus | null;
  getElapsedTime: () => number;
  playbackControl: (action: PlaybackAction, playerId?: string) => Promise<void>;
  seek: (seconds: number, playerId?: string) => Promise<void>;
  setVolume: (volume: number, playerId?: string) => Promise<void>;
  adjustVolume: (delta: number, playerId?: string) => Promise<void>;
  setMute: (muted: boolean | 'toggle', playerId?: string) => Promise<void>;
  setPower: (power: boolean, playerId?: string) => Promise<void>;
  setShuffle: (mode: ShuffleMode, playerId?: string) => Promise<void>;
  cycleShuffle: (playerId?: string) => Promise<void>;
  setRepeat: (mode: RepeatMode, playerId?: string) => Promise<void>;
  cycleRepeat: (playerId?: string) => Promise<void>;
  setSleepTimer: (seconds: number, playerId?: string) => Promise<void>;
  getPlayerAudioPrefs: (playerId?: string) => Promise<PlayerAudioPrefs>;
  setPlayerAudioPrefs: (
    patch: Partial<PlayerAudioPrefs>,
    playerId?: string,
  ) => Promise<PlayerAudioPrefs>;

  // Queue Operations
  jumpToQueueIndex: (index: number, playerId?: string) => Promise<void>;
  moveQueueItem: (fromIndex: number, toIndex: number, playerId?: string) => Promise<void>;
  removeQueueIndex: (index: number, playerId?: string) => Promise<void>;
  clearQueue: (playerId?: string) => Promise<void>;
  saveQueueAsPlaylist: (name: string, playerId?: string) => Promise<void>;
  loadQueueSlice: (start: number, limit?: number, playerId?: string) => Promise<Track[]>;

  // Vault / Library, Favorites & XMLBrowser
  getAlbums: (options?: AlbumQueryOptions) => Promise<PagedResult<Album>>;
  getAlbumTracks: (albumId: string) => Promise<Track[]>;
  getArtists: (start?: number, limit?: number, search?: string) => Promise<PagedResult<Artist>>;
  getGenres: (start?: number, limit?: number) => Promise<PagedResult<Genre>>;
  getPlaylists: (start?: number, limit?: number) => Promise<PagedResult<Playlist>>;
  getPlaylistTracks: (playlistId: string) => Promise<Track[]>;
  getFavorites: (itemId?: string) => Promise<Favorite[]>;
  favoriteUrls: ReadonlySet<string>;
  isFavoriteUrl: (url?: string) => boolean;
  refreshFavorites: () => Promise<void>;
  addFavorite: (url: string, title: string, icon?: string) => Promise<void>;
  deleteFavorite: (itemId: string) => Promise<void>;
  toggleFavorite: (item: FavoriteToggleTarget) => Promise<void>;
  getMusicFolder: (folderId?: string) => Promise<MusicFolderItem[]>;
  searchLibrary: (term: string, limit?: number) => Promise<SearchResults>;
  queueAlbum: (albumId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
  playAlbumFromTrack: (
    albumId: string,
    trackIndex: number,
    playerId?: string,
  ) => Promise<void>;
  playPlaylistFromTrack: (
    playlistId: string,
    trackIndex: number,
    playerId?: string,
  ) => Promise<void>;
  queueArtist: (artistId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
  queueGenre: (genreId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
  queueTrack: (trackId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
  queuePlaylist: (playlistId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
  playFavorite: (favoriteId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
  playFolderItem: (
    item: MusicFolderItem,
    cmd?: QueueCommand,
    playerId?: string,
  ) => Promise<void>;
  getAppsAndRadios: (playerId?: string) => Promise<XmlBrowserItem[]>;
  browseXmlBrowser: (
    cmd: string,
    options?: XmlBrowserBrowseOptions,
  ) => Promise<XmlBrowserPage>;
  executeXmlBrowserAction: (
    item: XmlBrowserItem,
    action: XmlBrowserActionKind,
    searchTerm?: string,
    playerId?: string,
  ) => Promise<XmlBrowserPage | void>;

  // Utilities & CLI Console
  triggerRescan: (mode?: 'rescan' | 'wipecache') => Promise<void>;
  abortRescan: () => Promise<void>;
  cliHistory: CliHistoryEntry[];
  cliCommandHistory: string[];
  executeCli: (rawInput: string) => Promise<CliHistoryEntry>;
  clearCliHistory: () => void;

  // Preferences, Audio Foley, Screensaver & Status Feed
  preferences: MuthurPreferences;
  updatePreferences: (patch: Partial<MuthurPreferences>) => void;
  triggerFoley: (kind: FoleyKind) => void;
  screensaverActive: boolean;
  engageScreensaver: () => void;
  dismissScreensaver: (options?: { immediate?: boolean }) => void;
  setBootActive: (active: boolean) => void;
  toasts: StatusLogEntry[];
  statusLogs: StatusLogEntry[];
  pushLog: (
    level: StatusLogLevel,
    source: string,
    message: string,
    options?: { toast?: boolean },
  ) => void;
  dismissToast: (id: string) => void;
  clearStatusLogs: () => void;

  // Underlying API handle
  api: LmsApi;
}

const LmsContext = createContext<LmsContextValue | null>(null);

export interface LmsProviderProps {
  children: React.ReactNode;
  /** Optional custom live API instance (primarily for testing). */
  liveApi?: LmsApi;
  /** Optional custom demo API instance (primarily for testing). */
  demoApi?: LmsApi;
}

export const LmsProvider: React.FC<LmsProviderProps> = ({
  children,
  liveApi: injectedLiveApi,
  demoApi: injectedDemoApi,
}) => {
  const liveApiRef = useRef<LmsApi>(injectedLiveApi ?? new LiveLmsApi());
  const demoApiRef = useRef<LmsApi | null>(injectedDemoApi ?? null);
  const demoImportPromiseRef = useRef<Promise<LmsApi> | null>(null);
  const [demoApiInstance, setDemoApiInstance] = useState<LmsApi | null>(
    injectedDemoApi ?? null,
  );

  const ensureDemoApi = useCallback(async (): Promise<LmsApi> => {
    if (demoApiRef.current) return demoApiRef.current;
    if (!demoImportPromiseRef.current) {
      demoImportPromiseRef.current = import('../lms/demoMock').then((mod) => {
        if (!demoApiRef.current) {
          demoApiRef.current = new mod.DemoLmsApi();
        }
        setDemoApiInstance(demoApiRef.current);
        return demoApiRef.current;
      });
    }
    return demoImportPromiseRef.current;
  }, []);

  const resolveActiveApi = useCallback(async (): Promise<LmsApi> => {
    if (isDemoModeRef.current) {
      return ensureDemoApi();
    }
    return liveApiRef.current;
  }, [ensureDemoApi]);

  const [preferences, setPreferencesState] = useState<MuthurPreferences>(() =>
    loadPreferences(),
  );
  const startupPlayerParamRef = useRef<string | null>(getPlayerQueryParam());
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => isDemoQueryParamEnabled());
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(() =>
    isDemoQueryParamEnabled() ? 'demo' : 'connecting',
  );
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [reconnectAttempt, setReconnectAttempt] = useState<number>(0);
  const [nextRetryAt, setNextRetryAt] = useState<number | null>(null);

  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [rescanProgress, setRescanProgress] = useState<RescanProgress | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [preferredLeaderIds, setPreferredLeaderIds] = useState<string[]>([]);
  const [activePlayerId, setActivePlayerId] = useState<string | null>(() =>
    isDemoQueryParamEnabled()
      ? DEMO_INITIAL_PLAYER_ID
      : (startupPlayerParamRef.current ?? preferences.lastPlayerId),
  );
  const [status, setStatus] = useState<PlaybackStatus | null>(null);
  const [clockVersion, setClockVersion] = useState<number>(0);

  const [rootFavorites, setRootFavorites] = useState<Favorite[]>([]);
  const [cliHistory, setCliHistory] = useState<CliHistoryEntry[]>([]);
  const [cliCommandHistory, setCliCommandHistory] = useState<string[]>([]);
  const [statusLogs, setStatusLogs] = useState<StatusLogEntry[]>([]);
  const [toasts, setToasts] = useState<StatusLogEntry[]>([]);
  const [screensaverActive, setScreensaverActive] = useState<boolean>(false);

  const api = isDemoMode ? (demoApiInstance ?? liveApiRef.current) : liveApiRef.current;

  const activePlayerIdRef = useRef<string | null>(activePlayerId);
  activePlayerIdRef.current = activePlayerId;

  const playersRef = useRef<Player[]>(players);
  playersRef.current = players;

  const statusRef = useRef<PlaybackStatus | null>(status);
  statusRef.current = status;

  const preferencesRef = useRef<MuthurPreferences>(preferences);
  preferencesRef.current = preferences;

  const isDemoModeRef = useRef<boolean>(isDemoMode);
  isDemoModeRef.current = isDemoMode;

  const isScanningRef = useRef<boolean>(false);
  isScanningRef.current = Boolean(
    serverStatus?.libraryStats.scanning || rescanProgress?.rescanning,
  );

  const connectionStatusRef = useRef<ConnectionStatus>(connectionStatus);
  connectionStatusRef.current = connectionStatus;

  const bootActiveRef = useRef<boolean>(preferences.bootSequence);

  const seekClockRef = useRef<SeekClockState>(createSeekClockState(null));
  const consecutiveFailuresRef = useRef<number>(0);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef<boolean>(true);
  const sessionTokenRef = useRef<number>(0);
  const statusReqSeqRef = useRef<number>(0);
  const serverReqSeqRef = useRef<number>(0);

  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const logSeqRef = useRef<number>(0);
  const screensaverEngagedAtRef = useRef<number>(0);
  const screensaverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityMarkRef = useRef<number>(0);

  // --------------------------------------------------------------------------
  // Audio Foley & Boot State Sync
  // --------------------------------------------------------------------------

  const triggerFoley = useCallback((kind: FoleyKind) => {
    if (!preferencesRef.current.terminalFoley) return;
    playTerminalFoley(kind, true);
  }, []);

  const setBootActive = useCallback((active: boolean) => {
    bootActiveRef.current = active;
  }, []);

  const getElapsedTime = useCallback((): number => {
    if (
      connectionStatusRef.current === 'error' ||
      connectionStatusRef.current === 'auth_error'
    ) {
      return seekClockRef.current.baseTime;
    }
    return sampleSeekClock(seekClockRef.current, Date.now());
  }, []);

  // --------------------------------------------------------------------------
  // Status Log & Toast Announcer
  // --------------------------------------------------------------------------

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushLog = useCallback(
    (
      level: StatusLogLevel,
      source: string,
      message: string,
      options?: { toast?: boolean },
    ) => {
      logSeqRef.current += 1;
      const entry: StatusLogEntry = {
        id: `log-${Date.now()}-${logSeqRef.current}`,
        timestamp: Date.now(),
        level,
        source: source.toUpperCase(),
        message,
      };
      setStatusLogs((prev) => [...prev.slice(-(MAX_STATUS_LOGS - 1)), entry]);

      const shouldToast = options?.toast ?? (level === 'error' || level === 'warn');
      if (shouldToast) {
        setToasts((prev) => [...prev.slice(-(MAX_TOASTS - 1)), entry]);
        const timer = setTimeout(() => {
          toastTimersRef.current.delete(entry.id);
          setToasts((prev) => prev.filter((t) => t.id !== entry.id));
        }, TOAST_TTL_MS);
        toastTimersRef.current.set(entry.id, timer);
      }
    },
    [],
  );

  const clearStatusLogs = useCallback(() => {
    setStatusLogs([]);
  }, []);

  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  // --------------------------------------------------------------------------
  // Preferences Persistence
  // --------------------------------------------------------------------------

  const updatePreferences = useCallback((patch: Partial<MuthurPreferences>) => {
    setPreferencesState((prev) => persistUpdatedPreferences(prev, patch));
  }, []);

  // --------------------------------------------------------------------------
  // Derived Player, Sync Group & Favorites Views
  // --------------------------------------------------------------------------

  const syncGroups = useMemo<SyncGroup[]>(
    () => buildSyncGroups(players, activePlayerId, preferredLeaderIds),
    [players, activePlayerId, preferredLeaderIds],
  );

  const activePlayer = useMemo<Player | null>(() => {
    if (players.length === 0) return null;
    if (activePlayerId) {
      const match = players.find(
        (p) => p.id.toLowerCase() === activePlayerId.toLowerCase(),
      );
      if (match) return match;
    }
    return players.find((p) => p.connected) ?? players[0] ?? null;
  }, [players, activePlayerId]);

  const activeGroup = useMemo<SyncGroup | null>(() => {
    if (!activePlayer) return null;
    const targetLower = activePlayer.id.toLowerCase();
    return (
      syncGroups.find((g) =>
        g.members.some((m) => m.id.toLowerCase() === targetLower),
      ) ?? null
    );
  }, [syncGroups, activePlayer]);

  const favoriteIdByUrl = useMemo(() => {
    const map = new Map<string, string>();
    for (const fav of rootFavorites) {
      const url = fav.url?.trim();
      if (url) {
        map.set(url.toLowerCase(), fav.id);
      }
    }
    return map;
  }, [rootFavorites]);

  const favoriteUrls = useMemo<ReadonlySet<string>>(() => {
    const set = new Set<string>();
    for (const fav of rootFavorites) {
      const url = fav.url?.trim();
      if (url) set.add(url);
    }
    return set;
  }, [rootFavorites]);

  const isFavoriteUrl = useCallback(
    (url?: string): boolean => {
      const clean = url?.trim().toLowerCase();
      if (!clean) return false;
      return favoriteIdByUrl.has(clean);
    },
    [favoriteIdByUrl],
  );

  const refreshFavorites = useCallback(async () => {
    try {
      const activeApi = await resolveActiveApi();
      const items = await activeApi.getFavorites();
      if (mountedRef.current) {
        setRootFavorites(items);
      }
    } catch {
      // Non-fatal: favorites badge remains empty until refreshed
    }
  }, [resolveActiveApi]);

  // --------------------------------------------------------------------------
  // Timers & Reconcilers
  // --------------------------------------------------------------------------

  const clearPollTimers = useCallback(() => {
    if (statusPollTimerRef.current) {
      clearTimeout(statusPollTimerRef.current);
      statusPollTimerRef.current = null;
    }
    if (serverPollTimerRef.current) {
      clearTimeout(serverPollTimerRef.current);
      serverPollTimerRef.current = null;
    }
  }, []);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const freezeSeekClock = useCallback(() => {
    const now = Date.now();
    const frozenTime = sampleSeekClock(seekClockRef.current, now);
    seekClockRef.current = {
      ...seekClockRef.current,
      baseTime: frozenTime,
      anchorMs: now,
      rate: 0,
    };
    setClockVersion((v) => v + 1);
  }, []);

  const reconcileActivePlayerId = useCallback((nextPlayers: Player[]): string | null => {
    if (nextPlayers.length === 0) return null;

    // 1. Honor explicit `?player=<id>` startup parameter first (cross-skin switcher)
    const startupParam = startupPlayerParamRef.current;
    if (startupParam && !isDemoModeRef.current) {
      const startupLower = startupParam.toLowerCase();
      const byIdOrName =
        nextPlayers.find((p) => p.id.toLowerCase() === startupLower) ??
        nextPlayers.find((p) => p.name.toLowerCase() === startupLower);
      startupPlayerParamRef.current = null;
      if (byIdOrName) return byIdOrName.id;
    }

    const current = activePlayerIdRef.current;
    if (current) {
      const exact = nextPlayers.find((p) => p.id.toLowerCase() === current.toLowerCase());
      if (exact) return exact.id;
    }
    const saved = preferencesRef.current.lastPlayerId;
    if (saved) {
      const remembered = nextPlayers.find((p) => p.id.toLowerCase() === saved.toLowerCase());
      if (remembered) return remembered.id;
    }
    const playing = nextPlayers.find((p) => p.connected && p.isPlaying);
    if (playing) return playing.id;
    const connected = nextPlayers.find((p) => p.connected);
    return connected?.id ?? nextPlayers[0].id;
  }, []);

  const applyPlaybackSnapshot = useCallback((nextStatus: PlaybackStatus | null) => {
    setStatus(nextStatus);
    if (!nextStatus) {
      seekClockRef.current = createSeekClockState(null);
      setClockVersion((v) => v + 1);
      return;
    }
    const now = Date.now();
    seekClockRef.current = reconcileSeekHeartbeat(
      seekClockRef.current,
      {
        mode: nextStatus.mode,
        time: nextStatus.time,
        duration: nextStatus.duration,
        rate: nextStatus.rate,
        updatedAt: nextStatus.updatedAt,
        playerId: nextStatus.playerId,
        trackKey: trackKeyFromStatus(nextStatus),
      },
      now,
    );
    setClockVersion((v) => v + 1);

    // Keep player snapshot in sync immediately between serverstatus polls
    setPlayers((prev) => {
      const idx = prev.findIndex(
        (p) => p.id.toLowerCase() === nextStatus.playerId.toLowerCase(),
      );
      if (idx === -1) return prev;
      const existing = prev[idx];
      if (
        existing.power === nextStatus.power &&
        existing.mode === nextStatus.mode &&
        existing.volume === nextStatus.volume &&
        existing.muted === nextStatus.muted &&
        existing.name === nextStatus.playerName
      ) {
        return prev;
      }
      const next = [...prev];
      next[idx] = {
        ...existing,
        name: nextStatus.playerName || existing.name,
        power: nextStatus.power,
        mode: nextStatus.mode,
        isPlaying: nextStatus.mode === 'play',
        volume: nextStatus.volume,
        muted: nextStatus.muted,
      };
      return next;
    });
  }, []);

  const fetchActiveStatus = useCallback(
    async (explicitPlayerId?: string, expectedSession?: number): Promise<PlaybackStatus | null> => {
      const session = expectedSession ?? sessionTokenRef.current;
      const targetId = explicitPlayerId ?? activePlayerIdRef.current;
      if (!targetId) {
        applyPlaybackSnapshot(null);
        return null;
      }

      const seq = ++statusReqSeqRef.current;
      const activeApi = await resolveActiveApi();
      const prevStatus = statusRef.current;
      const hintWindowStart =
        prevStatus && prevStatus.playerId.toLowerCase() === targetId.toLowerCase()
          ? prevStatus.queueWindowStart
          : undefined;

      const nextStatus = await activeApi.getPlayerStatus(targetId, undefined, hintWindowStart);
      if (
        !mountedRef.current ||
        session !== sessionTokenRef.current ||
        seq !== statusReqSeqRef.current
      ) {
        return null;
      }

      consecutiveFailuresRef.current = 0;
      applyPlaybackSnapshot(nextStatus);
      return nextStatus;
    },
    [applyPlaybackSnapshot, resolveActiveApi],
  );

  const scheduleReconnectRef = useRef<(reason: string) => void>(() => {});
  const startPollingLoopsRef = useRef<(session: number) => void>(() => {});
  const rescheduleServerPollRef = useRef<(delayMs?: number) => void>(() => {});

  const fetchServerAndPlayers = useCallback(
    async (
      expectedSession?: number,
      options?: { skipStatusFetch?: boolean },
    ): Promise<ServerStatus | null> => {
      const session = expectedSession ?? sessionTokenRef.current;
      const seq = ++serverReqSeqRef.current;
      const activeApi = await resolveActiveApi();
      const srv = await activeApi.getServerStatus();
      if (
        !mountedRef.current ||
        session !== sessionTokenRef.current ||
        seq !== serverReqSeqRef.current
      ) {
        return null;
      }

      consecutiveFailuresRef.current = 0;
      reconnectAttemptRef.current = 0;
      setReconnectAttempt(0);
      setNextRetryAt(null);
      setConnectionError(null);
      setConnectionStatus(isDemoModeRef.current ? 'demo' : 'connected');
      setServerStatus(srv);
      setRescanProgress(srv.rescanProgress ?? null);
      setPlayers(srv.players);

      const resolvedPlayerId = reconcileActivePlayerId(srv.players);
      const changedPlayer = resolvedPlayerId !== activePlayerIdRef.current;
      if (changedPlayer) {
        activePlayerIdRef.current = resolvedPlayerId;
        setActivePlayerId(resolvedPlayerId);
        if (resolvedPlayerId && !isDemoModeRef.current) {
          updatePreferences({ lastPlayerId: resolvedPlayerId });
        }
      }

      if (!options?.skipStatusFetch) {
        if (resolvedPlayerId && (!statusRef.current || changedPlayer)) {
          await fetchActiveStatus(resolvedPlayerId, session);
        } else if (!resolvedPlayerId) {
          applyPlaybackSnapshot(null);
        }
      } else if (!resolvedPlayerId) {
        applyPlaybackSnapshot(null);
      }

      return srv;
    },
    [
      applyPlaybackSnapshot,
      fetchActiveStatus,
      reconcileActivePlayerId,
      resolveActiveApi,
      updatePreferences,
    ],
  );

  const handlePollFailure = useCallback(
    (err: unknown, session: number, immediate = false) => {
      if (!mountedRef.current || session !== sessionTokenRef.current || isDemoModeRef.current) {
        return;
      }
      const decision = evaluatePollFailure(err, consecutiveFailuresRef.current, immediate);
      consecutiveFailuresRef.current = decision.nextFailureCount;
      const msg = formatError(err);

      if (decision.kind === 'auth_error') {
        // Invalidate session FIRST so any in-flight `.finally()` never re-arms polls
        sessionTokenRef.current += 1;
        clearPollTimers();
        clearReconnectTimer();
        freezeSeekClock();
        setReconnectAttempt(0);
        setNextRetryAt(null);
        setConnectionStatus('auth_error');
        setConnectionError(msg);
        pushLog('error', 'AUTH', `HTTP authentication required: ${msg}`);
        return;
      }

      if (decision.kind === 'error') {
        // P0 Offline Poll Storm fix: invalidate session BEFORE clearing timers / scheduling backoff
        sessionTokenRef.current += 1;
        clearPollTimers();
        freezeSeekClock();
        setConnectionStatus('error');
        setConnectionError(msg);
        pushLog('error', 'RPC', `Uplink lost: ${msg}`);
        if (decision.scheduleReconnect) {
          scheduleReconnectRef.current(msg);
        }
      }
    },
    [clearPollTimers, clearReconnectTimer, freezeSeekClock, pushLog],
  );

  const connectAndStart = useCallback(
    async (isAutoRetry = false) => {
      const session = ++sessionTokenRef.current;
      clearPollTimers();
      clearReconnectTimer();

      if (!isDemoModeRef.current && liveApiRef.current instanceof LiveLmsApi) {
        liveApiRef.current.resetServerCache();
      }

      if (!isAutoRetry) {
        reconnectAttemptRef.current = 0;
        setReconnectAttempt(0);
        setNextRetryAt(null);
      }

      setConnectionStatus(isDemoModeRef.current ? 'demo' : 'connecting');
      setConnectionError(null);

      try {
        // Eliminate duplicate fetchActiveStatus by skipping status inside fetchServerAndPlayers
        const srv = await fetchServerAndPlayers(session, { skipStatusFetch: true });
        if (!mountedRef.current || session !== sessionTokenRef.current || !srv) return;
        if (activePlayerIdRef.current) {
          await fetchActiveStatus(activePlayerIdRef.current, session);
        }
        if (!mountedRef.current || session !== sessionTokenRef.current) return;
        void refreshFavorites();
        pushLog(
          'success',
          isDemoModeRef.current ? 'SIM' : 'LMS',
          isDemoModeRef.current
            ? `Simulation core online (${srv.players.length} rooms)`
            : `Linked to ${srv.serverName} v${srv.serverVersion || '?'} (${srv.players.length} players)`,
          { toast: false },
        );
        startPollingLoopsRef.current(session);
      } catch (err) {
        handlePollFailure(err, session, true);
      }
    },
    [
      clearPollTimers,
      clearReconnectTimer,
      fetchActiveStatus,
      fetchServerAndPlayers,
      handlePollFailure,
      pushLog,
      refreshFavorites,
    ],
  );

  scheduleReconnectRef.current = (_reason: string) => {
    clearReconnectTimer();
    if (!mountedRef.current || isDemoModeRef.current) return;

    reconnectAttemptRef.current += 1;
    const attempt = reconnectAttemptRef.current;
    const delayMs = computeReconnectDelayMs(attempt);
    const retryAt = Date.now() + delayMs;

    setReconnectAttempt(attempt);
    setNextRetryAt(retryAt);

    reconnectTimerRef.current = setTimeout(() => {
      reconnectTimerRef.current = null;
      if (!mountedRef.current || isDemoModeRef.current) return;
      void connectAndStart(true);
    }, delayMs);
  };

  startPollingLoopsRef.current = (session: number) => {
    const scheduleStatus = () => {
      if (statusPollTimerRef.current) {
        clearTimeout(statusPollTimerRef.current);
        statusPollTimerRef.current = null;
      }
      if (!mountedRef.current || session !== sessionTokenRef.current) return;
      // Suspend poll timers completely while tab is hidden
      if (typeof document !== 'undefined' && document.hidden) return;

      const delay =
        statusRef.current?.mode === 'play' ? POLL_STATUS_PLAYING_MS : POLL_STATUS_IDLE_MS;

      statusPollTimerRef.current = setTimeout(() => {
        statusPollTimerRef.current = null;
        if (!mountedRef.current || session !== sessionTokenRef.current) return;
        if (typeof document !== 'undefined' && document.hidden) return;

        void fetchActiveStatus(undefined, session)
          .catch((err) => handlePollFailure(err, session, false))
          .finally(() => {
            if (
              mountedRef.current &&
              session === sessionTokenRef.current &&
              (typeof document === 'undefined' || !document.hidden)
            ) {
              scheduleStatus();
            }
          });
      }, delay);
    };

    const scheduleServer = (overrideDelayMs?: number) => {
      if (serverPollTimerRef.current) {
        clearTimeout(serverPollTimerRef.current);
        serverPollTimerRef.current = null;
      }
      if (!mountedRef.current || session !== sessionTokenRef.current) return;
      // Suspend poll timers completely while tab is hidden
      if (typeof document !== 'undefined' && document.hidden) return;

      const delay =
        overrideDelayMs !== undefined
          ? overrideDelayMs
          : isScanningRef.current
            ? POLL_SERVER_SCANNING_MS
            : POLL_SERVER_NORMAL_MS;

      serverPollTimerRef.current = setTimeout(() => {
        serverPollTimerRef.current = null;
        if (!mountedRef.current || session !== sessionTokenRef.current) return;
        if (typeof document !== 'undefined' && document.hidden) return;

        void fetchServerAndPlayers(session)
          .catch((err) => handlePollFailure(err, session, false))
          .finally(() => {
            if (
              mountedRef.current &&
              session === sessionTokenRef.current &&
              (typeof document === 'undefined' || !document.hidden)
            ) {
              scheduleServer();
            }
          });
      }, delay);
    };

    rescheduleServerPollRef.current = (delayMs?: number) => {
      if (mountedRef.current && session === sessionTokenRef.current) {
        scheduleServer(delayMs);
      }
    };

    scheduleStatus();
    scheduleServer();
  };

  // Lifecycle boot, mode switch, visibility wake & online recovery
  useEffect(() => {
    mountedRef.current = true;
    void connectAndStart(false);

    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        clearPollTimers();
        return;
      }
      const conn = connectionStatusRef.current;
      if (conn === 'error') {
        void connectAndStart(false);
        return;
      }
      if (conn === 'connected' || conn === 'demo') {
        const session = sessionTokenRef.current;
        void fetchServerAndPlayers(session, { skipStatusFetch: true })
          .then(() => {
            if (mountedRef.current && session === sessionTokenRef.current) {
              return fetchActiveStatus(activePlayerIdRef.current ?? undefined, session);
            }
            return null;
          })
          .catch((err) => handlePollFailure(err, session, false))
          .finally(() => {
            if (
              mountedRef.current &&
              session === sessionTokenRef.current &&
              !document.hidden
            ) {
              startPollingLoopsRef.current(session);
            }
          });
      }
    };

    const onOnline = () => {
      if (isDemoModeRef.current) return;
      if (
        connectionStatusRef.current === 'error' ||
        connectionStatusRef.current === 'disconnected'
      ) {
        pushLog('info', 'NET', 'Network interface restored — re-engaging LMS uplink', {
          toast: false,
        });
        void connectAndStart(false);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onOnline);
    }

    return () => {
      mountedRef.current = false;
      clearPollTimers();
      clearReconnectTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode]);

  // --------------------------------------------------------------------------
  // Screensaver (Auto-Engage on Inactivity While Playing + Guarded & Immediate Esc)
  // --------------------------------------------------------------------------

  const engageScreensaver = useCallback(() => {
    if (screensaverTimerRef.current) {
      clearTimeout(screensaverTimerRef.current);
      screensaverTimerRef.current = null;
    }
    screensaverEngagedAtRef.current = Date.now();
    setScreensaverActive(true);
  }, []);

  const dismissScreensaver = useCallback((options?: { immediate?: boolean }) => {
    if (
      !options?.immediate &&
      Date.now() - screensaverEngagedAtRef.current < SCREENSAVER_ENGAGE_GRACE_MS
    ) {
      return;
    }
    setScreensaverActive(false);
    lastActivityMarkRef.current = Date.now();
  }, []);

  useEffect(() => {
    const clearTimer = () => {
      if (screensaverTimerRef.current) {
        clearTimeout(screensaverTimerRef.current);
        screensaverTimerRef.current = null;
      }
    };

    if (
      !preferences.screensaverEnabled ||
      status?.mode !== 'play' ||
      screensaverActive ||
      typeof window === 'undefined'
    ) {
      clearTimer();
      return clearTimer;
    }

    const timeoutMs = Math.max(10, preferences.screensaverTimeoutSec) * 1000;

    const isAutoEngageBlocked = (): boolean => {
      if (bootActiveRef.current) return true;
      if (typeof document === 'undefined') return false;
      if (document.hidden) return true;
      if (document.querySelector('dialog[open]')) return true;
      if (document.querySelector('[data-muthur-boot="active"]')) return true;
      if (isFocusedElementEditable()) return true;
      return false;
    };

    const armTimer = () => {
      clearTimer();
      if (typeof document !== 'undefined' && document.hidden) return;
      screensaverTimerRef.current = setTimeout(() => {
        screensaverTimerRef.current = null;
        if (
          !mountedRef.current ||
          statusRef.current?.mode !== 'play' ||
          !preferencesRef.current.screensaverEnabled
        ) {
          return;
        }
        if (isAutoEngageBlocked()) {
          // Re-arm cleanly instead of dying when a modal/input/boot screen is open
          armTimer();
          return;
        }
        screensaverEngagedAtRef.current = Date.now();
        setScreensaverActive(true);
      }, timeoutMs);
    };

    const onUserActivity = () => {
      const now = Date.now();
      if (now - lastActivityMarkRef.current < ACTIVITY_THROTTLE_MS) return;
      lastActivityMarkRef.current = now;
      armTimer();
    };

    const onVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        clearTimer();
      } else {
        lastActivityMarkRef.current = Date.now();
        armTimer();
      }
    };

    armTimer();
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'pointermove',
      'keydown',
      'wheel',
      'touchstart',
    ];
    for (const evt of events) {
      window.addEventListener(evt, onUserActivity, { passive: true });
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      clearTimer();
      for (const evt of events) {
        window.removeEventListener(evt, onUserActivity);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [
    preferences.screensaverEnabled,
    preferences.screensaverTimeoutSec,
    status?.mode,
    screensaverActive,
  ]);

  // --------------------------------------------------------------------------
  // Mode & Connection Controls
  // --------------------------------------------------------------------------

  const enableDemoMode = useCallback(() => {
    sessionTokenRef.current += 1;
    clearPollTimers();
    clearReconnectTimer();
    isDemoModeRef.current = true;
    activePlayerIdRef.current = DEMO_INITIAL_PLAYER_ID;
    setActivePlayerId(DEMO_INITIAL_PLAYER_ID);
    setPreferredLeaderIds([]);
    setIsDemoMode(true);
    pushLog('info', 'SIM', 'Switched to MU-TH-UR Offline Simulation Mode', { toast: true });
  }, [clearPollTimers, clearReconnectTimer, pushLog]);

  const disableDemoMode = useCallback(() => {
    sessionTokenRef.current += 1;
    clearPollTimers();
    clearReconnectTimer();
    isDemoModeRef.current = false;

    // Demo hygiene: scrub mock telemetry cleanly before connecting to live LMS
    setStatus(null);
    setPlayers([]);
    setServerStatus(null);
    setRescanProgress(null);
    setRootFavorites([]);
    setPreferredLeaderIds([]);
    seekClockRef.current = createSeekClockState(null);
    setClockVersion((v) => v + 1);

    activePlayerIdRef.current = preferencesRef.current.lastPlayerId;
    setActivePlayerId(preferencesRef.current.lastPlayerId);
    setIsDemoMode(false);
    pushLog('info', 'LMS', 'Re-engaging live same-origin /jsonrpc.js uplink', { toast: true });
  }, [clearPollTimers, clearReconnectTimer, pushLog]);

  const retryConnection = useCallback(async () => {
    await connectAndStart(false);
  }, [connectAndStart]);

  const refreshNow = useCallback(async () => {
    try {
      await fetchServerAndPlayers(undefined, { skipStatusFetch: true });
      await fetchActiveStatus();
    } catch (err) {
      pushLog('error', 'RPC', `Refresh failed: ${formatError(err)}`);
    }
  }, [fetchActiveStatus, fetchServerAndPlayers, pushLog]);

  // --------------------------------------------------------------------------
  // Helper: Require Player & Refresh After Mutation
  // --------------------------------------------------------------------------

  const resolveTargetPlayerId = useCallback((explicitPlayerId?: string): string => {
    const resolved = explicitPlayerId ?? activePlayerIdRef.current ?? playersRef.current[0]?.id;
    if (!resolved) {
      throw new Error('No active LMS player available');
    }
    return resolved;
  }, []);

  const refreshAfterMutation = useCallback(
    async (targetPlayerId?: string, includeServer = false) => {
      try {
        if (includeServer) {
          await fetchServerAndPlayers(undefined, { skipStatusFetch: true });
        }
        const activeId = activePlayerIdRef.current;
        if (
          !targetPlayerId ||
          (activeId && targetPlayerId.toLowerCase() === activeId.toLowerCase())
        ) {
          await fetchActiveStatus();
        } else if (!includeServer) {
          await fetchServerAndPlayers();
        }
      } catch {
        // Polling loop will reconcile on next tick
      }
    },
    [fetchActiveStatus, fetchServerAndPlayers],
  );

  // --------------------------------------------------------------------------
  // Player Selection & Transport Actions
  // --------------------------------------------------------------------------

  const selectPlayer = useCallback(
    (playerId: string) => {
      activePlayerIdRef.current = playerId;
      setActivePlayerId(playerId);
      if (!isDemoModeRef.current) {
        updatePreferences({ lastPlayerId: playerId });
      }
      void fetchActiveStatus(playerId).catch((err) => {
        pushLog('error', 'RPC', `Failed switching player: ${formatError(err)}`);
      });
    },
    [fetchActiveStatus, pushLog, updatePreferences],
  );

  const playbackControl = useCallback(
    async (action: PlaybackAction, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.playbackControl(target, action);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Command "${action}" failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const seek = useCallback(
    async (seconds: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        if (!playerId || playerId.toLowerCase() === activePlayerIdRef.current?.toLowerCase()) {
          seekClockRef.current = recordPendingSeek(seekClockRef.current, seconds, Date.now());
          setClockVersion((v) => v + 1);
        }
        const activeApi = await resolveActiveApi();
        await activeApi.seek(target, seconds);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Seek failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const setVolume = useCallback(
    async (volume: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const clamped = Math.min(100, Math.max(0, Math.round(volume)));
        setPlayers((prev) =>
          prev.map((p) =>
            p.id.toLowerCase() === target.toLowerCase()
              ? { ...p, volume: clamped, muted: clamped > 0 ? false : p.muted }
              : p,
          ),
        );
        if (statusRef.current?.playerId.toLowerCase() === target.toLowerCase()) {
          setStatus((prev) =>
            prev ? { ...prev, volume: clamped, muted: clamped > 0 ? false : prev.muted } : prev,
          );
        }
        const activeApi = await resolveActiveApi();
        await activeApi.setVolume(target, clamped);
      } catch (err) {
        pushLog('error', 'MIXER', `Volume update failed: ${formatError(err)}`);
      }
    },
    [pushLog, resolveActiveApi, resolveTargetPlayerId],
  );

  const adjustVolume = useCallback(
    async (delta: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.adjustVolume(target, delta);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'MIXER', `Volume step failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const setMute = useCallback(
    async (muted: boolean | 'toggle', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.setMute(target, muted);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'MIXER', `Mute toggle failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const setPower = useCallback(
    async (power: boolean, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.setPower(target, power);
        await refreshAfterMutation(target, true);
      } catch (err) {
        pushLog('error', 'POWER', `Power command failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const setShuffle = useCallback(
    async (mode: ShuffleMode, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.setShuffle(target, mode);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Shuffle update failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const cycleShuffle = useCallback(
    async (playerId?: string) => {
      const current = statusRef.current?.shuffle ?? 0;
      const next = ((current + 1) % 3) as ShuffleMode;
      await setShuffle(next, playerId);
    },
    [setShuffle],
  );

  const setRepeat = useCallback(
    async (mode: RepeatMode, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.setRepeat(target, mode);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Repeat update failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const cycleRepeat = useCallback(
    async (playerId?: string) => {
      const current = statusRef.current?.repeat ?? 0;
      const next = ((current + 1) % 3) as RepeatMode;
      await setRepeat(next, playerId);
    },
    [setRepeat],
  );

  const setSleepTimer = useCallback(
    async (seconds: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.setSleepTimer(target, seconds);
        pushLog(
          'success',
          'SLEEP',
          seconds > 0
            ? `Sleep timer armed: ${Math.round(seconds / 60)} min`
            : 'Sleep timer cancelled',
          { toast: true },
        );
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'SLEEP', `Sleep timer failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const renamePlayer = useCallback(
    async (playerId: string, name: string) => {
      try {
        const activeApi = await resolveActiveApi();
        await activeApi.renamePlayer(playerId, name);
        pushLog('success', 'DECK', `Renamed unit to ${name.trim()}`, { toast: true });
        await refreshAfterMutation(playerId, true);
      } catch (err) {
        pushLog('error', 'DECK', `Rename failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi],
  );

  const getPlayerAudioPrefs = useCallback(
    async (playerId?: string) => {
      const target = resolveTargetPlayerId(playerId);
      const activeApi = await resolveActiveApi();
      return activeApi.getPlayerAudioPrefs(target);
    },
    [resolveActiveApi, resolveTargetPlayerId],
  );

  const setPlayerAudioPrefs = useCallback(
    async (patch: Partial<PlayerAudioPrefs>, playerId?: string) => {
      const target = resolveTargetPlayerId(playerId);
      const activeApi = await resolveActiveApi();
      const updated = await activeApi.setPlayerAudioPrefs(target, patch);
      pushLog('success', 'AUDIO', 'Unit calibration preferences saved', { toast: true });
      return updated;
    },
    [pushLog, resolveActiveApi, resolveTargetPlayerId],
  );

  // --------------------------------------------------------------------------
  // Multi-Room Sync Actions & Room Presets
  // --------------------------------------------------------------------------

  const executeSyncPlan = useCallback(
    async (plan: SyncOperationPlan, label: string) => {
      const activeApi = await resolveActiveApi();
      for (const roomId of plan.toUnsync) {
        await activeApi.unsyncPlayer(roomId);
      }
      for (const op of plan.toSync) {
        await activeApi.syncPlayers(op.leaderPlayerId, op.joiningPlayerId);
      }
      pushLog('success', 'SYNC', label, { toast: true });
      await fetchServerAndPlayers(undefined, { skipStatusFetch: true });
      await fetchActiveStatus();
    },
    [fetchActiveStatus, fetchServerAndPlayers, pushLog, resolveActiveApi],
  );

  const syncRoomToLeader = useCallback(
    async (leaderId: string, joiningId: string) => {
      try {
        const activeApi = await resolveActiveApi();
        await activeApi.syncPlayers(leaderId, joiningId);
        pushLog('success', 'SYNC', 'Room linked to group leader', { toast: true });
        await fetchServerAndPlayers(undefined, { skipStatusFetch: true });
        await fetchActiveStatus();
      } catch (err) {
        pushLog('error', 'SYNC', `Sync failed: ${formatError(err)}`);
      }
    },
    [fetchActiveStatus, fetchServerAndPlayers, pushLog, resolveActiveApi],
  );

  const unsyncRoom = useCallback(
    async (playerId: string) => {
      try {
        const activeApi = await resolveActiveApi();
        await activeApi.unsyncPlayer(playerId);
        setPreferredLeaderIds((prev) =>
          prev.filter((id) => id.toLowerCase() !== playerId.toLowerCase()),
        );
        pushLog('info', 'SYNC', 'Room detached from sync group', { toast: true });
        await fetchServerAndPlayers(undefined, { skipStatusFetch: true });
        await fetchActiveStatus();
      } catch (err) {
        pushLog('error', 'SYNC', `Unsync failed: ${formatError(err)}`);
      }
    },
    [fetchActiveStatus, fetchServerAndPlayers, pushLog, resolveActiveApi],
  );

  const toggleRoomSync = useCallback(
    async (leaderId: string, memberId: string) => {
      try {
        const plan = planToggleSyncMember(playersRef.current, leaderId, memberId);
        if (plan.toSync.length === 0 && plan.toUnsync.length === 0) return;
        const label =
          plan.toSync.length > 0 ? 'Room synced to group' : 'Room detached from group';
        await executeSyncPlan(plan, label);
      } catch (err) {
        pushLog('error', 'SYNC', `Toggle sync failed: ${formatError(err)}`);
      }
    },
    [executeSyncPlan, pushLog],
  );

  const switchGroupLeader = useCallback(
    async (memberIds: string[], newLeaderId: string) => {
      try {
        const plan = planLeaderSwitch(playersRef.current, memberIds, newLeaderId);
        if (!plan.effectiveLeaderId) return;
        const memberSet = new Set(memberIds.map((id) => id.toLowerCase()));
        setPreferredLeaderIds((prev) => [
          ...prev.filter((id) => !memberSet.has(id.toLowerCase())),
          plan.effectiveLeaderId!,
        ]);
        if (plan.toUnsync.length > 0 || plan.toSync.length > 0) {
          await executeSyncPlan(plan, 'Group leader reassigned (playback preserved)');
        } else {
          pushLog('success', 'SYNC', 'Group leader reassigned (playback preserved)', {
            toast: true,
          });
        }
        selectPlayer(plan.effectiveLeaderId);
      } catch (err) {
        pushLog('error', 'SYNC', `Leader switch failed: ${formatError(err)}`);
      }
    },
    [executeSyncPlan, pushLog, selectPlayer],
  );

  const groupAllRooms = useCallback(
    async (leaderId?: string) => {
      try {
        const plan = planGroupAll(playersRef.current, leaderId ?? activePlayerIdRef.current);
        if (!plan.effectiveLeaderId) return;
        setPreferredLeaderIds([plan.effectiveLeaderId]);
        await executeSyncPlan(plan, 'All rooms synced (ship-wide broadcast)');
      } catch (err) {
        pushLog('error', 'SYNC', `Group all failed: ${formatError(err)}`);
      }
    },
    [executeSyncPlan, pushLog],
  );

  const ungroupAllRooms = useCallback(async () => {
    try {
      const plan = planUngroupAll(playersRef.current);
      if (plan.toUnsync.length === 0) return;
      setPreferredLeaderIds([]);
      await executeSyncPlan(plan, 'All sync groups dissolved');
    } catch (err) {
      pushLog('error', 'SYNC', `Ungroup all failed: ${formatError(err)}`);
    }
  }, [executeSyncPlan, pushLog]);

  const setGroupMasterVolume = useCallback(
    async (baseVolumes: Record<string, number>, targetMasterVolume: number) => {
      try {
        // Exclude muted rooms from proportional scaling so muted rooms stay muted
        // and never drag down unmuted room volumes when master moves UP
        const mutedIds = playersRef.current.filter((p) => p.muted).map((p) => p.id);
        const nextMap = computeProportionalGroupVolumes(
          baseVolumes,
          targetMasterVolume,
          mutedIds,
        );
        const entries = Object.entries(nextMap);
        if (entries.length === 0) return;

        const nextByLower = new Map<string, number>();
        for (const [id, vol] of entries) {
          nextByLower.set(id.toLowerCase(), vol);
        }

        setPlayers((prev) =>
          prev.map((p) => {
            const nextVol = nextByLower.get(p.id.toLowerCase());
            if (nextVol === undefined) return p;
            return { ...p, volume: nextVol, muted: nextVol > 0 ? false : p.muted };
          }),
        );

        // Optimistically update status.volume alongside players
        if (statusRef.current) {
          const activeNextVol = nextByLower.get(statusRef.current.playerId.toLowerCase());
          if (activeNextVol !== undefined) {
            setStatus((prev) =>
              prev
                ? {
                    ...prev,
                    volume: activeNextVol,
                    muted: activeNextVol > 0 ? false : prev.muted,
                  }
                : prev,
            );
          }
        }

        const activeApi = await resolveActiveApi();
        await Promise.all(entries.map(([id, vol]) => activeApi.setVolume(id, vol)));
      } catch (err) {
        pushLog('error', 'MIXER', `Group master volume failed: ${formatError(err)}`);
      }
    },
    [pushLog, resolveActiveApi],
  );

  const setGroupMute = useCallback(
    async (memberIds: string[], muted: boolean) => {
      try {
        const activeApi = await resolveActiveApi();
        await Promise.all(memberIds.map((id) => activeApi.setMute(id, muted)));
        await refreshAfterMutation(undefined, true);
      } catch (err) {
        pushLog('error', 'MIXER', `Group mute failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi],
  );

  const saveRoomPreset = useCallback(
    (name: string, leaderId?: string, includeVolumes = true): RoomPreset | null => {
      const targetLeader = leaderId ?? activePlayerIdRef.current;
      if (!targetLeader) return null;
      const preset = captureRoomPreset(name, playersRef.current, targetLeader, {
        includeVolumes,
      });
      if (!preset) return null;

      updatePreferences({
        roomPresets: [preset, ...preferencesRef.current.roomPresets],
      });
      pushLog('success', 'PRESET', `Saved room preset "${preset.name}"`, { toast: true });
      return preset;
    },
    [pushLog, updatePreferences],
  );

  const applyRoomPreset = useCallback(
    async (presetId: string) => {
      const preset = preferencesRef.current.roomPresets.find((p) => p.id === presetId);
      if (!preset) return;
      try {
        const plan = planPresetSyncOperations(playersRef.current, preset);
        if (!plan.effectiveLeaderId) {
          pushLog('warn', 'PRESET', `No rooms from "${preset.name}" are currently online`, {
            toast: true,
          });
          return;
        }
        await executeSyncPlan(plan, `Applied room preset "${preset.name}"`);
        if (preset.memberVolumes) {
          const onlineByLower = new Map<string, string>(
            playersRef.current
              .filter((p) => p.connected)
              .map((p) => [p.id.toLowerCase(), p.id]),
          );
          const volumeOps = Object.entries(preset.memberVolumes)
            .map(([rawId, vol]) => {
              const canonical = onlineByLower.get(rawId.toLowerCase());
              return canonical ? ([canonical, vol] as const) : null;
            })
            .filter((entry): entry is readonly [string, number] => entry !== null);

          if (volumeOps.length > 0) {
            const activeApi = await resolveActiveApi();
            await Promise.all(volumeOps.map(([id, vol]) => activeApi.setVolume(id, vol)));
            // Refresh players immediately after restoring preset volumes
            await fetchServerAndPlayers(undefined, { skipStatusFetch: true });
          }
        }
        selectPlayer(plan.effectiveLeaderId);
      } catch (err) {
        pushLog('error', 'PRESET', `Apply preset failed: ${formatError(err)}`);
      }
    },
    [executeSyncPlan, fetchServerAndPlayers, pushLog, resolveActiveApi, selectPlayer],
  );

  const deleteRoomPreset = useCallback(
    (presetId: string) => {
      updatePreferences({
        roomPresets: preferencesRef.current.roomPresets.filter((p) => p.id !== presetId),
      });
      pushLog('info', 'PRESET', 'Room preset deleted', { toast: true });
    },
    [pushLog, updatePreferences],
  );

  // --------------------------------------------------------------------------
  // Queue Operations
  // --------------------------------------------------------------------------

  const jumpToQueueIndex = useCallback(
    async (index: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.jumpToQueueIndex(target, index);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Jump to track #${index + 1} failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const moveQueueItem = useCallback(
    async (fromIndex: number, toIndex: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.moveQueueItem(target, fromIndex, toIndex);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Move queue item failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const removeQueueIndex = useCallback(
    async (index: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.removeQueueIndex(target, index);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Remove queue item failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const clearQueue = useCallback(
    async (playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.clearQueue(target);
        pushLog('info', 'QUEUE', 'Playback queue cleared', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Clear queue failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const saveQueueAsPlaylist = useCallback(
    async (name: string, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.saveQueueAsPlaylist(target, name);
        pushLog('success', 'QUEUE', `Saved queue as playlist "${name.trim()}"`, {
          toast: true,
        });
      } catch (err) {
        pushLog('error', 'QUEUE', `Save playlist failed: ${formatError(err)}`);
      }
    },
    [pushLog, resolveActiveApi, resolveTargetPlayerId],
  );

  const loadQueueSlice = useCallback(
    async (start: number, limit = 100, playerId?: string) => {
      const target = resolveTargetPlayerId(playerId);
      const activeApi = await resolveActiveApi();
      return activeApi.getQueueSlice(target, start, limit);
    },
    [resolveActiveApi, resolveTargetPlayerId],
  );

  // --------------------------------------------------------------------------
  // Vault / Library, Favorites & XMLBrowser Actions
  // --------------------------------------------------------------------------

  const getAlbums = useCallback(
    async (options?: AlbumQueryOptions) => (await resolveActiveApi()).getAlbums(options),
    [resolveActiveApi],
  );
  const getAlbumTracks = useCallback(
    async (albumId: string) => (await resolveActiveApi()).getAlbumTracks(albumId),
    [resolveActiveApi],
  );
  const getArtists = useCallback(
    async (start?: number, limit?: number, search?: string) =>
      (await resolveActiveApi()).getArtists(start, limit, search),
    [resolveActiveApi],
  );
  const getGenres = useCallback(
    async (start?: number, limit?: number) => (await resolveActiveApi()).getGenres(start, limit),
    [resolveActiveApi],
  );
  const getPlaylists = useCallback(
    async (start?: number, limit?: number) =>
      (await resolveActiveApi()).getPlaylists(start, limit),
    [resolveActiveApi],
  );
  const getPlaylistTracks = useCallback(
    async (playlistId: string) => (await resolveActiveApi()).getPlaylistTracks(playlistId),
    [resolveActiveApi],
  );
  const getFavorites = useCallback(
    async (itemId?: string) => (await resolveActiveApi()).getFavorites(itemId),
    [resolveActiveApi],
  );
  const getMusicFolder = useCallback(
    async (folderId?: string) => (await resolveActiveApi()).getMusicFolder(folderId),
    [resolveActiveApi],
  );
  const searchLibrary = useCallback(
    async (term: string, limit?: number) => (await resolveActiveApi()).search(term, limit),
    [resolveActiveApi],
  );

  const addFavorite = useCallback(
    async (url: string, title: string, icon?: string) => {
      try {
        const activeApi = await resolveActiveApi();
        await activeApi.addFavorite(url, title, icon);
        pushLog('success', 'FAV', `Pinned "${title}" to Favorites`, { toast: true });
        await refreshFavorites();
      } catch (err) {
        pushLog('error', 'FAV', `Add favorite failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshFavorites, resolveActiveApi],
  );

  const deleteFavorite = useCallback(
    async (itemId: string) => {
      try {
        const activeApi = await resolveActiveApi();
        await activeApi.deleteFavorite(itemId);
        pushLog('info', 'FAV', 'Removed item from Favorites', { toast: true });
        await refreshFavorites();
      } catch (err) {
        pushLog('error', 'FAV', `Remove favorite failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshFavorites, resolveActiveApi],
  );

  const toggleFavorite = useCallback(
    async (item: FavoriteToggleTarget) => {
      const cleanUrl = item.url?.trim();
      if (!cleanUrl) {
        pushLog('warn', 'FAV', 'Item has no playable URL to bookmark', { toast: true });
        return;
      }
      const existingId = favoriteIdByUrl.get(cleanUrl.toLowerCase());
      if (existingId) {
        await deleteFavorite(existingId);
      } else {
        await addFavorite(cleanUrl, item.title, item.icon);
      }
    },
    [addFavorite, deleteFavorite, favoriteIdByUrl, pushLog],
  );

  const queueAlbum = useCallback(
    async (albumId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.queueAlbum(target, albumId, cmd);
        pushLog(
          'success',
          'VAULT',
          cmd === 'load'
            ? 'Album loaded to deck'
            : cmd === 'insert'
              ? 'Album queued next'
              : 'Album appended to queue',
          { toast: true },
        );
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Album command failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const playAlbumFromTrack = useCallback(
    async (albumId: string, trackIndex: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.playAlbumFromTrack(target, albumId, trackIndex);
        pushLog('success', 'VAULT', `Loaded album starting at track #${trackIndex + 1}`, {
          toast: true,
        });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Album track playback failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const playPlaylistFromTrack = useCallback(
    async (playlistId: string, trackIndex: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.playPlaylistFromTrack(target, playlistId, trackIndex);
        pushLog('success', 'VAULT', `Loaded playlist starting at track #${trackIndex + 1}`, {
          toast: true,
        });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Playlist track playback failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const queueArtist = useCallback(
    async (artistId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.queueArtist(target, artistId, cmd);
        pushLog('success', 'VAULT', 'Artist tracks queued', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Artist command failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const queueGenre = useCallback(
    async (genreId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.queueGenre(target, genreId, cmd);
        pushLog('success', 'VAULT', 'Genre tracks queued', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Genre command failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const queueTrack = useCallback(
    async (trackId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.queueTrack(target, trackId, cmd);
        pushLog(
          'success',
          'VAULT',
          cmd === 'load'
            ? 'Track loaded'
            : cmd === 'insert'
              ? 'Track queued next'
              : 'Track added to queue',
          { toast: true },
        );
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Track command failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const queuePlaylist = useCallback(
    async (playlistId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.queuePlaylist(target, playlistId, cmd);
        pushLog('success', 'VAULT', 'Playlist dispatched to player', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Playlist command failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const playFavorite = useCallback(
    async (favoriteId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.playFavorite(target, favoriteId, cmd);
        pushLog('success', 'VAULT', 'Favorite dispatched to player', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Favorite command failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const playFolderItem = useCallback(
    async (item: MusicFolderItem, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        const activeApi = await resolveActiveApi();
        await activeApi.playFolderItem(target, item, cmd);
        pushLog('success', 'VAULT', `Loaded "${item.name}"`, { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Folder playback failed: ${formatError(err)}`);
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi, resolveTargetPlayerId],
  );

  const getAppsAndRadios = useCallback(
    async (playerId?: string) =>
      (await resolveActiveApi()).getAppsAndRadios(playerId ?? activePlayerIdRef.current ?? ''),
    [resolveActiveApi],
  );

  const browseXmlBrowser = useCallback(
    async (cmd: string, options?: XmlBrowserBrowseOptions) =>
      (await resolveActiveApi()).browseXmlBrowser(cmd, {
        ...options,
        playerId: options?.playerId ?? activePlayerIdRef.current ?? '',
      }),
    [resolveActiveApi],
  );

  const executeXmlBrowserAction = useCallback(
    async (
      item: XmlBrowserItem,
      action: XmlBrowserActionKind,
      searchTerm?: string,
      playerId?: string,
    ): Promise<XmlBrowserPage | void> => {
      const target = playerId ?? activePlayerIdRef.current ?? playersRef.current[0]?.id ?? '';
      // Guard 0-player playback actions cleanly (never send '' with false green toast)
      if (action !== 'go' && !target) {
        pushLog('warn', 'RELAY', 'No active LMS player available for playback', { toast: true });
        return;
      }
      try {
        const activeApi = await resolveActiveApi();
        const maybePage = await activeApi.executeXmlBrowserAction(
          target,
          item,
          action,
          searchTerm,
        );
        if (action !== 'go') {
          pushLog('success', 'RELAY', `${action.toUpperCase()}: ${item.name}`, { toast: true });
          await refreshAfterMutation(target || undefined);
        }
        return maybePage;
      } catch (err) {
        pushLog('error', 'RELAY', `XMLBrowser action failed: ${formatError(err)}`);
        throw err;
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi],
  );

  // --------------------------------------------------------------------------
  // Utilities: Rescan & Live CLI Console
  // --------------------------------------------------------------------------

  const triggerRescan = useCallback(
    async (mode: 'rescan' | 'wipecache' = 'rescan') => {
      try {
        const activeApi = await resolveActiveApi();
        await activeApi.triggerRescan(mode);
        isScanningRef.current = true;
        pushLog(
          'warn',
          'SCANNER',
          mode === 'wipecache'
            ? 'Full wipe & library rebuild initiated'
            : 'Incremental library rescan initiated',
          { toast: true },
        );
        // Immediately reschedule serverPollTimerRef to fast scanning cadence
        rescheduleServerPollRef.current(400);
      } catch (err) {
        pushLog('error', 'SCANNER', `Rescan failed: ${formatError(err)}`);
      }
    },
    [pushLog, resolveActiveApi],
  );

  const abortRescan = useCallback(async () => {
    try {
      const activeApi = await resolveActiveApi();
      await activeApi.abortRescan();
      pushLog('info', 'SCANNER', 'Library rescan aborted', { toast: true });
      await fetchServerAndPlayers(undefined, { skipStatusFetch: true });
    } catch (err) {
      pushLog('error', 'SCANNER', `Abort scan failed: ${formatError(err)}`);
    }
  }, [fetchServerAndPlayers, pushLog, resolveActiveApi]);

  const executeCli = useCallback(
    async (rawInput: string): Promise<CliHistoryEntry> => {
      const startedAt = Date.now();
      const id = `cli-${startedAt}-${Math.random().toString(36).slice(2, 6)}`;
      const trimmed = rawInput.trim();
      if (trimmed) {
        setCliCommandHistory((prev) =>
          [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, MAX_CLI_COMMAND_HISTORY),
        );
      }

      const cliOpts = {
        activePlayerId: activePlayerIdRef.current,
        knownPlayerIds: playersRef.current.map((p) => p.id),
      };

      try {
        const parsed = parseCliCommand(rawInput, cliOpts);
        if (!parsed.isServerCommand && !parsed.playerId) {
          const warnMsg =
            parsed.warning ??
            'No active player selected for player-scoped command (prefix with "-" or "@server" for server scope)';
          pushLog('warn', 'CLI', warnMsg, { toast: true });
          const entry: CliHistoryEntry = {
            id,
            timestamp: Date.now(),
            rawInput,
            playerId: '',
            command: parsed.command,
            ok: false,
            error: warnMsg,
            durationMs: Math.max(0, Date.now() - startedAt),
          };
          setCliHistory((prev) => [...prev.slice(-(MAX_CLI_HISTORY - 1)), entry]);
          return entry;
        }

        const activeApi = await resolveActiveApi();
        const res = await activeApi.executeRawCli(rawInput, cliOpts);
        const entry: CliHistoryEntry = {
          id,
          timestamp: Date.now(),
          rawInput,
          playerId: res.playerId,
          command: res.command,
          ok: true,
          result: res.result,
          durationMs: res.durationMs,
        };
        setCliHistory((prev) => [...prev.slice(-(MAX_CLI_HISTORY - 1)), entry]);

        const verb = String(res.command[0] ?? '').toLowerCase();
        const includeServer =
          verb === 'sync' ||
          verb === 'power' ||
          verb === 'name' ||
          verb === 'rescan' ||
          verb === 'wipecache' ||
          verb === 'abortscan';
        void refreshAfterMutation(res.playerId || undefined, includeServer);
        if (verb === 'rescan' || verb === 'wipecache') {
          isScanningRef.current = true;
          rescheduleServerPollRef.current(400);
        }
        return entry;
      } catch (err) {
        const entry: CliHistoryEntry = {
          id,
          timestamp: Date.now(),
          rawInput,
          playerId: activePlayerIdRef.current ?? '',
          command: [],
          ok: false,
          error: formatError(err),
          durationMs: Math.max(0, Date.now() - startedAt),
        };
        setCliHistory((prev) => [...prev.slice(-(MAX_CLI_HISTORY - 1)), entry]);
        return entry;
      }
    },
    [pushLog, refreshAfterMutation, resolveActiveApi],
  );

  const clearCliHistory = useCallback(() => {
    setCliHistory([]);
  }, []);

  // --------------------------------------------------------------------------
  // Context Value Memo (ZERO 4 Hz elapsedTime dependency!)
  // --------------------------------------------------------------------------

  const value = useMemo<LmsContextValue>(
    () => ({
      connectionStatus,
      connectionError,
      isDemoMode,
      reconnectAttempt,
      nextRetryAt,
      serverStatus,
      rescanProgress,
      enableDemoMode,
      disableDemoMode,
      retryConnection,
      refreshNow,

      players,
      syncGroups,
      activePlayerId: activePlayer?.id ?? activePlayerId,
      activePlayer,
      activeGroup,
      selectPlayer,
      syncRoomToLeader,
      unsyncRoom,
      toggleRoomSync,
      switchGroupLeader,
      groupAllRooms,
      ungroupAllRooms,
      setGroupMasterVolume,
      setGroupMute,
      saveRoomPreset,
      applyRoomPreset,
      deleteRoomPreset,
      renamePlayer,

      status,
      getElapsedTime,
      playbackControl,
      seek,
      setVolume,
      adjustVolume,
      setMute,
      setPower,
      setShuffle,
      cycleShuffle,
      setRepeat,
      cycleRepeat,
      setSleepTimer,
      getPlayerAudioPrefs,
      setPlayerAudioPrefs,

      jumpToQueueIndex,
      moveQueueItem,
      removeQueueIndex,
      clearQueue,
      saveQueueAsPlaylist,
      loadQueueSlice,

      getAlbums,
      getAlbumTracks,
      getArtists,
      getGenres,
      getPlaylists,
      getPlaylistTracks,
      getFavorites,
      favoriteUrls,
      isFavoriteUrl,
      refreshFavorites,
      addFavorite,
      deleteFavorite,
      toggleFavorite,
      getMusicFolder,
      searchLibrary,
      queueAlbum,
      playAlbumFromTrack,
      playPlaylistFromTrack,
      queueArtist,
      queueGenre,
      queueTrack,
      queuePlaylist,
      playFavorite,
      playFolderItem,
      getAppsAndRadios,
      browseXmlBrowser,
      executeXmlBrowserAction,

      triggerRescan,
      abortRescan,
      cliHistory,
      cliCommandHistory,
      executeCli,
      clearCliHistory,

      preferences,
      updatePreferences,
      triggerFoley,
      screensaverActive,
      engageScreensaver,
      dismissScreensaver,
      setBootActive,
      toasts,
      statusLogs,
      pushLog,
      dismissToast,
      clearStatusLogs,

      api,
    }),
    [
      connectionStatus,
      connectionError,
      isDemoMode,
      reconnectAttempt,
      nextRetryAt,
      serverStatus,
      rescanProgress,
      enableDemoMode,
      disableDemoMode,
      retryConnection,
      refreshNow,
      players,
      syncGroups,
      activePlayer,
      activePlayerId,
      activeGroup,
      selectPlayer,
      syncRoomToLeader,
      unsyncRoom,
      toggleRoomSync,
      switchGroupLeader,
      groupAllRooms,
      ungroupAllRooms,
      setGroupMasterVolume,
      setGroupMute,
      saveRoomPreset,
      applyRoomPreset,
      deleteRoomPreset,
      renamePlayer,
      status,
      getElapsedTime,
      playbackControl,
      seek,
      setVolume,
      adjustVolume,
      setMute,
      setPower,
      setShuffle,
      cycleShuffle,
      setRepeat,
      cycleRepeat,
      setSleepTimer,
      getPlayerAudioPrefs,
      setPlayerAudioPrefs,
      jumpToQueueIndex,
      moveQueueItem,
      removeQueueIndex,
      clearQueue,
      saveQueueAsPlaylist,
      loadQueueSlice,
      getAlbums,
      getAlbumTracks,
      getArtists,
      getGenres,
      getPlaylists,
      getPlaylistTracks,
      getFavorites,
      favoriteUrls,
      isFavoriteUrl,
      refreshFavorites,
      addFavorite,
      deleteFavorite,
      toggleFavorite,
      getMusicFolder,
      searchLibrary,
      queueAlbum,
      playAlbumFromTrack,
      playPlaylistFromTrack,
      queueArtist,
      queueGenre,
      queueTrack,
      queuePlaylist,
      playFavorite,
      playFolderItem,
      getAppsAndRadios,
      browseXmlBrowser,
      executeXmlBrowserAction,
      triggerRescan,
      abortRescan,
      cliHistory,
      cliCommandHistory,
      executeCli,
      clearCliHistory,
      preferences,
      updatePreferences,
      triggerFoley,
      screensaverActive,
      engageScreensaver,
      dismissScreensaver,
      setBootActive,
      toasts,
      statusLogs,
      pushLog,
      dismissToast,
      clearStatusLogs,
      api,
    ],
  );

  const clockTicking =
    status?.mode === 'play' &&
    connectionStatus !== 'error' &&
    connectionStatus !== 'auth_error';

  return (
    <LmsContext.Provider value={value}>
      <PlaybackClockProvider
        seekClockRef={seekClockRef}
        ticking={clockTicking}
        clockVersion={clockVersion}
      >
        {children}
      </PlaybackClockProvider>
    </LmsContext.Provider>
  );
};

export function useLms(): LmsContextValue {
  const ctx = useContext(LmsContext);
  if (!ctx) {
    throw new Error('useLms() must be used inside <LmsProvider>');
  }
  return ctx;
}
