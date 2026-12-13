import type { MuthurPreferences, PhosphorProfile, RoomPreset } from '../lms/types';

export const PREFERENCES_STORAGE_KEY = 'muthur6000.preferences.v1';

export const DEFAULT_PREFERENCES: MuthurPreferences = {
  crtEffects: true,
  bezelFrame: true,
  phosphorArt: true,
  phosphorProfile: 'green',
  terminalFoley: false,
  bootSequence: true,
  screensaverEnabled: true,
  screensaverTimeoutSec: 60,
  roomPresets: [],
  lastPlayerId: null,
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Storage disabled (e.g. private browsing / sandbox)
  }
  return null;
}

function sanitizeRoomPreset(raw: unknown): RoomPreset | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const leaderId = typeof obj.leaderId === 'string' ? obj.leaderId.trim() : '';
  const memberIds = Array.isArray(obj.memberIds)
    ? obj.memberIds.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

  if (!id || !name || !leaderId || memberIds.length === 0) return null;

  let memberVolumes: Record<string, number> | undefined;
  if (
    typeof obj.memberVolumes === 'object' &&
    obj.memberVolumes !== null &&
    !Array.isArray(obj.memberVolumes)
  ) {
    const cleanVols: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj.memberVolumes as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        cleanVols[k] = Math.max(0, Math.min(100, Math.round(v)));
      }
    }
    if (Object.keys(cleanVols).length > 0) {
      memberVolumes = cleanVols;
    }
  }

  return {
    id,
    name,
    leaderId,
    memberIds,
    ...(memberVolumes ? { memberVolumes } : {}),
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
  };
}

export function normalizePreferences(raw: unknown): MuthurPreferences {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_PREFERENCES, roomPresets: [] };
  }
  const obj = raw as Record<string, unknown>;
  const timeoutRaw =
    typeof obj.screensaverTimeoutSec === 'number' && Number.isFinite(obj.screensaverTimeoutSec)
      ? Math.round(obj.screensaverTimeoutSec)
      : DEFAULT_PREFERENCES.screensaverTimeoutSec;
  const screensaverTimeoutSec = Math.max(10, Math.min(3600, timeoutRaw));

  const roomPresets = Array.isArray(obj.roomPresets)
    ? obj.roomPresets.map(sanitizeRoomPreset).filter((p): p is RoomPreset => p !== null)
    : [];

  const rawProfile = obj.phosphorProfile;
  const phosphorProfile: PhosphorProfile =
    rawProfile === 'amber' || rawProfile === 'white' || rawProfile === 'green'
      ? rawProfile
      : DEFAULT_PREFERENCES.phosphorProfile;

  return {
    crtEffects:
      typeof obj.crtEffects === 'boolean' ? obj.crtEffects : DEFAULT_PREFERENCES.crtEffects,
    bezelFrame:
      typeof obj.bezelFrame === 'boolean' ? obj.bezelFrame : DEFAULT_PREFERENCES.bezelFrame,
    phosphorArt:
      typeof obj.phosphorArt === 'boolean' ? obj.phosphorArt : DEFAULT_PREFERENCES.phosphorArt,
    phosphorProfile,
    terminalFoley:
      typeof obj.terminalFoley === 'boolean'
        ? obj.terminalFoley
        : DEFAULT_PREFERENCES.terminalFoley,
    bootSequence:
      typeof obj.bootSequence === 'boolean' ? obj.bootSequence : DEFAULT_PREFERENCES.bootSequence,
    screensaverEnabled:
      typeof obj.screensaverEnabled === 'boolean'
        ? obj.screensaverEnabled
        : DEFAULT_PREFERENCES.screensaverEnabled,
    screensaverTimeoutSec,
    roomPresets,
    lastPlayerId:
      typeof obj.lastPlayerId === 'string' && obj.lastPlayerId.trim().length > 0
        ? obj.lastPlayerId.trim()
        : null,
  };
}

export function loadPreferences(storage?: StorageLike | null): MuthurPreferences {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) {
    return { ...DEFAULT_PREFERENCES, roomPresets: [] };
  }
  try {
    const raw = store.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_PREFERENCES, roomPresets: [] };
    }
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFERENCES, roomPresets: [] };
  }
}

export function savePreferences(
  prefs: MuthurPreferences,
  storage?: StorageLike | null,
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or security errors
  }
}

export function updatePreferences(
  current: MuthurPreferences,
  patch: Partial<MuthurPreferences>,
  storage?: StorageLike | null,
): MuthurPreferences {
  const next = normalizePreferences({
    ...current,
    ...patch,
  });
  savePreferences(next, storage);
  return next;
}
