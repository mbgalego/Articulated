import React from 'react';
import { AlertTriangle, CloudRain, Package, Shuffle, Wind, X } from 'lucide-react';
import { computeGrip, WEATHER_PRESETS } from '../game/environment';
import {
  CARGO_CATALOG,
  effectivePayloadKg,
  PAYLOAD_CLASSES,
  TRAILER_SPECS,
  TRUCK_SPECS,
  weightMultiplier,
} from '../game/rigSpecs';
import {
  FleetSelection,
  PayloadClass,
  RouteDef,
  WeatherConfig,
  WeatherOverride,
  WeatherState,
  WeatherType,
} from '../game/types';

interface TripSetupProps {
  open: boolean;
  route: RouteDef;
  fleet: FleetSelection;
  payloadClass: PayloadClass;
  weatherOverride: WeatherOverride | null;
  activeWeatherType: WeatherType;
  activeWeatherIntensity: number;
  onChangePayload: (next: PayloadClass) => void;
  onChangeWeather: (next: WeatherOverride | null) => void;
  onClose: () => void;
}

const WEATHER_TYPES: WeatherType[] = [
  'clear',
  'fog',
  'rain',
  'storm',
  'snow',
  'blizzard',
];

export const TripSetup: React.FC<TripSetupProps> = ({
  open,
  route,
  fleet,
  payloadClass,
  weatherOverride,
  activeWeatherType,
  activeWeatherIntensity,
  onChangePayload,
  onChangeWeather,
  onClose,
}) => {
  if (!open) return null;

  const trailerSpec = TRAILER_SPECS[fleet.trailerId] ?? TRAILER_SPECS.box_van;
  const cargo = CARGO_CATALOG[payloadClass] ?? CARGO_CATALOG.standard;
  const payloadKg = effectivePayloadKg(trailerSpec, cargo);
  const totalRigMassKg =
    TRUCK_SPECS.tractorMass +
    trailerSpec.unladenMassKg +
    (trailerSpec.second?.unladenMassKg ?? 0) +
    payloadKg;

  const isRandomWeather = weatherOverride?.type === 'random';
  const activeWeather: WeatherConfig = isRandomWeather
    ? { type: activeWeatherType, intensity: activeWeatherIntensity }
    : weatherOverride ?? route.weather ?? { type: 'clear', intensity: 0 };
  const activePreset = WEATHER_PRESETS[activeWeather.type] ?? WEATHER_PRESETS.clear;
  const intensity = activeWeather.type === 'clear' ? 0 : activeWeather.intensity;
  const previewState: WeatherState = {
    type: activeWeather.type,
    intensity,
    wetness:
      activeWeather.type === 'rain' || activeWeather.type === 'storm'
        ? Math.min(0.85, 0.25 + 0.6 * intensity)
        : activeWeather.type === 'fog'
          ? 0.15 * intensity
          : 0,
    snowCover:
      activeWeather.type === 'snow' || activeWeather.type === 'blizzard'
        ? Math.min(0.8, 0.2 + 0.6 * intensity)
        : 0,
    temperatureC: activePreset.defaultTemperatureC,
    windSpeedMs: activePreset.windBaseMs * (0.4 + 0.6 * intensity),
    windDirectionRad: 0.75,
    precipitationRate: activePreset.precipitationRate * intensity,
  };
  const gripPercent = Math.round(computeGrip(previewState) * 100);

  return (
    <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl border border-white/15 bg-[#0f131b] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-100">
              Trip Setup · Cargo &amp; Weather
            </h2>
            <div className="mt-0.5 text-xs text-slate-400">
              <span>{route.name}</span>
              <span aria-hidden="true"> · </span>
              <span>{trailerSpec.name}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Trip Setup"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-slate-300 hover:bg-white/12 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-5">
          {/* Cargo Payload Class */}
          <section>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <Package className="h-3.5 w-3.5 text-amber-400" />
                <span>Cargo Payload Class</span>
              </div>
              <span className="font-mono-tabular text-xs text-slate-400">
                Total Rig {(totalRigMassKg / 1000).toFixed(1)} t
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {PAYLOAD_CLASSES.map((cls) => {
                const spec = CARGO_CATALOG[cls];
                const mult = weightMultiplier(spec);
                const selected = cls === payloadClass;
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => onChangePayload(cls)}
                    className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-500/80 bg-amber-500/15'
                        : 'border-white/10 bg-white/4 hover:bg-white/8'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {spec.label}
                      </span>
                      <span
                        className={`font-mono-tabular text-xs font-semibold ${
                          mult > 1
                            ? 'text-amber-300'
                            : mult < 1
                              ? 'text-slate-400'
                              : 'text-slate-200'
                        }`}
                      >
                        ×{mult.toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 font-mono-tabular text-xs text-slate-400">
                      <span>CG {spec.cgHeightM.toFixed(1)}m</span>
                      <span aria-hidden="true">·</span>
                      <span>Width {spec.widthM.toFixed(1)}m</span>
                      {spec.widthM > trailerSpec.halfWidthM * 2 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300">Wide Load</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>

            {cargo.cgHeightM > 2.5 && (
              <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  High center of gravity ({cargo.cgHeightM.toFixed(1)}m) — wide load requires early braking; rollover risk is not simulated.
                </span>
              </div>
            )}
          </section>

          {/* Weather & Road Conditions */}
          <section className="border-t border-white/10 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
                <CloudRain className="h-3.5 w-3.5 text-sky-400" />
                <span>Weather Conditions</span>
              </div>
              <div className="flex items-center gap-2 font-mono-tabular text-xs text-slate-300">
                <span>Grip {gripPercent}%</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Wind className="h-3 w-3 text-slate-400" />
                  {previewState.windSpeedMs.toFixed(1)} m/s
                </span>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => onChangeWeather(null)}
                className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                  weatherOverride === null
                    ? 'border-sky-400/80 bg-sky-500/15'
                    : 'border-white/10 bg-white/4 hover:bg-white/8'
                }`}
              >
                <div className="text-xs font-semibold text-slate-100">
                  Route Default
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {WEATHER_PRESETS[route.weather?.type ?? 'clear'].name}
                </div>
              </button>

              <button
                type="button"
                onClick={() => onChangeWeather({ type: 'random' })}
                className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                  isRandomWeather
                    ? 'border-emerald-400/80 bg-emerald-500/15'
                    : 'border-white/10 bg-white/4 hover:bg-white/8'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <Shuffle className="h-3 w-3 text-emerald-400" />
                  <span>Random per Map</span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {isRandomWeather ? `Now: ${activePreset.name}` : 'Roll on map start'}
                </div>
              </button>

              {WEATHER_TYPES.map((wType) => {
                const preset = WEATHER_PRESETS[wType];
                const selected = weatherOverride?.type === wType;
                return (
                  <button
                    key={wType}
                    type="button"
                    onClick={() =>
                      onChangeWeather({
                        type: wType,
                        intensity:
                          wType === 'clear'
                            ? 0
                            : weatherOverride &&
                                weatherOverride.type !== 'clear' &&
                                weatherOverride.type !== 'random'
                              ? weatherOverride.intensity
                              : 0.7,
                      })
                    }
                    className={`rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-500/80 bg-amber-500/15'
                        : 'border-white/10 bg-white/4 hover:bg-white/8'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-100">
                      {preset.name}
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-[11px] text-slate-400">
                      Grip {Math.round(preset.baseGrip * 100)}%
                    </div>
                  </button>
                );
              })}
            </div>

            {isRandomWeather && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                <span>
                  Weather randomizes automatically when each map starts (now: {activePreset.name}).
                </span>
                <button
                  type="button"
                  onClick={() => onChangeWeather({ type: 'random' })}
                  className="shrink-0 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 font-semibold text-emerald-100 hover:bg-emerald-500/30 cursor-pointer"
                >
                  Re-roll
                </button>
              </div>
            )}

            {weatherOverride &&
              weatherOverride.type !== 'clear' &&
              weatherOverride.type !== 'random' && (
                <div className="mt-3 rounded-xl border border-white/10 bg-white/4 px-3.5 py-2.5">
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Weather Intensity</span>
                    <span className="font-mono-tabular text-amber-300">
                      {Math.round(weatherOverride.intensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.15}
                    max={1}
                    step={0.05}
                    value={weatherOverride.intensity}
                    onChange={(e) =>
                      onChangeWeather({
                        type: weatherOverride.type,
                        intensity: Number(e.target.value),
                      })
                    }
                    className="mt-1.5 w-full accent-amber-500"
                  />
                </div>
              )}
          </section>
        </div>

        <div className="flex items-center justify-end border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
          >
            Confirm Setup
          </button>
        </div>
      </div>
    </div>
  );
};
