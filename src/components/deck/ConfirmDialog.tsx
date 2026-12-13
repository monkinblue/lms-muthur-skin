import React, { useEffect, useId, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'amber';
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Strictly native <dialog> confirmation modal per Modern Web Guidance (#5):
 * - Opened via showModal(), closed via native form method="dialog" or dialog.close()
 * - aria-labelledby pointing to <h1>
 * - autoFocus placed on the SAFE action (Cancel) for destructive confirmations
 * - Reads dialog.returnValue on native 'close' event and immediately resets returnValue = ''
 * - No role="dialog", no aria-modal, no manual Escape handler, no body scroll lock hacks
 */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  detail,
  confirmLabel = 'CONFIRM',
  cancelLabel = 'CANCEL',
  tone = 'danger',
  onConfirm,
  onCancel,
}) => {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const headingId = useId();
  const descId = useId();

  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.returnValue = '';
        dialog.showModal();
        // Ensure safe action (Cancel) holds focus when opened repeatedly
        cancelBtnRef.current?.focus();
      }
    } else if (dialog.open) {
      dialog.close('dismiss');
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      const outcome = dialog.returnValue;
      dialog.returnValue = '';
      if (outcome === 'confirm') {
        onConfirmRef.current();
      } else {
        onCancelRef.current();
      }
    };

    dialog.addEventListener('close', handleClose);
    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, []);

  const isDanger = tone === 'danger';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      aria-describedby={descId}
      className={`muthur-dialog ${
        isDanger ? 'muthur-dialog-danger' : 'muthur-dialog-amber'
      } w-[min(30rem,calc(100%-2rem))] p-0 text-p39-bright`}
    >
      <div
        className={`flex items-center gap-2.5 border-b px-4 py-3 ${
          isDanger
            ? 'border-[#FF3318]/60 bg-[#400C08]/85 text-[#FF6247]'
            : 'border-[#FFB000]/60 bg-[#361C04]/85 text-[#FFB000]'
        }`}
      >
        <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden={true} />
        <h1 id={headingId} className="font-display text-base font-bold tracking-widest uppercase">
          {title}
        </h1>
      </div>

      <div id={descId} className="space-y-2.5 px-4 py-4 text-sm leading-relaxed">
        <p className="text-p39-bright">{message}</p>
        {detail && (
          <p className="border-l-2 border-p39-border pl-3 text-xs text-p39-secondary">{detail}</p>
        )}
      </div>

      <form
        method="dialog"
        className="flex flex-wrap items-center justify-end gap-2.5 border-t border-p39-border/70 bg-crt-bg px-4 py-3"
      >
        <button
          ref={cancelBtnRef}
          type="submit"
          value="cancel"
          autoFocus
          className="muthur-btn muthur-btn-primary px-4 py-2 text-xs font-semibold tracking-wider uppercase"
        >
          [{cancelLabel}]
        </button>
        <button
          type="submit"
          value="confirm"
          className={`muthur-btn px-4 py-2 text-xs font-semibold tracking-wider uppercase ${
            isDanger ? 'muthur-btn-danger' : 'muthur-btn-amber'
          }`}
        >
          [{confirmLabel}]
        </button>
      </form>
    </dialog>
  );
};
