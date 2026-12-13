import { describe, expect, it } from 'vitest';
import {
  buildAudioTelemetry,
  computeInterpolatedTime,
  computeSeekProgress,
  createSeekClockState,
  formatDuration,
  formatLibraryDuration,
  formatRemainingTime,
  formatSleepCountdown,
  reconcileSeekHeartbeat,
  recordPendingSeek,
  sampleSeekClock,
} from '../src/lms/seekInterpolation';

describe('Seek Interpolation, Anti-Jitter Clock & Audio Telemetry Formatters', () => {
  it('interpolates elapsed time cleanly across play, pause, stop, clamp, and live streams', () => {
    const base = { mode: 'play' as const, time: 30, duration: 100, rate: 1, updatedAt: 10_000 };
    expect(computeInterpolatedTime(base, 12_500)).toBeCloseTo(32.5, 4);
    // Clamps to duration
    expect(computeInterpolatedTime(base, 120_000)).toBe(100);
    // Paused stays frozen
    expect(computeInterpolatedTime({ ...base, mode: 'pause' }, 25_000)).toBe(30);
    // Live stream (duration 0) advances without clamping
    expect(computeInterpolatedTime({ ...base, duration: 0 }, 40_000)).toBeCloseTo(60, 4);

    expect(computeSeekProgress(50, 200)).toBe(25);
    expect(computeSeekProgress(50, 0)).toBe(0);
  });

  it('prevents backward playhead jitter on lagging heartbeats and honors seek guard', () => {
    let clock = createSeekClockState(
      {
        mode: 'play',
        time: 100,
        duration: 300,
        rate: 1,
        updatedAt: 10_000,
        playerId: 'p1',
        trackKey: 'trk-1',
      },
      10_000,
    );

    // At t = 12_500, local prediction is 102.5s; server heartbeat lags at 101.7s (-0.8s drift)
    clock = reconcileSeekHeartbeat(
      clock,
      {
        mode: 'play',
        time: 101.7,
        duration: 300,
        rate: 1,
        updatedAt: 12_500,
        playerId: 'p1',
        trackKey: 'trk-1',
      },
      12_500,
    );
    // Must NOT jump backward below 102.5s; rate damps gently
    expect(sampleSeekClock(clock, 12_500)).toBeCloseTo(102.5, 4);
    expect(clock.rate).toBeLessThan(1);
    expect(clock.rate).toBeGreaterThanOrEqual(0.72);

    // Large drift (> 2.5s) snaps immediately
    clock = reconcileSeekHeartbeat(
      clock,
      {
        mode: 'play',
        time: 150,
        duration: 300,
        rate: 1,
        updatedAt: 13_000,
        playerId: 'p1',
        trackKey: 'trk-1',
      },
      13_000,
    );
    expect(sampleSeekClock(clock, 13_000)).toBe(150);

    // Optimistic seek to 210s ignores stale pre-seek heartbeat (151s) within 2.5s guard window
    clock = recordPendingSeek(clock, 210, 14_000);
    clock = reconcileSeekHeartbeat(
      clock,
      {
        mode: 'play',
        time: 151,
        duration: 300,
        rate: 1,
        updatedAt: 14_500,
        playerId: 'p1',
        trackKey: 'trk-1',
      },
      14_500,
    );
    expect(sampleSeekClock(clock, 14_500)).toBeCloseTo(210.5, 4);

    // Track switch snaps immediately
    clock = reconcileSeekHeartbeat(
      clock,
      {
        mode: 'play',
        time: 0,
        duration: 240,
        rate: 1,
        updatedAt: 15_000,
        playerId: 'p1',
        trackKey: 'trk-2',
      },
      15_000,
    );
    expect(sampleSeekClock(clock, 15_000)).toBe(0);
  });

  it('formats durations, remaining time, sleep countdown, and audio telemetry summaries', () => {
    expect(formatDuration(0)).toBe('00:00');
    expect(formatDuration(185)).toBe('03:05');
    expect(formatDuration(3661)).toBe('1:01:01');
    expect(formatRemainingTime(40, 100)).toBe('-01:00');
    expect(formatRemainingTime(40, 0)).toBe('LIVE');
    expect(formatLibraryDuration(90060)).toBe('1D 01H 01M');
    expect(formatSleepCountdown(0)).toBe('OFF');
    expect(formatSleepCountdown(900)).toBe('15:00');

    const hiRes = buildAudioTelemetry({
      type: 'flc',
      bitrate: '2840kbps',
      sampleRate: 96000,
      sampleSize: 24,
      duration: 214,
    });
    expect(hiRes.codec).toBe('FLAC');
    expect(hiRes.isLossless).toBe(true);
    expect(hiRes.isHiRes).toBe(true);
    expect(hiRes.summary).toBe('FLAC // 24-BIT/96.0 KHZ // 2840 KBPS');

    const radio = buildAudioTelemetry({
      type: 'mp3',
      bitrate: '256kbps',
      sampleRate: 44100,
      duration: 0,
      remote: true,
    });
    expect(radio.isLiveStream).toBe(true);
    expect(radio.isLossless).toBe(false);
    expect(radio.summary).toBe('MP3 // 44.1 KHZ // 256 KBPS // LIVE');
  });

  it('normalizes Opus, WavPack, ALAC, Ogg Vorbis, and WAV codecs in non-colliding priority order', () => {
    expect(buildAudioTelemetry({ type: 'Ogg Opus', sampleRate: 48000 }).codec).toBe('OPUS');
    expect(buildAudioTelemetry({ type: 'ops' }).codec).toBe('OPUS');
    expect(buildAudioTelemetry({ type: 'Ogg Vorbis' }).codec).toBe('OGG');

    const wv = buildAudioTelemetry({ type: 'WavPack', sampleSize: 24, sampleRate: 96000 });
    expect(wv.codec).toBe('WV');
    expect(wv.isLossless).toBe(true);
    expect(wv.isHiRes).toBe(true);
    expect(buildAudioTelemetry({ type: 'wv' }).codec).toBe('WV');
    expect(buildAudioTelemetry({ type: 'WAV' }).codec).toBe('WAV');

    const alac = buildAudioTelemetry({ type: 'Apple Lossless', sampleSize: 24, sampleRate: 48000 });
    expect(alac.codec).toBe('ALAC');
    expect(alac.isLossless).toBe(true);
    expect(alac.isHiRes).toBe(true);
  });
});
