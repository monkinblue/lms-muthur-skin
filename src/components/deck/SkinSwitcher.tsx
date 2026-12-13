import React, { useEffect, useState } from 'react';
import { Compass, ExternalLink } from 'lucide-react';
import { useLms } from '@/state';

interface KnownSkin {
  id: string;
  label: string;
  subtitle: string;
  path: string;
}

const KNOWN_SKINS: KnownSkin[] = [
  { id: 'muthur', label: 'MU-TH-UR 6000', subtitle: '1979 CRT Terminal', path: '/muthur/' },
  { id: 'hifi', label: 'HI-FI RACK', subtitle: 'Skeuomorphic Component', path: '/hifi/' },
  { id: 'lcars', label: 'LCARS', subtitle: 'Starfleet Telemetry', path: '/lcars/' },
  { id: 'apollo', label: 'APOLLO DSKY', subtitle: 'Guidance Computer', path: '/apollo/' },
  { id: 'material', label: 'MATERIAL', subtitle: 'Modern LMS UI', path: '/material/' },
];

// Module-level cache so repeated Settings opens never spam HEAD requests
let cachedInstalledPaths: Set<string> | null = null;
let inflightProbe: Promise<Set<string>> | null = null;

async function probeInstalledSkins(): Promise<Set<string>> {
  if (cachedInstalledPaths) return cachedInstalledPaths;
  if (inflightProbe) return inflightProbe;

  inflightProbe = (async () => {
    const installed = new Set<string>(['/muthur/']);
    if (typeof fetch !== 'function') {
      cachedInstalledPaths = installed;
      return installed;
    }

    const checks = KNOWN_SKINS.filter((s) => s.path !== '/muthur/').map(async (skin) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      try {
        const res = await fetch(skin.path, {
          method: 'HEAD',
          credentials: 'same-origin',
          signal: controller.signal,
        });
        if (res.ok || (res.status >= 200 && res.status < 400)) {
          installed.add(skin.path);
        }
      } catch {
        // Skin not installed or unreachable — omit cleanly
      } finally {
        clearTimeout(timer);
      }
    });

    await Promise.allSettled(checks);
    cachedInstalledPaths = installed;
    inflightProbe = null;
    return installed;
  })();

  return inflightProbe;
}

/**
 * Installed-Skin Quick-Switcher.
 * Probes sibling LMS skins (`/muthur/`, `/hifi/`, `/lcars/`, `/apollo/`, `/material/`)
 * via cached same-origin `HEAD` requests (skipped in demo mode) and links with `?player=<id>`.
 */
export const SkinSwitcher: React.FC = () => {
  const { isDemoMode, activePlayerId, triggerFoley } = useLms();
  const [installedPaths, setInstalledPaths] = useState<Set<string>>(
    () => cachedInstalledPaths ?? new Set(['/muthur/']),
  );
  const [probing, setProbing] = useState<boolean>(false);

  useEffect(() => {
    if (isDemoMode) return;
    if (cachedInstalledPaths) {
      setInstalledPaths(cachedInstalledPaths);
      return;
    }
    let cancelled = false;
    setProbing(true);
    void probeInstalledSkins()
      .then((found) => {
        if (!cancelled) setInstalledPaths(found);
      })
      .finally(() => {
        if (!cancelled) setProbing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isDemoMode]);

  const buildSkinHref = (basePath: string): string => {
    if (!activePlayerId) return basePath;
    return `${basePath}?player=${encodeURIComponent(activePlayerId)}`;
  };

  const detectedSkins = KNOWN_SKINS.filter((skin) => installedPaths.has(skin.path));

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 border-b border-p39-border/60 pb-1.5">
        <h2 className="flex items-center gap-2 font-display text-xs font-semibold tracking-widest text-p39-secondary uppercase">
          <Compass className="h-3.5 w-3.5 text-p39-primary" aria-hidden={true} />
          INSTALLED LMS SKIN SWITCHER
        </h2>
        {probing && (
          <span className="text-[10px] tracking-wider text-p39-muted uppercase">
            PROBING ENDPOINTS...
          </span>
        )}
      </div>

      {isDemoMode ? (
        <div className="border border-p39-border/60 bg-crt-bg px-3 py-2.5 text-[11px] text-p39-secondary">
          Simulation mode active — sibling LMS skin detection is skipped offline. Exit simulation on a live Lyrion server to switch installed skins.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {detectedSkins.map((skin) => {
            const isCurrent = skin.id === 'muthur';
            if (isCurrent) {
              return (
                <div
                  key={skin.id}
                  aria-current="page"
                  className="flex items-center justify-between gap-2 border border-p39-primary bg-crt-panel-elev px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-display font-bold tracking-wider text-p39-bright uppercase">
                      {skin.label}
                    </div>
                    <div className="truncate text-[10px] text-p39-secondary">{skin.subtitle}</div>
                  </div>
                  <span className="muthur-badge shrink-0 text-[10px]">ACTIVE</span>
                </div>
              );
            }

            return (
              <a
                key={skin.id}
                href={buildSkinHref(skin.path)}
                onClick={() => triggerFoley('tab')}
                className="muthur-btn muthur-btn-ghost flex items-center justify-between gap-2 border border-p39-border/70 bg-crt-bg px-3 py-2 text-left text-xs hover:border-p39-primary"
              >
                <div className="min-w-0">
                  <div className="truncate font-display font-bold tracking-wider text-p39-bright uppercase">
                    {skin.label}
                  </div>
                  <div className="truncate font-mono text-[10px] font-normal tracking-normal text-p39-secondary normal-case">
                    {skin.subtitle}
                  </div>
                </div>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 text-p39-primary" aria-hidden={true} />
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
};
