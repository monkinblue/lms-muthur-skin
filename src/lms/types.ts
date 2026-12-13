// ============================================================================
// MU-TH-UR 6000 // Lyrion Music Server (LMS) Core Domain Types
// Pure TypeScript — Zero Electron / Node runtime dependencies in src/lms
// ============================================================================

export type PlaybackMode = 'play' | 'pause' | 'stop';
export type PlaybackAction = 'play' | 'pause' | 'toggle' | 'stop' | 'next' | 'prev';
export type QueueCommand = 'load' | 'add' | 'insert';
export type ShuffleMode = 0 | 1 | 2; // 0=off, 1=songs, 2=albums
export type RepeatMode = 0 | 1 | 2; // 0=off, 1=song, 2=playlist
export type AlbumSortOption = 'album' | 'artflow' | 'new' | 'yearalbum' | 'random';

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error'
  | 'auth_error'
  | 'demo';

export type PhosphorProfile = 'green' | 'amber' | 'white';

export type XmlBrowserActionKind = 'go' | 'play' | 'add' | 'insert';

export interface AudioTelemetry {
  codec: string;
  rawType?: string;
  bitrateKbps?: number;
  bitrateLabel: string;
  sampleRateHz?: number;
  sampleRateLabel: string;
  bitDepth?: number;
  bitDepthLabel: string;
  isLossless: boolean;
  isHiRes: boolean;
  isLiveStream: boolean;
  summary: string;
}

export interface Player {
  id: string; // MAC address / LMS playerid
  name: string;
  model: string;
  modelName: string;
  ip: string;
  connected: boolean;
  power: boolean;
  isPlaying: boolean;
  mode: PlaybackMode;
  volume: number; // 0..100
  muted: boolean;
  syncMaster: string | null;
  syncSlaves: string[];
  canPowerOff: boolean;
  displayType?: string;
  firmware?: string;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  albumId?: string;
  artistId?: string;
  genre?: string;
  year?: number;
  trackNumber?: number;
  discNumber?: number;
  duration: number; // seconds (0 for live streams)
  coverId?: string;
  artworkUrl?: string; // relative LMS path (/music/..., /imageproxy/...) or external http(s)://
  bitrate?: string;
  sampleRate?: number;
  sampleSize?: number;
  type?: string; // raw LMS codec type e.g. flc, mp3, aac, alc, ogg, ops
  url?: string;
  playlistIndex?: number;
  remote?: boolean;
  remoteTitle?: string;
  telemetry: AudioTelemetry;
}

export interface PlaybackStatus {
  playerId: string;
  playerName: string;
  power: boolean;
  mode: PlaybackMode;
  time: number; // elapsed seconds at snapshot
  duration: number; // track duration seconds (0 for live streams)
  volume: number; // 0..100
  muted: boolean;
  shuffle: ShuffleMode;
  repeat: RepeatMode;
  playlistTracks: number;
  playlistCurIndex: number;
  queueWindowStart: number;
  currentTrack: Track | null;
  queue: Track[];
  syncedWith: string[];
  syncMaster: string | null;
  syncSlaves: string[];
  rate: number;
  isRemote: boolean;
  currentTitle?: string;
  sleepRemainingSec: number;
  updatedAt: number; // epoch ms when snapshot was captured
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  year?: number;
  artworkTrackId?: string;
  artworkUrl?: string;
  trackCount?: number;
  compilation?: boolean;
}

export interface Artist {
  id: string;
  name: string;
  albumCount?: number;
}

export interface Genre {
  id: string;
  name: string;
  albumCount?: number;
}

export interface Playlist {
  id: string;
  name: string;
  url?: string;
  trackCount?: number;
}

export interface Favorite {
  id: string;
  name: string;
  type: string;
  image?: string;
  hasItems: boolean;
  isAudio: boolean;
  url?: string;
}

export interface MusicFolderItem {
  id: string;
  name: string;
  type: 'folder' | 'track' | 'playlist' | 'unknown';
  url?: string;
}

export interface XmlBrowserActionSpec {
  cmd: string[];
  params?: Record<string, string | number>;
  itemsParams?: string;
  player?: number;
  nextWindow?: string;
}

export interface XmlBrowserActions {
  go?: XmlBrowserActionSpec;
  play?: XmlBrowserActionSpec;
  add?: XmlBrowserActionSpec;
  insert?: XmlBrowserActionSpec;
  more?: XmlBrowserActionSpec;
}

export interface XmlBrowserItem {
  id: string;
  name: string;
  subtitle?: string;
  cmd: string; // plugin command prefix e.g. 'pandora', 'pyrrha', 'local', 'radiotime'
  kind: 'radio' | 'app' | 'item';
  type?: string; // audio, playlist, link, search, opml, text, xmlbrowser, etc.
  style?: string; // e.g. 'itemplay', 'itemNoAction'
  goAction?: string; // e.g. 'play'
  icon?: string;
  hasItems: boolean;
  isAudio: boolean;
  isSearch: boolean;
  inputPrompt?: string;
  url?: string;
  params?: Record<string, string | number>;
  commonParams?: Record<string, string | number>;
  namedParamSets?: Record<string, Record<string, string | number>>;
  actions?: XmlBrowserActions;
  baseActions?: XmlBrowserActions;
  nextWindow?: string;
  isContextMenu?: boolean;
}

export interface XmlBrowserPage {
  cmd: string;
  title: string;
  itemId?: string;
  searchTerm?: string;
  items: XmlBrowserItem[];
  total: number;
  offset: number;
  baseActions?: XmlBrowserActions;
  actionSpec?: XmlBrowserActionSpec;
  itemParams?: Record<string, string | number>;
  commonParams?: Record<string, string | number>;
}

export interface SearchResults {
  albums: Album[];
  artists: Artist[];
  tracks: Track[];
  playlists: Playlist[];
}

export interface AlbumQueryOptions {
  start?: number;
  limit?: number;
  sort?: AlbumSortOption;
  search?: string;
  artistId?: string;
  genreId?: string;
  year?: string;
}

export interface PagedResult<T> {
  items: T[];
  total: number;
}

export interface SyncGroup {
  id: string;
  leader: Player;
  members: Player[];
  isGroup: boolean;
  averageVolume: number;
  allMuted: boolean;
  isPlaying: boolean;
  anyPowerOn: boolean;
}

export interface SyncOperationPlan {
  effectiveLeaderId: string | null;
  toUnsync: string[];
  toSync: Array<{ leaderPlayerId: string; joiningPlayerId: string }>;
  missingIds: string[];
}

export interface RoomPreset {
  id: string;
  name: string;
  leaderId: string;
  memberIds: string[]; // Includes leaderId
  memberVolumes?: Record<string, number>;
  createdAt: number;
}

export interface LibraryStats {
  totalTracks: number;
  totalAlbums: number;
  totalArtists: number;
  totalGenres: number;
  totalDuration: number;
  scanning: boolean;
  scanProgress?: string;
}

export interface RescanStep {
  name: string;
  progress: number; // 0..100
  done?: number;
  total?: number;
}

export interface RescanProgress {
  rescanning: boolean;
  totalTime?: string;
  activeStep?: string;
  percent?: number;
  steps: RescanStep[];
  raw?: Record<string, unknown>;
}

export interface ServerStatus {
  serverName: string;
  serverVersion: string;
  serverUuid: string;
  ip?: string;
  httpPort?: number;
  libraryStats: LibraryStats;
  players: Player[];
  rescanProgress?: RescanProgress;
  updatedAt: number;
}

export interface PlayerAudioPrefs {
  transitionType: 0 | 1 | 2 | 3 | 4;
  transitionDuration: number;
  replayGainMode: 0 | 1 | 2 | 3;
  syncVolume: boolean;
  digitalVolumeControl: boolean;
}

export interface CliHistoryEntry {
  id: string;
  timestamp: number;
  rawInput: string;
  playerId: string;
  command: (string | number)[];
  ok: boolean;
  result?: unknown;
  error?: string;
  durationMs: number;
}

export interface MuthurPreferences {
  crtEffects: boolean;
  bezelFrame: boolean;
  phosphorArt: boolean;
  phosphorProfile: PhosphorProfile;
  terminalFoley: boolean;
  bootSequence: boolean;
  screensaverEnabled: boolean;
  screensaverTimeoutSec: number;
  roomPresets: RoomPreset[];
  lastPlayerId: string | null;
}

export type StatusLogLevel = 'info' | 'success' | 'warn' | 'error';

export interface StatusLogEntry {
  id: string;
  timestamp: number;
  level: StatusLogLevel;
  source: string;
  message: string;
}
