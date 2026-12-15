import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  Map,
  Moon,
  Package,
  Palette,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Sliders,
  Star,
  Trash2,
  Truck,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { WEATHER_PRESETS } from '../game/environment';
import {
  CONVOY_PRESETS,
  describeUnlockRule,
  evaluateUnlock,
  getLiveryById,
  isUnlockRuleMet,
  LIVERY_CATALOG,
} from '../game/liveries';
import {
  CARGO_CATALOG,
  isDoubleTrailerId,
  TRACTOR_CATALOG,
  TRAILER_CATALOG,
} from '../game/rigSpecs';
import {
  ConvoySkinSet,
  FleetSelection,
  LiverySelection,
  MenuShowcaseFocus,
  PayloadClass,
  RouteDef,
  RouteRecord,
  WeatherOverride,
  WeatherType,
} from '../game/types';

interface TitleMenuProps {
  route: RouteDef;
  routes: RouteDef[];
  customRouteIds: Set<string>;
  fleet: FleetSelection;
  records: Record<string, RouteRecord>;
  payloadClass: PayloadClass;
  weatherOverride: WeatherOverride | null;
  activeWeatherType: WeatherType;
  liverySelection: LiverySelection;
  customConvoys: ConvoySkinSet[];
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onMenuFocusChange: (focus: MenuShowcaseFocus) => void;
  onZoomCamera: (deltaDist: number) => void;
  onRotateCamera: (deltaRad: number) => void;
  onSetAutoOrbit: (enabled: boolean) => void;
  onResetCamera: () => void;
  onPlay: () => void;
  onSelectFleet: (next: FleetSelection) => void;
  onSelectRoute: (route: RouteDef) => void;
  onCreateCustomRoute: () => void;
  onEditRoute: (route: RouteDef) => void;
  onDeleteCustomRoute: (routeId: string) => void;
  onOpenTripSetup: () => void;
  onOpenSettings: () => void;
  onChangeLivery: (next: LiverySelection) => void;
  onSaveConvoy: (name: string) => void;
  onDeleteConvoy: (id: string) => void;
}

type MenuView = 'home' | 'fleet' | 'map';
type FleetTab = 'tractor' | 'trailer' | 'livery' | 'convoy';
type PlayAreaFilter = 'all' | 'port' | 'quarry' | 'alpine' | 'terminal' | 'night';

const PLAY_AREA_FILTERS: { id: PlayAreaFilter; label: string }[] = [
  { id: 'all', label: 'All Areas' },
  { id: 'port', label: 'Port' },
  { id: 'quarry', label: 'Quarry' },
  { id: 'alpine', label: 'Alpine' },
  { id: 'terminal', label: 'Terminal' },
  { id: 'night', label: 'Night' },
];

function matchesPlayArea(r: RouteDef, filter: PlayAreaFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'port') return r.environmentTint === 'coastal' || r.environmentTint === 'night_port';
  if (filter === 'quarry') return r.environmentTint === 'quarry';
  if (filter === 'alpine') return r.environmentTint === 'alpine' || r.environmentTint === 'ridge' || r.environmentTint === 'night_mountain';
  if (filter === 'terminal') return r.environmentTint === 'terminal';
  if (filter === 'night') return r.environmentTint === 'night_port' || r.environmentTint === 'night_mountain';
  return true;
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export const TitleMenu: React.FC<TitleMenuProps> = ({
  route,
  routes,
  customRouteIds,
  fleet,
  records,
  payloadClass,
  weatherOverride,
  activeWeatherType,
  liverySelection,
  customConvoys,
  audioEnabled,
  onToggleAudio,
  onMenuFocusChange,
  onZoomCamera,
  onRotateCamera,
  onSetAutoOrbit,
  onResetCamera,
  onPlay,
  onSelectFleet,
  onSelectRoute,
  onCreateCustomRoute,
  onEditRoute,
  onDeleteCustomRoute,
  onOpenTripSetup,
  onOpenSettings,
  onChangeLivery,
  onSaveConvoy,
  onDeleteConvoy,
}) => {
  const [view, setView] = useState<MenuView>('home');
  const [fleetTab, setFleetTab] = useState<FleetTab>('tractor');
  const [playAreaFilter, setPlayAreaFilter] = useState<PlayAreaFilter>('all');
  const [cleanFilterOnly, setCleanFilterOnly] = useState(false);
  const [convoyName, setConvoyName] = useState('');
  const [autoOrbit, setAutoOrbit] = useState(true);

  const activeTractor = TRACTOR_CATALOG.find((t) => t.id === fleet.tractorId);
  const activeTrailer = TRAILER_CATALOG.find((tr) => tr.id === fleet.trailerId);
  const isDouble = isDoubleTrailerId(fleet.trailerId);
  const activeRecord = records[route.id];
  const activeCargo = CARGO_CATALOG[payloadClass] ?? CARGO_CATALOG.standard;
  const weatherLabel =
    weatherOverride?.type === 'random'
      ? `Random · ${WEATHER_PRESETS[activeWeatherType].name}`
      : WEATHER_PRESETS[(weatherOverride ?? route.weather ?? { type: 'clear', intensity: 0 }).type].name;

  const filteredRoutes = useMemo(() => {
    return routes.filter((r) => {
      if (!matchesPlayArea(r, playAreaFilter)) return false;
      if (cleanFilterOnly && !records[r.id]?.bestCleanRun) return false;
      return true;
    });
  }, [cleanFilterOnly, playAreaFilter, records, routes]);

  const allConvoys = useMemo(
    () => [...CONVOY_PRESETS, ...customConvoys],
    [customConvoys],
  );

  useEffect(() => {
    if (view === 'home') {
      onMenuFocusChange('overview');
    } else if (view === 'fleet') {
      if (fleetTab === 'tractor' || fleetTab === 'trailer') {
        onMenuFocusChange(fleetTab);
      } else {
        onMenuFocusChange('overview');
      }
    } else {
      onMenuFocusChange('map');
    }
  }, [view, fleetTab, onMenuFocusChange]);

  const showcaseTitle =
    view === 'fleet'
      ? fleetTab === 'tractor'
        ? activeTractor?.name ?? 'Tractor'
        : fleetTab === 'trailer'
          ? activeTrailer?.name ?? 'Trailer'
          : `${getLiveryById(liverySelection.tractorLiveryId).name} · ${getLiveryById(liverySelection.trailerLiveryId).name}`
      : view === 'map'
        ? route.name
        : `${route.name} · ${activeTractor?.name ?? 'Tractor'}`;

  const showcaseSubtitle =
    view === 'fleet'
      ? fleetTab === 'tractor'
        ? activeTractor?.subtitle ?? ''
        : fleetTab === 'trailer'
          ? activeTrailer?.subtitle ?? ''
          : 'Drag to inspect cab & trailer paintwork'
      : view === 'map'
        ? `${route.subtitle} · ${route.obstacles.length} obstacles · ${weatherLabel}`
        : 'Drag to orbit · Scroll to zoom';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-end md:flex-row md:items-stretch md:justify-start">
      {/* Measured Contrast Scrim behind left column on desktop (No backdrop-blur over WebGL) */}
      <div
        className="pointer-events-none fixed inset-y-0 left-0 hidden w-full max-w-lg bg-gradient-to-r from-[#090d14]/92 via-[#090d14]/60 to-transparent md:block"
        aria-hidden="true"
      />

      {/* Quiet Top-Right 3D Showcase Caption & Interactive Camera Controls */}
      <div className="pointer-events-none fixed right-3 top-3 z-20 flex flex-col items-end gap-2 md:right-5 md:top-5">
        <div className="hidden text-right md:block">
          <div className="font-display text-lg font-bold text-slate-100 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
            {showcaseTitle}
          </div>
          <div className="mt-0.5 text-xs text-slate-300 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
            {showcaseSubtitle}
          </div>
        </div>

        {(view === 'fleet' || view === 'map') && (
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-white/14 bg-[#0f131a]/92 p-1 shadow-lg">
            <button
              type="button"
              title="Rotate Left"
              onClick={() => onRotateCamera(-0.55)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-white/12 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              title={autoOrbit ? 'Pause Orbit' : 'Resume Orbit'}
              onClick={() => {
                const next = !autoOrbit;
                setAutoOrbit(next);
                onSetAutoOrbit(next);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors cursor-pointer ${
                autoOrbit
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'text-slate-300 hover:bg-white/12'
              }`}
            >
              {autoOrbit ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              title="Rotate Right"
              onClick={() => onRotateCamera(0.55)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-white/12 cursor-pointer"
            >
              <RotateCw className="h-4 w-4" />
            </button>
            <div className="mx-0.5 h-5 w-px bg-white/12" aria-hidden="true" />
            <button
              type="button"
              title="Zoom Out"
              onClick={() => onZoomCamera(view === 'map' ? 10 : 3.2)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-white/12 cursor-pointer"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Zoom In"
              onClick={() => onZoomCamera(view === 'map' ? -10 : -3.2)}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-200 transition-colors hover:bg-white/12 cursor-pointer"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Reset View"
              onClick={() => {
                setAutoOrbit(true);
                onSetAutoOrbit(true);
                onResetCamera();
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/12 cursor-pointer"
            >
              Reset
            </button>
          </div>
        )}
      </div>

      {/* Main Left-Flank Panel */}
      {view === 'home' && (
        <div className="pointer-events-none relative z-10 flex h-full w-full max-w-md flex-col justify-between bg-gradient-to-t from-[#090d14]/92 via-[#090d14]/45 to-transparent p-5 sm:p-10 md:bg-none">
          <div className="pointer-events-auto flex items-center justify-between gap-4">
            <span className="font-mono-tabular text-xs font-medium tracking-wide text-slate-300">
              Heavy Articulated Logistics
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenSettings}
                title="Graphics & HUD Settings"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/14 bg-[#111621]/90 text-slate-200 transition-colors hover:bg-[#1b2230] cursor-pointer"
              >
                <Sliders className="h-4 w-4 text-slate-300" />
              </button>
              <button
                type="button"
                onClick={onToggleAudio}
                title={audioEnabled ? 'Mute Audio' : 'Enable Audio'}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/14 bg-[#111621]/90 text-slate-200 transition-colors hover:bg-[#1b2230] cursor-pointer"
              >
                {audioEnabled ? (
                  <Volume2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <VolumeX className="h-4 w-4 text-slate-400" />
                )}
              </button>
            </div>
          </div>

          <div className="pointer-events-auto mt-auto md:my-auto py-4 md:py-8">
            <h1 className="font-display text-4xl font-bold tracking-tight text-slate-50 sm:text-5xl text-balance">
              Articulated
            </h1>
            <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-slate-300">
              Precision 5th-wheel maneuvering across mountain switchbacks, tight
              freight yards, and double-articulated deliveries.
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
              <span className="font-semibold text-amber-300">{route.name}</span>
              <span aria-hidden="true">·</span>
              <span>{activeTractor?.name ?? 'Tractor'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {activeTrailer?.name ?? 'Trailer'}
                {isDouble ? ' (×1.35)' : ''}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeCargo.shortLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="text-sky-300">{weatherLabel}</span>
            </div>

            {activeRecord && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 font-mono-tabular text-xs text-emerald-400">
                {activeRecord.bestRank && <span>Rank {activeRecord.bestRank}</span>}
                {activeRecord.bestNormalizedScore !== undefined ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeRecord.bestNormalizedScore}/1000</span>
                  </>
                ) : activeRecord.bestScore !== undefined ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeRecord.bestScore} pts</span>
                  </>
                ) : null}
                <span aria-hidden="true">·</span>
                <span>Best {formatTime(activeRecord.bestTimeSec)}</span>
                {activeRecord.bestCleanRun && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-amber-300">Clean Run</span>
                  </>
                )}
              </div>
            )}

            <div className="mt-7 flex max-w-xs flex-col gap-3">
              <button
                type="button"
                onClick={onPlay}
                className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-amber-500 px-6 py-3.5 font-display text-base font-bold text-slate-950 shadow-xl transition-colors hover:bg-amber-400 cursor-pointer whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Play</span>
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setView('fleet')}
                  className="flex items-center justify-center gap-2 rounded-xl border border-white/14 bg-[#111621]/92 px-3.5 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:bg-[#1a202e] cursor-pointer whitespace-nowrap"
                >
                  <Truck className="h-4 w-4 shrink-0" />
                  <span>Truck &amp; Trailer</span>
                </button>

                <button
                  type="button"
                  onClick={() => setView('map')}
                  className="flex items-center justify-center gap-2 rounded-xl border border-white/14 bg-[#111621]/92 px-3.5 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:bg-[#1a202e] cursor-pointer whitespace-nowrap"
                >
                  <Map className="h-4 w-4 shrink-0" />
                  <span>Map</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenTripSetup}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-[#0d111a]/90 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-white/20 hover:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <Package className="h-3.5 w-3.5 text-amber-400" />
                  <span>Cargo &amp; Weather</span>
                </button>

                <button
                  type="button"
                  onClick={() => onEditRoute(route)}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#0d111a]/88 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-white/20 hover:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Level Editor</span>
                </button>
              </div>
            </div>
          </div>

          <div className="pointer-events-auto flex flex-col gap-1 text-xs text-slate-400">
            <div className="flex items-center gap-2 font-mono-tabular text-slate-300">
              <span>v1.7</span>
              <span aria-hidden="true">·</span>
              <span>by Miguel Galego</span>
            </div>
            <div>Drag anywhere on the viewport to inspect the rig</div>
          </div>
        </div>
      )}

      {/* Truck, Trailer, Livery & Convoy 3D Showcase Selector */}
      {view === 'fleet' && (
        <div className="pointer-events-auto relative z-10 flex h-[45vh] w-full flex-col border-t border-white/14 bg-[#0f131b]/95 p-4 shadow-2xl md:my-6 md:ml-6 md:h-auto md:max-h-[calc(100vh-3rem)] md:w-[410px] md:rounded-2xl md:border md:p-5">
          <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
            <button
              type="button"
              onClick={() => setView('home')}
              className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/6 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/14 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
            <h2 className="font-display text-base font-bold text-slate-100">
              Fleet &amp; Skins
            </h2>
            <button
              type="button"
              onClick={onPlay}
              className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Play</span>
            </button>
          </div>

          {/* 4 Segmented Tabs */}
          <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-[#090c12] p-1">
            <button
              type="button"
              onClick={() => setFleetTab('tractor')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                fleetTab === 'tractor'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Tractors
            </button>
            <button
              type="button"
              onClick={() => setFleetTab('trailer')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                fleetTab === 'trailer'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Trailers
            </button>
            <button
              type="button"
              onClick={() => setFleetTab('livery')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                fleetTab === 'livery'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Liveries
            </button>
            <button
              type="button"
              onClick={() => setFleetTab('convoy')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                fleetTab === 'convoy'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Convoy
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
            {fleetTab === 'tractor' &&
              TRACTOR_CATALOG.map((t) => {
                const selected = fleet.tractorId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => onSelectFleet({ ...fleet, tractorId: t.id })}
                    className={`w-full rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-500/80 bg-amber-500/15'
                        : 'border-white/10 bg-white/4 hover:bg-white/8'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {t.name}
                      </span>
                      {selected && (
                        <span className="text-xs font-semibold text-amber-300">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {t.subtitle}
                    </div>
                  </button>
                );
              })}

            {fleetTab === 'trailer' &&
              TRAILER_CATALOG.map((tr) => {
                const selected = fleet.trailerId === tr.id;
                const doubleBonus = isDoubleTrailerId(tr.id);
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => onSelectFleet({ ...fleet, trailerId: tr.id })}
                    className={`w-full rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                      selected
                        ? 'border-amber-500/80 bg-amber-500/15'
                        : 'border-white/10 bg-white/4 hover:bg-white/8'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {tr.name}
                      </span>
                      <span className="text-xs font-semibold text-amber-300">
                        {selected
                          ? 'Selected'
                          : doubleBonus
                            ? '×1.35 Score'
                            : ''}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      {tr.subtitle}
                    </div>
                  </button>
                );
              })}

            {fleetTab === 'livery' && (
              <div className="space-y-4">
                <div>
                  <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    <Palette className="h-3.5 w-3.5 text-amber-400" />
                    <span>Tractor Paint</span>
                  </div>
                  <div className="space-y-1.5">
                    {LIVERY_CATALOG.map((liv) => {
                      const unlocked = evaluateUnlock(liv, records);
                      const selected = liverySelection.tractorLiveryId === liv.id;
                      return (
                        <button
                          key={`tr_${liv.id}`}
                          type="button"
                          disabled={!unlocked}
                          onClick={() =>
                            onChangeLivery({
                              ...liverySelection,
                              tractorLiveryId: liv.id,
                            })
                          }
                          className={`flex w-full items-center justify-between gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                            !unlocked
                              ? 'cursor-not-allowed border-white/6 bg-white/2 opacity-55'
                              : selected
                                ? 'cursor-pointer border-amber-500/80 bg-amber-500/15'
                                : 'cursor-pointer border-white/10 bg-white/4 hover:bg-white/8'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-6 w-6 shrink-0 rounded-md border border-white/20"
                              style={{
                                background: `linear-gradient(135deg, ${hexToCss(liv.baseColor)} 65%, ${hexToCss(liv.accentColor)} 65%)`,
                              }}
                            />
                            <div>
                              <div className="text-xs font-semibold text-slate-100">
                                {liv.name}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {unlocked
                                  ? liv.subtitle
                                  : describeUnlockRule(liv.unlock)}
                              </div>
                            </div>
                          </div>
                          {!unlocked ? (
                            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          ) : selected ? (
                            <span className="text-xs font-semibold text-amber-300">
                              Active
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="border-t border-white/10 pt-3">
                  <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    <Palette className="h-3.5 w-3.5 text-sky-400" />
                    <span>Trailer Paint &amp; Decals</span>
                  </div>
                  <div className="space-y-1.5">
                    {LIVERY_CATALOG.map((liv) => {
                      const unlocked = evaluateUnlock(liv, records);
                      const selected = liverySelection.trailerLiveryId === liv.id;
                      return (
                        <button
                          key={`tl_${liv.id}`}
                          type="button"
                          disabled={!unlocked}
                          onClick={() =>
                            onChangeLivery({
                              ...liverySelection,
                              trailerLiveryId: liv.id,
                            })
                          }
                          className={`flex w-full items-center justify-between gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                            !unlocked
                              ? 'cursor-not-allowed border-white/6 bg-white/2 opacity-55'
                              : selected
                                ? 'cursor-pointer border-sky-400/80 bg-sky-500/15'
                                : 'cursor-pointer border-white/10 bg-white/4 hover:bg-white/8'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="h-6 w-6 shrink-0 rounded-md border border-white/20"
                              style={{
                                background: `linear-gradient(135deg, ${hexToCss(liv.baseColor)} 65%, ${hexToCss(liv.accentColor)} 65%)`,
                              }}
                            />
                            <div>
                              <div className="text-xs font-semibold text-slate-100">
                                {liv.name}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {unlocked
                                  ? `${liv.dotNumber ?? ''} · ${liv.stripePattern}`
                                  : describeUnlockRule(liv.unlock)}
                              </div>
                            </div>
                          </div>
                          {!unlocked ? (
                            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          ) : selected ? (
                            <span className="text-xs font-semibold text-sky-300">
                              Active
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {fleetTab === 'convoy' && (
              <div className="space-y-3">
                <div className="rounded-xl border border-white/10 bg-white/4 p-3">
                  <div className="text-xs font-semibold text-slate-200">
                    Save Current Skin Combination
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="text"
                      value={convoyName}
                      onChange={(e) => setConvoyName(e.target.value)}
                      placeholder="Custom Convoy Name"
                      className="flex-1 rounded-lg border border-white/12 bg-[#090c11] px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const trimmed = convoyName.trim() || 'My Convoy';
                        onSaveConvoy(trimmed);
                        setConvoyName('');
                      }}
                      className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>

                {allConvoys.map((c) => {
                  const unlocked = isUnlockRuleMet(c.unlock, records);
                  const active =
                    liverySelection.tractorLiveryId === c.tractorLiveryId &&
                    liverySelection.trailerLiveryId === c.trailerLiveryId &&
                    (liverySelection.secondTrailerLiveryId ??
                      liverySelection.trailerLiveryId) ===
                      (c.secondTrailerLiveryId ?? c.trailerLiveryId);
                  const trLiv = getLiveryById(c.tractorLiveryId);
                  const tlLiv = getLiveryById(c.trailerLiveryId);
                  return (
                    <div
                      key={c.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${
                        !unlocked
                          ? 'border-white/6 bg-white/2 opacity-55'
                          : active
                            ? 'border-amber-500/80 bg-amber-500/15'
                            : 'border-white/10 bg-white/4 hover:bg-white/8'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!unlocked}
                        onClick={() =>
                          onChangeLivery({
                            tractorLiveryId: c.tractorLiveryId,
                            trailerLiveryId: c.trailerLiveryId,
                            secondTrailerLiveryId: c.secondTrailerLiveryId,
                          })
                        }
                        className="flex flex-1 items-center gap-2.5 text-left cursor-pointer disabled:cursor-not-allowed"
                      >
                        <div className="flex shrink-0 -space-x-1">
                          <span
                            className="h-5 w-5 rounded border border-white/25"
                            style={{ backgroundColor: hexToCss(trLiv.baseColor) }}
                          />
                          <span
                            className="h-5 w-5 rounded border border-white/25"
                            style={{ backgroundColor: hexToCss(tlLiv.baseColor) }}
                          />
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-slate-100">
                            {c.name}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {unlocked
                              ? `${trLiv.name} · ${tlLiv.name}`
                              : describeUnlockRule(c.unlock)}
                          </div>
                        </div>
                      </button>

                      {!unlocked ? (
                        <Lock className="h-3.5 w-3.5 text-slate-400" />
                      ) : !c.builtin ? (
                        <button
                          type="button"
                          title="Delete Convoy Preset"
                          onClick={() => onDeleteConvoy(c.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-red-400/25 bg-red-500/10 text-red-300 hover:bg-red-500/25 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : active ? (
                        <span className="text-xs font-semibold text-amber-300">
                          Active
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Map 3D Orbital Selector */}
      {view === 'map' && (
        <div className="pointer-events-auto relative z-10 flex h-[45vh] w-full flex-col border-t border-white/14 bg-[#0f131b]/95 p-4 shadow-2xl md:my-6 md:ml-6 md:h-auto md:max-h-[calc(100vh-3rem)] md:w-[400px] md:rounded-2xl md:border md:p-5">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <button
              type="button"
              onClick={() => setView('home')}
              className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/6 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-white/14 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
            <h2 className="font-display text-base font-bold text-slate-100">
              Map ({filteredRoutes.length})
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onCreateCustomRoute}
                title="Create Custom Level"
                className="flex items-center gap-1 rounded-lg border border-white/14 bg-white/8 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/15 cursor-pointer whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>New</span>
              </button>
              <button
                type="button"
                onClick={onPlay}
                className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>Play</span>
              </button>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-[#090c12] p-1">
            {PLAY_AREA_FILTERS.map((area) => {
              const active = playAreaFilter === area.id;
              return (
                <button
                  key={area.id}
                  type="button"
                  onClick={() => setPlayAreaFilter(area.id)}
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-white/6 hover:text-slate-100'
                  }`}
                >
                  {area.label}
                </button>
              );
            })}
          </div>

          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={cleanFilterOnly}
                onChange={(e) => setCleanFilterOnly(e.target.checked)}
                className="accent-amber-500"
              />
              <span>Clean Runs Only</span>
            </label>
            <button
              type="button"
              onClick={onOpenTripSetup}
              className="text-sky-300 hover:text-sky-200 cursor-pointer"
            >
              {activeCargo.shortLabel} · {weatherLabel}
            </button>
          </div>

          <div className="mt-2.5 flex-1 space-y-2 overflow-y-auto pr-1">
            {filteredRoutes.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-white/4 p-4 text-center text-xs text-slate-400">
                No clean-run records yet. Complete any route with zero impacts, zero jackknife locks, and under 0.5s off-road.
              </div>
            ) : (
              filteredRoutes.map((r) => {
                const i = routes.findIndex((item) => item.id === r.id);
                const active = r.id === route.id;
                const rec = records[r.id];
                const isCustom = customRouteIds.has(r.id);
                const routeWeather = r.weather?.type ?? 'clear';
                return (
                  <div
                    key={r.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition-colors ${
                      active
                        ? 'border-amber-500/75 bg-amber-500/14'
                        : 'border-white/10 bg-white/4 hover:bg-white/8'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectRoute(r)}
                      className="flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
                          <span>
                            {i + 1}. {r.name}
                          </span>
                          {(r.environmentTint === 'night_port' ||
                            r.environmentTint === 'night_mountain') && (
                            <Moon
                              className="h-3.5 w-3.5 shrink-0 text-indigo-300"
                              aria-label="Night level"
                            />
                          )}
                        </span>
                        <span className="text-xs font-medium text-amber-300 whitespace-nowrap">
                          {isCustom ? 'Custom' : r.difficulty}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {r.subtitle}
                        {routeWeather !== 'clear'
                          ? ` · ${WEATHER_PRESETS[routeWeather].name}`
                          : ''}
                      </div>
                      {rec && (
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono-tabular text-xs text-emerald-400">
                          {rec.bestStars && (
                            <span className="inline-flex items-center gap-0.5 text-amber-300">
                              {Array.from({ length: rec.bestStars }).map(
                                (_, idx) => (
                                  <Star
                                    key={idx}
                                    className="h-3 w-3 fill-amber-400 text-amber-400"
                                  />
                                ),
                              )}
                            </span>
                          )}
                          {rec.bestRank && <span>Rank {rec.bestRank}</span>}
                          {rec.bestNormalizedScore !== undefined ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{rec.bestNormalizedScore}/1000</span>
                            </>
                          ) : rec.bestScore !== undefined ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{rec.bestScore} pts</span>
                            </>
                          ) : null}
                          <span aria-hidden="true">·</span>
                          <span>{formatTime(rec.bestTimeSec)}</span>
                          {rec.bestCleanRun && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-300">Clean</span>
                            </>
                          )}
                        </div>
                      )}
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title={isCustom ? 'Edit Level' : 'Clone & Edit'}
                        onClick={() => onEditRoute(r)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-slate-300 hover:bg-white/15 cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {isCustom && (
                        <button
                          type="button"
                          title="Delete Custom Level"
                          onClick={() => onDeleteCustomRoute(r.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-red-400/25 bg-red-500/10 text-red-300 hover:bg-red-500/25 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
