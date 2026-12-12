import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackMode } from '@/lms/types';

export interface OscilloscopeCanvasProps {
  mode: PlaybackMode;
  elapsedTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  trackId?: string;
  sampleRate?: number;
  bitrate?: string;
  codec?: string;
  crtEffectsEnabled?: boolean;
  variant?: 'compact' | 'deck' | 'screensaver';
  className?: string;
}

interface HarmonicProfile {
  fundamentalCycles: number;
  h2Weight: number;
  h3Weight: number;
  h5Weight: number;
  hiResShimmer: number;
  tempoRate: number;
  phaseOffset: number;
  secondaryPhase: number;
}

const LOSSLESS_TOKENS = ['flc', 'flac', 'alc', 'alac', 'wav', 'aif', 'pcm', 'dsd', 'dsf'];

function hashTrackSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function nextUnit(state: { value: number }): number {
  // Mulberry32 deterministic step in [0, 1)
  state.value = (state.value + 0x6d2b79f5) >>> 0;
  let t = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function parseKbps(bitrate?: string): number {
  if (!bitrate) return 0;
  const match = /(\d+(?:\.\d+)?)/.exec(bitrate.replace(/,/g, ''));
  return match ? Number(match[1]) || 0 : 0;
}

function deriveHarmonicProfile(
  trackId?: string,
  sampleRate?: number,
  bitrate?: string,
  codec?: string,
): HarmonicProfile {
  const rng = { value: hashTrackSeed(trackId || 'muthur-p39-carrier') };
  const kbps = parseKbps(bitrate);
  const codecLower = (codec ?? '').toLowerCase();
  const isLossless = LOSSLESS_TOKENS.some((t) => codecLower.includes(t));
  const isHiRes = (sampleRate !== undefined && sampleRate > 48000) || kbps >= 1400;

  return {
    fundamentalCycles: 2.3 + nextUnit(rng) * 2.1,
    h2Weight: 0.28 + nextUnit(rng) * 0.34,
    h3Weight: 0.14 + nextUnit(rng) * 0.24,
    h5Weight: 0.06 + nextUnit(rng) * 0.14,
    hiResShimmer: isHiRes ? 0.11 : isLossless ? 0.07 : 0.035,
    tempoRate: 1.35 + nextUnit(rng) * 1.35,
    phaseOffset: nextUnit(rng) * Math.PI * 2,
    secondaryPhase: 0.6 + nextUnit(rng) * 1.4,
  };
}

const VARIANT_HEIGHT_CLASS: Record<'compact' | 'deck' | 'screensaver', string> = {
  compact: 'min-h-[56px]',
  deck: 'min-h-[144px]',
  screensaver: 'min-h-[210px]',
};

/**
 * HTML5 `<canvas>` 1979 Tektronix / MU-TH-UR P39 green phosphor oscilloscope.
 * Driven deterministically by LMS playback telemetry (zero extra audio streams),
 * with crisp DPR scaling, ResizeObserver responsiveness, phosphor persistence
 * trails, calibrated graticule grid, and automatic rAF pause on `document.hidden`
 * or `prefers-reduced-motion: reduce`.
 */
export const OscilloscopeCanvas: React.FC<OscilloscopeCanvasProps> = ({
  mode,
  elapsedTime,
  duration,
  volume,
  muted,
  trackId,
  sampleRate,
  bitrate,
  codec,
  crtEffectsEnabled = true,
  variant = 'deck',
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const redrawStaticRef = useRef<(() => void) | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const profile = useMemo(
    () => deriveHarmonicProfile(trackId, sampleRate, bitrate, codec),
    [trackId, sampleRate, bitrate, codec],
  );

  // Store latest live telemetry in a ref so the rAF loop stays silky without restarts
  const liveRef = useRef({
    mode,
    elapsedTime,
    duration,
    volume,
    muted,
    sampleRate,
    bitrate,
    codec,
    crtEffectsEnabled,
    variant,
    profile,
  });
  liveRef.current = {
    mode,
    elapsedTime,
    duration,
    volume,
    muted,
    sampleRate,
    bitrate,
    codec,
    crtEffectsEnabled,
    variant,
    profile,
  };

  // Track live OS prefers-reduced-motion changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cssWidth = Math.max(120, Math.round(container.clientWidth));
    let cssHeight = Math.max(48, Math.round(container.clientHeight));
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId: number | null = null;
    let lastFrameMs = 0;
    let phaseClock = 0;
    let trailHistory: Float32Array[] = [];

    const resizeCanvas = (): boolean => {
      const rawW = container.clientWidth;
      const rawH = container.clientHeight;
      if (rawW <= 0 || rawH <= 0) {
        return false;
      }
      const nextCssW = Math.max(120, Math.round(rawW));
      const nextCssH = Math.max(48, Math.round(rawH));
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextPixelW = Math.round(nextCssW * nextDpr);
      const nextPixelH = Math.round(nextCssH * nextDpr);

      cssWidth = nextCssW;
      cssHeight = nextCssH;
      dpr = nextDpr;

      if (canvas.width !== nextPixelW || canvas.height !== nextPixelH) {
        canvas.width = nextPixelW;
        canvas.height = nextPixelH;
        trailHistory = [];
        return true;
      }
      return false;
    };

    const sampleWaveform = (
      sampleCount: number,
      t: number,
      secondary: boolean,
    ): Float32Array => {
      const state = liveRef.current;
      const out = new Float32Array(sampleCount);
      const midY = cssHeight * 0.5;
      const maxSpan = cssHeight * (state.variant === 'compact' ? 0.36 : 0.38);
      const p = state.profile;
      const clampedVol = Math.max(0, Math.min(100, state.volume));
      const elapsedPhase = Number.isFinite(state.elapsedTime) ? state.elapsedTime : 0;

      if (state.mode === 'play') {
        const volGain = state.muted
          ? 0.13
          : 0.2 + 0.74 * (clampedVol / 100);
        // Slow musical phrasing envelope anchored to elapsedTime + smooth clock
        const phraseEnv =
          0.74 +
          0.16 * Math.sin(t * p.tempoRate + elapsedPhase * 0.45) +
          0.1 * Math.cos(t * p.tempoRate * 1.93 + p.phaseOffset);
        const amp = maxSpan * volGain * phraseEnv * (secondary ? 0.55 : 1);
        const phaseShift = secondary ? p.secondaryPhase : 0;
        const drift = t * (secondary ? 2.4 : 3.4) + elapsedPhase * 0.18;

        for (let i = 0; i < sampleCount; i += 1) {
          const u = i / (sampleCount - 1);
          const edgeWindow = 0.22 + 0.78 * Math.pow(Math.sin(Math.PI * u), 0.65);
          const angle = u * Math.PI * 2 * p.fundamentalCycles + p.phaseOffset + phaseShift;

          const f1 = Math.sin(angle - drift);
          const f2 = p.h2Weight * Math.sin(angle * 2.01 + drift * 0.72 + 0.4);
          const f3 = p.h3Weight * Math.sin(angle * 3.03 - drift * 1.35 + 1.1);
          const f5 = p.h5Weight * Math.cos(angle * 5.07 + drift * 1.85);
          const shimmer =
            p.hiResShimmer *
            Math.sin(angle * 8.13 - drift * 2.75) *
            (0.6 + 0.4 * Math.sin(u * Math.PI * 3 + t * 2.2));

          const normalized = (f1 + f2 + f3 + f5 + shimmer) / (1 + p.h2Weight + p.h3Weight + p.h5Weight + p.hiResShimmer);
          out[i] = midY - normalized * amp * edgeWindow;
        }
      } else {
        // Quiet 60Hz baseline hum on pause/stop
        const humAmp = state.mode === 'pause' ? Math.min(3.5, maxSpan * 0.08) : Math.min(1.6, maxSpan * 0.04);
        for (let i = 0; i < sampleCount; i += 1) {
          const u = i / (sampleCount - 1);
          const hum =
            Math.sin(u * Math.PI * 6 - t * 2.8) * 0.72 +
            Math.sin(u * Math.PI * 14 + t * 1.6) * 0.28;
          out[i] = midY - hum * humAmp;
        }
      }
      return out;
    };

    const drawGraticule = () => {
      const state = liveRef.current;
      const cols = state.variant === 'compact' ? 6 : 10;
      const rows = state.variant === 'compact' ? 2 : 4;

      // Deep CRT phosphor backing with subtle edge falloff
      const bgGrad = ctx.createRadialGradient(
        cssWidth * 0.5,
        cssHeight * 0.5,
        cssHeight * 0.1,
        cssWidth * 0.5,
        cssHeight * 0.5,
        Math.max(cssWidth, cssHeight) * 0.72,
      );
      bgGrad.addColorStop(0, '#041209');
      bgGrad.addColorStop(1, '#020704');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cssWidth, cssHeight);

      ctx.save();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(28, 92, 49, 0.42)';

      // Vertical divisions
      for (let c = 1; c < cols; c += 1) {
        const x = Math.round((c / cols) * cssWidth) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, cssHeight);
        ctx.stroke();
      }

      // Horizontal divisions
      for (let r = 1; r < rows; r += 1) {
        const y = Math.round((r / rows) * cssHeight) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(cssWidth, y);
        ctx.stroke();
      }

      // Center cross axes
      const cx = Math.round(cssWidth * 0.5) + 0.5;
      const cy = Math.round(cssHeight * 0.5) + 0.5;
      ctx.strokeStyle = 'rgba(51, 255, 102, 0.28)';
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(cssWidth, cy);
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, cssHeight);
      ctx.stroke();

      // Fine Tektronix calibration subdivision ticks along center axes
      if (state.variant !== 'compact') {
        const tickCountX = cols * 5;
        const tickCountY = rows * 4;
        ctx.strokeStyle = 'rgba(82, 184, 114, 0.34)';
        ctx.beginPath();
        for (let i = 1; i < tickCountX; i += 1) {
          const tx = Math.round((i / tickCountX) * cssWidth) + 0.5;
          ctx.moveTo(tx, cy - 3);
          ctx.lineTo(tx, cy + 3);
        }
        for (let i = 1; i < tickCountY; i += 1) {
          const ty = Math.round((i / tickCountY) * cssHeight) + 0.5;
          ctx.moveTo(cx - 3, ty);
          ctx.lineTo(cx + 3, ty);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    const strokeTrace = (
      points: Float32Array,
      strokeStyle: string,
      lineWidth: number,
      shadowBlur = 0,
      shadowColor = 'transparent',
      dashed = false,
    ) => {
      const count = points.length;
      if (count < 2) return;
      ctx.save();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (dashed) {
        ctx.setLineDash([6, 4]);
      }
      if (shadowBlur > 0) {
        ctx.shadowBlur = shadowBlur;
        ctx.shadowColor = shadowColor;
      }
      ctx.beginPath();
      for (let i = 0; i < count; i += 1) {
        const x = (i / (count - 1)) * cssWidth;
        const y = points[i];
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawHudLabels = () => {
      const state = liveRef.current;
      if (state.variant === 'compact') return;

      const fontSize = state.variant === 'screensaver' ? 11 : 10;
      ctx.save();
      ctx.font = `${fontSize}px "Share Tech Mono", ui-monospace, monospace`;
      ctx.textBaseline = 'top';

      const statusLabel =
        state.mode !== 'play'
          ? state.mode === 'pause'
            ? 'SIG: HOLD // 60HZ BASELINE'
            : 'SIG: STANDBY // 60HZ CARRIER'
          : state.muted
            ? 'SIG: ACTIVE [MUTED]'
            : `SIG: LOCKED // GAIN ${Math.round(state.volume)}%`;

      ctx.fillStyle =
        state.mode === 'play' && state.muted
          ? 'rgba(255, 176, 0, 0.88)'
          : 'rgba(82, 184, 114, 0.85)';
      ctx.fillText(statusLabel, 10, 8);

      // Top-right audio spec readout
      const metaParts: string[] = [];
      if (state.codec) metaParts.push(state.codec.toUpperCase());
      if (state.sampleRate && state.sampleRate > 0) {
        const khz = state.sampleRate / 1000;
        metaParts.push(`${Number.isInteger(khz) ? `${khz}.0` : khz.toFixed(1)}KHZ`);
      }
      if (state.bitrate) metaParts.push(state.bitrate.toUpperCase());
      const rightLabel = metaParts.length > 0 ? metaParts.join(' // ') : 'CH1 2.0V/DIV';

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(78, 138, 98, 0.9)';
      ctx.fillText(rightLabel, cssWidth - 10, 8);

      // Bottom calibration strip
      ctx.textBaseline = 'bottom';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(78, 138, 98, 0.78)';
      ctx.fillText('P39 PHOSPHOR // TB 10MS/DIV', 10, cssHeight - 7);

      if (state.duration > 0 && state.variant === 'screensaver') {
        const pct = Math.min(100, Math.max(0, Math.round((state.elapsedTime / state.duration) * 100)));
        ctx.textAlign = 'right';
        ctx.fillText(`SCAN ${String(pct).padStart(3, '0')}%`, cssWidth - 10, cssHeight - 7);
      }
      ctx.restore();
    };

    const renderFrame = (t: number, recordTrail: boolean) => {
      const state = liveRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      drawGraticule();

      const sampleCount = Math.max(80, Math.min(260, Math.round(cssWidth / 3)));
      const primaryPoints = sampleWaveform(sampleCount, t, false);
      const isMutedPlaying = state.mode === 'play' && state.muted;

      // Secondary reference harmonic channel for deck & screensaver depth
      if (state.mode === 'play' && state.variant !== 'compact') {
        const secondaryPoints = sampleWaveform(sampleCount, t, true);
        strokeTrace(
          secondaryPoints,
          isMutedPlaying
            ? 'rgba(199, 137, 22, 0.24)'
            : 'rgba(82, 184, 114, 0.26)',
          1.1,
          0,
          'transparent',
          false,
        );
      }

      // Phosphor persistence afterglow trails (clean ring buffer, zero muddy accumulation)
      if (state.crtEffectsEnabled && trailHistory.length > 0) {
        const trailLen = trailHistory.length;
        for (let idx = 0; idx < trailLen; idx += 1) {
          const alpha = ((idx + 1) / (trailLen + 1)) * (state.mode === 'play' ? 0.24 : 0.12);
          const color = isMutedPlaying
            ? `rgba(255, 176, 0, ${alpha.toFixed(3)})`
            : `rgba(51, 255, 102, ${alpha.toFixed(3)})`;
          strokeTrace(trailHistory[idx], color, 2.0);
        }
      }

      if (recordTrail) {
        trailHistory.push(primaryPoints);
        if (trailHistory.length > 4) {
          trailHistory.shift();
        }
      }

      // Main P39 cathode-ray beam: outer bloom + primary beam + hot phosphor core
      const mainWidth =
        state.variant === 'screensaver' ? 2.4 : state.variant === 'compact' ? 1.6 : 2.0;

      if (isMutedPlaying) {
        strokeTrace(
          primaryPoints,
          'rgba(255, 176, 0, 0.22)',
          mainWidth + 3,
          state.crtEffectsEnabled ? 8 : 0,
          'rgba(255, 176, 0, 0.35)',
          true,
        );
        strokeTrace(primaryPoints, '#FFB000', mainWidth, 0, 'transparent', true);
      } else if (state.mode === 'play') {
        if (state.crtEffectsEnabled) {
          strokeTrace(
            primaryPoints,
            'rgba(51, 255, 102, 0.22)',
            mainWidth + 4,
            10,
            'rgba(51, 255, 102, 0.45)',
          );
        }
        strokeTrace(primaryPoints, '#33FF66', mainWidth);
        strokeTrace(primaryPoints, '#9EF7B8', Math.max(0.8, mainWidth * 0.42));

        // Subtle CRT beam scan reticle point
        const scanU = (t * 0.28) % 1;
        const scanIdx = Math.min(
          primaryPoints.length - 1,
          Math.max(0, Math.round(scanU * (primaryPoints.length - 1))),
        );
        const dotX = scanU * cssWidth;
        const dotY = primaryPoints[scanIdx];
        ctx.save();
        ctx.fillStyle = '#D8FFE3';
        if (state.crtEffectsEnabled) {
          ctx.shadowBlur = 10;
          ctx.shadowColor = '#33FF66';
        }
        ctx.beginPath();
        ctx.arc(dotX, dotY, state.variant === 'compact' ? 2 : 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        // Quiet 60Hz baseline hum
        strokeTrace(
          primaryPoints,
          state.mode === 'pause' ? 'rgba(82, 184, 114, 0.72)' : 'rgba(78, 138, 98, 0.6)',
          1.4,
          state.crtEffectsEnabled ? 5 : 0,
          'rgba(51, 255, 102, 0.25)',
        );
      }

      drawHudLabels();
    };

    const stopLoop = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const shouldAnimate = () => {
      if (reducedMotion) return false;
      if (typeof document !== 'undefined' && document.hidden) return false;
      const state = liveRef.current;
      // When idle and CRT effects are disabled, render crisp static baseline without spinning rAF
      if (state.mode !== 'play' && !state.crtEffectsEnabled) return false;
      return true;
    };

    const tick = (nowMs: number) => {
      if (!shouldAnimate()) {
        rafId = null;
        return;
      }

      const state = liveRef.current;
      // Throttle idle baseline hum to ~20fps; run active playback smoothly at display rate (up to 60fps)
      const minDeltaMs = state.mode === 'play' ? 16 : 50;
      const deltaMs = lastFrameMs > 0 ? Math.min(100, nowMs - lastFrameMs) : minDeltaMs;

      if (deltaMs >= minDeltaMs || lastFrameMs === 0) {
        lastFrameMs = nowMs;
        phaseClock += deltaMs / 1000;
        renderFrame(phaseClock, true);
      }

      rafId = requestAnimationFrame(tick);
    };

    const syncLoopState = () => {
      if (shouldAnimate()) {
        if (rafId === null) {
          lastFrameMs = 0;
          rafId = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
        trailHistory = [];
        // Crisp static trace snapshot (deterministic using elapsedTime)
        renderFrame(liveRef.current.elapsedTime * 0.5, false);
      }
    };

    redrawStaticRef.current = () => {
      if (!shouldAnimate()) {
        renderFrame(liveRef.current.elapsedTime * 0.5, false);
      }
    };

    resizeCanvas();
    if (canvas.width > 0 && canvas.height > 0) {
      renderFrame(
        shouldAnimate() ? phaseClock : liveRef.current.elapsedTime * 0.5,
        false,
      );
    }
    syncLoopState();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (resizeCanvas()) {
          renderFrame(
            shouldAnimate() ? phaseClock : liveRef.current.elapsedTime * 0.5,
            false,
          );
        }
      });
      resizeObserver.observe(container);
    }

    const onVisibilityChange = () => {
      syncLoopState();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      stopLoop();
      redrawStaticRef.current = null;
      resizeObserver?.disconnect();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [reducedMotion, mode, crtEffectsEnabled, variant]);

  // Refresh static snapshot when telemetry props change while rAF is paused (e.g. reduced motion)
  useEffect(() => {
    redrawStaticRef.current?.();
  }, [elapsedTime, duration, volume, muted, trackId, sampleRate, bitrate, codec]);

  const ariaLabel =
    mode === 'play'
      ? muted
        ? 'Audio telemetry oscilloscope: active playback, audio muted'
        : `Audio telemetry oscilloscope: active playback at ${Math.round(volume)}% volume`
      : mode === 'pause'
        ? 'Audio telemetry oscilloscope: playback paused, 60 hertz standby carrier'
        : 'Audio telemetry oscilloscope: playback stopped, quiet baseline';

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      className={`relative w-full overflow-hidden rounded-[3px] border border-[#1C5C31] bg-[#020804] shadow-[inset_0_0_24px_rgba(0,0,0,0.85)] ${VARIANT_HEIGHT_CLASS[variant]} ${className}`.trim()}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 block h-full w-full"
      />
    </div>
  );
};
