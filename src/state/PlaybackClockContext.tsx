import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MutableRefObject,
} from 'react';
import { sampleSeekClock, type SeekClockState } from '../lms/seekInterpolation';

const SEEK_TICK_MS = 250;

export interface PlaybackClockContextValue {
  elapsedTime: number;
}

const PlaybackClockContext = createContext<PlaybackClockContextValue | null>(null);

export interface PlaybackClockProviderProps {
  seekClockRef: MutableRefObject<SeekClockState>;
  /** True only when playback is active AND connection is healthy (not error/auth_error). */
  ticking: boolean;
  /** Bumped on every heartbeat reconciliation, seek, track change, or reset. */
  clockVersion: number;
  children: React.ReactNode;
}

/**
 * Isolated 4 Hz playback clock provider so ticking `elapsedTime` ONLY re-renders
 * time-displaying consumers (`TransportBar`, `CommandView` timecode, `ScreensaverTelemetry`)
 * instead of triggering a whole-tree re-render via `LmsContext`.
 */
export const PlaybackClockProvider: React.FC<PlaybackClockProviderProps> = ({
  seekClockRef,
  ticking,
  clockVersion,
  children,
}) => {
  const [elapsedTime, setElapsedTime] = useState<number>(() =>
    sampleSeekClock(seekClockRef.current, Date.now()),
  );

  // Snap immediately whenever LMS heartbeat, seek, or mode switch updates the clock state
  useEffect(() => {
    setElapsedTime(sampleSeekClock(seekClockRef.current, Date.now()));
  }, [seekClockRef, clockVersion, ticking]);

  // 4 Hz interpolation ticker — paused when stopped/paused, tab hidden, or offline/auth_error
  useEffect(() => {
    if (!ticking) return;

    const sample = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      setElapsedTime(sampleSeekClock(seekClockRef.current, Date.now()));
    };

    const interval = setInterval(sample, SEEK_TICK_MS);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        sample();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [seekClockRef, ticking]);

  const value = useMemo<PlaybackClockContextValue>(() => ({ elapsedTime }), [elapsedTime]);

  return (
    <PlaybackClockContext.Provider value={value}>{children}</PlaybackClockContext.Provider>
  );
};

export function usePlaybackClock(): PlaybackClockContextValue {
  const ctx = useContext(PlaybackClockContext);
  if (!ctx) {
    throw new Error('usePlaybackClock() must be used inside <LmsProvider>');
  }
  return ctx;
}
