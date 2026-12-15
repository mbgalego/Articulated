import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GameHUD } from './components/GameHUD';
import { LevelEditor } from './components/LevelEditor';
import { SettingsPanel } from './components/SettingsPanel';
import { TitleMenu } from './components/TitleMenu';
import { TripSetup } from './components/TripSetup';
import {
  cloneRouteAsCustom,
  createBlankCustomRoute,
  loadCustomRoutes,
  saveCustomRoutes,
} from './game/customRoutes';
import { ROUTES } from './game/routes';
import {
  loadCustomConvoys,
  loadLiverySelection,
  loadLoadoutPreference,
  LoadoutPreference,
  loadSettings,
  saveCustomConvoys,
  saveLiverySelection,
  saveLoadoutPreference,
  saveSettings,
} from './game/SettingsManager';
import { TruckSceneManager } from './game/TruckSceneManager';
import {
  ControlInput,
  ConvoySkinSet,
  FleetSelection,
  GameSettings,
  HudTelemetry,
  LiverySelection,
  MenuShowcaseFocus,
  PayloadClass,
  RouteDef,
  RouteRecord,
  ScoreRank,
  WeatherOverride,
} from './game/types';

const STORAGE_KEY = 'kingpin_haul_records_v1';
const FLEET_STORAGE_KEY = 'kingpin_haul_fleet_v2';

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  gear: 'D',
  gradePercent: 0,
  kingpinDeg: 0,
  steerNorm: 0,
  isJackknifeWarning: false,
  isJackknifeLocked: false,
  isOffRoad: false,
  offRoadSeconds: 0,
  impacts: 0,
  elapsedSec: 0,
  liveScore: 1000,
  distanceToTarget: 0,
  alignmentProgress: 0,
  positionAligned: false,
  angleAligned: false,
  completed: false,
  cameraAzimuthDeg: 0,
  cameraMode: 'iso',
  payloadClass: 'standard',
  payloadKg: 10000,
  cgHeightM: 2.1,
  weatherType: 'clear',
  weatherIntensity: 0,
  gripFactor: 1.0,
  windSpeedMs: 0,
  cleanRunMultiplier: 1.25,
  cleanConditionsMet: 3,
  drsScale: 1.0,
};

const RANK_ORDER: Record<ScoreRank, number> = {
  S: 4,
  A: 3,
  B: 2,
  C: 1,
};

function loadRecords(): Record<string, RouteRecord> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, RouteRecord>) : {};
  } catch {
    return {};
  }
}

function loadFleet(): FleetSelection {
  try {
    const raw = localStorage.getItem(FLEET_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FleetSelection>;
      if (parsed.tractorId && parsed.trailerId) {
        return { tractorId: parsed.tractorId, trailerId: parsed.trailerId };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { tractorId: 'glb_hauler', trailerId: 'glb_trailer' };
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const managerRef = useRef<TruckSceneManager | null>(null);

  const [customRoutes, setCustomRoutes] = useState<RouteDef[]>(loadCustomRoutes);
  const [currentRoute, setCurrentRoute] = useState<RouteDef>(ROUTES[0]);
  const [fleet, setFleet] = useState<FleetSelection>(loadFleet);
  const [loadout, setLoadout] = useState<LoadoutPreference>(loadLoadoutPreference);
  const [settings, setSettings] = useState<GameSettings>(loadSettings);
  const [liverySelection, setLiverySelection] =
    useState<LiverySelection>(loadLiverySelection);
  const [customConvoys, setCustomConvoys] =
    useState<ConvoySkinSet[]>(loadCustomConvoys);

  const [appMode, setAppMode] = useState<'menu' | 'playing' | 'editor'>('menu');
  const [editingRoute, setEditingRoute] = useState<RouteDef | null>(null);
  const editorReturnModeRef = useRef<'menu' | 'playing'>('menu');
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [records, setRecords] = useState<Record<string, RouteRecord>>(loadRecords);
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [showRouteMenu, setShowRouteMenu] = useState(false);
  const [showFleetMenu, setShowFleetMenu] = useState(false);
  const [showTripSetup, setShowTripSetup] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const allRoutes = useMemo(
    () => [...ROUTES, ...customRoutes],
    [customRoutes],
  );
  const customRouteIds = useMemo(
    () => new Set(customRoutes.map((r) => r.id)),
    [customRoutes],
  );

  const routeRef = useRef<RouteDef>(currentRoute);
  routeRef.current = currentRoute;

  const handleTelemetry = useCallback((next: HudTelemetry) => {
    setTelemetry(next);
    if (next.completed) {
      const rId = routeRef.current.id;
      const bd = next.scoreBreakdown;
      setRecords((prev) => {
        const existing = prev[rId];
        const bestTimeSec = existing
          ? Math.min(existing.bestTimeSec, next.elapsedSec)
          : next.elapsedSec;
        const fewestImpacts = existing
          ? Math.min(existing.fewestImpacts, next.impacts)
          : next.impacts;
        const bestScore = bd
          ? existing?.bestScore !== undefined
            ? Math.max(existing.bestScore, bd.finalScore)
            : bd.finalScore
          : existing?.bestScore;
        const bestStars = bd
          ? existing?.bestStars !== undefined
            ? (Math.max(existing.bestStars, bd.stars) as 1 | 2 | 3)
            : bd.stars
          : existing?.bestStars;
        const bestRank = bd
          ? existing?.bestRank
            ? RANK_ORDER[bd.rank] >= RANK_ORDER[existing.bestRank]
              ? bd.rank
              : existing.bestRank
            : bd.rank
          : existing?.bestRank;
        const bestNormalizedScore = bd
          ? existing?.bestNormalizedScore !== undefined
            ? Math.max(existing.bestNormalizedScore, bd.normalizedScore)
            : bd.normalizedScore
          : existing?.bestNormalizedScore;
        const isCleanNow = Boolean(bd && bd.cleanConditionsMet === 3);
        const bestCleanRun = Boolean(existing?.bestCleanRun || isCleanNow);

        const updated: Record<string, RouteRecord> = {
          ...prev,
          [rId]: {
            bestTimeSec,
            fewestImpacts,
            bestScore,
            bestStars,
            bestRank,
            bestNormalizedScore,
            bestCleanRun,
          },
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // Ignore storage quota errors
        }
        return updated;
      });
    }
  }, []);

  const initialFleetRef = useRef<FleetSelection>(fleet);
  const initialLoadoutRef = useRef<LoadoutPreference>(loadout);
  const initialSettingsRef = useRef<GameSettings>(settings);
  const initialLiveryRef = useRef<LiverySelection>(liverySelection);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const manager = new TruckSceneManager(
      el,
      handleTelemetry,
      (lost) => setContextLost(lost),
      initialFleetRef.current,
      initialLoadoutRef.current,
      initialSettingsRef.current,
      initialLiveryRef.current,
    );
    managerRef.current = manager;

    return () => {
      manager.dispose();
      managerRef.current = null;
    };
  }, [handleTelemetry]);

  const handleSelectRoute = useCallback((route: RouteDef) => {
    setCurrentRoute(route);
    setShowRouteMenu(false);
    setShowFleetMenu(false);
    managerRef.current?.loadRoute(route);
  }, []);

  const handleSelectFleet = useCallback((nextFleet: FleetSelection) => {
    setFleet(nextFleet);
    try {
      localStorage.setItem(FLEET_STORAGE_KEY, JSON.stringify(nextFleet));
    } catch {
      // Ignore quota errors
    }
    managerRef.current?.setFleet(nextFleet);
  }, []);

  const handleChangePayload = useCallback((payloadClass: PayloadClass) => {
    setLoadout((prev) => {
      const next = { ...prev, payloadClass };
      saveLoadoutPreference(next);
      return next;
    });
    managerRef.current?.configureSession({ payloadClass });
  }, []);

  const handleChangeWeather = useCallback(
    (weatherOverride: WeatherOverride | null) => {
      setLoadout((prev) => {
        const next = { ...prev, weatherOverride };
        saveLoadoutPreference(next);
        return next;
      });
      managerRef.current?.configureSession({ weatherOverride });
    },
    [],
  );

  const handleChangeSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    managerRef.current?.applySettings(next);
  }, []);

  const handleChangeLivery = useCallback((next: LiverySelection) => {
    setLiverySelection(next);
    saveLiverySelection(next);
    managerRef.current?.applyLivery(next);
  }, []);

  const handleSaveConvoy = useCallback(
    (name: string) => {
      const nextSet: ConvoySkinSet = {
        id: `convoy_custom_${Date.now()}`,
        name,
        tractorLiveryId: liverySelection.tractorLiveryId,
        trailerLiveryId: liverySelection.trailerLiveryId,
        secondTrailerLiveryId: liverySelection.secondTrailerLiveryId,
        builtin: false,
      };
      setCustomConvoys((prev) => {
        const next = [nextSet, ...prev];
        saveCustomConvoys(next);
        return next;
      });
    },
    [liverySelection],
  );

  const handleDeleteConvoy = useCallback((id: string) => {
    setCustomConvoys((prev) => {
      const next = prev.filter((c) => c.id !== id);
      saveCustomConvoys(next);
      return next;
    });
  }, []);

  const upsertCustomRoute = useCallback(
    (routeToSave: RouteDef): RouteDef => {
      const isExistingCustom = customRoutes.some((r) => r.id === routeToSave.id);
      const savedRoute: RouteDef = isExistingCustom
        ? routeToSave
        : {
            ...routeToSave,
            id: routeToSave.id.startsWith('custom_')
              ? routeToSave.id
              : `custom_${Date.now()}`,
            index: ROUTES.length + customRoutes.length + 1,
          };
      const next = isExistingCustom
        ? customRoutes.map((r) => (r.id === savedRoute.id ? savedRoute : r))
        : [...customRoutes, savedRoute];
      setCustomRoutes(next);
      saveCustomRoutes(next);
      return savedRoute;
    },
    [customRoutes],
  );

  const handlePlay = useCallback(() => {
    setShowRouteMenu(false);
    setShowFleetMenu(false);
    setShowTripSetup(false);
    setShowSettings(false);
    setAppMode('playing');
    managerRef.current?.setMenuMode(false);
  }, []);

  const handleReturnToMenu = useCallback(() => {
    setShowRouteMenu(false);
    setShowFleetMenu(false);
    setShowTripSetup(false);
    setShowSettings(false);
    setAppMode('menu');
    managerRef.current?.setMenuMode(true);
  }, []);

  const handleCreateCustomRoute = useCallback(() => {
    editorReturnModeRef.current = appMode === 'menu' ? 'menu' : 'playing';
    setShowRouteMenu(false);
    setShowFleetMenu(false);
    setShowTripSetup(false);
    setShowSettings(false);
    const blank = createBlankCustomRoute(allRoutes.length + 1);
    setAppMode('editor');
    setEditingRoute(blank);
  }, [allRoutes.length, appMode]);

  const handleEditRoute = useCallback(
    (route: RouteDef) => {
      editorReturnModeRef.current = appMode === 'menu' ? 'menu' : 'playing';
      setShowRouteMenu(false);
      setShowFleetMenu(false);
      setShowTripSetup(false);
      setShowSettings(false);
      setAppMode('editor');
      if (customRouteIds.has(route.id)) {
        setEditingRoute(route);
      } else {
        setEditingRoute(cloneRouteAsCustom(route, allRoutes.length + 1));
      }
    },
    [allRoutes.length, appMode, customRouteIds],
  );

  const handleDeleteCustomRoute = useCallback(
    (routeId: string) => {
      setCustomRoutes((prev) => {
        const next = prev.filter((r) => r.id !== routeId);
        saveCustomRoutes(next);
        return next;
      });
      if (currentRoute.id === routeId) {
        setCurrentRoute(ROUTES[0]);
        managerRef.current?.loadRoute(ROUTES[0]);
      }
    },
    [currentRoute.id],
  );

  const handleSaveAndPlay = useCallback(
    (draft: RouteDef) => {
      const saved = upsertCustomRoute(draft);
      setEditingRoute(null);
      setAppMode('playing');
      setCurrentRoute(saved);
      managerRef.current?.exitEditorMode(saved);
    },
    [upsertCustomRoute],
  );

  const handleSaveOnly = useCallback(
    (draft: RouteDef) => {
      const saved = upsertCustomRoute(draft);
      setEditingRoute(saved);
      if (currentRoute.id === saved.id) {
        setCurrentRoute(saved);
      }
    },
    [currentRoute.id, upsertCustomRoute],
  );

  const handleCloseEditor = useCallback(() => {
    setEditingRoute(null);
    const returnMode = editorReturnModeRef.current;
    setAppMode(returnMode);
    managerRef.current?.exitEditorMode(routeRef.current);
    if (returnMode === 'menu') {
      managerRef.current?.setMenuMode(true);
    }
  }, []);

  const handleDuplicateInEditor = useCallback(
    (draft: RouteDef) => {
      const cloned = cloneRouteAsCustom(draft, allRoutes.length + 1);
      const saved = upsertCustomRoute(cloned);
      setEditingRoute(saved);
    },
    [allRoutes.length, upsertCustomRoute],
  );

  const handleRestart = useCallback(() => {
    managerRef.current?.resetTruck();
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioEnabled((prev) => {
      const next = !prev;
      managerRef.current?.audio.setEnabled(next);
      return next;
    });
  }, []);

  const handleToggleGear = useCallback(() => {
    managerRef.current?.toggleGear();
  }, []);

  const handleToggleCameraMode = useCallback(() => {
    managerRef.current?.toggleCameraMode();
  }, []);

  const handleMenuFocusChange = useCallback((focus: MenuShowcaseFocus) => {
    managerRef.current?.setMenuFocus(focus);
  }, []);

  const handleZoomMenuCamera = useCallback((deltaDist: number) => {
    managerRef.current?.zoomCameraBy(deltaDist);
  }, []);

  const handleRotateMenuCamera = useCallback((deltaRad: number) => {
    managerRef.current?.rotateCameraBy(deltaRad);
  }, []);

  const handleSetMenuAutoOrbit = useCallback((enabled: boolean) => {
    managerRef.current?.setMenuAutoOrbit(enabled);
  }, []);

  const handleResetMenuCamera = useCallback(() => {
    managerRef.current?.resetMenuCamera();
  }, []);

  const handleVirtualInput = useCallback((partial: Partial<ControlInput>) => {
    managerRef.current?.setVirtualInput(partial);
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0e1116]">
      {/* Isolated WebGL Canvas Mount */}
      <div ref={mountRef} className="h-full w-full" />

      {contextLost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0e1116]/95 p-6 text-center">
          <div className="max-w-sm rounded-xl border border-white/15 bg-[#151a23] p-6">
            <h2 className="font-display text-xl font-bold text-slate-100">
              3D Viewport Paused
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Graphics context was temporarily suspended by your browser. Reload or wait a moment to restore the 3D scene.
            </p>
          </div>
        </div>
      )}

      {appMode === 'menu' && !editingRoute && (
        <TitleMenu
          route={currentRoute}
          routes={allRoutes}
          customRouteIds={customRouteIds}
          fleet={fleet}
          records={records}
          payloadClass={loadout.payloadClass}
          weatherOverride={loadout.weatherOverride}
          activeWeatherType={telemetry.weatherType}
          liverySelection={liverySelection}
          customConvoys={customConvoys}
          audioEnabled={audioEnabled}
          onToggleAudio={handleToggleAudio}
          onMenuFocusChange={handleMenuFocusChange}
          onZoomCamera={handleZoomMenuCamera}
          onRotateCamera={handleRotateMenuCamera}
          onSetAutoOrbit={handleSetMenuAutoOrbit}
          onResetCamera={handleResetMenuCamera}
          onPlay={handlePlay}
          onSelectFleet={handleSelectFleet}
          onSelectRoute={handleSelectRoute}
          onCreateCustomRoute={handleCreateCustomRoute}
          onEditRoute={handleEditRoute}
          onDeleteCustomRoute={handleDeleteCustomRoute}
          onOpenTripSetup={() => setShowTripSetup(true)}
          onOpenSettings={() => setShowSettings(true)}
          onChangeLivery={handleChangeLivery}
          onSaveConvoy={handleSaveConvoy}
          onDeleteConvoy={handleDeleteConvoy}
        />
      )}

      {appMode === 'playing' && !editingRoute && (
        <GameHUD
          route={currentRoute}
          routes={allRoutes}
          customRouteIds={customRouteIds}
          fleet={fleet}
          telemetry={telemetry}
          records={records}
          settings={settings}
          liverySelection={liverySelection}
          customConvoys={customConvoys}
          audioEnabled={audioEnabled}
          onToggleAudio={handleToggleAudio}
          showRouteMenu={showRouteMenu}
          onToggleRouteMenu={() => {
            setShowFleetMenu(false);
            setShowRouteMenu((m) => !m);
          }}
          showFleetMenu={showFleetMenu}
          onToggleFleetMenu={() => {
            setShowRouteMenu(false);
            setShowFleetMenu((m) => !m);
          }}
          onSelectFleet={handleSelectFleet}
          onSelectRoute={handleSelectRoute}
          onCreateCustomRoute={handleCreateCustomRoute}
          onEditRoute={handleEditRoute}
          onDeleteCustomRoute={handleDeleteCustomRoute}
          onOpenTripSetup={() => setShowTripSetup(true)}
          onOpenSettings={() => setShowSettings(true)}
          onChangeLivery={handleChangeLivery}
          onSaveConvoy={handleSaveConvoy}
          onDeleteConvoy={handleDeleteConvoy}
          onRestart={handleRestart}
          onReturnToMenu={handleReturnToMenu}
          onToggleCameraMode={handleToggleCameraMode}
          onToggleGear={handleToggleGear}
          onVirtualInput={handleVirtualInput}
        />
      )}

      {appMode === 'editor' && editingRoute && (
        <LevelEditor
          key={editingRoute.id}
          initialRoute={editingRoute}
          manager={managerRef.current}
          onSaveAndPlay={handleSaveAndPlay}
          onSaveOnly={handleSaveOnly}
          onClose={handleCloseEditor}
          onDuplicate={handleDuplicateInEditor}
        />
      )}

      <TripSetup
        open={showTripSetup}
        route={currentRoute}
        fleet={fleet}
        payloadClass={loadout.payloadClass}
        weatherOverride={loadout.weatherOverride}
        activeWeatherType={telemetry.weatherType}
        activeWeatherIntensity={telemetry.weatherIntensity}
        onChangePayload={handleChangePayload}
        onChangeWeather={handleChangeWeather}
        onClose={() => setShowTripSetup(false)}
      />

      <SettingsPanel
        open={showSettings}
        settings={settings}
        effectiveQuality={managerRef.current?.getEffectiveQuality() ?? settings.quality}
        isSoftwareGl={managerRef.current?.isSoftwareWebGL() ?? false}
        onChange={handleChangeSettings}
        onClose={() => setShowSettings(false)}
      />
    </div>
  );
}
