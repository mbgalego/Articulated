import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Home,
  MapPin,
  Pencil,
  Plus,
  Star,
  Trash2,
  Truck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TRACTOR_CATALOG, TRAILER_CATALOG } from '../game/models';
import {
  ControlInput,
  FleetSelection,
  HudTelemetry,
  RouteDef,
  RouteRecord,
} from '../game/types';

const MAX_WHEEL_DEG = 900; // 2.5 full turns each side

interface GameHUDProps {
  route: RouteDef;
  routes: RouteDef[];
  customRouteIds: Set<string>;
  fleet: FleetSelection;
  telemetry: HudTelemetry;
  records: Record<string, RouteRecord>;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  showRouteMenu: boolean;
  onToggleRouteMenu: () => void;
  showFleetMenu: boolean;
  onToggleFleetMenu: () => void;
  onSelectFleet: (next: FleetSelection) => void;
  onSelectRoute: (route: RouteDef) => void;
  onCreateCustomRoute: () => void;
  onEditRoute: (route: RouteDef) => void;
  onDeleteCustomRoute: (routeId: string) => void;
  onRestart: () => void;
  onReturnToMenu: () => void;
  onToggleCameraMode: () => void;
  onToggleGear: () => void;
  onVirtualInput: (partial: Partial<ControlInput>) => void;
}

function formatTime(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

export const GameHUD: React.FC<GameHUDProps> = ({
  route,
  routes,
  customRouteIds,
  fleet,
  telemetry,
  records,
  audioEnabled,
  onToggleAudio,
  showRouteMenu,
  onToggleRouteMenu,
  showFleetMenu,
  onToggleFleetMenu,
  onSelectFleet,
  onSelectRoute,
  onCreateCustomRoute,
  onEditRoute,
  onDeleteCustomRoute,
  onRestart,
  onReturnToMenu,
  onToggleCameraMode,
  onToggleGear,
  onVirtualInput,
}) => {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const wheelDegRef = useRef(0);
  const dragStateRef = useRef<{
    pointerId: number;
    prevAngle: number;
    prevX: number;
    prevY: number;
  } | null>(null);

  const [draggingWheel, setDraggingWheel] = useState(false);
  const [wheelDeg, setWheelDeg] = useState(0);
  const [pedalActive, setPedalActive] = useState<'brake' | 'gas' | null>(null);

  const forceResetWheel = () => {
    const hadDrag = dragStateRef.current !== null;
    if (dragStateRef.current) {
      try {
        wheelRef.current?.releasePointerCapture(dragStateRef.current.pointerId);
      } catch {
        // Ignore if already released
      }
      dragStateRef.current = null;
    }
    wheelDegRef.current = 0;
    setWheelDeg(0);
    setDraggingWheel(false);
    if (hadDrag) {
      onVirtualInput({ steer: 0, steerTargetNorm: null });
    }
  };

  useEffect(() => {
    dragStateRef.current = null;
    wheelDegRef.current = 0;
    setWheelDeg(0);
    setDraggingWheel(false);
    setPedalActive(null);
    onVirtualInput({
      steer: 0,
      steerTargetNorm: null,
      throttle: 0,
      reverse: 0,
      brake: 0,
      handbrake: false,
    });
  }, [route.id, onVirtualInput]);

  useEffect(() => {
    if (telemetry.completed || showRouteMenu || showFleetMenu) {
      forceResetWheel();
      setPedalActive(null);
      onVirtualInput({
        steer: 0,
        steerTargetNorm: null,
        throttle: 0,
        reverse: 0,
        brake: 0,
        handbrake: false,
      });
    }
  }, [telemetry.completed, showRouteMenu, showFleetMenu, onVirtualInput]);

  useEffect(() => {
    if (!draggingWheel) return;

    const handleGlobalPointerEnd = (ev: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag || drag.pointerId !== ev.pointerId) return;
      dragStateRef.current = null;
      setDraggingWheel(false);
      onVirtualInput({ steer: 0, steerTargetNorm: null });
    };

    const handleWindowBlur = () => {
      if (!dragStateRef.current) return;
      dragStateRef.current = null;
      setDraggingWheel(false);
      setPedalActive(null);
      onVirtualInput({
        steer: 0,
        steerTargetNorm: null,
        throttle: 0,
        reverse: 0,
        brake: 0,
        handbrake: false,
      });
    };

    const handleVisibility = () => {
      if (document.hidden) handleWindowBlur();
    };

    window.addEventListener('pointerup', handleGlobalPointerEnd);
    window.addEventListener('pointercancel', handleGlobalPointerEnd);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerEnd);
      window.removeEventListener('pointercancel', handleGlobalPointerEnd);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [draggingWheel, onVirtualInput]);

  useEffect(() => {
    return () => {
      dragStateRef.current = null;
      onVirtualInput({
        steer: 0,
        steerTargetNorm: null,
        throttle: 0,
        reverse: 0,
        brake: 0,
        handbrake: false,
      });
    };
  }, [onVirtualInput]);

  const activeWheelDeg = draggingWheel
    ? wheelDeg
    : -telemetry.steerNorm * MAX_WHEEL_DEG;

  const gradeAbs = Math.abs(telemetry.gradePercent);
  const kingpinAbs = Math.round(Math.abs(telemetry.kingpinDeg));
  const kingpin2Abs =
    telemetry.kingpin2Deg !== undefined
      ? Math.round(Math.abs(telemetry.kingpin2Deg))
      : null;
  const turns = Math.abs(activeWheelDeg) / 360;
  const turnSide =
    Math.abs(activeWheelDeg) < 8 ? '' : activeWheelDeg < 0 ? 'L' : 'R';

  const currentIdx = routes.findIndex((r) => r.id === route.id);
  const nextRoute =
    currentIdx >= 0 && currentIdx + 1 < routes.length
      ? routes[currentIdx + 1]
      : undefined;
  const currentRecord = records[route.id];

  const handleWheelPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    if (dragStateRef.current) return;
    const el = wheelRef.current;
    if (!el) return;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Fallback handled by window pointerup/blur listeners
    }

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const angle = Math.atan2(dy, dx);

    const startingDeg = -telemetry.steerNorm * MAX_WHEEL_DEG;
    wheelDegRef.current = startingDeg;
    setWheelDeg(startingDeg);
    setDraggingWheel(true);

    dragStateRef.current = {
      pointerId: e.pointerId,
      prevAngle: angle,
      prevX: e.clientX,
      prevY: e.clientY,
    };
  };

  const handleWheelPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const el = wheelRef.current;
    if (!drag || !el || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy);

    let deltaDeg = 0;
    const angle = Math.atan2(dy, dx);
    if (dist >= 16) {
      let deltaAngle = angle - drag.prevAngle;
      if (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
      if (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
      deltaDeg = (deltaAngle * 180) / Math.PI;
    } else {
      deltaDeg = (e.clientX - drag.prevX) * 2.2;
    }

    drag.prevAngle = angle;
    drag.prevX = e.clientX;
    drag.prevY = e.clientY;

    const next = Math.max(
      -MAX_WHEEL_DEG,
      Math.min(MAX_WHEEL_DEG, wheelDegRef.current + deltaDeg),
    );
    wheelDegRef.current = next;
    setWheelDeg(next);
    onVirtualInput({ steer: 0, steerTargetNorm: -next / MAX_WHEEL_DEG });
  };

  const handleWheelPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    try {
      wheelRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore if already released
    }

    dragStateRef.current = null;
    setDraggingWheel(false);
    onVirtualInput({ steer: 0, steerTargetNorm: null });
  };

  const handleRestartClick = () => {
    dragStateRef.current = null;
    wheelDegRef.current = 0;
    setWheelDeg(0);
    setDraggingWheel(false);
    setPedalActive(null);
    onVirtualInput({
      steer: 0,
      steerTargetNorm: null,
      throttle: 0,
      reverse: 0,
      brake: 0,
      handbrake: false,
    });
    onRestart();
  };

  const handleBrakeDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setPedalActive('brake');
    onVirtualInput({ brake: 1, handbrake: true, throttle: 0, reverse: 0 });
  };

  const handleBrakeUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    setPedalActive((curr) => (curr === 'brake' ? null : curr));
    onVirtualInput({ brake: 0, handbrake: false });
  };

  const handleGasDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setPedalActive('gas');
    if (telemetry.gear === 'R') {
      onVirtualInput({ reverse: 1, throttle: 0, brake: 0, handbrake: false });
    } else {
      onVirtualInput({ throttle: 1, reverse: 0, brake: 0, handbrake: false });
    }
  };

  const handleGasUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    setPedalActive((curr) => (curr === 'gas' ? null : curr));
    onVirtualInput({ throttle: 0, reverse: 0 });
  };

  const handleGearToggle = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    onToggleGear();
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-5">
      {/* Ultra-Simple Compact Top HUD */}
      <div className="flex flex-col items-center">
        <div className="pointer-events-auto w-full max-w-5xl rounded-xl border border-white/12 bg-[#0f131a]/92 px-3.5 py-2 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            {/* Left: Menu, Route & Compact Stats */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                title="Title Menu"
                onClick={onReturnToMenu}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/14 bg-white/6 text-slate-200 hover:bg-white/14 cursor-pointer"
              >
                <Home className="h-3.5 w-3.5" />
              </button>
              <h1 className="font-display text-base font-bold tracking-wide text-slate-100 whitespace-nowrap">
                {route.name}
              </h1>
              <button
                type="button"
                onClick={onToggleRouteMenu}
                className="rounded-md border border-white/15 bg-white/8 px-2 py-0.5 text-xs font-medium text-amber-300 hover:bg-white/15 whitespace-nowrap cursor-pointer"
              >
                {showRouteMenu ? 'Close' : `Routes (${routes.length})`}
              </button>
              <button
                type="button"
                onClick={onToggleFleetMenu}
                className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  showFleetMenu
                    ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
                    : 'border-white/15 bg-white/8 text-slate-200 hover:bg-white/15'
                }`}
              >
                <Truck className="h-3 w-3" />
                <span>Fleet</span>
              </button>
              <button
                type="button"
                onClick={() => onEditRoute(route)}
                className="flex items-center gap-1 rounded-md border border-white/15 bg-white/8 px-2 py-0.5 text-xs font-medium text-slate-200 hover:bg-white/15 whitespace-nowrap cursor-pointer"
              >
                <Pencil className="h-3 w-3" />
                <span>Editor</span>
              </button>
              <span className="font-mono-tabular text-xs text-slate-300 whitespace-nowrap">
                {formatTime(telemetry.elapsedSec)} · {telemetry.impacts}h ·{' '}
                {Math.round(telemetry.distanceToTarget)}m ·{' '}
                <span className="font-semibold text-amber-300">
                  {telemetry.liveScore} pts
                </span>
              </span>
            </div>

            {/* Right: Off-road alert, Speed, Grade, Kingpin & Utility Buttons */}
            <div className="flex items-center gap-2.5">
              {telemetry.isOffRoad && (
                <span className="font-mono-tabular text-xs font-semibold text-red-400 whitespace-nowrap">
                  Off-Road -18/s
                </span>
              )}

              <span className="font-mono-tabular text-sm font-bold text-slate-100 whitespace-nowrap">
                {Math.round(telemetry.speedKmh)}{' '}
                <span className="text-[11px] font-normal text-slate-400">
                  km/h
                </span>
              </span>

              <span
                className={`font-mono-tabular text-xs font-semibold whitespace-nowrap ${
                  gradeAbs < 1.2
                    ? 'text-slate-400'
                    : telemetry.gradePercent > 0
                      ? 'text-amber-300'
                      : 'text-sky-300'
                }`}
              >
                {telemetry.gradePercent >= 0 ? '+' : ''}
                {telemetry.gradePercent.toFixed(0)}%
              </span>

              <span
                className={`font-mono-tabular text-xs font-semibold whitespace-nowrap ${
                  telemetry.isJackknifeLocked
                    ? 'text-red-400'
                    : telemetry.isJackknifeWarning
                      ? 'text-amber-300'
                      : 'text-slate-300'
                }`}
              >
                {kingpin2Abs !== null
                  ? `${kingpinAbs}°/${kingpin2Abs}°`
                  : `${kingpinAbs}°`}
              </span>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title="Switch Camera (V)"
                  onClick={onToggleCameraMode}
                  className={`flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    telemetry.cameraMode === 'rear'
                      ? 'border-sky-400/70 bg-sky-500/20 text-sky-300'
                      : 'border-white/12 bg-white/5 text-slate-200 hover:bg-white/12'
                  }`}
                >
                  <Camera className="h-3 w-3" />
                  <span>{telemetry.cameraMode === 'rear' ? 'Rear' : 'Iso'}</span>
                </button>
                <button
                  type="button"
                  title={audioEnabled ? 'Mute Audio' : 'Enable Audio'}
                  onClick={onToggleAudio}
                  className={`flex h-7 w-7 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                    audioEnabled
                      ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                      : 'border-white/12 bg-white/5 text-slate-300 hover:bg-white/12'
                  }`}
                >
                  {audioEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  title="Restart (R)"
                  onClick={handleRestartClick}
                  className="flex h-7 items-center gap-1 rounded-md border border-white/12 bg-white/5 px-2 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
                >
                  <MapPin className="h-3 w-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </div>

          {(telemetry.positionAligned || telemetry.alignmentProgress > 0) &&
            !telemetry.completed && (
              <div className="mt-2 border-t border-white/10 pt-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">
                    {telemetry.positionAligned && telemetry.angleAligned
                      ? 'Bay Aligned — Hold Brakes'
                      : telemetry.positionAligned
                        ? 'Straighten Rig Heading'
                        : 'Align Inside Bay B'}
                  </span>
                  <span className="font-mono-tabular text-emerald-400">
                    {Math.round(telemetry.alignmentProgress * 100)}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-100"
                    style={{ width: `${telemetry.alignmentProgress * 100}%` }}
                  />
                </div>
              </div>
            )}
        </div>
      </div>

      {/* Route Selection Overlay */}
      {showRouteMenu && (
        <div className="pointer-events-auto absolute left-4 top-20 z-20 w-[min(460px,calc(100vw-2rem))] rounded-xl border border-white/14 bg-[#0f131a]/96 p-4 shadow-2xl">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
              Routes
            </h2>
            <button
              type="button"
              onClick={onCreateCustomRoute}
              className="flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Level</span>
            </button>
          </div>
          <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {routes.map((r, i) => {
              const active = r.id === route.id;
              const rec = records[r.id];
              const isCustom = customRouteIds.has(r.id);
              return (
                <div
                  key={r.id}
                  className={`flex items-center justify-between gap-2 rounded-lg border p-3 transition-colors ${
                    active
                      ? 'border-amber-500/70 bg-amber-500/12'
                      : 'border-white/10 bg-white/4 hover:bg-white/8'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectRoute(r)}
                    className="flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-100">
                        {i + 1}. {r.name}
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
                        {rec.bestRank && <span>Rank {rec.bestRank}</span>}
                        {rec.bestScore !== undefined && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{rec.bestScore} pts</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>Best {formatTime(rec.bestTimeSec)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {rec.fewestImpacts}{' '}
                          {rec.fewestImpacts === 1 ? 'Hit' : 'Hits'}
                        </span>
                      </div>
                    )}
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title={isCustom ? 'Edit Level' : 'Clone & Edit'}
                      onClick={() => onEditRoute(r)}
                      className="flex h-7 w-7 items-center justify-center rounded border border-white/12 bg-white/5 text-slate-300 hover:bg-white/15 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {isCustom && (
                      <button
                        type="button"
                        title="Delete Custom Level"
                        onClick={() => onDeleteCustomRoute(r.id)}
                        className="flex h-7 w-7 items-center justify-center rounded border border-red-400/25 bg-red-500/10 text-red-300 hover:bg-red-500/25 cursor-pointer"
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

      {/* Fleet / Rig Garage Overlay */}
      {showFleetMenu && (
        <div className="pointer-events-auto absolute left-4 top-20 z-20 w-[min(440px,calc(100vw-2rem))] rounded-xl border border-white/14 bg-[#0f131a]/96 p-4 shadow-2xl">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-base font-bold tracking-wide text-slate-100">
              Fleet &amp; Trailers
            </h2>
            <button
              type="button"
              onClick={onToggleFleetMenu}
              className="rounded-md border border-white/12 bg-white/6 px-2 py-0.5 text-xs font-medium text-slate-300 hover:bg-white/12 cursor-pointer"
            >
              Done
            </button>
          </div>

          <div className="max-h-[62vh] space-y-4 overflow-y-auto pr-1">
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Tractors
              </div>
              <div className="space-y-1.5">
                {TRACTOR_CATALOG.map((t) => {
                  const selected = fleet.tractorId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSelectFleet({ ...fleet, tractorId: t.id })}
                      className={`w-full rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-amber-500/75 bg-amber-500/15'
                          : 'border-white/10 bg-white/4 hover:bg-white/8'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-100">
                          {t.name}
                        </span>
                        {selected && (
                          <span className="text-xs font-semibold text-amber-300">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {t.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                Trailers
              </div>
              <div className="space-y-1.5">
                {TRAILER_CATALOG.map((tr) => {
                  const selected = fleet.trailerId === tr.id;
                  return (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => onSelectFleet({ ...fleet, trailerId: tr.id })}
                      className={`w-full rounded-lg border p-2.5 text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-amber-500/75 bg-amber-500/15'
                          : 'border-white/10 bg-white/4 hover:bg-white/8'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-slate-100">
                          {tr.name}
                        </span>
                        {selected && (
                          <span className="text-xs font-semibold text-amber-300">
                            Active
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {tr.subtitle}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mission Complete Dialog */}
      {telemetry.completed && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0f131a]/97 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-emerald-400">
                  Delivery Complete · {route.target.label}
                </div>
                <h2 className="mt-1 font-display text-2xl font-bold text-slate-100">
                  {route.name}
                </h2>
              </div>

              {telemetry.scoreBreakdown && (
                <div className="flex flex-col items-end">
                  <div className="font-display text-3xl font-bold leading-none text-amber-400">
                    {telemetry.scoreBreakdown.rank}
                  </div>
                  <div className="mt-1 flex items-center gap-0.5">
                    {[1, 2, 3].map((n) => (
                      <Star
                        key={n}
                        className={`h-3.5 w-3.5 ${
                          n <= telemetry.scoreBreakdown!.stars
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-600'
                        }`}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>

            {telemetry.scoreBreakdown ? (
              <>
                <div className="mt-4 flex items-baseline justify-between border-y border-white/10 py-3">
                  <span className="text-xs font-medium text-slate-400">
                    Final Score
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono-tabular text-2xl font-bold text-slate-50">
                      {telemetry.scoreBreakdown.finalScore}
                    </span>
                    <span className="text-xs text-slate-400">pts</span>
                    {telemetry.scoreBreakdown.rigMultiplier > 1 && (
                      <span className="font-mono-tabular text-xs font-semibold text-amber-300">
                        (×{telemetry.scoreBreakdown.rigMultiplier.toFixed(2)} B-Double)
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Delivery Base</span>
                    <span className="font-mono-tabular text-slate-100">
                      +{telemetry.scoreBreakdown.baseScore}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Time ({formatTime(telemetry.elapsedSec)})</span>
                    <span className="font-mono-tabular text-emerald-400">
                      +{telemetry.scoreBreakdown.timeBonus}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>
                      Bay Alignment ({telemetry.scoreBreakdown.precisionPercent}%)
                    </span>
                    <span className="font-mono-tabular text-emerald-400">
                      +{telemetry.scoreBreakdown.precisionBonus}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Clean Road Bonus</span>
                    <span
                      className={`font-mono-tabular ${
                        telemetry.scoreBreakdown.cleanRoadBonus > 0
                          ? 'text-emerald-400'
                          : 'text-slate-500'
                      }`}
                    >
                      +{telemetry.scoreBreakdown.cleanRoadBonus}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Safe Articulation Bonus</span>
                    <span
                      className={`font-mono-tabular ${
                        telemetry.scoreBreakdown.safeArticulationBonus > 0
                          ? 'text-emerald-400'
                          : 'text-slate-500'
                      }`}
                    >
                      +{telemetry.scoreBreakdown.safeArticulationBonus}
                    </span>
                  </div>
                  {telemetry.scoreBreakdown.offRoadPenalty > 0 && (
                    <div className="flex justify-between text-red-300">
                      <span>
                        Off-Road ({telemetry.offRoadSeconds.toFixed(1)}s)
                      </span>
                      <span className="font-mono-tabular">
                        -{telemetry.scoreBreakdown.offRoadPenalty}
                      </span>
                    </div>
                  )}
                  {telemetry.scoreBreakdown.impactPenalty > 0 && (
                    <div className="flex justify-between text-red-300">
                      <span>Obstacle Hits ({telemetry.impacts})</span>
                      <span className="font-mono-tabular">
                        -{telemetry.scoreBreakdown.impactPenalty}
                      </span>
                    </div>
                  )}
                  {telemetry.scoreBreakdown.jackknifePenalty > 0 && (
                    <div className="flex justify-between text-red-300">
                      <span>Jackknife Locks</span>
                      <span className="font-mono-tabular">
                        -{telemetry.scoreBreakdown.jackknifePenalty}
                      </span>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-xs text-slate-400">
                  <span>Personal Best</span>
                  <span className="font-mono-tabular font-semibold text-amber-300">
                    {currentRecord?.bestScore !== undefined
                      ? `${currentRecord.bestScore} pts · ${formatTime(currentRecord.bestTimeSec)}`
                      : formatTime(telemetry.elapsedSec)}
                  </span>
                </div>
              </>
            ) : (
              <div className="mt-5 grid grid-cols-3 gap-3 border-y border-white/10 py-4">
                <div>
                  <div className="text-xs text-slate-400">Elapsed Time</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-100">
                    {formatTime(telemetry.elapsedSec)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Obstacle Hits</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-100">
                    {telemetry.impacts}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Personal Best</div>
                  <div className="mt-0.5 font-mono-tabular text-lg font-semibold text-amber-300">
                    {currentRecord ? formatTime(currentRecord.bestTimeSec) : '--:--'}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onReturnToMenu}
                className="rounded-lg border border-white/15 bg-white/6 px-3.5 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/14 cursor-pointer"
              >
                Menu
              </button>
              <button
                type="button"
                onClick={handleRestartClick}
                className="rounded-lg border border-white/15 bg-white/8 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-white/15 cursor-pointer"
              >
                Replay
              </button>
              {nextRoute && (
                <button
                  type="button"
                  onClick={() => onSelectRoute(nextRoute)}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 cursor-pointer"
                >
                  Next: {nextRoute.name}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Controls: 30% Larger Multi-Turn Steering Wheel on Left, D/R + Pedals on Right */}
      {!telemetry.completed && (
        <div className="pointer-events-none flex items-end justify-between gap-3">
          {/* Bottom-Left: 262px (+30%) Multi-Turn Steering Wheel */}
          <div
            ref={wheelRef}
            onPointerDown={handleWheelPointerDown}
            onPointerMove={handleWheelPointerMove}
            onPointerUp={handleWheelPointerEnd}
            onPointerCancel={handleWheelPointerEnd}
            onLostPointerCapture={handleWheelPointerEnd}
            onContextMenu={(e) => e.preventDefault()}
            className="pointer-events-auto relative flex h-[min(262px,42vw)] w-[min(262px,42vw)] items-center justify-center rounded-full touch-none select-none cursor-grab active:cursor-grabbing"
            aria-label="Multi-turn steering wheel"
          >
            <svg
              viewBox="0 0 180 180"
              className="h-full w-full drop-shadow-[0_14px_28px_rgba(0,0,0,0.68)]"
              style={{
                transform: `rotate(${activeWheelDeg.toFixed(1)}deg)`,
                transition: draggingWheel ? 'none' : 'transform 60ms linear',
              }}
            >
              <circle
                cx="90"
                cy="90"
                r="76"
                fill="none"
                stroke="#181d26"
                strokeWidth="19"
              />
              <circle
                cx="90"
                cy="90"
                r="76"
                fill="none"
                stroke="#334155"
                strokeWidth="1.5"
                opacity="0.75"
              />
              {[30, 60, 120, 150, 210, 240, 300, 330].map((deg) => (
                <line
                  key={deg}
                  x1="90"
                  y1="7"
                  x2="90"
                  y2="21"
                  stroke="#0f131a"
                  strokeWidth="2.5"
                  transform={`rotate(${deg} 90 90)`}
                />
              ))}
              <path d="M 83 5 L 97 5 L 95 23 L 85 23 Z" fill="#f59e0b" />
              <path d="M 22 81 L 66 85 L 66 98 L 22 98 Z" fill="#475569" />
              <path d="M 158 81 L 114 85 L 114 98 L 158 98 Z" fill="#475569" />
              <path d="M 80 110 L 100 110 L 102 162 L 78 162 Z" fill="#475569" />
              <circle
                cx="90"
                cy="92"
                r="26"
                fill="#1e2430"
                stroke="#64748b"
                strokeWidth="2.5"
              />
            </svg>

            <div className="pointer-events-none absolute flex h-12 w-12 flex-col items-center justify-center rounded-full border border-amber-500/40 bg-[#0f131a]/95">
              <span className="font-mono-tabular text-xs font-semibold leading-none text-slate-100">
                {turns < 0.05 ? '0.0' : `${turns.toFixed(1)}T`}
              </span>
              {turnSide && (
                <span className="mt-0.5 text-[9px] font-bold leading-none text-amber-400">
                  {turnSide}
                </span>
              )}
            </div>
          </div>

          {/* Bottom-Right: Single Commuting D/R Toggle + Brake & Taller Accelerator */}
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            <button
              type="button"
              onPointerDown={handleGearToggle}
              aria-label="Toggle forward or reverse gear"
              className="flex items-center gap-1 rounded-lg border border-white/14 bg-[#0f131a]/94 p-1 shadow-lg touch-none select-none cursor-pointer"
            >
              <span
                className={`w-10 rounded-md py-1 text-center text-xs font-bold transition-colors ${
                  telemetry.gear === 'D'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                D
              </span>
              <span
                className={`w-10 rounded-md py-1 text-center text-xs font-bold transition-colors ${
                  telemetry.gear === 'R'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-400'
                }`}
              >
                R
              </span>
            </button>

            <div className="flex items-end gap-3">
              {/* Brake Pedal: Same width (w-20), shorter height (h-20) */}
              <button
                type="button"
                onPointerDown={handleBrakeDown}
                onPointerUp={handleBrakeUp}
                onPointerLeave={handleBrakeUp}
                onPointerCancel={handleBrakeUp}
                onLostPointerCapture={handleBrakeUp}
                className={`flex h-20 w-20 flex-col items-center justify-between rounded-xl border p-2.5 shadow-xl touch-none select-none transition-transform cursor-pointer ${
                  pedalActive === 'brake'
                    ? 'scale-[0.97] border-red-400 bg-red-600/85 text-white'
                    : 'border-white/18 bg-[#171c26]/94 text-slate-100 hover:border-red-400/50'
                }`}
              >
                <div className="flex w-full flex-col gap-1.5 opacity-45">
                  <div className="h-1 w-full rounded bg-slate-300" />
                  <div className="h-1 w-full rounded bg-slate-300" />
                  <div className="h-1 w-full rounded bg-slate-300" />
                </div>
                <span className="font-display text-sm font-bold tracking-wide uppercase">
                  Brake
                </span>
              </button>

              {/* Accelerator Pedal: Same width (w-20), taller height (h-32) */}
              <button
                type="button"
                onPointerDown={handleGasDown}
                onPointerUp={handleGasUp}
                onPointerLeave={handleGasUp}
                onPointerCancel={handleGasUp}
                onLostPointerCapture={handleGasUp}
                className={`flex h-32 w-20 flex-col items-center justify-between rounded-xl border p-2.5 shadow-xl touch-none select-none transition-transform cursor-pointer ${
                  pedalActive === 'gas'
                    ? telemetry.gear === 'R'
                      ? 'scale-[0.97] border-sky-400 bg-sky-600/85 text-white'
                      : 'scale-[0.97] border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-white/18 bg-[#171c26]/94 text-slate-100 hover:border-amber-400/50'
                }`}
              >
                <div className="flex w-full flex-col gap-2 opacity-45">
                  <div className="h-1 w-full rounded bg-slate-300" />
                  <div className="h-1 w-full rounded bg-slate-300" />
                  <div className="h-1 w-full rounded bg-slate-300" />
                  <div className="h-1 w-full rounded bg-slate-300" />
                  <div className="h-1 w-full rounded bg-slate-300" />
                </div>
                <span className="font-display text-sm font-bold tracking-wide uppercase">
                  {telemetry.gear === 'R' ? 'Rev' : 'Gas'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
