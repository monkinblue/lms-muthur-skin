import React, { useEffect } from 'react';
import type { PhosphorProfile } from '@/lms/types';

export interface CrtMonitorShellProps {
  bezelEnabled: boolean;
  crtEffectsEnabled: boolean;
  phosphorProfile?: PhosphorProfile;
  alertState?: 'normal' | 'amber' | 'red';
  statusLedActive?: boolean;
  children: React.ReactNode;
}

const TOP_VENT_SLOTS = [0, 1, 2, 3, 4, 5];
const GRILLE_BARS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

const PHOSPHOR_TUBE_CODE: Record<PhosphorProfile, string> = {
  green: 'P39-CRT',
  amber: 'P3-AMBER',
  white: 'P4-WHITE',
};

/**
 * 1979 Weyland-Yutani MU-TH-UR 6000 CRT monitor enclosure.
 * Syncs `[data-phosphor="green"|"amber"|"white"]` to `document.documentElement`,
 * renders a molded dark industrial plastic bezel + recessed curved glass tube
 * on desktop/TV viewports (>= 768px) when `bezelEnabled` is true, and
 * auto-collapses edge-to-edge on compact/mobile viewports or when disabled.
 */
export const CrtMonitorShell: React.FC<CrtMonitorShellProps> = ({
  bezelEnabled,
  crtEffectsEnabled,
  phosphorProfile = 'green',
  alertState = 'normal',
  statusLedActive = true,
  children,
}) => {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.phosphor = phosphorProfile;
    }
  }, [phosphorProfile]);

  const alertLabel =
    alertState === 'red' ? 'ALERT' : alertState === 'amber' ? 'WARN' : 'LINK';

  return (
    <div
      className="muthur-shell"
      data-bezel={bezelEnabled ? 'on' : 'off'}
      data-crt={crtEffectsEnabled ? 'on' : 'off'}
      data-phosphor={phosphorProfile}
      data-alert={alertState}
    >
      <div className="muthur-chassis">
        {/* Top molded ventilation slots & chassis serial stamp */}
        <div className="muthur-bezel-top" aria-hidden="true">
          <div className="muthur-bezel-vents">
            {TOP_VENT_SLOTS.map((slot) => (
              <span key={`vl-${slot}`} className="muthur-bezel-vent-slot" />
            ))}
          </div>
          <span className="muthur-bezel-serial">
            CM-88B // NOSTROMO AUDIO TERMINAL // {PHOSPHOR_TUBE_CODE[phosphorProfile]}
          </span>
          <div className="muthur-bezel-vents">
            {TOP_VENT_SLOTS.map((slot) => (
              <span key={`vr-${slot}`} className="muthur-bezel-vent-slot" />
            ))}
          </div>
        </div>

        {/* Recessed curved CRT tube well */}
        <div className="muthur-tube-well">
          <div className="muthur-screen">
            <div className="muthur-screen-content">{children}</div>

            {/* Non-interactive CRT optical post-processing layers (zero flicker) */}
            <div className="muthur-crt-scanlines" aria-hidden="true" />
            <div className="muthur-crt-vignette" aria-hidden="true" />
            <div className="muthur-crt-glare" aria-hidden="true" />
          </div>
        </div>

        {/* Bottom molded faceplate: speaker grille, nameplate, hardware LEDs */}
        <div className="muthur-bezel-bottom" aria-hidden="true">
          <div className="muthur-bezel-grille">
            {GRILLE_BARS.map((bar) => (
              <span key={bar} className="muthur-bezel-grille-bar" />
            ))}
          </div>

          <div className="muthur-nameplate">
            <span>WEYLAND-YUTANI CORP</span>
            <span className="muthur-nameplate-sep">//</span>
            <span className="muthur-nameplate-model">MU-TH-UR 6000</span>
            <span className="muthur-nameplate-sep">//</span>
            <span>INTERFACE 2037</span>
          </div>

          <div className="muthur-bezel-indicators">
            <span className="muthur-led-group">
              <span
                className="muthur-led-dot"
                data-active={statusLedActive ? 'on' : 'off'}
              />
              <span className="muthur-led-label">PWR</span>
            </span>
            <span className="muthur-led-group">
              <span
                className="muthur-led-dot muthur-led-alert"
                data-alert={alertState}
              />
              <span className="muthur-led-label">{alertLabel}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
