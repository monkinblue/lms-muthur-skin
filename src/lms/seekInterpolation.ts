import type { AudioTelemetry, PlaybackMode } from './types';

export interface SeekSnapshot {
  mode: PlaybackMode;
  time: number;
  duration: number;
  rate?: number;
  updatedAt: number;
  playerId?: string;
  trackKey?: string;
}

export interface SeekClockState {
  baseTime: number;
  anchorMs: number;
  rate: number;
  duration: number;
  mode: PlaybackMode;
  playerId: string;
  trackKey: string;
  pendingSeekTarget: number | null;
  pendingSeekUntilMs: number;
}

const SNAP_DRIFT_THRESHOLD_SEC = 2.5;
const SEEK_GUARD_DURATION_MS = 2500;
const SEEK_ARRIVAL_TOLERANCE_SEC = 2.0;

/**
 * Creates an initial anti-jitter seek clock state from a playback snapshot.
 */
export function createSeekClockState(
  snapshot: SeekSnapshot | null | undefined,
  nowMs: number = Date.now(),
): SeekClockState {
  if (!snapshot) {
    return {
      baseTime: 0,
      anchorMs: nowMs,
      rate: 0,
      duration: 0,
      mode: 'stop',
      playerId: '',
      trackKey: '',
      pendingSeekTarget: null,
      pendingSeekUntilMs: 0,
    };
  }
  const duration = Number.isFinite(snapshot.duration) ? Math.max(0, snapshot.duration) : 0;
  const baseTime = Number.isFinite(snapshot.time) ? Math.max(0, snapshot.time) : 0;
  const rate =
    snapshot.mode === 'play'
      ? snapshot.rate !== undefined && Number.isFinite(snapshot.rate) && snapshot.rate > 0
        ? snapshot.rate
        : 1
      : 0;

  return {
    baseTime: duration > 0 ? Math.min(duration, baseTime) : baseTime,
    anchorMs: snapshot.updatedAt || nowMs,
    rate,
    duration,
    mode: snapshot.mode,
    playerId: snapshot.playerId ?? '',
    trackKey: snapshot.trackKey ?? '',
    pendingSeekTarget: null,
    pendingSeekUntilMs: 0,
  };
}

/**
 * Samples the current interpolated elapsed playback time in seconds from a `SeekClockState`.
 */
export function sampleSeekClock(clock: SeekClockState, nowMs: number = Date.now()): number {
  if (clock.mode !== 'play' || clock.rate <= 0) {
    return clock.duration > 0 ? Math.min(clock.duration, Math.max(0, clock.baseTime)) : Math.max(0, clock.baseTime);
  }
  const elapsedSec = Math.max(0, (nowMs - clock.anchorMs) / 1000);
  const projected = clock.baseTime + elapsedSec * clock.rate;
  return clock.duration > 0 ? Math.min(clock.duration, Math.max(0, projected)) : Math.max(0, projected);
}

/**
 * Records an optimistic user seek so stale pre-seek LMS polling heartbeats do not
 * snap the playhead backward before LMS acknowledges the new position.
 */
export function recordPendingSeek(
  prev: SeekClockState,
  targetSec: number,
  nowMs: number = Date.now(),
): SeekClockState {
  const clamped =
    prev.duration > 0
      ? Math.min(prev.duration, Math.max(0, targetSec))
      : Math.max(0, targetSec);
  return {
    ...prev,
    baseTime: clamped,
    anchorMs: nowMs,
    rate: prev.mode === 'play' ? (prev.rate > 0 ? prev.rate : 1) : 0,
    pendingSeekTarget: clamped,
    pendingSeekUntilMs: nowMs + SEEK_GUARD_DURATION_MS,
  };
}

/**
 * Reconciles an incoming LMS status heartbeat against local seek clock state without jitter:
 * - Snaps immediately on player, track, or playback mode change.
 * - Ignores stale pre-seek heartbeats within the seek guard window until server is within 2.0s.
 * - Snaps immediately if |drift| > 2.5s or server is ahead.
 * - If server lags slightly behind local prediction, NEVER jumps backward: keeps predicted time
 *   and gently damps local clock rate (`clamp(effectiveRate + drift / 2.5, 0.72, effectiveRate)`).
 */
export function reconcileSeekHeartbeat(
  prev: SeekClockState,
  snapshot: SeekSnapshot | null | undefined,
  nowMs: number = Date.now(),
): SeekClockState {
  if (!snapshot) {
    return createSeekClockState(null, nowMs);
  }

  const nextDuration = Number.isFinite(snapshot.duration) ? Math.max(0, snapshot.duration) : 0;
  const serverTime = Number.isFinite(snapshot.time) ? Math.max(0, snapshot.time) : 0;
  const clampedServerTime = nextDuration > 0 ? Math.min(nextDuration, serverTime) : serverTime;
  const nextPlayerId = snapshot.playerId ?? prev.playerId;
  const nextTrackKey = snapshot.trackKey ?? prev.trackKey;
  const effectiveRate =
    snapshot.mode === 'play'
      ? snapshot.rate !== undefined && Number.isFinite(snapshot.rate) && snapshot.rate > 0
        ? snapshot.rate
        : 1
      : 0;

  const contextChanged =
    nextPlayerId !== prev.playerId ||
    nextTrackKey !== prev.trackKey ||
    snapshot.mode !== prev.mode;

  if (contextChanged) {
    return {
      baseTime: clampedServerTime,
      anchorMs: nowMs,
      rate: effectiveRate,
      duration: nextDuration,
      mode: snapshot.mode,
      playerId: nextPlayerId,
      trackKey: nextTrackKey,
      pendingSeekTarget: null,
      pendingSeekUntilMs: 0,
    };
  }

  // Respect seek guard window for stale pre-seek heartbeats
  if (prev.pendingSeekTarget !== null && nowMs < prev.pendingSeekUntilMs) {
    const predicted = sampleSeekClock(prev, nowMs);
    if (Math.abs(clampedServerTime - predicted) > SEEK_ARRIVAL_TOLERANCE_SEC) {
      return {
        ...prev,
        duration: nextDuration,
      };
    }
    // Server caught up to seek target; release guard and sync cleanly
    return {
      baseTime: Math.max(predicted, clampedServerTime),
      anchorMs: nowMs,
      rate: effectiveRate,
      duration: nextDuration,
      mode: snapshot.mode,
      playerId: nextPlayerId,
      trackKey: nextTrackKey,
      pendingSeekTarget: null,
      pendingSeekUntilMs: 0,
    };
  }

  if (snapshot.mode !== 'play') {
    return {
      baseTime: clampedServerTime,
      anchorMs: nowMs,
      rate: 0,
      duration: nextDuration,
      mode: snapshot.mode,
      playerId: nextPlayerId,
      trackKey: nextTrackKey,
      pendingSeekTarget: null,
      pendingSeekUntilMs: 0,
    };
  }

  const predicted = sampleSeekClock(prev, nowMs);
  const drift = clampedServerTime - predicted; // positive = server ahead, negative = server behind

  if (Math.abs(drift) > SNAP_DRIFT_THRESHOLD_SEC || drift >= 0) {
    return {
      baseTime: clampedServerTime,
      anchorMs: nowMs,
      rate: effectiveRate,
      duration: nextDuration,
      mode: snapshot.mode,
      playerId: nextPlayerId,
      trackKey: nextTrackKey,
      pendingSeekTarget: null,
      pendingSeekUntilMs: 0,
    };
  }

  // Server lags slightly behind local prediction: hold predicted position and damp speed smoothly
  const dampedRate = Math.min(
    effectiveRate,
    Math.max(0.72, effectiveRate + drift / SNAP_DRIFT_THRESHOLD_SEC),
  );
  return {
    baseTime: predicted,
    anchorMs: nowMs,
    rate: dampedRate,
    duration: nextDuration,
    mode: snapshot.mode,
    playerId: nextPlayerId,
    trackKey: nextTrackKey,
    pendingSeekTarget: null,
    pendingSeekUntilMs: 0,
  };
}

const LOSSLESS_CODECS = new Set(['FLAC', 'ALAC', 'WAV', 'AIFF', 'PCM', 'DSD', 'APE', 'WV']);

const CODEC_EXACT_MAP: Record<string, string> = {
  flc: 'FLAC',
  flac: 'FLAC',
  alc: 'ALAC',
  alac: 'ALAC',
  'apple lossless': 'ALAC',
  mp3: 'MP3',
  mp4: 'AAC',
  aac: 'AAC',
  m4a: 'AAC',
  ops: 'OPUS',
  opus: 'OPUS',
  ogg: 'OGG',
  wv: 'WV',
  wavpack: 'WV',
  wav: 'WAV',
  aif: 'AIFF',
  aiff: 'AIFF',
  pcm: 'PCM',
  dsf: 'DSD',
  dff: 'DSD',
  dsd: 'DSD',
  wma: 'WMA',
  ape: 'APE',
  mp2: 'MP2',
  spt: 'SPOTIFY',
  qbz: 'QOBUZ',
  tdl: 'TIDAL',
};

/**
 * Ordered substring matchers — specific tokens MUST precede generic prefixes
 * (e.g. `opus`/`ops` before `ogg` for "Ogg Opus", `wavpack`/`wv` before `wav` for "WavPack").
 */
const CODEC_SUBSTRING_RULES: ReadonlyArray<readonly [string, string]> = [
  ['apple lossless', 'ALAC'],
  ['alac', 'ALAC'],
  ['alc', 'ALAC'],
  ['flac', 'FLAC'],
  ['flc', 'FLAC'],
  ['opus', 'OPUS'],
  ['ops', 'OPUS'],
  ['ogg', 'OGG'],
  ['wavpack', 'WV'],
  ['wv', 'WV'],
  ['wav', 'WAV'],
  ['aiff', 'AIFF'],
  ['aif', 'AIFF'],
  ['pcm', 'PCM'],
  ['dsf', 'DSD'],
  ['dff', 'DSD'],
  ['dsd', 'DSD'],
  ['mp3', 'MP3'],
  ['mp4', 'AAC'],
  ['aac', 'AAC'],
  ['m4a', 'AAC'],
  ['wma', 'WMA'],
  ['ape', 'APE'],
  ['mp2', 'MP2'],
  ['spt', 'SPOTIFY'],
  ['qbz', 'QOBUZ'],
  ['tdl', 'TIDAL'],
];

/**
 * Computes deterministic interpolated playback time in seconds from an LMS status snapshot
 * and a target clock timestamp (`nowMs`). Handles playing, paused, stopped, playback rate,
 * clamping to track duration, and open-ended live streams (duration === 0).
 */
export function computeInterpolatedTime(
  snapshot: SeekSnapshot | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!snapshot) return 0;

  const baseTime = Number.isFinite(snapshot.time) ? Math.max(0, snapshot.time) : 0;
  const duration = Number.isFinite(snapshot.duration) ? Math.max(0, snapshot.duration) : 0;

  if (snapshot.mode !== 'play') {
    return duration > 0 ? Math.min(baseTime, duration) : baseTime;
  }

  const rate =
    snapshot.rate !== undefined && Number.isFinite(snapshot.rate) ? snapshot.rate : 1;
  if (rate <= 0) {
    return duration > 0 ? Math.min(baseTime, duration) : baseTime;
  }

  const elapsedSec = Math.max(0, (nowMs - snapshot.updatedAt) / 1000);
  const projected = baseTime + elapsedSec * rate;

  if (duration > 0) {
    return Math.min(duration, Math.max(0, projected));
  }
  return Math.max(0, projected);
}

/**
 * Computes normalized progress percentage (0..100) for a seek bar.
 */
export function computeSeekProgress(elapsedSec: number, durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return 0;
  }
  if (!Number.isFinite(elapsedSec) || elapsedSec <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, (elapsedSec / durationSec) * 100));
}

/**
 * Formats seconds as MM:SS or H:MM:SS for CRT terminal timecode readouts.
 */
export function formatDuration(seconds: number | null | undefined, fallback = '00:00'): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return fallback;
  }
  const whole = Math.floor(seconds);
  const hrs = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;

  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    const mm = String(mins).padStart(2, '0');
    return `${hrs}:${mm}:${ss}`;
  }
  const mm = String(mins).padStart(2, '0');
  return `${mm}:${ss}`;
}

/**
 * Formats remaining time as `-MM:SS` (or `LIVE` for open-ended streams).
 */
export function formatRemainingTime(elapsedSec: number, durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return 'LIVE';
  }
  const remaining = Math.max(0, durationSec - Math.max(0, elapsedSec));
  return `-${formatDuration(remaining)}`;
}

/**
 * Formats a total library duration (seconds) into a compact human/terminal summary e.g. `14D 06H 22M`.
 */
export function formatLibraryDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '00H 00M';
  }
  const whole = Math.floor(totalSeconds);
  const days = Math.floor(whole / 86400);
  const hours = Math.floor((whole % 86400) / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  if (days > 0) {
    return `${days}D ${String(hours).padStart(2, '0')}H ${String(mins).padStart(2, '0')}M`;
  }
  return `${String(hours).padStart(2, '0')}H ${String(mins).padStart(2, '0')}M`;
}

/**
 * Formats sleep timer remaining seconds into `MM:SS` or `HH:MM:SS`.
 */
export function formatSleepCountdown(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 'OFF';
  }
  return formatDuration(seconds);
}

/**
 * Normalizes LMS track codec `type` strings (e.g. `flc`, `mp3`, `Ogg Vorbis`) into crisp CRT labels.
 */
export function normalizeCodecLabel(rawType?: string, isRemote?: boolean): string {
  const cleaned = (rawType ?? '').trim();
  if (!cleaned) {
    return isRemote ? 'STREAM' : '---';
  }
  const lower = cleaned.toLowerCase();
  if (CODEC_EXACT_MAP[lower]) {
    return CODEC_EXACT_MAP[lower];
  }
  for (const [token, label] of CODEC_SUBSTRING_RULES) {
    if (lower.includes(token)) {
      return label;
    }
  }
  return cleaned.slice(0, 8).toUpperCase();
}

/**
 * Extracts numeric kbps from LMS bitrate strings like `"2840kbps"`, `"320kbps CBR"`, `"1411.2 kbps"`.
 */
export function parseBitrateKbps(rawBitrate?: string): number | undefined {
  if (!rawBitrate) return undefined;
  const match = /(\d+(?:\.\d+)?)/.exec(rawBitrate.replace(/,/g, ''));
  if (!match) return undefined;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? Math.round(num) : undefined;
}

/**
 * Formats sample rate in Hz (e.g. `96000` -> `96.0 KHZ`, `44100` -> `44.1 KHZ`).
 */
export function formatSampleRate(sampleRateHz?: number): string {
  if (!sampleRateHz || !Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    return '---';
  }
  if (sampleRateHz >= 1_000_000) {
    return `${(sampleRateHz / 1_000_000).toFixed(2)} MHZ`;
  }
  const khz = sampleRateHz / 1000;
  const formatted = Number.isInteger(khz) ? `${khz}.0` : khz.toFixed(1);
  return `${formatted} KHZ`;
}

/**
 * Formats bit depth (e.g. `24` -> `24-BIT`).
 */
export function formatBitDepth(bitDepth?: number): string {
  if (!bitDepth || !Number.isFinite(bitDepth) || bitDepth <= 0) {
    return '---';
  }
  return `${Math.round(bitDepth)}-BIT`;
}

/**
 * Formats bitrate in kbps (e.g. `1411` -> `1411 KBPS`).
 */
export function formatBitrate(kbps?: number, rawBitrate?: string): string {
  if (kbps !== undefined && Number.isFinite(kbps) && kbps > 0) {
    return `${Math.round(kbps)} KBPS`;
  }
  const trimmed = rawBitrate?.trim();
  if (trimmed) {
    return trimmed.toUpperCase();
  }
  return '---';
}

/**
 * Builds structured audio telemetry metadata from raw LMS track fields.
 */
export function buildAudioTelemetry(input: {
  type?: string;
  bitrate?: string;
  sampleRate?: number;
  sampleSize?: number;
  duration?: number;
  remote?: boolean;
}): AudioTelemetry {
  const isLiveStream = Boolean(input.remote) && (!input.duration || input.duration <= 0);
  const codec = normalizeCodecLabel(input.type, input.remote);
  const bitrateKbps = parseBitrateKbps(input.bitrate);
  const sampleRateHz =
    input.sampleRate && Number.isFinite(input.sampleRate) && input.sampleRate > 0
      ? Math.round(input.sampleRate)
      : undefined;
  const bitDepth =
    input.sampleSize && Number.isFinite(input.sampleSize) && input.sampleSize > 0
      ? Math.round(input.sampleSize)
      : undefined;

  const isLossless = LOSSLESS_CODECS.has(codec);
  const isHiRes =
    isLossless && ((bitDepth !== undefined && bitDepth >= 24) || (sampleRateHz !== undefined && sampleRateHz > 48000));

  const bitrateLabel = formatBitrate(bitrateKbps, input.bitrate);
  const sampleRateLabel = formatSampleRate(sampleRateHz);
  const bitDepthLabel = formatBitDepth(bitDepth);

  const parts: string[] = [];
  if (codec !== '---') parts.push(codec);
  if (bitDepthLabel !== '---' && sampleRateLabel !== '---') {
    parts.push(`${bitDepthLabel}/${sampleRateLabel}`);
  } else if (sampleRateLabel !== '---') {
    parts.push(sampleRateLabel);
  } else if (bitDepthLabel !== '---') {
    parts.push(bitDepthLabel);
  }
  if (bitrateLabel !== '---') parts.push(bitrateLabel);
  if (isLiveStream) parts.push('LIVE');

  return {
    codec,
    rawType: input.type,
    bitrateKbps,
    bitrateLabel,
    sampleRateHz,
    sampleRateLabel,
    bitDepth,
    bitDepthLabel,
    isLossless,
    isHiRes,
    isLiveStream,
    summary: parts.length > 0 ? parts.join(' // ') : 'STANDBY',
  };
}
