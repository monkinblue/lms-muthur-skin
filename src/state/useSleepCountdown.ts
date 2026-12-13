import { useEffect, useState } from 'react';

/**
 * Shared 1 Hz countdown hook that smoothly interpolates LMS `sleepRemainingSec`
 * between status polls across TopTelemetryBar, TerminalOpsView, and ScreensaverTelemetry.
 */
export function useSleepCountdown(
  baseSleepSec: number | undefined,
  baseUpdatedAt: number | undefined,
  active = true,
): number {
  const [remaining, setRemaining] = useState<number>(0);

  useEffect(() => {
    const base = baseSleepSec ?? 0;
    const anchor = baseUpdatedAt ?? Date.now();
    if (!active || base <= 0) {
      setRemaining(0);
      return;
    }

    const compute = () => {
      const elapsed = Math.max(0, Math.floor((Date.now() - anchor) / 1000));
      return Math.max(0, Math.round(base) - elapsed);
    };

    setRemaining(compute());
    const timer = window.setInterval(() => {
      setRemaining(compute());
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [baseSleepSec, baseUpdatedAt, active]);

  return remaining;
}
