import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Terminal, X } from 'lucide-react';
import { useLms } from '@/state';

export interface InquiryPaletteDialogProps {
  open: boolean;
  onClose: () => void;
}

interface InquiryHint {
  syntax: string;
  description: string;
  example: string;
}

const INQUIRY_HINTS: InquiryHint[] = [
  { syntax: 'PLAY <query>', description: 'Search vault & play best match', example: 'PLAY Vangelis' },
  { syntax: 'SYNC ALL', description: 'Sync all connected rooms to active leader', example: 'SYNC ALL' },
  { syntax: 'UNSYNC ALL', description: 'Dissolve all multi-room sync groups', example: 'UNSYNC ALL' },
  { syntax: 'PRESET <name>', description: 'Recall a saved local room sync preset', example: 'PRESET ' },
  { syntax: 'SLEEP <min>', description: 'Arm sleep timer in minutes (0 or OFF cancels)', example: 'SLEEP 30' },
  { syntax: 'GAIN <0-100>', description: 'Set room or synced group output volume', example: 'GAIN 55' },
  { syntax: 'MUTE', description: 'Toggle mute (group-aware when synced)', example: 'MUTE' },
  { syntax: 'TELEMETRY', description: 'Engage full-screen live oscilloscope display', example: 'TELEMETRY' },
  { syntax: 'CLI <raw>', description: 'Execute raw LMS JSON-RPC CLI command', example: 'CLI status 0 5' },
];

/**
 * Nostromo `INQUIRY>` Command Palette — native `<dialog>` opened by `/` or `:`
 * (or the `[INQUIRY]` header button). Follows Modern Web Guidance (`dialog` +
 * `light-dismiss-a-dialog`): `showModal()`, `closedby="any"` with pointer-bounds
 * fallback for browsers lacking `closedBy`, `aria-labelledby`, and `returnValue` reset.
 */
export const InquiryPaletteDialog: React.FC<InquiryPaletteDialogProps> = ({ open, onClose }) => {
  const {
    activePlayer,
    activeGroup,
    preferences,
    searchLibrary,
    queueTrack,
    queueAlbum,
    queueArtist,
    queuePlaylist,
    groupAllRooms,
    ungroupAllRooms,
    applyRoomPreset,
    setSleepTimer,
    setVolume,
    setGroupMasterVolume,
    setMute,
    setGroupMute,
    engageScreensaver,
    executeCli,
    pushLog,
    triggerFoley,
  } = useLms();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const headingId = useId();
  const [query, setQuery] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      setQuery('');
      setFeedback(null);
      setBusy(false);
      if (!dialog.open) {
        dialog.returnValue = '';
        dialog.showModal();
      }
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 0);
    } else if (dialog.open) {
      dialog.close('close');
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onCloseRef.current();
    };

    dialog.addEventListener('close', handleClose);

    // Fallback backdrop light-dismiss for browsers without native `closedby="any"` (Safari)
    let cleanupFallback: (() => void) | undefined;
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close('backdrop');
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
      cleanupFallback = () => {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      cleanupFallback?.();
    };
  }, []);

  const filteredHints = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return INQUIRY_HINTS;
    const firstWord = q.split(/\s+/)[0];
    return INQUIRY_HINTS.filter(
      (h) =>
        h.syntax.toLowerCase().includes(firstWord) ||
        h.description.toLowerCase().includes(q),
    );
  }, [query]);

  const closePalette = () => {
    dialogRef.current?.close('done');
  };

  const executeInquiry = async (rawLine: string) => {
    const trimmed = rawLine.trim();
    if (!trimmed || busy) return;

    const upper = trimmed.toUpperCase();
    const spaceIdx = trimmed.indexOf(' ');
    const verb = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toUpperCase();
    const rest = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

    setBusy(true);
    setFeedback(null);

    try {
      if (upper === 'SYNC ALL' || verb === 'SYNCALL') {
        triggerFoley('confirm');
        await groupAllRooms();
        closePalette();
        return;
      }

      if (upper === 'UNSYNC ALL' || verb === 'UNSYNCALL') {
        triggerFoley('confirm');
        await ungroupAllRooms();
        closePalette();
        return;
      }

      if (verb === 'MUTE') {
        if (!activePlayer) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'NO ACTIVE PLAYER AVAILABLE' });
          return;
        }
        triggerFoley('relay');
        if (activeGroup && activeGroup.isGroup && activeGroup.members.length > 1) {
          await setGroupMute(
            activeGroup.members.map((m) => m.id),
            !activeGroup.allMuted,
          );
        } else {
          await setMute('toggle');
        }
        closePalette();
        return;
      }

      if (verb === 'TELEMETRY' || verb === 'SCREENSAVER') {
        triggerFoley('confirm');
        closePalette();
        window.setTimeout(() => {
          engageScreensaver();
        }, 30);
        return;
      }

      if (verb === 'SLEEP') {
        if (!activePlayer) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'NO ACTIVE PLAYER AVAILABLE' });
          return;
        }
        const arg = rest.toUpperCase();
        if (!arg || arg === 'OFF' || arg === 'CANCEL' || arg === '0') {
          triggerFoley('confirm');
          await setSleepTimer(0);
          closePalette();
          return;
        }
        const mins = Number(arg);
        if (!Number.isFinite(mins) || mins < 0 || mins > 720) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'USAGE: SLEEP <0-720 MINUTES> OR SLEEP OFF' });
          return;
        }
        triggerFoley('confirm');
        await setSleepTimer(Math.round(mins * 60));
        closePalette();
        return;
      }

      if (verb === 'GAIN' || verb === 'VOL' || verb === 'VOLUME') {
        if (!activePlayer) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'NO ACTIVE PLAYER AVAILABLE' });
          return;
        }
        const level = Number(rest.replace(/%$/, ''));
        if (!rest || !Number.isFinite(level) || level < 0 || level > 100) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'USAGE: GAIN <0-100>' });
          return;
        }
        const clamped = Math.round(level);
        triggerFoley('confirm');
        if (activeGroup && activeGroup.isGroup && activeGroup.members.length > 1) {
          const base = Object.fromEntries(
            activeGroup.members.filter((m) => !m.muted).map((m) => [m.id, m.volume]),
          );
          if (Object.keys(base).length > 0) {
            await setGroupMasterVolume(base, clamped);
          } else {
            await setVolume(clamped);
          }
        } else {
          await setVolume(clamped);
        }
        pushLog('success', 'INQUIRY', `Output gain set to ${clamped}%`, { toast: true });
        closePalette();
        return;
      }

      if (verb === 'PRESET') {
        if (!rest) {
          triggerFoley('alert');
          setFeedback({
            tone: 'error',
            text:
              preferences.roomPresets.length > 0
                ? `AVAILABLE PRESETS: ${preferences.roomPresets.map((p) => p.name).join(', ')}`
                : 'NO LOCAL ROOM PRESETS SAVED YET',
          });
          return;
        }
        const qLower = rest.toLowerCase();
        const match =
          preferences.roomPresets.find((p) => p.name.toLowerCase() === qLower) ??
          preferences.roomPresets.find((p) => p.name.toLowerCase().startsWith(qLower)) ??
          preferences.roomPresets.find((p) => p.name.toLowerCase().includes(qLower));
        if (!match) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: `NO PRESET MATCHED "${rest.toUpperCase()}"` });
          return;
        }
        triggerFoley('confirm');
        await applyRoomPreset(match.id);
        closePalette();
        return;
      }

      if (verb === 'PLAY') {
        if (!rest) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'USAGE: PLAY <TRACK, ALBUM, ARTIST, OR PLAYLIST>' });
          return;
        }
        if (!activePlayer) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'NO ACTIVE PLAYER AVAILABLE' });
          return;
        }
        const res = await searchLibrary(rest, 10);
        if (res.albums.length > 0) {
          triggerFoley('confirm');
          await queueAlbum(res.albums[0].id, 'load');
          closePalette();
          return;
        }
        if (res.tracks.length > 0) {
          triggerFoley('confirm');
          await queueTrack(res.tracks[0].id, 'load');
          closePalette();
          return;
        }
        if (res.artists.length > 0) {
          triggerFoley('confirm');
          await queueArtist(res.artists[0].id, 'load');
          closePalette();
          return;
        }
        if (res.playlists.length > 0) {
          triggerFoley('confirm');
          await queuePlaylist(res.playlists[0].id, 'load');
          closePalette();
          return;
        }
        triggerFoley('alert');
        setFeedback({ tone: 'error', text: `ZERO VAULT MATCHES FOR "${rest.toUpperCase()}"` });
        return;
      }

      if (verb === 'CLI') {
        if (!rest) {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: 'USAGE: CLI <RAW LMS COMMAND>' });
          return;
        }
        const entry = await executeCli(rest);
        if (entry.ok) {
          triggerFoley('confirm');
          pushLog('success', 'CLI', `Executed "${rest}" (${entry.durationMs}ms)`, { toast: true });
          closePalette();
        } else {
          triggerFoley('alert');
          setFeedback({ tone: 'error', text: entry.error || 'CLI EXECUTION FAILED' });
        }
        return;
      }

      triggerFoley('alert');
      setFeedback({
        tone: 'error',
        text: `UNRECOGNIZED DIRECTIVE "${verb}". TRY: PLAY, SYNC ALL, UNSYNC ALL, PRESET, SLEEP, GAIN, MUTE, TELEMETRY, OR CLI.`,
      });
    } catch (err) {
      triggerFoley('alert');
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-labelledby={headingId}
      className="muthur-dialog w-[min(38rem,calc(100%-1.5rem))] p-0 text-p39-bright"
    >
      <div className="flex items-center justify-between gap-3 border-b border-p39-border bg-crt-panel-elev px-4 py-3">
        <div className="flex items-center gap-2">
          <Terminal className="h-4 w-4 text-p39-primary" aria-hidden={true} />
          <h1
            id={headingId}
            className="font-display text-sm font-bold tracking-[0.18em] text-p39-primary uppercase"
          >
            MU-TH-UR 6000 // INQUIRY&gt; COMMAND PALETTE
          </h1>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close('close')}
          aria-label="Close inquiry command palette"
          className="muthur-btn muthur-btn-ghost flex h-8 w-8 items-center justify-center p-0"
        >
          <X className="h-4 w-4" aria-hidden={true} />
        </button>
      </div>

      <div className="space-y-3 p-4 text-xs">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void executeInquiry(query);
          }}
          className="flex items-center gap-2"
        >
          <label
            htmlFor="muthur-inquiry-input"
            className="shrink-0 font-display text-sm font-bold tracking-wider text-p39-primary"
          >
            INQUIRY&gt;
          </label>
          <input
            ref={inputRef}
            id="muthur-inquiry-input"
            type="text"
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setFeedback(null);
            }}
            placeholder="PLAY <QUERY> | GAIN 55 | SYNC ALL | SLEEP 30 | CLI ..."
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            className="muthur-input min-w-0 flex-1 px-3 py-2 font-mono text-xs"
          />
          <button
            type="submit"
            disabled={!query.trim() || busy}
            className="muthur-btn muthur-btn-primary inline-flex shrink-0 items-center gap-1 px-3 py-2 text-xs font-semibold uppercase"
          >
            <CornerDownLeft className="h-3.5 w-3.5" aria-hidden={true} />
            {busy ? '...' : 'EXEC'}
          </button>
        </form>

        {feedback && (
          <div
            role="alert"
            className={`border px-3 py-2 text-[11px] ${
              feedback.tone === 'error'
                ? 'border-[#FF3318]/80 bg-[#400C08]/90 text-[#FF8A75]'
                : 'border-p39-border bg-crt-panel-elev text-p39-bright'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Saved room presets quick-recall row */}
        {preferences.roomPresets.length > 0 && (
          <div className="space-y-1">
            <div className="text-[10px] font-semibold tracking-widest text-p39-muted uppercase">
              SAVED PRESETS
            </div>
            <div className="flex flex-wrap gap-1.5">
              {preferences.roomPresets.slice(0, 6).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => void executeInquiry(`PRESET ${preset.name}`)}
                  className="muthur-btn muthur-btn-amber px-2 py-1 text-[10px] font-semibold uppercase"
                >
                  PRESET {preset.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Directive Reference / Quick Fill */}
        <div className="space-y-1">
          <div className="text-[10px] font-semibold tracking-widest text-p39-muted uppercase">
            MAINFRAME DIRECTIVES (CLICK TO POPULATE OR RUN)
          </div>
          <ul className="muthur-scroll max-h-60 divide-y divide-p39-border/40 border border-p39-border/70 bg-crt-bg">
            {filteredHints.map((hint) => {
              const isImmediate =
                hint.syntax === 'SYNC ALL' ||
                hint.syntax === 'UNSYNC ALL' ||
                hint.syntax === 'MUTE' ||
                hint.syntax === 'TELEMETRY';
              return (
                <li key={hint.syntax}>
                  <button
                    type="button"
                    onClick={() => {
                      if (isImmediate) {
                        void executeInquiry(hint.example);
                      } else {
                        triggerFoley('keypress');
                        setQuery(
                          hint.syntax.startsWith('PRESET')
                            ? 'PRESET '
                            : `${hint.syntax.split(' ')[0]} `,
                        );
                        inputRef.current?.focus();
                      }
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-crt-panel-elev focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-p39-primary"
                  >
                    <code className="font-mono text-xs font-semibold text-p39-primary">
                      {hint.syntax}
                    </code>
                    <span className="truncate text-[11px] text-p39-secondary">
                      {hint.description}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-p39-border bg-crt-bg px-4 py-2 text-[10px] text-p39-muted uppercase">
        <span>SHORTCUT: PRESS / OR : ANYWHERE ON DECK</span>
        <span>ESC TO ABORT</span>
      </div>
    </dialog>
  );
};
