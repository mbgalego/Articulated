import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Map,
  Moon,
  Pencil,
  Play,
  Plus,
  Star,
  Trash2,
  Truck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TRACTOR_CATALOG, TRAILER_CATALOG } from '../game/models';
import { isDoubleTrailerId } from '../game/physics';
import {
  FleetSelection,
  MenuShowcaseFocus,
  RouteDef,
  RouteRecord,
} from '../game/types';

interface TitleMenuProps {
  route: RouteDef;
  routes: RouteDef[];
  customRouteIds: Set<string>;
  fleet: FleetSelection;
  records: Record<string, RouteRecord>;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  onMenuFocusChange: (focus: MenuShowcaseFocus) => void;
  onPlay: () => void;
  onSelectFleet: (next: FleetSelection) => void;
  onSelectRoute: (route: RouteDef) => void;
  onCreateCustomRoute: () => void;
  onEditRoute: (route: RouteDef) => void;
  onDeleteCustomRoute: (routeId: string) => void;
}

type MenuView = 'home' | 'fleet' | 'map';
type FleetTab = 'tractor' | 'trailer';

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export const TitleMenu: React.FC<TitleMenuProps> = ({
  route,
  routes,
  customRouteIds,
  fleet,
  records,
  audioEnabled,
  onToggleAudio,
  onMenuFocusChange,
  onPlay,
  onSelectFleet,
  onSelectRoute,
  onCreateCustomRoute,
  onEditRoute,
  onDeleteCustomRoute,
}) => {
  const [view, setView] = useState<MenuView>('home');
  const [fleetTab, setFleetTab] = useState<FleetTab>('tractor');

  const activeTractor = TRACTOR_CATALOG.find((t) => t.id === fleet.tractorId);
  const activeTrailer = TRAILER_CATALOG.find((tr) => tr.id === fleet.trailerId);
  const isDouble = isDoubleTrailerId(fleet.trailerId);
  const activeRecord = records[route.id];

  useEffect(() => {
    if (view === 'home') {
      onMenuFocusChange('overview');
    } else if (view === 'fleet') {
      onMenuFocusChange(fleetTab);
    } else {
      onMenuFocusChange('map');
    }
  }, [view, fleetTab, onMenuFocusChange]);

  const showcaseTitle =
    view === 'fleet'
      ? fleetTab === 'tractor'
        ? activeTractor?.name ?? 'Tractor'
        : activeTrailer?.name ?? 'Trailer'
      : view === 'map'
        ? route.name
        : `${route.name} · ${activeTractor?.name ?? 'Tractor'}`;

  const showcaseSubtitle =
    view === 'fleet'
      ? fleetTab === 'tractor'
        ? activeTractor?.subtitle ?? ''
        : activeTrailer?.subtitle ?? ''
      : view === 'map'
        ? `${route.subtitle} · ${route.obstacles.length} obstacles`
        : 'Drag to orbit · Scroll to zoom';

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-end md:flex-row md:items-stretch md:justify-start">
      {/* Measured Contrast Scrim behind left column on desktop (No backdrop-blur over WebGL) */}
      <div
        className="pointer-events-none fixed inset-y-0 left-0 hidden w-full max-w-lg bg-gradient-to-r from-[#090d14]/92 via-[#090d14]/60 to-transparent md:block"
        aria-hidden="true"
      />

      {/* Quiet Top-Right 3D Showcase Caption (Zero pill enclosures) */}
      <div className="pointer-events-none fixed right-5 top-5 z-10 hidden text-right md:block">
        <div className="font-display text-lg font-bold text-slate-100 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)]">
          {showcaseTitle}
        </div>
        <div className="mt-0.5 text-xs text-slate-300 drop-shadow-[0_1px_6px_rgba(0,0,0,0.9)]">
          {showcaseSubtitle}
        </div>
      </div>

      {/* Main Left-Flank Panel (Single column on desktop; bottom sheet on mobile when previewing) */}
      {view === 'home' && (
        <div className="pointer-events-auto relative z-10 flex h-full w-full max-w-md flex-col justify-between bg-gradient-to-r from-[#090d14]/90 via-[#090d14]/55 to-transparent p-6 sm:p-10 md:bg-none">
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono-tabular text-xs font-medium tracking-wide text-slate-300">
              Heavy Articulated Logistics
            </span>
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

          <div className="my-auto py-8">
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
                {isDouble ? ' (×1.35 Score)' : ''}
              </span>
            </div>

            {activeRecord && (
              <div className="mt-1.5 flex items-center gap-2 font-mono-tabular text-xs text-emerald-400">
                {activeRecord.bestRank && <span>Rank {activeRecord.bestRank}</span>}
                {activeRecord.bestScore !== undefined && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{activeRecord.bestScore} pts</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Best {formatTime(activeRecord.bestTimeSec)}</span>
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

              <button
                type="button"
                onClick={() => onEditRoute(route)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0d111a]/88 px-4 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-white/20 hover:text-slate-100 cursor-pointer whitespace-nowrap"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Level Editor</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1 text-xs text-slate-400">
            <div className="flex items-center gap-2 font-mono-tabular text-slate-300">
              <span>v1.2</span>
              <span aria-hidden="true">·</span>
              <span>by Miguel Galego</span>
            </div>
            <div>Drag anywhere on the viewport to inspect the rig</div>
          </div>
        </div>
      )}

      {/* Truck & Trailer 3D Showcase Selector */}
      {view === 'fleet' && (
        <div className="pointer-events-auto relative z-10 flex h-[47vh] w-full flex-col border-t border-white/14 bg-[#0f131b]/95 p-4 shadow-2xl md:my-6 md:ml-6 md:h-auto md:max-h-[calc(100vh-3rem)] md:w-[390px] md:rounded-2xl md:border md:p-5">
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
              Truck &amp; Trailer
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

          {/* Segmented Tabs: Tractor vs Trailer (controls 3D camera target!) */}
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-[#090c12] p-1">
            <button
              type="button"
              onClick={() => setFleetTab('tractor')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                fleetTab === 'tractor'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-slate-100'
              }`}
            >
              Tractors ({TRACTOR_CATALOG.length})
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
              Trailers ({TRAILER_CATALOG.length})
            </button>
          </div>

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
            {fleetTab === 'tractor'
              ? TRACTOR_CATALOG.map((t) => {
                  const selected = fleet.tractorId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        onSelectFleet({ ...fleet, tractorId: t.id })
                      }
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
                })
              : TRAILER_CATALOG.map((tr) => {
                  const selected = fleet.trailerId === tr.id;
                  const doubleBonus = isDoubleTrailerId(tr.id);
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() =>
                        onSelectFleet({ ...fleet, trailerId: tr.id })
                      }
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
          </div>
        </div>
      )}

      {/* Map 3D Orbital Selector */}
      {view === 'map' && (
        <div className="pointer-events-auto relative z-10 flex h-[47vh] w-full flex-col border-t border-white/14 bg-[#0f131b]/95 p-4 shadow-2xl md:my-6 md:ml-6 md:h-auto md:max-h-[calc(100vh-3rem)] md:w-[400px] md:rounded-2xl md:border md:p-5">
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
              Map ({routes.length})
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

          <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
            {routes.map((r, i) => {
              const active = r.id === route.id;
              const rec = records[r.id];
              const isCustom = customRouteIds.has(r.id);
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
                        {rec.bestScore !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{rec.bestScore} pts</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{formatTime(rec.bestTimeSec)}</span>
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
            })}
          </div>
        </div>
      )}
    </div>
  );
};
