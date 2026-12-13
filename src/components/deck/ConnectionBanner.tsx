import React, { useEffect, useState } from 'react';
import { AlertTriangle, Cpu, LogIn, Radio, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { useLms } from '@/state';

function isAuthErrorMessage(error: string | null): boolean {
  if (!error) return false;
  return /\b401\b|\b403\b|unauthorized|forbidden|auth/i.test(error);
}

export const ConnectionBanner: React.FC = () => {
  const {
    connectionStatus,
    connectionError,
    isDemoMode,
    reconnectAttempt,
    nextRetryAt,
    enableDemoMode,
    disableDemoMode,
    retryConnection,
  } = useLms();

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!nextRetryAt || isDemoMode) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [nextRetryAt, isDemoMode]);

  if (isDemoMode) {
    return (
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#FFB000]/50 bg-[#361C04]/90 px-3 py-1.5 text-xs text-[#FFE48F] sm:px-4"
        data-testid="demo-mode-banner"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Cpu className="h-4 w-4 shrink-0 text-[#FFB000]" aria-hidden={true} />
          <span className="font-semibold tracking-wider text-[#FFB000] uppercase">
            SIMULATION MODE ACTIVE
          </span>
          <span className="hidden text-[#FFE48F]/90 sm:inline">
            — Local Nostromo telemetry core engaged (no live LMS server required)
          </span>
        </div>
        <button
          type="button"
          onClick={disableDemoMode}
          className="muthur-btn muthur-btn-amber px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase"
        >
          [EXIT SIMULATION]
        </button>
      </div>
    );
  }

  if (connectionStatus === 'connected') {
    return null;
  }

  const isAuthErr = connectionStatus === 'auth_error' || isAuthErrorMessage(connectionError);
  const isErrorState =
    connectionStatus === 'auth_error' ||
    connectionStatus === 'error' ||
    connectionStatus === 'disconnected';
  const secondsUntilRetry =
    !isAuthErr && nextRetryAt && nextRetryAt > nowMs
      ? Math.ceil((nextRetryAt - nowMs) / 1000)
      : null;

  if (connectionStatus === 'connecting' && reconnectAttempt === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-p39-border bg-crt-panel-elev px-3 py-1.5 text-xs text-p39-bright sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Radio className="h-3.5 w-3.5 shrink-0 text-p39-primary" aria-hidden={true} />
          <span className="tracking-wider uppercase">
            ESTABLISHING SAME-ORIGIN UPLINK TO /JSONRPC.JS...
          </span>
        </div>
        <button
          type="button"
          onClick={enableDemoMode}
          className="muthur-btn muthur-btn-amber px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase"
        >
          [ENGAGE SIMULATION MODE]
        </button>
      </div>
    );
  }

  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-2.5 border-b px-3 py-2 text-xs sm:px-4 ${
        isErrorState
          ? 'border-[#FF3318]/80 bg-[#400C08]/95 text-[#FFD2C9]'
          : 'border-[#FFB000]/70 bg-[#361C04]/95 text-[#FFE48F]'
      }`}
      data-testid={isAuthErr ? 'auth-error-banner' : 'connection-error-banner'}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        {isAuthErr ? (
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6247]" aria-hidden={true} />
        ) : isErrorState ? (
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#FF6247]" aria-hidden={true} />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FFB000]" aria-hidden={true} />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold tracking-wider uppercase">
            <span className={isErrorState ? 'text-[#FF6247]' : 'text-[#FFB000]'}>
              {isAuthErr
                ? 'HTTP Authentication Required'
                : connectionStatus === 'connecting'
                  ? `RECONNECTING TO LMS (ATTEMPT #${reconnectAttempt})`
                  : 'LMS TELEMETRY UPLINK OFFLINE'}
            </span>
            {secondsUntilRetry !== null && (
              <span className="text-[11px] font-normal tabular-nums opacity-90">
                · AUTO-RETRY IN {secondsUntilRetry}S
              </span>
            )}
          </div>
          <div className="mt-0.5 break-words text-[11px] opacity-90">
            {isAuthErr
              ? `Lyrion Music Server returned ${connectionError ?? 'HTTP 401/403'}. Auto-retry paused — sign in at the server root to authorize this browser session, or engage simulation mode.`
              : connectionError
                ? `Diagnostic: ${connectionError} — Verify Lyrion Music Server is reachable on /jsonrpc.js.`
                : 'Waiting for same-origin Lyrion Music Server JSON-RPC response.'}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isAuthErr && (
          <a
            href="/"
            className="muthur-btn muthur-btn-primary inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase"
          >
            <LogIn className="h-3.5 w-3.5" aria-hidden={true} />
            [SIGN IN / RELOAD]
          </a>
        )}
        <button
          type="button"
          onClick={() => void retryConnection()}
          className={`muthur-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase ${
            isAuthErr ? 'muthur-btn-ghost border border-p39-border' : 'muthur-btn-primary'
          }`}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden={true} />
          [RETRY LINK]
        </button>
        <button
          type="button"
          onClick={enableDemoMode}
          className="muthur-btn muthur-btn-amber inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold tracking-wider uppercase"
        >
          <Cpu className="h-3.5 w-3.5" aria-hidden={true} />
          [ENGAGE SIMULATION MODE]
        </button>
      </div>
    </div>
  );
};
