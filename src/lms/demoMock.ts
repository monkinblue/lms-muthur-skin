import {
  parseCliCommand,
  type LmsRpcCommand,
  type ParseCliOptions,
  type RawCliExecutionResult,
  type RawRecord,
} from './jsonRpc';
import type { LmsApi, XmlBrowserBrowseOptions } from './lmsApi';
import { buildAudioTelemetry } from './seekInterpolation';
import type {
  Album,
  AlbumQueryOptions,
  Artist,
  Favorite,
  Genre,
  MusicFolderItem,
  PagedResult,
  PlaybackAction,
  PlaybackStatus,
  Player,
  PlayerAudioPrefs,
  Playlist,
  QueueCommand,
  RepeatMode,
  RescanProgress,
  SearchResults,
  ServerStatus,
  ShuffleMode,
  Track,
  XmlBrowserActionKind,
  XmlBrowserItem,
  XmlBrowserPage,
} from './types';

import { DEMO_INITIAL_PLAYER_ID, isDemoQueryParamEnabled } from './queryParams';

export { DEMO_INITIAL_PLAYER_ID, isDemoQueryParamEnabled };

function makeCoverSvg(code: string, subtitle: string, accent: string, pattern: 'grid' | 'radar' | 'wave' | 'rings'): string {
  let art = '';
  if (pattern === 'radar') {
    art =
      `<circle cx="150" cy="135" r="78" fill="none" stroke="${accent}" stroke-width="2" opacity="0.55"/>` +
      `<circle cx="150" cy="135" r="50" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.45"/>` +
      `<circle cx="150" cy="135" r="22" fill="none" stroke="${accent}" stroke-width="1.5" opacity="0.7"/>` +
      `<line x1="150" y1="50" x2="150" y2="220" stroke="${accent}" stroke-width="1" opacity="0.4"/>` +
      `<line x1="65" y1="135" x2="235" y2="135" stroke="${accent}" stroke-width="1" opacity="0.4"/>` +
      `<line x1="150" y1="135" x2="205" y2="85" stroke="${accent}" stroke-width="2.5"/>`;
  } else if (pattern === 'wave') {
    art =
      `<path d="M32 135 Q68 68 104 135 T176 135 T248 135 T268 135" fill="none" stroke="${accent}" stroke-width="3"/>` +
      `<path d="M32 152 Q76 100 120 152 T208 152 T268 152" fill="none" stroke="${accent}" stroke-width="1.6" opacity="0.6"/>` +
      `<rect x="32" y="72" width="236" height="126" fill="none" stroke="${accent}" stroke-width="1.2" opacity="0.35"/>`;
  } else if (pattern === 'rings') {
    art =
      `<polygon points="150,55 225,188 75,188" fill="none" stroke="${accent}" stroke-width="2.5"/>` +
      `<line x1="40" y1="145" x2="112" y2="122" stroke="${accent}" stroke-width="2" opacity="0.75"/>` +
      `<line x1="188" y1="122" x2="262" y2="108" stroke="${accent}" stroke-width="2"/>` +
      `<line x1="188" y1="130" x2="262" y2="132" stroke="#ffb000" stroke-width="2"/>`;
  } else {
    art =
      `<rect x="52" y="64" width="196" height="132" fill="none" stroke="${accent}" stroke-width="2"/>` +
      `<line x1="52" y1="108" x2="248" y2="108" stroke="${accent}" stroke-width="1" opacity="0.45"/>` +
      `<line x1="52" y1="152" x2="248" y2="152" stroke="${accent}" stroke-width="1" opacity="0.45"/>` +
      `<line x1="117" y1="64" x2="117" y2="196" stroke="${accent}" stroke-width="1" opacity="0.45"/>` +
      `<line x1="183" y1="64" x2="183" y2="196" stroke="${accent}" stroke-width="1" opacity="0.45"/>` +
      `<rect x="122" y="113" width="56" height="34" fill="${accent}" opacity="0.25"/>`;
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300">` +
    `<rect width="300" height="300" fill="#040d07"/>` +
    `<rect x="10" y="10" width="280" height="280" fill="#06140b" stroke="${accent}" stroke-width="2" opacity="0.8"/>` +
    art +
    `<text x="24" y="42" fill="${accent}" font-family="monospace" font-size="16" font-weight="bold">${code}</text>` +
    `<text x="24" y="256" fill="${accent}" font-family="monospace" font-size="13" opacity="0.85">${subtitle}</text>` +
    `<text x="24" y="276" fill="#52b872" font-family="monospace" font-size="11">USCSS NOSTROMO // ARCHIVE</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const COVERS = {
  alien: makeCoverSvg('WY-1979 // LV-426', 'JERRY GOLDSMITH', '#33ff66', 'radar'),
  blade: makeCoverSvg('ESPER-2019', 'VANGELIS', '#4ceeff', 'wave'),
  miles: makeCoverSvg('BLUE-1959', 'MILES DAVIS', '#ffb000', 'grid'),
  kraftwerk: makeCoverSvg('COMP-1981', 'KRAFTWERK', '#33ff66', 'grid'),
  floyd: makeCoverSvg('PRISM-1973', 'PINK FLOYD', '#33ff66', 'rings'),
  tangerine: makeCoverSvg('SEQ-1974', 'TANGERINE DREAM', '#ffb000', 'wave'),
  radio: makeCoverSvg('SUBSPACE RELAY', 'DEEP SPACE RADIO', '#4ceeff', 'radar'),
};

function makeTrack(input: {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  album: string;
  albumId: string;
  genre: string;
  year: number;
  trackNumber: number;
  duration: number;
  artworkUrl: string;
  type?: string;
  bitrate?: string;
  sampleRate?: number;
  sampleSize?: number;
  remote?: boolean;
  url?: string;
}): Track {
  const type = input.type ?? 'flc';
  const bitrate = input.bitrate ?? '2840kbps';
  const sampleRate = input.sampleRate ?? 96000;
  const sampleSize = input.sampleSize ?? 24;
  return {
    id: input.id,
    title: input.title,
    artist: input.artist,
    artistId: input.artistId,
    album: input.album,
    albumId: input.albumId,
    genre: input.genre,
    year: input.year,
    trackNumber: input.trackNumber,
    discNumber: 1,
    duration: input.duration,
    coverId: input.albumId,
    artworkUrl: input.artworkUrl,
    type,
    bitrate,
    sampleRate,
    sampleSize,
    remote: input.remote ?? false,
    url: input.url ?? `file:///nostromo/vault/${input.albumId}/${input.id}.${type}`,
    telemetry: buildAudioTelemetry({
      type,
      bitrate,
      sampleRate,
      sampleSize,
      duration: input.duration,
      remote: input.remote,
    }),
  };
}

const DEMO_ALBUMS: Album[] = [
  {
    id: 'alb-1',
    title: 'Alien (Original Motion Picture Soundtrack)',
    artist: 'Jerry Goldsmith',
    artistId: 'art-1',
    year: 1979,
    artworkTrackId: 'alb-1',
    artworkUrl: COVERS.alien,
    trackCount: 4,
  },
  {
    id: 'alb-2',
    title: 'Blade Runner (Esper Edition)',
    artist: 'Vangelis',
    artistId: 'art-2',
    year: 1982,
    artworkTrackId: 'alb-2',
    artworkUrl: COVERS.blade,
    trackCount: 3,
  },
  {
    id: 'alb-3',
    title: 'Kind of Blue',
    artist: 'Miles Davis',
    artistId: 'art-3',
    year: 1959,
    artworkTrackId: 'alb-3',
    artworkUrl: COVERS.miles,
    trackCount: 3,
  },
  {
    id: 'alb-4',
    title: 'Computer World',
    artist: 'Kraftwerk',
    artistId: 'art-4',
    year: 1981,
    artworkTrackId: 'alb-4',
    artworkUrl: COVERS.kraftwerk,
    trackCount: 3,
  },
  {
    id: 'alb-5',
    title: 'The Dark Side of the Moon',
    artist: 'Pink Floyd',
    artistId: 'art-5',
    year: 1973,
    artworkTrackId: 'alb-5',
    artworkUrl: COVERS.floyd,
    trackCount: 3,
  },
  {
    id: 'alb-6',
    title: 'Phaedra',
    artist: 'Tangerine Dream',
    artistId: 'art-6',
    year: 1974,
    artworkTrackId: 'alb-6',
    artworkUrl: COVERS.tangerine,
    trackCount: 2,
  },
];

const DEMO_ARTISTS: Artist[] = [
  { id: 'art-1', name: 'Jerry Goldsmith', albumCount: 1 },
  { id: 'art-2', name: 'Vangelis', albumCount: 1 },
  { id: 'art-3', name: 'Miles Davis', albumCount: 1 },
  { id: 'art-4', name: 'Kraftwerk', albumCount: 1 },
  { id: 'art-5', name: 'Pink Floyd', albumCount: 1 },
  { id: 'art-6', name: 'Tangerine Dream', albumCount: 1 },
];

const DEMO_GENRES: Genre[] = [
  { id: 'gen-1', name: 'Soundtrack', albumCount: 2 },
  { id: 'gen-2', name: 'Electronic', albumCount: 2 },
  { id: 'gen-3', name: 'Jazz', albumCount: 1 },
  { id: 'gen-4', name: 'Progressive Rock', albumCount: 1 },
];

const DEMO_TRACKS: Track[] = [
  makeTrack({
    id: 'trk-101',
    title: 'Main Title (USCSS Nostromo)',
    artist: 'Jerry Goldsmith',
    artistId: 'art-1',
    album: 'Alien (Original Motion Picture Soundtrack)',
    albumId: 'alb-1',
    genre: 'Soundtrack',
    year: 1979,
    trackNumber: 1,
    duration: 214,
    artworkUrl: COVERS.alien,
    bitrate: '2912kbps',
    sampleRate: 96000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-102',
    title: 'Hyper Sleep',
    artist: 'Jerry Goldsmith',
    artistId: 'art-1',
    album: 'Alien (Original Motion Picture Soundtrack)',
    albumId: 'alb-1',
    genre: 'Soundtrack',
    year: 1979,
    trackNumber: 2,
    duration: 168,
    artworkUrl: COVERS.alien,
    bitrate: '2740kbps',
    sampleRate: 96000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-103',
    title: 'The Landing (LV-426)',
    artist: 'Jerry Goldsmith',
    artistId: 'art-1',
    album: 'Alien (Original Motion Picture Soundtrack)',
    albumId: 'alb-1',
    genre: 'Soundtrack',
    year: 1979,
    trackNumber: 3,
    duration: 274,
    artworkUrl: COVERS.alien,
    bitrate: '2865kbps',
    sampleRate: 96000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-104',
    title: 'The Skeleton (Derelict Signal)',
    artist: 'Jerry Goldsmith',
    artistId: 'art-1',
    album: 'Alien (Original Motion Picture Soundtrack)',
    albumId: 'alb-1',
    genre: 'Soundtrack',
    year: 1979,
    trackNumber: 4,
    duration: 171,
    artworkUrl: COVERS.alien,
    bitrate: '2790kbps',
    sampleRate: 96000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-201',
    title: 'Main Titles (Hades Landscape)',
    artist: 'Vangelis',
    artistId: 'art-2',
    album: 'Blade Runner (Esper Edition)',
    albumId: 'alb-2',
    genre: 'Soundtrack',
    year: 1982,
    trackNumber: 1,
    duration: 222,
    artworkUrl: COVERS.blade,
    bitrate: '1640kbps',
    sampleRate: 48000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-202',
    title: 'Blade Runner Blues',
    artist: 'Vangelis',
    artistId: 'art-2',
    album: 'Blade Runner (Esper Edition)',
    albumId: 'alb-2',
    genre: 'Soundtrack',
    year: 1982,
    trackNumber: 2,
    duration: 534,
    artworkUrl: COVERS.blade,
    bitrate: '1588kbps',
    sampleRate: 48000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-203',
    title: 'Tears in Rain',
    artist: 'Vangelis',
    artistId: 'art-2',
    album: 'Blade Runner (Esper Edition)',
    albumId: 'alb-2',
    genre: 'Soundtrack',
    year: 1982,
    trackNumber: 3,
    duration: 180,
    artworkUrl: COVERS.blade,
    bitrate: '1512kbps',
    sampleRate: 48000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-301',
    title: 'So What',
    artist: 'Miles Davis',
    artistId: 'art-3',
    album: 'Kind of Blue',
    albumId: 'alb-3',
    genre: 'Jazz',
    year: 1959,
    trackNumber: 1,
    duration: 562,
    artworkUrl: COVERS.miles,
    bitrate: '5120kbps',
    sampleRate: 192000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-302',
    title: 'Freddie Freeloader',
    artist: 'Miles Davis',
    artistId: 'art-3',
    album: 'Kind of Blue',
    albumId: 'alb-3',
    genre: 'Jazz',
    year: 1959,
    trackNumber: 2,
    duration: 586,
    artworkUrl: COVERS.miles,
    bitrate: '4980kbps',
    sampleRate: 192000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-303',
    title: 'Blue in Green',
    artist: 'Miles Davis',
    artistId: 'art-3',
    album: 'Kind of Blue',
    albumId: 'alb-3',
    genre: 'Jazz',
    year: 1959,
    trackNumber: 3,
    duration: 337,
    artworkUrl: COVERS.miles,
    bitrate: '4720kbps',
    sampleRate: 192000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-401',
    title: 'Computer World',
    artist: 'Kraftwerk',
    artistId: 'art-4',
    album: 'Computer World',
    albumId: 'alb-4',
    genre: 'Electronic',
    year: 1981,
    trackNumber: 1,
    duration: 305,
    artworkUrl: COVERS.kraftwerk,
    bitrate: '912kbps',
    sampleRate: 44100,
    sampleSize: 16,
  }),
  makeTrack({
    id: 'trk-402',
    title: 'Numbers',
    artist: 'Kraftwerk',
    artistId: 'art-4',
    album: 'Computer World',
    albumId: 'alb-4',
    genre: 'Electronic',
    year: 1981,
    trackNumber: 2,
    duration: 199,
    artworkUrl: COVERS.kraftwerk,
    bitrate: '864kbps',
    sampleRate: 44100,
    sampleSize: 16,
  }),
  makeTrack({
    id: 'trk-403',
    title: 'Computer Love',
    artist: 'Kraftwerk',
    artistId: 'art-4',
    album: 'Computer World',
    albumId: 'alb-4',
    genre: 'Electronic',
    year: 1981,
    trackNumber: 3,
    duration: 435,
    artworkUrl: COVERS.kraftwerk,
    bitrate: '896kbps',
    sampleRate: 44100,
    sampleSize: 16,
  }),
  makeTrack({
    id: 'trk-501',
    title: 'Breathe (In the Air)',
    artist: 'Pink Floyd',
    artistId: 'art-5',
    album: 'The Dark Side of the Moon',
    albumId: 'alb-5',
    genre: 'Progressive Rock',
    year: 1973,
    trackNumber: 1,
    duration: 169,
    artworkUrl: COVERS.floyd,
    bitrate: '2950kbps',
    sampleRate: 96000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-502',
    title: 'Time',
    artist: 'Pink Floyd',
    artistId: 'art-5',
    album: 'The Dark Side of the Moon',
    albumId: 'alb-5',
    genre: 'Progressive Rock',
    year: 1973,
    trackNumber: 2,
    duration: 421,
    artworkUrl: COVERS.floyd,
    bitrate: '3120kbps',
    sampleRate: 96000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-503',
    title: 'Us and Them',
    artist: 'Pink Floyd',
    artistId: 'art-5',
    album: 'The Dark Side of the Moon',
    albumId: 'alb-5',
    genre: 'Progressive Rock',
    year: 1973,
    trackNumber: 3,
    duration: 469,
    artworkUrl: COVERS.floyd,
    bitrate: '2880kbps',
    sampleRate: 96000,
    sampleSize: 24,
  }),
  makeTrack({
    id: 'trk-601',
    title: 'Phaedra',
    artist: 'Tangerine Dream',
    artistId: 'art-6',
    album: 'Phaedra',
    albumId: 'alb-6',
    genre: 'Electronic',
    year: 1974,
    trackNumber: 1,
    duration: 1054,
    artworkUrl: COVERS.tangerine,
    bitrate: '842kbps',
    sampleRate: 44100,
    sampleSize: 16,
  }),
  makeTrack({
    id: 'trk-602',
    title: 'Mysterious Semblance at the Strand of Nightmares',
    artist: 'Tangerine Dream',
    artistId: 'art-6',
    album: 'Phaedra',
    albumId: 'alb-6',
    genre: 'Electronic',
    year: 1974,
    trackNumber: 2,
    duration: 595,
    artworkUrl: COVERS.tangerine,
    bitrate: '818kbps',
    sampleRate: 44100,
    sampleSize: 16,
  }),
];

interface DemoPlaylistRecord {
  id: string;
  name: string;
  trackIds: string[];
}

interface DemoPlayerState {
  player: Player;
  queue: Track[];
  curIndex: number;
  time: number;
  shuffle: ShuffleMode;
  repeat: RepeatMode;
  sleepUntilMs: number | null;
  updatedAt: number;
  audioPrefs: PlayerAudioPrefs;
}

function reindexTracks(tracks: Track[]): Track[] {
  return tracks.map((t, idx) => ({ ...t, playlistIndex: idx }));
}

function normId(id: string): string {
  return id.trim().toLowerCase();
}

/**
 * Fully interactive offline Simulation / Demo Mode implementation of `LmsApi`.
 * Mirrors Nostromo/MU-TH-UR rooms, synchronized multi-room playback, queue editing,
 * XMLBrowser (Pyrrha/Pandora & Internet Radio), rescan simulation, and CLI queries.
 */
export class DemoLmsApi implements LmsApi {
  private readonly states = new Map<string, DemoPlayerState>();
  private playlists: DemoPlaylistRecord[] = [
    {
      id: 'pl-1',
      name: 'LV-426 NIGHT WATCH',
      trackIds: ['trk-101', 'trk-102', 'trk-201', 'trk-202', 'trk-601'],
    },
    {
      id: 'pl-2',
      name: 'NOSTROMO MAINFRAME SYNTH',
      trackIds: ['trk-401', 'trk-402', 'trk-403', 'trk-203'],
    },
    {
      id: 'pl-3',
      name: 'BRIDGE HI-RES REFERENCE',
      trackIds: ['trk-301', 'trk-302', 'trk-502', 'trk-503'],
    },
  ];
  private rescanStartedAt: number | null = null;
  private rescanDurationMs = 9000;
  private rootFavorites: Favorite[] = [
    {
      id: 'fav-folder-1',
      name: 'Deep Space Radio Relays',
      type: 'link',
      image: COVERS.radio,
      hasItems: true,
      isAudio: false,
    },
    {
      id: 'fav-2',
      name: 'Alien (1979) — Jerry Goldsmith',
      type: 'playlist',
      image: COVERS.alien,
      hasItems: false,
      isAudio: true,
      url: 'file:///nostromo/vault/alb-1/trk-101.flc',
    },
    {
      id: 'fav-3',
      name: 'Blade Runner Blues — Vangelis',
      type: 'audio',
      image: COVERS.blade,
      hasItems: false,
      isAudio: true,
      url: 'file:///nostromo/vault/alb-2/trk-202.flc',
    },
  ];
  private folderFavorites: Favorite[] = [
    {
      id: 'fav-1.1',
      name: 'SomaFM: Deep Space One',
      type: 'audio',
      image: COVERS.radio,
      hasItems: false,
      isAudio: true,
      url: 'http://ice1.somafm.com/deepspaceone-128-mp3',
    },
    {
      id: 'fav-1.2',
      name: 'SomaFM: Drone Zone',
      type: 'audio',
      image: COVERS.radio,
      hasItems: false,
      isAudio: true,
      url: 'http://ice1.somafm.com/dronezone-256-mp3',
    },
  ];

  constructor() {
    const now = Date.now();
    const bridgeId = '02:19:79:00:00:01';
    const medbayId = '02:19:79:00:00:02';
    const hypersleepId = '02:19:79:00:00:03';
    const engineeringId = '02:19:79:00:00:04';

    const bridgeQueue = reindexTracks(
      ['trk-101', 'trk-102', 'trk-103', 'trk-202', 'trk-301', 'trk-401'].map(
        (id) => DEMO_TRACKS.find((t) => t.id === id)!,
      ),
    );
    const hypersleepQueue = reindexTracks(
      ['trk-601', 'trk-602', 'trk-203'].map((id) => DEMO_TRACKS.find((t) => t.id === id)!),
    );
    const engineeringQueue = reindexTracks(
      ['trk-501', 'trk-502', 'trk-503'].map((id) => DEMO_TRACKS.find((t) => t.id === id)!),
    );

    const defaultPrefs: PlayerAudioPrefs = {
      transitionType: 1,
      transitionDuration: 5,
      replayGainMode: 3,
      syncVolume: false,
      digitalVolumeControl: true,
    };

    this.states.set(bridgeId, {
      player: {
        id: bridgeId,
        name: 'BRIDGE DECK // MU-TH-UR',
        model: 'squeezelite',
        modelName: 'Squeezelite-JR',
        ip: '10.19.79.10',
        connected: true,
        power: true,
        isPlaying: true,
        mode: 'play',
        volume: 68,
        muted: false,
        syncMaster: null,
        syncSlaves: [medbayId],
        canPowerOff: true,
        firmware: '2.0.0-MU6K',
      },
      queue: bridgeQueue,
      curIndex: 0,
      time: 47,
      shuffle: 0,
      repeat: 2,
      sleepUntilMs: null,
      updatedAt: now,
      audioPrefs: { ...defaultPrefs },
    });

    this.states.set(medbayId, {
      player: {
        id: medbayId,
        name: 'MEDBAY LAB 04',
        model: 'squeezelite',
        modelName: 'piCorePlayer',
        ip: '10.19.79.14',
        connected: true,
        power: true,
        isPlaying: true,
        mode: 'play',
        volume: 52,
        muted: false,
        syncMaster: bridgeId,
        syncSlaves: [],
        canPowerOff: true,
        firmware: '8.2.0-pCP',
      },
      queue: bridgeQueue.map((t) => ({ ...t })),
      curIndex: 0,
      time: 47,
      shuffle: 0,
      repeat: 2,
      sleepUntilMs: null,
      updatedAt: now,
      audioPrefs: { ...defaultPrefs },
    });

    this.states.set(hypersleepId, {
      player: {
        id: hypersleepId,
        name: 'HYPERSLEEP BAY A',
        model: 'fab4',
        modelName: 'Squeezebox Touch',
        ip: '10.19.79.22',
        connected: true,
        power: true,
        isPlaying: false,
        mode: 'pause',
        volume: 34,
        muted: false,
        syncMaster: null,
        syncSlaves: [],
        canPowerOff: true,
        firmware: '7.8.0-r16754',
      },
      queue: hypersleepQueue,
      curIndex: 0,
      time: 124,
      shuffle: 0,
      repeat: 0,
      sleepUntilMs: null,
      updatedAt: now,
      audioPrefs: { ...defaultPrefs },
    });

    this.states.set(engineeringId, {
      player: {
        id: engineeringId,
        name: 'ENGINEERING DECK C',
        model: 'squeezelite',
        modelName: 'WiiM Pro / Squeezelite',
        ip: '10.19.79.31',
        connected: true,
        power: false,
        isPlaying: false,
        mode: 'stop',
        volume: 75,
        muted: false,
        syncMaster: null,
        syncSlaves: [],
        canPowerOff: true,
        firmware: '4.8.631',
      },
      queue: engineeringQueue,
      curIndex: 1,
      time: 0,
      shuffle: 1,
      repeat: 0,
      sleepUntilMs: null,
      updatedAt: now,
      audioPrefs: { ...defaultPrefs },
    });
  }

  private getState(playerId: string): DemoPlayerState {
    const direct = this.states.get(playerId);
    if (direct) return direct;
    const match = Array.from(this.states.values()).find(
      (s) => normId(s.player.id) === normId(playerId),
    );
    if (match) return match;
    const first = Array.from(this.states.values())[0];
    if (!first) {
      throw new Error(`Demo player not found: ${playerId}`);
    }
    return first;
  }

  private getGroupPeers(state: DemoPlayerState): DemoPlayerState[] {
    const masterId = state.player.syncMaster ?? state.player.id;
    const master = this.getState(masterId);
    const peers = [master];
    for (const slaveId of master.player.syncSlaves) {
      const slave = this.states.get(slaveId);
      if (slave && slave.player.id !== master.player.id) {
        peers.push(slave);
      }
    }
    return peers;
  }

  private advanceSimulation(now = Date.now()): void {
    for (const state of this.states.values()) {
      if (state.sleepUntilMs !== null && now >= state.sleepUntilMs) {
        state.sleepUntilMs = null;
        state.player.mode = 'stop';
        state.player.isPlaying = false;
        state.player.power = false;
        state.time = 0;
        state.updatedAt = now;
        continue;
      }

      if (state.player.mode !== 'play') {
        state.updatedAt = now;
        continue;
      }

      const elapsed = Math.max(0, (now - state.updatedAt) / 1000);
      state.updatedAt = now;
      if (elapsed <= 0) continue;

      const curTrack = state.queue[state.curIndex];
      if (!curTrack) {
        state.player.mode = 'stop';
        state.player.isPlaying = false;
        state.time = 0;
        continue;
      }

      if (curTrack.duration <= 0) {
        state.time += elapsed;
        continue;
      }

      state.time += elapsed;
      while (state.time >= curTrack.duration) {
        if (state.repeat === 1) {
          state.time -= curTrack.duration;
          break;
        }
        if (state.curIndex + 1 < state.queue.length) {
          state.time -= curTrack.duration;
          state.curIndex += 1;
          const nextTrack = state.queue[state.curIndex];
          if (!nextTrack || nextTrack.duration <= 0) break;
        } else if (state.repeat === 2 && state.queue.length > 0) {
          state.time = 0;
          state.curIndex = 0;
          break;
        } else {
          state.time = 0;
          state.player.mode = 'stop';
          state.player.isPlaying = false;
          break;
        }
      }
    }
  }

  private applyToSyncGroup(
    playerId: string,
    mutator: (member: DemoPlayerState, now: number) => void,
  ): void {
    const now = Date.now();
    this.advanceSimulation(now);
    const target = this.getState(playerId);
    const peers = this.getGroupPeers(target);
    for (const peer of peers) {
      mutator(peer, now);
      peer.updatedAt = now;
    }
  }

  private computeRescanProgress(now = Date.now()): RescanProgress {
    if (this.rescanStartedAt === null) {
      return { rescanning: false, steps: [] };
    }
    const elapsed = now - this.rescanStartedAt;
    if (elapsed >= this.rescanDurationMs) {
      this.rescanStartedAt = null;
      return { rescanning: false, totalTime: '00:00:09', steps: [] };
    }
    const pct = Math.min(99, Math.floor((elapsed / this.rescanDurationMs) * 100));
    const step1 = Math.min(100, pct * 3);
    const step2 = pct < 33 ? 0 : Math.min(100, (pct - 33) * 3);
    const step3 = pct < 66 ? 0 : Math.min(100, (pct - 66) * 3);
    const activeStep =
      step1 < 100 ? 'discovering_files' : step2 < 100 ? 'directory' : 'artwork';
    return {
      rescanning: true,
      totalTime: `00:00:${String(Math.floor(elapsed / 1000)).padStart(2, '0')}`,
      activeStep,
      percent: pct,
      steps: [
        { name: 'discovering_files', progress: step1 },
        { name: 'directory', progress: step2 },
        { name: 'artwork', progress: step3 },
      ],
    };
  }

  // --------------------------------------------------------------------------
  // Server & Players
  // --------------------------------------------------------------------------

  async getServerStatus(): Promise<ServerStatus> {
    const now = Date.now();
    this.advanceSimulation(now);
    const rescan = this.computeRescanProgress(now);
    const totalDuration = DEMO_TRACKS.reduce((sum, t) => sum + t.duration, 0);

    return {
      serverName: 'MU-TH-UR 6000 // SIMULATION CORE',
      serverVersion: '9.0.2-SIM',
      serverUuid: 'muthur-6000-nostromo-demo',
      ip: '10.19.79.1',
      httpPort: 9000,
      libraryStats: {
        totalTracks: DEMO_TRACKS.length,
        totalAlbums: DEMO_ALBUMS.length,
        totalArtists: DEMO_ARTISTS.length,
        totalGenres: DEMO_GENRES.length,
        totalDuration,
        scanning: rescan.rescanning,
        ...(rescan.rescanning && rescan.activeStep
          ? { scanProgress: `${rescan.activeStep} (${rescan.percent ?? 0}%)` }
          : {}),
      },
      players: Array.from(this.states.values()).map((s) => ({
        ...s.player,
        syncSlaves: [...s.player.syncSlaves],
      })),
      ...(rescan.rescanning ? { rescanProgress: rescan } : {}),
      updatedAt: now,
    };
  }

  async getPlayers(): Promise<Player[]> {
    const s = await this.getServerStatus();
    return s.players;
  }

  async getPlayerStatus(playerId: string, queueLimit = 100): Promise<PlaybackStatus> {
    const now = Date.now();
    this.advanceSimulation(now);
    const st = this.getState(playerId);
    const currentTrack = st.queue[st.curIndex] ?? null;
    const syncedWith = this.getGroupPeers(st)
      .map((p) => p.player.id)
      .filter((id) => id !== st.player.id);
    const sleepRemainingSec =
      st.sleepUntilMs !== null ? Math.max(0, Math.round((st.sleepUntilMs - now) / 1000)) : 0;

    return {
      playerId: st.player.id,
      playerName: st.player.name,
      power: st.player.power,
      mode: st.player.mode,
      time: st.time,
      duration: currentTrack?.duration ?? 0,
      volume: st.player.volume,
      muted: st.player.muted,
      shuffle: st.shuffle,
      repeat: st.repeat,
      playlistTracks: st.queue.length,
      playlistCurIndex: currentTrack ? st.curIndex : -1,
      queueWindowStart: 0,
      currentTrack: currentTrack ? { ...currentTrack } : null,
      queue: st.queue.slice(0, queueLimit).map((t) => ({ ...t })),
      syncedWith,
      syncMaster: st.player.syncMaster,
      syncSlaves: [...st.player.syncSlaves],
      rate: st.player.mode === 'play' ? 1 : 0,
      isRemote: Boolean(currentTrack?.remote),
      currentTitle: currentTrack?.remote ? currentTrack.title : undefined,
      sleepRemainingSec,
      updatedAt: now,
    };
  }

  async getQueueSlice(playerId: string, start: number, limit = 100): Promise<Track[]> {
    const st = this.getState(playerId);
    const safeStart = Math.max(0, Math.floor(start));
    const safeLimit = Math.max(1, Math.floor(limit));
    return st.queue.slice(safeStart, safeStart + safeLimit).map((t) => ({ ...t }));
  }

  async getRescanProgress(): Promise<RescanProgress> {
    return this.computeRescanProgress(Date.now());
  }

  async triggerRescan(_mode: 'rescan' | 'wipecache' = 'rescan'): Promise<void> {
    this.rescanStartedAt = Date.now();
  }

  async abortRescan(): Promise<void> {
    this.rescanStartedAt = null;
  }

  // --------------------------------------------------------------------------
  // Transport & Player Controls
  // --------------------------------------------------------------------------

  async playbackControl(playerId: string, action: PlaybackAction): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      if (action === 'play') {
        st.player.power = true;
        st.player.mode = st.queue.length > 0 ? 'play' : 'stop';
        st.player.isPlaying = st.player.mode === 'play';
      } else if (action === 'pause') {
        st.player.mode = 'pause';
        st.player.isPlaying = false;
      } else if (action === 'toggle') {
        if (st.player.mode === 'play') {
          st.player.mode = 'pause';
          st.player.isPlaying = false;
        } else if (st.queue.length > 0) {
          st.player.power = true;
          st.player.mode = 'play';
          st.player.isPlaying = true;
        }
      } else if (action === 'stop') {
        st.player.mode = 'stop';
        st.player.isPlaying = false;
        st.time = 0;
      } else if (action === 'next' && st.queue.length > 0) {
        if (st.curIndex + 1 < st.queue.length) {
          st.curIndex += 1;
        } else if (st.repeat === 2) {
          st.curIndex = 0;
        }
        st.time = 0;
        st.player.power = true;
        st.player.mode = 'play';
        st.player.isPlaying = true;
      } else if (action === 'prev' && st.queue.length > 0) {
        if (st.time > 4) {
          st.time = 0;
        } else if (st.curIndex > 0) {
          st.curIndex -= 1;
          st.time = 0;
        } else if (st.repeat === 2) {
          st.curIndex = st.queue.length - 1;
          st.time = 0;
        } else {
          st.time = 0;
        }
        st.player.power = true;
        st.player.mode = 'play';
        st.player.isPlaying = true;
      }
    });
  }

  async seek(playerId: string, seconds: number): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      const dur = st.queue[st.curIndex]?.duration ?? 0;
      const target = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      st.time = dur > 0 ? Math.min(dur, target) : target;
    });
  }

  async setVolume(playerId: string, volume: number): Promise<void> {
    const st = this.getState(playerId);
    const clamped = Math.min(100, Math.max(0, Math.round(volume)));
    st.player.volume = clamped;
    if (clamped > 0 && st.player.muted) {
      st.player.muted = false;
    }
  }

  async adjustVolume(playerId: string, delta: number): Promise<void> {
    const st = this.getState(playerId);
    await this.setVolume(playerId, st.player.volume + Math.round(delta));
  }

  async setMute(playerId: string, muted: boolean | 'toggle'): Promise<void> {
    const st = this.getState(playerId);
    st.player.muted = muted === 'toggle' ? !st.player.muted : muted;
  }

  async setPower(playerId: string, power: boolean): Promise<void> {
    const st = this.getState(playerId);
    st.player.power = power;
    if (!power) {
      st.player.mode = 'stop';
      st.player.isPlaying = false;
    }
  }

  async setShuffle(playerId: string, mode: ShuffleMode): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      st.shuffle = mode;
    });
  }

  async setRepeat(playerId: string, mode: RepeatMode): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      st.repeat = mode;
    });
  }

  async setSleepTimer(playerId: string, seconds: number): Promise<void> {
    const clamped = Math.max(0, Math.floor(seconds));
    const st = this.getState(playerId);
    st.sleepUntilMs = clamped > 0 ? Date.now() + clamped * 1000 : null;
  }

  async renamePlayer(playerId: string, name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    const st = this.getState(playerId);
    st.player.name = trimmed;
  }

  async getPlayerAudioPrefs(playerId: string): Promise<PlayerAudioPrefs> {
    return { ...this.getState(playerId).audioPrefs };
  }

  async setPlayerAudioPrefs(
    playerId: string,
    patch: Partial<PlayerAudioPrefs>,
  ): Promise<PlayerAudioPrefs> {
    const st = this.getState(playerId);
    st.audioPrefs = { ...st.audioPrefs, ...patch };
    return { ...st.audioPrefs };
  }

  // --------------------------------------------------------------------------
  // Multi-Room Sync
  // --------------------------------------------------------------------------

  async syncPlayers(leaderPlayerId: string, joiningPlayerId: string): Promise<void> {
    const now = Date.now();
    this.advanceSimulation(now);
    const leader = this.getState(leaderPlayerId);
    const joining = this.getState(joiningPlayerId);
    if (leader.player.id === joining.player.id) return;

    // Detach joining from any previous sync group first
    await this.unsyncPlayer(joining.player.id);

    const rootMaster = leader.player.syncMaster
      ? this.getState(leader.player.syncMaster)
      : leader;

    if (!rootMaster.player.syncSlaves.includes(joining.player.id)) {
      rootMaster.player.syncSlaves.push(joining.player.id);
    }
    joining.player.syncMaster = rootMaster.player.id;
    joining.player.syncSlaves = [];

    // Mirror leader's queue and playback state onto joining player
    joining.queue = rootMaster.queue.map((t) => ({ ...t }));
    joining.curIndex = rootMaster.curIndex;
    joining.time = rootMaster.time;
    joining.shuffle = rootMaster.shuffle;
    joining.repeat = rootMaster.repeat;
    joining.player.power = rootMaster.player.power || rootMaster.player.isPlaying;
    joining.player.mode = rootMaster.player.mode;
    joining.player.isPlaying = rootMaster.player.isPlaying;
    joining.updatedAt = now;
  }

  async unsyncPlayer(playerId: string): Promise<void> {
    const target = this.getState(playerId);

    // If target was a slave, remove from its master's slave list
    if (target.player.syncMaster) {
      const master = this.getState(target.player.syncMaster);
      master.player.syncSlaves = master.player.syncSlaves.filter(
        (id) => normId(id) !== normId(target.player.id),
      );
      target.player.syncMaster = null;
    }

    // If target was a master with slaves, promote first remaining slave
    if (target.player.syncSlaves.length > 0) {
      const remaining = target.player.syncSlaves
        .map((id) => this.states.get(id))
        .filter((s): s is DemoPlayerState => Boolean(s));
      target.player.syncSlaves = [];
      if (remaining.length > 0) {
        const newMaster = remaining[0];
        newMaster.player.syncMaster = null;
        newMaster.player.syncSlaves = remaining.slice(1).map((r) => r.player.id);
        for (const r of remaining.slice(1)) {
          r.player.syncMaster = newMaster.player.id;
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Library / Vault Queries
  // --------------------------------------------------------------------------

  async getAlbums(options?: AlbumQueryOptions): Promise<PagedResult<Album>> {
    let list = [...DEMO_ALBUMS];
    if (options?.artistId) {
      list = list.filter((a) => a.artistId === options.artistId);
    }
    if (options?.genreId) {
      const genre = DEMO_GENRES.find((g) => g.id === options.genreId);
      if (genre) {
        const albumIds = new Set(
          DEMO_TRACKS.filter((t) => t.genre === genre.name).map((t) => t.albumId),
        );
        list = list.filter((a) => albumIds.has(a.id));
      }
    }
    if (options?.search?.trim()) {
      const q = options.search.trim().toLowerCase();
      list = list.filter(
        (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q),
      );
    }
    if (options?.sort === 'yearalbum' || options?.sort === 'new') {
      list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    } else if (options?.sort === 'artflow') {
      list.sort((a, b) => a.artist.localeCompare(b.artist));
    } else {
      list.sort((a, b) => a.title.localeCompare(b.title));
    }

    const start = Math.max(0, Math.floor(options?.start ?? 0));
    const limit = Math.max(1, Math.floor(options?.limit ?? 60));
    return { items: list.slice(start, start + limit), total: list.length };
  }

  async getAlbumTracks(albumId: string): Promise<Track[]> {
    return DEMO_TRACKS.filter((t) => t.albumId === albumId)
      .sort((a, b) => (a.trackNumber ?? 0) - (b.trackNumber ?? 0))
      .map((t, idx) => ({ ...t, playlistIndex: idx }));
  }

  async getArtists(start = 0, limit = 100, search?: string): Promise<PagedResult<Artist>> {
    let list = [...DEMO_ARTISTS];
    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((a) => a.name.toLowerCase().includes(q));
    }
    return { items: list.slice(start, start + limit), total: list.length };
  }

  async getGenres(start = 0, limit = 100): Promise<PagedResult<Genre>> {
    return { items: DEMO_GENRES.slice(start, start + limit), total: DEMO_GENRES.length };
  }

  async getPlaylists(start = 0, limit = 100): Promise<PagedResult<Playlist>> {
    const mapped: Playlist[] = this.playlists.map((p) => ({
      id: p.id,
      name: p.name,
      trackCount: p.trackIds.length,
    }));
    return { items: mapped.slice(start, start + limit), total: mapped.length };
  }

  async getPlaylistTracks(playlistId: string): Promise<Track[]> {
    const pl = this.playlists.find((p) => p.id === playlistId);
    if (!pl) return [];
    return pl.trackIds
      .map((id) => DEMO_TRACKS.find((t) => t.id === id))
      .filter((t): t is Track => Boolean(t))
      .map((t, idx) => ({ ...t, playlistIndex: idx }));
  }

  async getFavorites(itemId?: string): Promise<Favorite[]> {
    if (itemId === 'fav-folder-1') {
      return this.folderFavorites.map((f) => ({ ...f }));
    }
    return this.rootFavorites.map((f) => ({ ...f }));
  }

  async addFavorite(url: string, title: string, icon?: string): Promise<void> {
    const cleanUrl = url.trim();
    const cleanTitle = title.trim();
    if (!cleanUrl || !cleanTitle) return;
    if (this.rootFavorites.some((f) => f.url === cleanUrl)) return;
    this.rootFavorites = [
      ...this.rootFavorites,
      {
        id: `fav-custom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: cleanTitle,
        type: 'audio',
        image: icon || COVERS.alien,
        hasItems: false,
        isAudio: true,
        url: cleanUrl,
      },
    ];
  }

  async deleteFavorite(itemId: string): Promise<void> {
    this.rootFavorites = this.rootFavorites.filter((f) => f.id !== itemId);
    this.folderFavorites = this.folderFavorites.filter((f) => f.id !== itemId);
  }

  async getMusicFolder(folderId?: string): Promise<MusicFolderItem[]> {
    if (!folderId) {
      return [
        { id: 'dir-ost', name: 'Soundtracks (Hi-Res FLAC)', type: 'folder' },
        { id: 'dir-synth', name: 'Electronic & Synth', type: 'folder' },
        { id: 'dir-jazz', name: 'Jazz Master Tapes', type: 'folder' },
      ];
    }
    const filterMap: Record<string, string[]> = {
      'dir-ost': ['alb-1', 'alb-2'],
      'dir-synth': ['alb-4', 'alb-6'],
      'dir-jazz': ['alb-3', 'alb-5'],
    };
    const allowed = new Set(filterMap[folderId] ?? []);
    return DEMO_TRACKS.filter((t) => allowed.has(t.albumId ?? '')).map((t) => ({
      id: t.id,
      name: `${String(t.trackNumber ?? 1).padStart(2, '0')} - ${t.title}.flac`,
      type: 'track',
      url: t.url,
    }));
  }

  async search(term: string, limit = 25): Promise<SearchResults> {
    const q = term.trim().toLowerCase();
    if (!q) return { albums: [], artists: [], tracks: [], playlists: [] };

    return {
      albums: DEMO_ALBUMS.filter(
        (a) => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q),
      ).slice(0, limit),
      artists: DEMO_ARTISTS.filter((a) => a.name.toLowerCase().includes(q)).slice(0, limit),
      tracks: DEMO_TRACKS.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q),
      ).slice(0, limit),
      playlists: this.playlists
        .filter((p) => p.name.toLowerCase().includes(q))
        .map((p) => ({ id: p.id, name: p.name, trackCount: p.trackIds.length }))
        .slice(0, limit),
    };
  }

  // --------------------------------------------------------------------------
  // Queue & Playback Mutations
  // --------------------------------------------------------------------------

  private applyQueueTracks(
    playerId: string,
    tracks: Track[],
    cmd: QueueCommand = 'load',
    startIndex = 0,
  ): void {
    if (tracks.length === 0) return;
    this.applyToSyncGroup(playerId, (st) => {
      if (cmd === 'load' || st.queue.length === 0) {
        st.queue = reindexTracks(tracks);
        st.curIndex = Math.max(0, Math.min(tracks.length - 1, startIndex));
        st.time = 0;
        st.player.power = true;
        st.player.mode = 'play';
        st.player.isPlaying = true;
      } else if (cmd === 'insert') {
        const insertAt = Math.min(st.queue.length, Math.max(0, st.curIndex + 1));
        st.queue = reindexTracks([
          ...st.queue.slice(0, insertAt),
          ...tracks,
          ...st.queue.slice(insertAt),
        ]);
      } else {
        st.queue = reindexTracks([...st.queue, ...tracks]);
      }
    });
  }

  async queueAlbum(playerId: string, albumId: string, cmd: QueueCommand = 'load'): Promise<void> {
    const tracks = await this.getAlbumTracks(albumId);
    this.applyQueueTracks(playerId, tracks, cmd, 0);
  }

  async playAlbumFromTrack(
    playerId: string,
    albumId: string,
    trackIndex: number,
  ): Promise<void> {
    const tracks = await this.getAlbumTracks(albumId);
    this.applyQueueTracks(playerId, tracks, 'load', trackIndex);
  }

  async playPlaylistFromTrack(
    playerId: string,
    playlistId: string,
    trackIndex: number,
  ): Promise<void> {
    const tracks = await this.getPlaylistTracks(playlistId);
    this.applyQueueTracks(playerId, tracks, 'load', trackIndex);
  }

  async queueArtist(playerId: string, artistId: string, cmd: QueueCommand = 'load'): Promise<void> {
    const tracks = DEMO_TRACKS.filter((t) => t.artistId === artistId);
    this.applyQueueTracks(playerId, tracks, cmd, 0);
  }

  async queueGenre(playerId: string, genreId: string, cmd: QueueCommand = 'load'): Promise<void> {
    const genre = DEMO_GENRES.find((g) => g.id === genreId);
    if (!genre) return;
    const tracks = DEMO_TRACKS.filter((t) => t.genre === genre.name);
    this.applyQueueTracks(playerId, tracks, cmd, 0);
  }

  async queueTrack(playerId: string, trackId: string, cmd: QueueCommand = 'load'): Promise<void> {
    const track = DEMO_TRACKS.find((t) => t.id === trackId);
    if (!track) return;
    this.applyQueueTracks(playerId, [track], cmd, 0);
  }

  async queuePlaylist(
    playerId: string,
    playlistId: string,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    const tracks = await this.getPlaylistTracks(playlistId);
    this.applyQueueTracks(playerId, tracks, cmd, 0);
  }

  async playFavorite(
    playerId: string,
    favoriteId: string,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    if (favoriteId === 'fav-2') {
      await this.queueAlbum(playerId, 'alb-1', cmd);
      return;
    }
    if (favoriteId === 'fav-3') {
      await this.queueTrack(playerId, 'trk-202', cmd);
      return;
    }
    const streamTrack = makeTrack({
      id: `stream-${favoriteId}`,
      title:
        favoriteId === 'fav-1.2'
          ? 'SomaFM: Drone Zone — Atmospheric Ambient'
          : 'SomaFM: Deep Space One — Deep Space Ambient',
      artist: 'SomaFM Subspace Relay',
      artistId: 'stream-somafm',
      album: 'LIVE TELEMETRY STREAM',
      albumId: 'stream-live',
      genre: 'Ambient',
      year: 2026,
      trackNumber: 1,
      duration: 0,
      artworkUrl: COVERS.radio,
      type: 'mp3',
      bitrate: '256kbps',
      sampleRate: 44100,
      sampleSize: 16,
      remote: true,
    });
    this.applyQueueTracks(playerId, [streamTrack], cmd, 0);
  }

  async playFolderItem(
    playerId: string,
    item: MusicFolderItem,
    cmd: QueueCommand = 'load',
  ): Promise<void> {
    if (item.type === 'track') {
      await this.queueTrack(playerId, item.id, cmd);
      return;
    }
    const children = await this.getMusicFolder(item.id);
    const tracks = children
      .map((c) => DEMO_TRACKS.find((t) => t.id === c.id))
      .filter((t): t is Track => Boolean(t));
    this.applyQueueTracks(playerId, tracks, cmd, 0);
  }

  async jumpToQueueIndex(playerId: string, index: number): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      if (index < 0 || index >= st.queue.length) return;
      st.curIndex = index;
      st.time = 0;
      st.player.power = true;
      st.player.mode = 'play';
      st.player.isPlaying = true;
    });
  }

  async moveQueueItem(playerId: string, fromIndex: number, toIndex: number): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= st.queue.length ||
        toIndex >= st.queue.length ||
        fromIndex === toIndex
      ) {
        return;
      }
      const next = [...st.queue];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      if (st.curIndex === fromIndex) {
        st.curIndex = toIndex;
      } else if (fromIndex < st.curIndex && toIndex >= st.curIndex) {
        st.curIndex -= 1;
      } else if (fromIndex > st.curIndex && toIndex <= st.curIndex) {
        st.curIndex += 1;
      }
      st.queue = reindexTracks(next);
    });
  }

  async removeQueueIndex(playerId: string, index: number): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      if (index < 0 || index >= st.queue.length) return;
      const next = st.queue.filter((_, i) => i !== index);
      st.queue = reindexTracks(next);
      if (next.length === 0) {
        st.curIndex = -1;
        st.time = 0;
        st.player.mode = 'stop';
        st.player.isPlaying = false;
      } else if (index < st.curIndex) {
        st.curIndex -= 1;
      } else if (index === st.curIndex) {
        st.curIndex = Math.min(st.curIndex, next.length - 1);
        st.time = 0;
      }
    });
  }

  async clearQueue(playerId: string): Promise<void> {
    this.applyToSyncGroup(playerId, (st) => {
      st.queue = [];
      st.curIndex = -1;
      st.time = 0;
      st.player.mode = 'stop';
      st.player.isPlaying = false;
    });
  }

  async saveQueueAsPlaylist(playerId: string, name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    const st = this.getState(playerId);
    this.playlists = [
      {
        id: `pl-${Date.now()}`,
        name: trimmed,
        trackIds: st.queue.map((t) => t.id),
      },
      ...this.playlists,
    ];
  }

  // --------------------------------------------------------------------------
  // XMLBrowser / Apps / Radios (Pyrrha/Pandora & Internet Radio Simulation)
  // --------------------------------------------------------------------------

  async getAppsAndRadios(): Promise<XmlBrowserItem[]> {
    return [
      {
        id: 'pyrrha',
        name: 'Pyrrha (Pandora Radio)',
        subtitle: 'Adaptive Stations & Discovery',
        cmd: 'pyrrha',
        kind: 'app',
        type: 'xmlbrowser',
        icon: COVERS.radio,
        hasItems: true,
        isAudio: false,
        isSearch: false,
      },
      {
        id: 'radiotime',
        name: 'Internet Radio (TuneIn / SomaFM)',
        subtitle: 'Live Subspace Streams',
        cmd: 'radiotime',
        kind: 'radio',
        type: 'xmlbrowser',
        icon: COVERS.radio,
        hasItems: true,
        isAudio: false,
        isSearch: false,
      },
      {
        id: 'picks',
        name: 'Staff Picks',
        subtitle: 'Curated Hi-Bitrate Relays',
        cmd: 'picks',
        kind: 'radio',
        type: 'xmlbrowser',
        icon: COVERS.blade,
        hasItems: true,
        isAudio: false,
        isSearch: false,
      },
    ];
  }

  async browseXmlBrowser(
    cmd: string,
    options?: XmlBrowserBrowseOptions,
  ): Promise<XmlBrowserPage> {
    const searchTerm = options?.searchTerm?.trim();
    if (cmd === 'pyrrha') {
      if (searchTerm) {
        return {
          cmd,
          title: `PYRRHA SEARCH // ${searchTerm.toUpperCase()}`,
          itemId: options?.itemId,
          searchTerm,
          offset: 0,
          total: 2,
          items: [
            {
              id: `pyrrha-search-1`,
              name: `${searchTerm} Radio`,
              subtitle: 'Pyrrha Instant Station',
              cmd,
              kind: 'item',
              type: 'audio',
              icon: COVERS.radio,
              hasItems: false,
              isAudio: true,
              isSearch: false,
            },
            {
              id: `pyrrha-search-2`,
              name: `${searchTerm} Deep Cuts Mix`,
              subtitle: 'Pyrrha Curated Channel',
              cmd,
              kind: 'item',
              type: 'audio',
              icon: COVERS.alien,
              hasItems: false,
              isAudio: true,
              isSearch: false,
            },
          ],
        };
      }

      return {
        cmd,
        title: 'PYRRHA // PANDORA STATIONS',
        itemId: options?.itemId,
        offset: 0,
        total: 4,
        items: [
          {
            id: 'pyrrha-search',
            name: 'Search & Create Station...',
            subtitle: 'Enter artist, track, or composer',
            cmd,
            kind: 'item',
            type: 'search',
            icon: COVERS.radio,
            hasItems: true,
            isAudio: false,
            isSearch: true,
            inputPrompt: 'ENTER ARTIST OR GENRE SEED',
          },
          {
            id: 'pyrrha-st-1',
            name: 'Vangelis & Synthwave Radio',
            subtitle: 'Pyrrha Station · AAC 192kbps',
            cmd,
            kind: 'item',
            type: 'audio',
            style: 'itemplay',
            icon: COVERS.blade,
            hasItems: false,
            isAudio: true,
            isSearch: false,
          },
          {
            id: 'pyrrha-st-2',
            name: 'Miles Davis Cool Jazz Radio',
            subtitle: 'Pyrrha Station · AAC 192kbps',
            cmd,
            kind: 'item',
            type: 'audio',
            style: 'itemplay',
            icon: COVERS.miles,
            hasItems: false,
            isAudio: true,
            isSearch: false,
          },
          {
            id: 'pyrrha-st-3',
            name: 'Tangerine Dream Berlin School Radio',
            subtitle: 'Pyrrha Station · AAC 192kbps',
            cmd,
            kind: 'item',
            type: 'audio',
            style: 'itemplay',
            icon: COVERS.tangerine,
            hasItems: false,
            isAudio: true,
            isSearch: false,
          },
        ],
      };
    }

    if (cmd === 'radiotime' && options?.itemId === 'rt-ambient') {
      return {
        cmd,
        title: 'INTERNET RADIO // AMBIENT & SPACE',
        itemId: options.itemId,
        offset: 0,
        total: 3,
        items: [
          {
            id: 'rt-somafm-ds1',
            name: 'SomaFM: Deep Space One',
            subtitle: 'Deep ambient electronic & space music · 128kbps MP3',
            cmd,
            kind: 'item',
            type: 'audio',
            icon: COVERS.radio,
            hasItems: false,
            isAudio: true,
            isSearch: false,
          },
          {
            id: 'rt-somafm-drone',
            name: 'SomaFM: Drone Zone',
            subtitle: 'Served best chilled, safe with most medications · 256kbps',
            cmd,
            kind: 'item',
            type: 'audio',
            icon: COVERS.radio,
            hasItems: false,
            isAudio: true,
            isSearch: false,
          },
          {
            id: 'rt-somafm-sf1033',
            name: 'SomaFM: Mission Control',
            subtitle: 'NASA mission audio mixed with ambient telemetry',
            cmd,
            kind: 'item',
            type: 'audio',
            icon: COVERS.alien,
            hasItems: false,
            isAudio: true,
            isSearch: false,
          },
        ],
      };
    }

    return {
      cmd,
      title: cmd === 'picks' ? 'STAFF PICKS // HIGH-BITRATE RELAYS' : 'INTERNET RADIO DIRECTORY',
      itemId: options?.itemId,
      searchTerm,
      offset: 0,
      total: 3,
      items: [
        {
          id: 'rt-search',
          name: 'Search Live Stations...',
          subtitle: 'Filter global radio relays',
          cmd,
          kind: 'item',
          type: 'search',
          icon: COVERS.radio,
          hasItems: true,
          isAudio: false,
          isSearch: true,
          inputPrompt: 'ENTER STATION CALLSIGN OR GENRE',
        },
        {
          id: 'rt-ambient',
          name: 'Ambient & Deep Space Relays',
          subtitle: '3 active subspace channels',
          cmd,
          kind: 'item',
          type: 'link',
          icon: COVERS.radio,
          hasItems: true,
          isAudio: false,
          isSearch: false,
        },
        {
          id: 'rt-paradise',
          name: 'Radio Paradise (Main Mix FLAC)',
          subtitle: 'Lossless Listener-Supported Stream · 16-bit/44.1kHz',
          cmd,
          kind: 'item',
          type: 'audio',
          icon: COVERS.floyd,
          hasItems: false,
          isAudio: true,
          isSearch: false,
        },
      ],
    };
  }

  async executeXmlBrowserAction(
    playerId: string,
    item: XmlBrowserItem,
    action: XmlBrowserActionKind,
    searchTerm?: string,
  ): Promise<XmlBrowserPage | void> {
    if (action === 'go' && (item.hasItems || item.isSearch)) {
      return this.browseXmlBrowser(item.cmd, {
        playerId,
        itemId: item.kind === 'item' ? item.id : undefined,
        searchTerm,
      });
    }

    const isLosslessRadio = item.id === 'rt-paradise';
    const streamTrack = makeTrack({
      id: `xml-${item.cmd}-${item.id}`,
      title: item.name,
      artist: item.cmd === 'pyrrha' ? 'Pyrrha / Pandora Stream' : 'Internet Radio Relay',
      artistId: `xml-${item.cmd}`,
      album: item.subtitle ?? 'LIVE SUBSPACE STREAM',
      albumId: `xml-alb-${item.cmd}`,
      genre: 'Radio',
      year: 2026,
      trackNumber: 1,
      duration: 0,
      artworkUrl: item.icon ?? COVERS.radio,
      type: isLosslessRadio ? 'flc' : item.cmd === 'pyrrha' ? 'aac' : 'mp3',
      bitrate: isLosslessRadio ? '980kbps' : item.cmd === 'pyrrha' ? '192kbps' : '256kbps',
      sampleRate: 44100,
      sampleSize: 16,
      remote: true,
    });

    const queueCmd: QueueCommand =
      action === 'add' ? 'add' : action === 'insert' ? 'insert' : 'load';
    this.applyQueueTracks(playerId, [streamTrack], queueCmd, 0);
  }

  // --------------------------------------------------------------------------
  // Raw CLI / JSON-RPC Console Simulation
  // --------------------------------------------------------------------------

  async executeRawCli(
    rawInput: string,
    options?: ParseCliOptions,
  ): Promise<RawCliExecutionResult> {
    const startedAt = Date.now();
    const parsed = parseCliCommand(rawInput, options);
    if (!parsed.isServerCommand && !parsed.playerId) {
      throw new Error(
        parsed.warning ??
          'No active player selected for player-scoped command (prefix with "-" or "@server" for server scope)',
      );
    }
    const result = await this.rawRequest<RawRecord>(parsed.playerId, parsed.command);
    return {
      playerId: parsed.playerId,
      command: parsed.command,
      result,
      durationMs: Math.max(1, Date.now() - startedAt),
    };
  }

  async rawRequest<T = RawRecord>(playerId: string, command: LmsRpcCommand): Promise<T> {
    const verb = String(command[0] ?? '').toLowerCase();
    const arg1 = String(command[1] ?? '').toLowerCase();
    const arg2 = String(command[2] ?? '');

    if (verb === 'version') {
      return { _version: '9.0.2-SIM' } as unknown as T;
    }
    if (verb === 'serverstatus') {
      const s = await this.getServerStatus();
      return {
        version: s.serverVersion,
        uuid: s.serverUuid,
        'info total songs': s.libraryStats.totalTracks,
        'info total albums': s.libraryStats.totalAlbums,
        'info total artists': s.libraryStats.totalArtists,
        'info total genres': s.libraryStats.totalGenres,
        player_count: s.players.length,
        players_loop: s.players.map((p) => ({
          playerid: p.id,
          name: p.name,
          model: p.model,
          connected: p.connected ? 1 : 0,
          power: p.power ? 1 : 0,
          isplaying: p.isPlaying ? 1 : 0,
        })),
      } as unknown as T;
    }
    if (verb === 'players') {
      const players = await this.getPlayers();
      return { count: players.length, players_loop: players } as unknown as T;
    }
    if (verb === 'status') {
      const st = await this.getPlayerStatus(playerId || Array.from(this.states.keys())[0]);
      return {
        player_name: st.playerName,
        mode: st.mode,
        power: st.power ? 1 : 0,
        time: Number(st.time.toFixed(1)),
        duration: st.duration,
        'mixer volume': st.muted ? -st.volume : st.volume,
        playlist_tracks: st.playlistTracks,
        playlist_cur_index: st.playlistCurIndex,
        sync_master: st.syncMaster,
        sync_slaves: st.syncSlaves.join(','),
        current_track: st.currentTrack?.title ?? null,
      } as unknown as T;
    }
    if (verb === 'play' || verb === 'pause' || verb === 'stop') {
      const action: PlaybackAction =
        verb === 'play' ? 'play' : verb === 'stop' ? 'stop' : arg1 === '1' ? 'pause' : 'toggle';
      await this.playbackControl(playerId, action);
      return { ok: true, mode: this.getState(playerId).player.mode } as unknown as T;
    }
    if (verb === 'mixer' && arg1 === 'volume' && arg2) {
      if (arg2 === '?') {
        return { _volume: this.getState(playerId).player.volume } as unknown as T;
      }
      if (arg2.startsWith('+') || arg2.startsWith('-')) {
        await this.adjustVolume(playerId, Number(arg2));
      } else {
        await this.setVolume(playerId, Number(arg2));
      }
      return { _volume: this.getState(playerId).player.volume } as unknown as T;
    }
    if (verb === 'mixer' && arg1 === 'muting') {
      await this.setMute(playerId, arg2 === '1' ? true : arg2 === '0' ? false : 'toggle');
      return { _muting: this.getState(playerId).player.muted ? 1 : 0 } as unknown as T;
    }
    if (verb === 'sync' && arg1) {
      if (arg1 === '-') {
        await this.unsyncPlayer(playerId);
      } else {
        await this.syncPlayers(playerId, String(command[1]));
      }
      return { ok: true, sync: command[1] } as unknown as T;
    }
    if (verb === 'sleep' && arg1 !== '') {
      await this.setSleepTimer(playerId, Number(command[1]));
      return { sleep: Number(command[1]) } as unknown as T;
    }
    if (verb === 'rescan' || verb === 'wipecache') {
      await this.triggerRescan(verb === 'wipecache' ? 'wipecache' : 'rescan');
      return { rescan: 1, mode: verb } as unknown as T;
    }
    if (verb === 'rescanprogress') {
      const p = await this.getRescanProgress();
      return {
        rescan: p.rescanning ? 1 : 0,
        totaltime: p.totalTime ?? '00:00:00',
        steps: p.steps.map((s) => s.name).join(','),
        ...Object.fromEntries(p.steps.map((s) => [s.name, s.progress])),
      } as unknown as T;
    }
    if (verb === 'albums') {
      const res = await this.getAlbums({ limit: Number(command[2]) || 20 });
      return { count: res.total, albums_loop: res.items } as unknown as T;
    }
    if (verb === 'artists') {
      const res = await this.getArtists(0, Number(command[2]) || 20);
      return { count: res.total, artists_loop: res.items } as unknown as T;
    }
    if (verb === 'apps' || verb === 'radios') {
      const all = await this.getAppsAndRadios();
      const filtered = all.filter((i) => (verb === 'apps' ? i.kind === 'app' : i.kind === 'radio'));
      return { count: filtered.length, [`${verb}s_loop`]: filtered } as unknown as T;
    }

    return {
      simulated: true,
      playerId,
      command,
      note: 'MU-TH-UR SIMULATION CORE ACKNOWLEDGED COMMAND',
    } as unknown as T;
  }
}
