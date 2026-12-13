import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XOctagon } from 'lucide-react';
import { useLms } from '@/state';
import type { StatusLogLevel } from '@/lms/types';

function levelStyles(level: StatusLogLevel): {
  border: string;
  bg: string;
  text: string;
  badge: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
} {
  switch (level) {
    case 'error':
      return {
        border: 'border-[#FF3318]/80',
        bg: 'bg-[#400C08]/95',
        text: 'text-[#FF8A75]',
        badge: 'text-[#FF6247]',
        Icon: XOctagon,
      };
    case 'warn':
      return {
        border: 'border-[#FFB000]/80',
        bg: 'bg-[#361C04]/95',
        text: 'text-[#FFE48F]',
        badge: 'text-[#FFB000]',
        Icon: AlertTriangle,
      };
    case 'success':
      return {
        border: 'border-p39-primary/70',
        bg: 'bg-crt-panel-elev/95',
        text: 'text-p39-bright',
        badge: 'text-p39-primary',
        Icon: CheckCircle2,
      };
    default:
      return {
        border: 'border-p39-border',
        bg: 'bg-crt-panel/95',
        text: 'text-p39-bright',
        badge: 'text-p39-secondary',
        Icon: Info,
      };
  }
}

/**
 * Centralized polite live-region toast announcer.
 * Per Modern Web Guidance, there is exactly ONE centralized aria-live="polite"
 * region for transient toast/status updates, raised cleanly above TransportBar on mobile.
 */
export const ToastAnnouncer: React.FC = () => {
  const { toasts, dismissToast } = useLms();

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      aria-relevant="additions text"
      className="pointer-events-none fixed bottom-56 right-3 z-40 flex w-[min(22rem,calc(100%-1.5rem))] flex-col gap-2 sm:bottom-44 sm:right-8"
      style={{
        marginBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {toasts.map((toast) => {
        const { border, bg, text, badge, Icon } = levelStyles(toast.level);
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 border px-3 py-2 shadow-[0_6px_22px_rgba(0,0,0,0.75)] backdrop-blur-xs ${border} ${bg}`}
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${badge}`} aria-hidden={true} />
            <div className="min-w-0 flex-1 text-xs leading-snug">
              <div className={`font-semibold tracking-wider uppercase ${badge}`}>
                [{toast.source}]
              </div>
              <div className={`mt-0.5 break-words ${text}`}>{toast.message}</div>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label={`Dismiss ${toast.source} notification`}
              className="muthur-btn muthur-btn-ghost -mr-1 -mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center p-0"
            >
              <X className="h-3.5 w-3.5" aria-hidden={true} />
            </button>
          </div>
        );
      })}
    </div>
  );
};
