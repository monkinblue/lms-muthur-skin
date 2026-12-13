// ============================================================================
// MU-TH-UR 6000 // Lightweight URL Query Parameter Helpers
// Kept separate from demoMock.ts so live LMS bundles never download demo SVGs.
// ============================================================================

export const DEMO_INITIAL_PLAYER_ID = '02:19:79:00:00:01';

/**
 * Checks whether `?demo=1`, `?demo=true`, or `?demo=yes` is explicitly present.
 * Default skin behavior is ALWAYS live same-origin `/jsonrpc.js` unless opted in.
 */
export function isDemoQueryParamEnabled(search?: string): boolean {
  const query =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!query) return false;
  try {
    const params = new URLSearchParams(query);
    const val = params.get('demo')?.trim().toLowerCase();
    return val === '1' || val === 'true' || val === 'yes';
  } catch {
    return false;
  }
}

/**
 * Reads an optional `?player=<id>` startup parameter (used for cross-skin
 * quick-switching and direct deep-linking to a specific LMS player).
 */
export function getPlayerQueryParam(search?: string): string | null {
  const query =
    search !== undefined
      ? search
      : typeof window !== 'undefined'
        ? window.location.search
        : '';
  if (!query) return null;
  try {
    const params = new URLSearchParams(query);
    const val = params.get('player')?.trim();
    return val && val.length > 0 ? val : null;
  } catch {
    return null;
  }
}
