import React from 'react';
import { Monitor, Sliders, X } from 'lucide-react';
import { GameSettings, QualityTier } from '../game/types';

interface SettingsPanelProps {
  open: boolean;
  settings: GameSettings;
  effectiveQuality: QualityTier;
  isSoftwareGl: boolean;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

const QUALITY_OPTIONS: { id: QualityTier; title: string; desc: string }[] = [
  {
    id: 'low',
    title: 'Low',
    desc: 'Fastest · Minimum particles, basic shadows',
  },
  {
    id: 'medium',
    title: 'Medium',
    desc: 'Balanced · Sun shafts & standard particles',
  },
  {
    id: 'high',
    title: 'High',
    desc: 'Full FX · Half-res SSAO, sun shafts & full weather',
  },
];

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  open,
  settings,
  effectiveQuality,
  isSoftwareGl,
  onChange,
  onClose,
}) => {
  if (!open) return null;

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0f131b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-amber-400" />
            <h2 className="font-display text-lg font-bold text-slate-100">
              Graphics &amp; HUD Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-slate-300 hover:bg-white/12 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          {isSoftwareGl && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
              <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                Software WebGL renderer detected — preset is locked to Low without post-processing for smooth frame pacing.
              </span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-300">
              <span>Render Quality</span>
              <span className="font-mono-tabular text-amber-300 capitalize">
                Active: {effectiveQuality}
              </span>
            </div>
            <div className="mt-2 space-y-2">
              {QUALITY_OPTIONS.map((opt) => {
                const selected = settings.quality === opt.id;
                const disabled = isSoftwareGl && opt.id !== 'low';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange({ ...settings, quality: opt.id })}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      disabled
                        ? 'cursor-not-allowed border-white/6 bg-white/2 opacity-45'
                        : selected
                          ? 'cursor-pointer border-amber-500/80 bg-amber-500/15'
                          : 'cursor-pointer border-white/10 bg-white/4 hover:bg-white/8'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-semibold text-slate-100">
                        {opt.title}
                      </span>
                      {selected && (
                        <span className="text-xs font-semibold text-amber-300">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 border-t border-white/10 pt-4 text-sm">
            <label
              className={`flex items-center justify-between gap-3 ${
                isSoftwareGl || effectiveQuality === 'low'
                  ? 'opacity-50'
                  : 'cursor-pointer'
              }`}
            >
              <div>
                <div className="font-medium text-slate-100">
                  Dynamic Resolution (DRS)
                </div>
                <div className="text-xs text-slate-400">
                  Scales render scale (50–100%) when frame time spikes
                </div>
              </div>
              <input
                type="checkbox"
                disabled={isSoftwareGl || effectiveQuality === 'low'}
                checked={settings.dynamicResolution}
                onChange={(e) =>
                  onChange({ ...settings, dynamicResolution: e.target.checked })
                }
                className="h-4 w-4 accent-amber-500"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <div className="font-medium text-slate-100">
                  Show DRS Scale in HUD
                </div>
                <div className="text-xs text-slate-400">
                  Displays active render scale percentage in top strip
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showDrsBadge}
                onChange={(e) =>
                  onChange({ ...settings, showDrsBadge: e.target.checked })
                }
                className="h-4 w-4 accent-amber-500"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <div className="font-medium text-slate-100">
                  Performance Overlay
                </div>
                <div className="text-xs text-slate-400">
                  Shows frame EMA, p95, physics ms, and draw calls
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.showPerfOverlay}
                onChange={(e) =>
                  onChange({ ...settings, showPerfOverlay: e.target.checked })
                }
                className="h-4 w-4 accent-amber-500"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
