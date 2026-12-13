// ============================================================================
// MU-TH-UR 6000 // Opt-In 1979 Web Audio Terminal Foley Synthesizer
// Zero external audio files, 100% SSR/Node safe, strictly opt-in via preferences.
// ============================================================================

export type FoleyKind = 'keypress' | 'confirm' | 'tab' | 'alert' | 'boot' | 'relay';

type WebAudioCtor = typeof AudioContext;

let sharedAudioCtx: AudioContext | null = null;

function resolveAudioContextCtor(): WebAudioCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: WebAudioCtor;
    webkitAudioContext?: WebAudioCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

function getAudioContext(): AudioContext | null {
  const Ctor = resolveAudioContextCtor();
  if (!Ctor) return null;
  try {
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  options: {
    startOffset: number;
    duration: number;
    freqStart: number;
    freqEnd?: number;
    type?: OscillatorType;
    gain: number;
  },
): void {
  const now = ctx.currentTime + options.startOffset;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = options.type ?? 'square';
  osc.frequency.setValueAtTime(options.freqStart, now);
  if (options.freqEnd !== undefined && options.freqEnd !== options.freqStart) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, options.freqEnd),
      now + options.duration,
    );
  }

  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(options.gain, now + Math.min(0.006, options.duration * 0.25));
  amp.gain.exponentialRampToValueAtTime(0.0001, now + options.duration);

  osc.connect(amp);
  amp.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + options.duration + 0.01);
}

/**
 * Synthesizes a subtle, low-volume 1979 CRT mainframe foley sound synchronously
 * within a user gesture handler. Always no-ops cleanly in SSR/Node or when
 * `enabled` is false.
 */
export function playTerminalFoley(kind: FoleyKind, enabled = true): boolean {
  if (!enabled) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    switch (kind) {
      case 'keypress':
        // Crisp damped IBM-style electromechanical key click
        scheduleTone(ctx, {
          startOffset: 0,
          duration: 0.022,
          freqStart: 1320,
          freqEnd: 460,
          type: 'triangle',
          gain: 0.028,
        });
        break;
      case 'tab':
        // Dual-step CRT bank switch tick
        scheduleTone(ctx, {
          startOffset: 0,
          duration: 0.028,
          freqStart: 880,
          freqEnd: 1120,
          type: 'square',
          gain: 0.018,
        });
        break;
      case 'relay':
        // Mechanical tape-transport solenoid snap
        scheduleTone(ctx, {
          startOffset: 0,
          duration: 0.018,
          freqStart: 320,
          freqEnd: 140,
          type: 'triangle',
          gain: 0.036,
        });
        scheduleTone(ctx, {
          startOffset: 0.024,
          duration: 0.024,
          freqStart: 740,
          freqEnd: 620,
          type: 'sine',
          gain: 0.02,
        });
        break;
      case 'confirm':
        // Classic MU-TH-UR 2-tone affirmative telemetry chirp
        scheduleTone(ctx, {
          startOffset: 0,
          duration: 0.045,
          freqStart: 920,
          type: 'sine',
          gain: 0.026,
        });
        scheduleTone(ctx, {
          startOffset: 0.055,
          duration: 0.065,
          freqStart: 1380,
          type: 'sine',
          gain: 0.024,
        });
        break;
      case 'alert':
        // Restrained two-pulse amber warning tone
        scheduleTone(ctx, {
          startOffset: 0,
          duration: 0.065,
          freqStart: 540,
          freqEnd: 420,
          type: 'sawtooth',
          gain: 0.02,
        });
        scheduleTone(ctx, {
          startOffset: 0.085,
          duration: 0.07,
          freqStart: 420,
          freqEnd: 340,
          type: 'sawtooth',
          gain: 0.018,
        });
        break;
      case 'boot':
        // Brief ascending mainframe POST lock tone
        scheduleTone(ctx, {
          startOffset: 0,
          duration: 0.05,
          freqStart: 660,
          type: 'sine',
          gain: 0.02,
        });
        scheduleTone(ctx, {
          startOffset: 0.06,
          duration: 0.05,
          freqStart: 880,
          type: 'sine',
          gain: 0.02,
        });
        scheduleTone(ctx, {
          startOffset: 0.12,
          duration: 0.09,
          freqStart: 1320,
          type: 'sine',
          gain: 0.022,
        });
        break;
    }
    return true;
  } catch {
    return false;
  }
}

/** Closes any cached Web Audio context (useful for clean shutdown/tests). */
export function disposeTerminalFoley(): void {
  if (sharedAudioCtx) {
    const ctx = sharedAudioCtx;
    sharedAudioCtx = null;
    try {
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}
