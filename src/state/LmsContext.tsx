import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DEMO_INITIAL_PLAYER_ID,
  DemoLmsApi,
  isDemoQueryParamEnabled,
} from '../lms/demoMock';
import { LiveLmsApi, type LmsApi, type XmlBrowserBrowseOptions } from '../lms/lmsApi';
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
import {
  loadPreferences,
  updatePreferences as persistUpdatedPreferences,
} from './preferences';

const POLL_STATUS_PLAYING_MS = 2500;
const POLL_STATUS_IDLE_MS = 5000;
const POLL_SERVER_NORMAL_MS = 10000;
const POLL_SERVER_SCANNING_MS = 2500;
const SEEK_TICK_MS = 250;
const MAX_CONSECUTIVE_POLL_FAILURES = 3;
const INITIAL_RECONNECT_DELAY_MS = 3000;
const MAX_RECONNECT_DELAY_MS = 30000;
const MAX_CLI_HISTORY = 120;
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

function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function trackKeyFromStatus(status: PlaybackStatus | null): string {
  if (!status?.currentTrack) return '';
  const t = status.currentTrack;
  return `${t.id}|${t.title}|${t.playlistIndex ?? ''}`;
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

  // Active Playback & Smooth Seek
  status: PlaybackStatus | null;
  elapsedTime: number;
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

  // Vault / Library & XMLBrowser (Apps / Radios / Pyrrha / Pandora)
  getAlbums: (options?: AlbumQueryOptions) => Promise<PagedResult<Album>>;
  getAlbumTracks: (albumId: string) => Promise<Track[]>;
  getArtists: (start?: number, limit?: number, search?: string) => Promise<PagedResult<Artist>>;
  getGenres: (start?: number, limit?: number) => Promise<PagedResult<Genre>>;
  getPlaylists: (start?: number, limit?: number) => Promise<PagedResult<Playlist>>;
  getPlaylistTracks: (playlistId: string) => Promise<Track[]>;
  getFavorites: (itemId?: string) => Promise<Favorite[]>;
  getMusicFolder: (folderId?: string) => Promise<MusicFolderItem[]>;
  searchLibrary: (term: string, limit?: number) => Promise<SearchResults>;
  queueAlbum: (albumId: string, cmd?: QueueCommand, playerId?: string) => Promise<void>;
  playAlbumFromTrack: (
    albumId: string,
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
  executeCli: (rawInput: string) => Promise<CliHistoryEntry>;
  clearCliHistory: () => void;

  // Preferences, Screensaver & Status Feed
  preferences: MuthurPreferences;
  updatePreferences: (patch: Partial<MuthurPreferences>) => void;
  screensaverActive: boolean;
  engageScreensaver: () => void;
  dismissScreensaver: () => void;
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
  const demoApiRef = useRef<LmsApi>(injectedDemoApi ?? new DemoLmsApi());

  const [preferences, setPreferencesState] = useState<MuthurPreferences>(() =>
    loadPreferences(),
  );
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
  const [activePlayerId, setActivePlayerId] = useState<string | null>(() =>
    isDemoQueryParamEnabled() ? DEMO_INITIAL_PLAYER_ID : preferences.lastPlayerId,
  );
  const [status, setStatus] = useState<PlaybackStatus | null>(null);
  const [elapsedTime, setElapsedTime] = useState<number>(0);

  const [cliHistory, setCliHistory] = useState<CliHistoryEntry[]>([]);
  const [statusLogs, setStatusLogs] = useState<StatusLogEntry[]>([]);
  const [toasts, setToasts] = useState<StatusLogEntry[]>([]);
  const [screensaverActive, setScreensaverActive] = useState<boolean>(false);

  const api = isDemoMode ? demoApiRef.current : liveApiRef.current;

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
  isScanningRef.current = Boolean(serverStatus?.libraryStats.scanning || rescanProgress?.rescanning);

  const connectionStatusRef = useRef<ConnectionStatus>(connectionStatus);
  connectionStatusRef.current = connectionStatus;

  const seekClockRef = useRef<SeekClockState>(createSeekClockState(null));
  const consecutiveFailuresRef = useRef<number>(0);
  const reconnectAttemptRef = useRef<number>(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const serverPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef<boolean>(true);
  const sessionTokenRef = useRef<number>(0);
  const statusReqSeqRef = useRef<number>(0);

  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const logSeqRef = useRef<number>(0);
  const screensaverEngagedAtRef = useRef<number>(0);
  const screensaverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityMarkRef = useRef<number>(0);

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
  // Derived Player & Multi-Room Group Views
  // --------------------------------------------------------------------------

  const syncGroups = useMemo<SyncGroup[]>(
    () => buildSyncGroups(players, activePlayerId),
    [players, activePlayerId],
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

  const reconcileActivePlayerId = useCallback((nextPlayers: Player[]): string | null => {
    if (nextPlayers.length === 0) return null;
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
      setElapsedTime(0);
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
    setElapsedTime(sampleSeekClock(seekClockRef.current, now));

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
      const activeApi = isDemoModeRef.current ? demoApiRef.current : liveApiRef.current;

      const nextStatus = await activeApi.getPlayerStatus(targetId);
      if (!mountedRef.current || session !== sessionTokenRef.current || seq !== statusReqSeqRef.current) {
        return null;
      }

      consecutiveFailuresRef.current = 0;
      applyPlaybackSnapshot(nextStatus);
      return nextStatus;
    },
    [applyPlaybackSnapshot],
  );

  const scheduleReconnectRef = useRef<(reason: string) => void>(() => {});
  const startPollingLoopsRef = useRef<(session: number) => void>(() => {});

  const fetchServerAndPlayers = useCallback(
    async (expectedSession?: number): Promise<ServerStatus | null> => {
      const session = expectedSession ?? sessionTokenRef.current;
      const activeApi = isDemoModeRef.current ? demoApiRef.current : liveApiRef.current;
      const srv = await activeApi.getServerStatus();
      if (!mountedRef.current || session !== sessionTokenRef.current) {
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

      if (resolvedPlayerId && (!statusRef.current || changedPlayer)) {
        await fetchActiveStatus(resolvedPlayerId, session);
      } else if (!resolvedPlayerId) {
        applyPlaybackSnapshot(null);
      }

      return srv;
    },
    [applyPlaybackSnapshot, fetchActiveStatus, reconcileActivePlayerId, updatePreferences],
  );

  const handlePollFailure = useCallback(
    (err: unknown, session: number, immediate = false) => {
      if (!mountedRef.current || session !== sessionTokenRef.current || isDemoModeRef.current) {
        return;
      }
      consecutiveFailuresRef.current += 1;
      const msg = formatError(err);
      if (immediate || consecutiveFailuresRef.current >= MAX_CONSECUTIVE_POLL_FAILURES) {
        clearPollTimers();
        setConnectionStatus('error');
        setConnectionError(msg);
        pushLog('error', 'RPC', `Uplink lost: ${msg}`);
        scheduleReconnectRef.current(msg);
      }
    },
    [clearPollTimers, pushLog],
  );

  const connectAndStart = useCallback(
    async (isAutoRetry = false) => {
      const session = ++sessionTokenRef.current;
      clearPollTimers();
      clearReconnectTimer();

      if (!isAutoRetry) {
        reconnectAttemptRef.current = 0;
        setReconnectAttempt(0);
        setNextRetryAt(null);
      }

      setConnectionStatus(isDemoModeRef.current ? 'demo' : 'connecting');
      setConnectionError(null);

      try {
        const srv = await fetchServerAndPlayers(session);
        if (!mountedRef.current || session !== sessionTokenRef.current || !srv) return;
        if (activePlayerIdRef.current) {
          await fetchActiveStatus(activePlayerIdRef.current, session);
        }
        if (!mountedRef.current || session !== sessionTokenRef.current) return;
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
    [clearPollTimers, clearReconnectTimer, fetchActiveStatus, fetchServerAndPlayers, handlePollFailure, pushLog],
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
      }
      if (!mountedRef.current || session !== sessionTokenRef.current) return;
      const delay =
        statusRef.current?.mode === 'play' ? POLL_STATUS_PLAYING_MS : POLL_STATUS_IDLE_MS;

      statusPollTimerRef.current = setTimeout(() => {
        statusPollTimerRef.current = null;
        if (!mountedRef.current || session !== sessionTokenRef.current) return;
        if (typeof document !== 'undefined' && document.hidden) {
          scheduleStatus();
          return;
        }
        void fetchActiveStatus(undefined, session)
          .catch((err) => handlePollFailure(err, session, false))
          .finally(() => {
            if (mountedRef.current && session === sessionTokenRef.current) {
              scheduleStatus();
            }
          });
      }, delay);
    };

    const scheduleServer = () => {
      if (serverPollTimerRef.current) {
        clearTimeout(serverPollTimerRef.current);
      }
      if (!mountedRef.current || session !== sessionTokenRef.current) return;
      const delay = isScanningRef.current ? POLL_SERVER_SCANNING_MS : POLL_SERVER_NORMAL_MS;

      serverPollTimerRef.current = setTimeout(() => {
        serverPollTimerRef.current = null;
        if (!mountedRef.current || session !== sessionTokenRef.current) return;
        if (typeof document !== 'undefined' && document.hidden) {
          scheduleServer();
          return;
        }
        void fetchServerAndPlayers(session)
          .catch((err) => handlePollFailure(err, session, false))
          .finally(() => {
            if (mountedRef.current && session === sessionTokenRef.current) {
              scheduleServer();
            }
          });
      }, delay);
    };

    scheduleStatus();
    scheduleServer();
  };

  // Lifecycle boot & mode switch
  useEffect(() => {
    mountedRef.current = true;
    void connectAndStart(false);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        if (connectionStatusRef.current === 'connected' || connectionStatusRef.current === 'demo') {
          void fetchActiveStatus().catch(() => {});
        }
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      mountedRef.current = false;
      clearPollTimers();
      clearReconnectTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemoMode]);

  // Smooth 250ms seek interpolation ticker
  useEffect(() => {
    if (status?.mode !== 'play') return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setElapsedTime(sampleSeekClock(seekClockRef.current, Date.now()));
    }, SEEK_TICK_MS);
    return () => clearInterval(interval);
  }, [status?.mode, status?.playerId, status?.currentTrack?.id]);

  // --------------------------------------------------------------------------
  // Screensaver (Auto-Engage on Inactivity While Playing + Debounced Dismiss)
  // --------------------------------------------------------------------------

  const engageScreensaver = useCallback(() => {
    if (screensaverTimerRef.current) {
      clearTimeout(screensaverTimerRef.current);
      screensaverTimerRef.current = null;
    }
    screensaverEngagedAtRef.current = Date.now();
    setScreensaverActive(true);
  }, []);

  const dismissScreensaver = useCallback(() => {
    if (Date.now() - screensaverEngagedAtRef.current < SCREENSAVER_ENGAGE_GRACE_MS) {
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

    const armTimer = () => {
      clearTimer();
      screensaverTimerRef.current = setTimeout(() => {
        screensaverTimerRef.current = null;
        if (
          mountedRef.current &&
          statusRef.current?.mode === 'play' &&
          preferencesRef.current.screensaverEnabled &&
          (typeof document === 'undefined' || !document.hidden)
        ) {
          screensaverEngagedAtRef.current = Date.now();
          setScreensaverActive(true);
        }
      }, timeoutMs);
    };

    const onUserActivity = () => {
      const now = Date.now();
      if (now - lastActivityMarkRef.current < ACTIVITY_THROTTLE_MS) return;
      lastActivityMarkRef.current = now;
      armTimer();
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

    return () => {
      clearTimer();
      for (const evt of events) {
        window.removeEventListener(evt, onUserActivity);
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
    clearPollTimers();
    clearReconnectTimer();
    isDemoModeRef.current = true;
    activePlayerIdRef.current = DEMO_INITIAL_PLAYER_ID;
    setActivePlayerId(DEMO_INITIAL_PLAYER_ID);
    setIsDemoMode(true);
    pushLog('info', 'SIM', 'Switched to MU-TH-UR Offline Simulation Mode', { toast: true });
  }, [clearPollTimers, clearReconnectTimer, pushLog]);

  const disableDemoMode = useCallback(() => {
    clearPollTimers();
    clearReconnectTimer();
    isDemoModeRef.current = false;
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
      await fetchServerAndPlayers();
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
          await fetchServerAndPlayers();
        }
        const activeId = activePlayerIdRef.current;
        if (!targetPlayerId || (activeId && targetPlayerId.toLowerCase() === activeId.toLowerCase())) {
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
        await api.playbackControl(target, action);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Command "${action}" failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const seek = useCallback(
    async (seconds: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        if (!playerId || playerId.toLowerCase() === activePlayerIdRef.current?.toLowerCase()) {
          seekClockRef.current = recordPendingSeek(seekClockRef.current, seconds, Date.now());
          setElapsedTime(sampleSeekClock(seekClockRef.current, Date.now()));
        }
        await api.seek(target, seconds);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Seek failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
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
        await api.setVolume(target, clamped);
      } catch (err) {
        pushLog('error', 'MIXER', `Volume update failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, resolveTargetPlayerId],
  );

  const adjustVolume = useCallback(
    async (delta: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.adjustVolume(target, delta);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'MIXER', `Volume step failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const setMute = useCallback(
    async (muted: boolean | 'toggle', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.setMute(target, muted);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'MIXER', `Mute toggle failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const setPower = useCallback(
    async (power: boolean, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.setPower(target, power);
        await refreshAfterMutation(target, true);
      } catch (err) {
        pushLog('error', 'POWER', `Power command failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const setShuffle = useCallback(
    async (mode: ShuffleMode, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.setShuffle(target, mode);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Shuffle update failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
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
        await api.setRepeat(target, mode);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'TRANSPORT', `Repeat update failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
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
        await api.setSleepTimer(target, seconds);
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
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const renamePlayer = useCallback(
    async (playerId: string, name: string) => {
      try {
        await api.renamePlayer(playerId, name);
        pushLog('success', 'DECK', `Renamed unit to ${name.trim()}`, { toast: true });
        await refreshAfterMutation(playerId, true);
      } catch (err) {
        pushLog('error', 'DECK', `Rename failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation],
  );

  const getPlayerAudioPrefs = useCallback(
    async (playerId?: string) => {
      const target = resolveTargetPlayerId(playerId);
      return api.getPlayerAudioPrefs(target);
    },
    [api, resolveTargetPlayerId],
  );

  const setPlayerAudioPrefs = useCallback(
    async (patch: Partial<PlayerAudioPrefs>, playerId?: string) => {
      const target = resolveTargetPlayerId(playerId);
      const updated = await api.setPlayerAudioPrefs(target, patch);
      pushLog('success', 'AUDIO', 'Player audio preferences updated', { toast: true });
      return updated;
    },
    [api, pushLog, resolveTargetPlayerId],
  );

  // --------------------------------------------------------------------------
  // Multi-Room Sync Actions & Room Presets
  // --------------------------------------------------------------------------

  const executeSyncPlan = useCallback(
    async (plan: SyncOperationPlan, label: string) => {
      for (const roomId of plan.toUnsync) {
        await api.unsyncPlayer(roomId);
      }
      for (const op of plan.toSync) {
        await api.syncPlayers(op.leaderPlayerId, op.joiningPlayerId);
      }
      pushLog('success', 'SYNC', label, { toast: true });
      await fetchServerAndPlayers();
      await fetchActiveStatus();
    },
    [api, fetchActiveStatus, fetchServerAndPlayers, pushLog],
  );

  const syncRoomToLeader = useCallback(
    async (leaderId: string, joiningId: string) => {
      try {
        await api.syncPlayers(leaderId, joiningId);
        pushLog('success', 'SYNC', 'Room linked to group leader', { toast: true });
        await fetchServerAndPlayers();
        await fetchActiveStatus();
      } catch (err) {
        pushLog('error', 'SYNC', `Sync failed: ${formatError(err)}`);
      }
    },
    [api, fetchActiveStatus, fetchServerAndPlayers, pushLog],
  );

  const unsyncRoom = useCallback(
    async (playerId: string) => {
      try {
        await api.unsyncPlayer(playerId);
        pushLog('info', 'SYNC', 'Room detached from sync group', { toast: true });
        await fetchServerAndPlayers();
        await fetchActiveStatus();
      } catch (err) {
        pushLog('error', 'SYNC', `Unsync failed: ${formatError(err)}`);
      }
    },
    [api, fetchActiveStatus, fetchServerAndPlayers, pushLog],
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
        await executeSyncPlan(plan, 'Group leader reassigned');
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
      await executeSyncPlan(plan, 'All sync groups dissolved');
    } catch (err) {
      pushLog('error', 'SYNC', `Ungroup all failed: ${formatError(err)}`);
    }
  }, [executeSyncPlan, pushLog]);

  const setGroupMasterVolume = useCallback(
    async (baseVolumes: Record<string, number>, targetMasterVolume: number) => {
      try {
        const nextMap = computeProportionalGroupVolumes(baseVolumes, targetMasterVolume);
        const entries = Object.entries(nextMap);
        if (entries.length === 0) return;

        setPlayers((prev) =>
          prev.map((p) => {
            const nextVol = nextMap[p.id];
            if (nextVol === undefined) return p;
            return { ...p, volume: nextVol, muted: nextVol > 0 ? false : p.muted };
          }),
        );

        await Promise.all(entries.map(([id, vol]) => api.setVolume(id, vol)));
      } catch (err) {
        pushLog('error', 'MIXER', `Group master volume failed: ${formatError(err)}`);
      }
    },
    [api, pushLog],
  );

  const setGroupMute = useCallback(
    async (memberIds: string[], muted: boolean) => {
      try {
        await Promise.all(memberIds.map((id) => api.setMute(id, muted)));
        await refreshAfterMutation(undefined, true);
      } catch (err) {
        pushLog('error', 'MIXER', `Group mute failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation],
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
          const onlineIds = new Set(
            playersRef.current.filter((p) => p.connected).map((p) => p.id),
          );
          await Promise.all(
            Object.entries(preset.memberVolumes)
              .filter(([id]) => onlineIds.has(id))
              .map(([id, vol]) => api.setVolume(id, vol)),
          );
        }
        selectPlayer(plan.effectiveLeaderId);
      } catch (err) {
        pushLog('error', 'PRESET', `Apply preset failed: ${formatError(err)}`);
      }
    },
    [api, executeSyncPlan, pushLog, selectPlayer],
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
        await api.jumpToQueueIndex(target, index);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Jump to track #${index + 1} failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const moveQueueItem = useCallback(
    async (fromIndex: number, toIndex: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.moveQueueItem(target, fromIndex, toIndex);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Move queue item failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const removeQueueIndex = useCallback(
    async (index: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.removeQueueIndex(target, index);
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Remove queue item failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const clearQueue = useCallback(
    async (playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.clearQueue(target);
        pushLog('info', 'QUEUE', 'Playback queue cleared', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'QUEUE', `Clear queue failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const saveQueueAsPlaylist = useCallback(
    async (name: string, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.saveQueueAsPlaylist(target, name);
        pushLog('success', 'QUEUE', `Saved queue as playlist "${name.trim()}"`, {
          toast: true,
        });
      } catch (err) {
        pushLog('error', 'QUEUE', `Save playlist failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, resolveTargetPlayerId],
  );

  const loadQueueSlice = useCallback(
    async (start: number, limit = 100, playerId?: string) => {
      const target = resolveTargetPlayerId(playerId);
      return api.getQueueSlice(target, start, limit);
    },
    [api, resolveTargetPlayerId],
  );

  // --------------------------------------------------------------------------
  // Vault / Library & XMLBrowser Actions
  // --------------------------------------------------------------------------

  const getAlbums = useCallback(
    (options?: AlbumQueryOptions) => api.getAlbums(options),
    [api],
  );
  const getAlbumTracks = useCallback((albumId: string) => api.getAlbumTracks(albumId), [api]);
  const getArtists = useCallback(
    (start?: number, limit?: number, search?: string) => api.getArtists(start, limit, search),
    [api],
  );
  const getGenres = useCallback(
    (start?: number, limit?: number) => api.getGenres(start, limit),
    [api],
  );
  const getPlaylists = useCallback(
    (start?: number, limit?: number) => api.getPlaylists(start, limit),
    [api],
  );
  const getPlaylistTracks = useCallback(
    (playlistId: string) => api.getPlaylistTracks(playlistId),
    [api],
  );
  const getFavorites = useCallback((itemId?: string) => api.getFavorites(itemId), [api]);
  const getMusicFolder = useCallback((folderId?: string) => api.getMusicFolder(folderId), [api]);
  const searchLibrary = useCallback(
    (term: string, limit?: number) => api.search(term, limit),
    [api],
  );

  const queueAlbum = useCallback(
    async (albumId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.queueAlbum(target, albumId, cmd);
        pushLog(
          'success',
          'VAULT',
          cmd === 'load' ? 'Album loaded to deck' : cmd === 'insert' ? 'Album queued next' : 'Album appended to queue',
          { toast: true },
        );
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Album command failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const playAlbumFromTrack = useCallback(
    async (albumId: string, trackIndex: number, playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.playAlbumFromTrack(target, albumId, trackIndex);
        pushLog('success', 'VAULT', `Loaded album starting at track #${trackIndex + 1}`, {
          toast: true,
        });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Album track playback failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const queueArtist = useCallback(
    async (artistId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.queueArtist(target, artistId, cmd);
        pushLog('success', 'VAULT', 'Artist tracks queued', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Artist command failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const queueGenre = useCallback(
    async (genreId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.queueGenre(target, genreId, cmd);
        pushLog('success', 'VAULT', 'Genre tracks queued', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Genre command failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const queueTrack = useCallback(
    async (trackId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.queueTrack(target, trackId, cmd);
        pushLog(
          'success',
          'VAULT',
          cmd === 'load' ? 'Track loaded' : cmd === 'insert' ? 'Track queued next' : 'Track added to queue',
          { toast: true },
        );
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Track command failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const queuePlaylist = useCallback(
    async (playlistId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.queuePlaylist(target, playlistId, cmd);
        pushLog('success', 'VAULT', 'Playlist dispatched to player', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Playlist command failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const playFavorite = useCallback(
    async (favoriteId: string, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.playFavorite(target, favoriteId, cmd);
        pushLog('success', 'VAULT', 'Favorite dispatched to player', { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Favorite command failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const playFolderItem = useCallback(
    async (item: MusicFolderItem, cmd: QueueCommand = 'load', playerId?: string) => {
      try {
        const target = resolveTargetPlayerId(playerId);
        await api.playFolderItem(target, item, cmd);
        pushLog('success', 'VAULT', `Loaded "${item.name}"`, { toast: true });
        await refreshAfterMutation(target);
      } catch (err) {
        pushLog('error', 'VAULT', `Folder playback failed: ${formatError(err)}`);
      }
    },
    [api, pushLog, refreshAfterMutation, resolveTargetPlayerId],
  );

  const getAppsAndRadios = useCallback(
    (playerId?: string) => api.getAppsAndRadios(playerId ?? activePlayerIdRef.current ?? ''),
    [api],
  );

  const browseXmlBrowser = useCallback(
    (cmd: string, options?: XmlBrowserBrowseOptions) =>
      api.browseXmlBrowser(cmd, {
        ...options,
        playerId: options?.playerId ?? activePlayerIdRef.current ?? '',
      }),
    [api],
  );

  const executeXmlBrowserAction = useCallback(
    async (
      item: XmlBrowserItem,
      action: XmlBrowserActionKind,
      searchTerm?: string,
      playerId?: string,
    ): Promise<XmlBrowserPage | void> => {
      try {
        const target = playerId ?? activePlayerIdRef.current ?? '';
        const maybePage = await api.executeXmlBrowserAction(target, item, action, searchTerm);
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
    [api, pushLog, refreshAfterMutation],
  );

  // --------------------------------------------------------------------------
  // Utilities: Rescan & Live CLI Console
  // --------------------------------------------------------------------------

  const triggerRescan = useCallback(
    async (mode: 'rescan' | 'wipecache' = 'rescan') => {
      try {
        await api.triggerRescan(mode);
        pushLog(
          'warn',
          'SCANNER',
          mode === 'wipecache'
            ? 'Full wipe & library rebuild initiated'
            : 'Incremental library rescan initiated',
          { toast: true },
        );
        setTimeout(() => {
          void fetchServerAndPlayers().catch(() => {});
        }, 400);
      } catch (err) {
        pushLog('error', 'SCANNER', `Rescan failed: ${formatError(err)}`);
      }
    },
    [api, fetchServerAndPlayers, pushLog],
  );

  const abortRescan = useCallback(async () => {
    try {
      await api.abortRescan();
      pushLog('info', 'SCANNER', 'Library rescan aborted', { toast: true });
      await fetchServerAndPlayers();
    } catch (err) {
      pushLog('error', 'SCANNER', `Abort scan failed: ${formatError(err)}`);
    }
  }, [api, fetchServerAndPlayers, pushLog]);

  const executeCli = useCallback(
    async (rawInput: string): Promise<CliHistoryEntry> => {
      const startedAt = Date.now();
      const id = `cli-${startedAt}-${Math.random().toString(36).slice(2, 6)}`;
      try {
        const res = await api.executeRawCli(rawInput, {
          activePlayerId: activePlayerIdRef.current,
          knownPlayerIds: playersRef.current.map((p) => p.id),
        });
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
        // Refresh state after CLI execution in case the user mutated playback/sync/mixer
        void refreshAfterMutation(res.playerId || undefined, res.command[0] === 'sync');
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
    [api, refreshAfterMutation],
  );

  const clearCliHistory = useCallback(() => {
    setCliHistory([]);
  }, []);

  // --------------------------------------------------------------------------
  // Context Value Memo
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
      elapsedTime,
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
      getMusicFolder,
      searchLibrary,
      queueAlbum,
      playAlbumFromTrack,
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
      executeCli,
      clearCliHistory,

      preferences,
      updatePreferences,
      screensaverActive,
      engageScreensaver,
      dismissScreensaver,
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
      elapsedTime,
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
      getMusicFolder,
      searchLibrary,
      queueAlbum,
      playAlbumFromTrack,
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
      executeCli,
      clearCliHistory,
      preferences,
      updatePreferences,
      screensaverActive,
      engageScreensaver,
      dismissScreensaver,
      toasts,
      statusLogs,
      pushLog,
      dismissToast,
      clearStatusLogs,
      api,
    ],
  );

  return <LmsContext.Provider value={value}>{children}</LmsContext.Provider>;
};

export function useLms(): LmsContextValue {
  const ctx = useContext(LmsContext);
  if (!ctx) {
    throw new Error('useLms() must be used inside <LmsProvider>');
  }
  return ctx;
}
