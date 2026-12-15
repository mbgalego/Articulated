import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Crosshair,
  Eye,
  Hand,
  Layers,
  Move,
  Play,
  Plus,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { WEATHER_PRESETS } from '../game/environment';
import { TruckSceneManager } from '../game/TruckSceneManager';
import {
  EditorSelection,
  EditorTool,
  ObstacleDef,
  ObstacleKind,
  RouteDef,
  WeatherType,
} from '../game/types';

interface LevelEditorProps {
  initialRoute: RouteDef;
  manager: TruckSceneManager | null;
  onSaveAndPlay: (route: RouteDef) => void;
  onSaveOnly: (route: RouteDef) => void;
  onClose: () => void;
  onDuplicate?: (route: RouteDef) => void;
}

type OpenMenu = 'level' | 'tool' | 'view' | null;

const OBSTACLE_PRESETS: Record<
  ObstacleKind,
  { label: string; width: number; length: number; height: number; color?: string }
> = {
  container: {
    label: 'Container',
    width: 2.6,
    length: 11.5,
    height: 2.9,
    color: '#b93829',
  },
  barrier: { label: 'Barrier', width: 0.9, length: 4.0, height: 1.05 },
  pillar: { label: 'Pillar', width: 1.8, length: 1.8, height: 4.8 },
  boulder: { label: 'Boulder', width: 4.0, length: 4.0, height: 2.7 },
  parked_trailer: {
    label: 'Parked Rig',
    width: 2.6,
    length: 12.2,
    height: 3.6,
  },
  cone: { label: 'Cone', width: 0.7, length: 0.7, height: 0.85 },
};

const CONTAINER_COLORS = ['#b93829', '#1d4e73', '#2e6b4e', '#b8761c'];

const BIOMES: RouteDef['environmentTint'][] = [
  'coastal',
  'quarry',
  'alpine',
  'terminal',
  'ridge',
  'night_port',
  'night_mountain',
];

const WEATHER_OPTIONS: WeatherType[] = [
  'clear',
  'fog',
  'rain',
  'storm',
  'snow',
  'blizzard',
];

export const LevelEditor: React.FC<LevelEditorProps> = ({
  initialRoute,
  manager,
  onSaveAndPlay,
  onSaveOnly,
  onClose,
  onDuplicate,
}) => {
  const [draft, setDraft] = useState<RouteDef>(() =>
    JSON.parse(JSON.stringify(initialRoute)) as RouteDef,
  );
  const [tool, setTool] = useState<EditorTool>('select');
  const [obstacleKind, setObstacleKind] = useState<ObstacleKind>('container');
  const [selected, setSelected] = useState<EditorSelection>(null);
  const [newNodeElev, setNewNodeElev] = useState(0);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);

  const topBarRef = useRef<HTMLDivElement | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const obstacleKindRef = useRef(obstacleKind);
  obstacleKindRef.current = obstacleKind;
  const newNodeElevRef = useRef(newNodeElev);
  newNodeElevRef.current = newNodeElev;

  const commitDraft = useCallback(
    (
      updater: (prev: RouteDef) => RouteDef,
      nextSelected: EditorSelection,
      rebuildTerrain: boolean,
      immediate = false,
    ) => {
      setDraft((prev) => {
        const next = updater(prev);
        draftRef.current = next;
        selectedRef.current = nextSelected;
        manager?.updateEditorDraft(next, nextSelected, rebuildTerrain, immediate);
        return next;
      });
      setSelected(nextSelected);
    },
    [manager],
  );

  // Enter 3D Live Editor Mode on mount / manager change
  useEffect(() => {
    if (!manager) return;

    manager.enterEditorMode(draftRef.current, {
      onSelect: (sel) => {
        setOpenMenu(null);
        selectedRef.current = sel;
        setSelected(sel);
        manager.updateEditorDraft(draftRef.current, sel, false);
      },
      onMoveItem: (target, nx, nz) => {
        const prev = draftRef.current;
        let next = prev;
        let needsTerrain = false;

        if (target.kind === 'start') {
          next = { ...prev, startPos: { ...prev.startPos, x: nx, z: nz } };
        } else if (target.kind === 'target') {
          next = { ...prev, target: { ...prev.target, x: nx, z: nz } };
        } else if (target.kind === 'road') {
          needsTerrain = true;
          const nextSpine = [...(prev.roadSpines[0] ?? [])];
          if (nextSpine[target.index]) {
            nextSpine[target.index] = { ...nextSpine[target.index], x: nx, z: nz };
          }
          next = { ...prev, roadSpines: [nextSpine] };
        } else if (target.kind === 'pad') {
          needsTerrain = true;
          const nextPads = [...prev.pads];
          if (nextPads[target.index]) {
            nextPads[target.index] = { ...nextPads[target.index], x: nx, z: nz };
          }
          next = { ...prev, pads: nextPads };
        } else if (target.kind === 'obstacle') {
          const nextObs = [...prev.obstacles];
          if (nextObs[target.index]) {
            nextObs[target.index] = { ...nextObs[target.index], x: nx, z: nz };
          }
          next = { ...prev, obstacles: nextObs };
        }

        draftRef.current = next;
        setDraft(next);
        manager.updateEditorDraft(next, selectedRef.current, needsTerrain, false);
      },
      onPlaceAt: (wx, wz) => {
        setOpenMenu(null);
        const activeTool = toolRef.current;
        const prev = draftRef.current;

        if (activeTool === 'road') {
          const nextNode = {
            x: Math.round(wx),
            y: newNodeElevRef.current,
            z: Math.round(wz),
            width: 11,
          };
          const nextSpine = [...(prev.roadSpines[0] ?? []), nextNode];
          const nextRoute = { ...prev, roadSpines: [nextSpine] };
          const nextSel: EditorSelection = { kind: 'road', index: nextSpine.length - 1 };
          draftRef.current = nextRoute;
          selectedRef.current = nextSel;
          setDraft(nextRoute);
          setSelected(nextSel);
          manager.updateEditorDraft(nextRoute, nextSel, true, true);
        } else if (activeTool === 'pad') {
          const nextPad = {
            x: Math.round(wx),
            y: newNodeElevRef.current,
            z: Math.round(wz),
            width: 24,
            length: 24,
            yaw: 0,
          };
          const nextPads = [...prev.pads, nextPad];
          const nextRoute = { ...prev, pads: nextPads };
          const nextSel: EditorSelection = { kind: 'pad', index: nextPads.length - 1 };
          draftRef.current = nextRoute;
          selectedRef.current = nextSel;
          setDraft(nextRoute);
          setSelected(nextSel);
          manager.updateEditorDraft(nextRoute, nextSel, true, true);
        } else if (activeTool === 'obstacle') {
          const kind = obstacleKindRef.current;
          const preset = OBSTACLE_PRESETS[kind];
          const nextObs: ObstacleDef = {
            id: `obs_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            kind,
            x: Math.round(wx),
            z: Math.round(wz),
            width: preset.width,
            length: preset.length,
            height: preset.height,
            yaw: 0,
            color: preset.color,
          };
          const nextObstacles = [...prev.obstacles, nextObs];
          const nextRoute = { ...prev, obstacles: nextObstacles };
          const nextSel: EditorSelection = { kind: 'obstacle', index: nextObstacles.length - 1 };
          draftRef.current = nextRoute;
          selectedRef.current = nextSel;
          setDraft(nextRoute);
          setSelected(nextSel);
          manager.updateEditorDraft(nextRoute, nextSel, true, true);
        }
      },
    });
  }, [manager]);

  // Sync active tool to TruckSceneManager
  useEffect(() => {
    manager?.setEditorTool(tool);
  }, [manager, tool]);

  // Close open dropdown when clicking outside the top bar or pressing Escape
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (topBarRef.current && !topBarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const spine = draft.roadSpines[0] ?? [];

  const selectTool = (nextTool: EditorTool) => {
    setTool(nextTool);
    setOpenMenu(null);
  };

  const deleteSelected = () => {
    if (!selected) return;
    if (selected.kind === 'road') {
      commitDraft(
        (prev) => ({
          ...prev,
          roadSpines: [(prev.roadSpines[0] ?? []).filter((_, i) => i !== selected.index)],
        }),
        null,
        true,
        true,
      );
    } else if (selected.kind === 'pad') {
      commitDraft(
        (prev) => ({
          ...prev,
          pads: prev.pads.filter((_, i) => i !== selected.index),
        }),
        null,
        true,
        true,
      );
    } else if (selected.kind === 'obstacle') {
      commitDraft(
        (prev) => ({
          ...prev,
          obstacles: prev.obstacles.filter((_, i) => i !== selected.index),
        }),
        null,
        true,
        true,
      );
    }
  };

  const insertRoadNodeAfter = (idx: number) => {
    const curr = spine[idx];
    if (!curr) return;
    const next = spine[idx + 1];
    const inserted = next
      ? {
          x: Math.round(((curr.x + next.x) * 0.5) * 2) / 2,
          y: Math.round(((curr.y + next.y) * 0.5) * 2) / 2,
          z: Math.round(((curr.z + next.z) * 0.5) * 2) / 2,
          width: curr.width,
        }
      : {
          x: Math.min(155, curr.x + 14),
          y: curr.y,
          z: curr.z,
          width: curr.width,
        };
    commitDraft(
      (prev) => {
        const s = [...(prev.roadSpines[0] ?? [])];
        s.splice(idx + 1, 0, inserted);
        return { ...prev, roadSpines: [s] };
      },
      { kind: 'road', index: idx + 1 },
      true,
      true,
    );
  };

  const buildFinalRoute = (): RouteDef => ({
    ...draft,
    subtitle: `${draft.environmentTint
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')} · Custom Level`,
    target: {
      ...draft.target,
      label: draft.target.requireReverse ? 'Bay B · Reverse' : 'Bay B',
    },
  });

  const activeToolLabel =
    tool === 'select'
      ? 'Move'
      : tool === 'pan'
        ? 'Pan'
        : tool === 'road'
          ? '+ Road'
          : tool === 'pad'
            ? '+ Pad'
            : `+ ${OBSTACLE_PRESETS[obstacleKind].label}`;

  const selectedRoadNode = selected?.kind === 'road' ? spine[selected.index] : null;
  const selectedPad = selected?.kind === 'pad' ? draft.pads[selected.index] : null;
  const selectedObstacle = selected?.kind === 'obstacle' ? draft.obstacles[selected.index] : null;

  const toolHint =
    tool === 'select'
      ? 'Tap or drag items in 3D to move · Drag empty terrain to orbit · Scroll or pinch to zoom'
      : tool === 'pan'
        ? 'Drag anywhere to pan across the terrain · Pinch or scroll to zoom'
        : tool === 'road'
          ? `Tap 3D terrain to add Road Point (${newNodeElev.toFixed(1)}m height) · Drag to orbit`
          : tool === 'pad'
            ? `Tap 3D terrain to place Yard Pad (${newNodeElev.toFixed(1)}m height) · Drag to orbit`
            : `Tap 3D terrain to place ${OBSTACLE_PRESETS[obstacleKind].label} · Drag to orbit`;

  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-2.5 sm:p-4">
      {/* Slim Top Toolbar with Dropdown Menus */}
      <div ref={topBarRef} className="pointer-events-auto relative mx-auto w-full max-w-5xl">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/14 bg-[#0f131a]/94 px-2.5 py-1.5 shadow-xl sm:px-3.5">
          {/* Left: Dropdown Triggers */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Level Dropdown Trigger */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'level' ? null : 'level'))}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                openMenu === 'level'
                  ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
                  : 'border-white/14 bg-white/6 text-slate-100 hover:bg-white/12'
              }`}
            >
              <Layers className="h-3.5 w-3.5 text-amber-400" />
              <span className="max-w-[110px] truncate sm:max-w-[170px]">{draft.name || 'Level'}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>

            {/* Tool / Add Dropdown Trigger */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'tool' ? null : 'tool'))}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                openMenu === 'tool' || tool !== 'select'
                  ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
                  : 'border-white/14 bg-white/6 text-slate-100 hover:bg-white/12'
              }`}
            >
              {tool === 'pan' ? (
                <Hand className="h-3.5 w-3.5" />
              ) : tool === 'select' ? (
                <Move className="h-3.5 w-3.5" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>{activeToolLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>

            {/* View / Camera Dropdown Trigger */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'view' ? null : 'view'))}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                openMenu === 'view'
                  ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
                  : 'border-white/14 bg-white/6 text-slate-200 hover:bg-white/12'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>View</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>
          </div>

          {/* Right: Save / Play / Close */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onSaveOnly(buildFinalRoute());
              }}
              className="flex items-center gap-1 rounded-lg border border-white/15 bg-white/8 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/15 whitespace-nowrap cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Save</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                onSaveAndPlay(buildFinalRoute());
              }}
              className="flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Play</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-slate-300 hover:bg-white/12 cursor-pointer"
              aria-label="Close Editor"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Dropdown 1: Level & Environment */}
        {openMenu === 'level' && (
          <div className="absolute left-0 top-full mt-2 w-[min(360px,calc(100vw-1.5rem))] rounded-xl border border-white/14 bg-[#0f131a]/96 p-3.5 shadow-2xl space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-400">
                Level Name
              </label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => {
                  const name = e.target.value;
                  commitDraft((prev) => ({ ...prev, name }), selected, false);
                }}
                placeholder="Level Name"
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#090c11] px-2.5 py-1.5 text-sm text-slate-100 outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <div className="text-xs font-medium text-slate-400">
                Environment Biome
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {BIOMES.map((b) => {
                  const active = draft.environmentTint === b;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() =>
                        commitDraft(
                          (prev) => ({ ...prev, environmentTint: b }),
                          selected,
                          true,
                          true,
                        )
                      }
                      className={`rounded-md border px-2 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-400/80 bg-amber-500/20 text-amber-300'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {b.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium text-slate-400">
                <span>Weather</span>
                {draft.weather && draft.weather.type !== 'clear' && (
                  <span className="font-mono-tabular text-amber-300">
                    {Math.round(draft.weather.intensity * 100)}%
                  </span>
                )}
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {WEATHER_OPTIONS.map((w) => {
                  const active = (draft.weather?.type ?? 'clear') === w;
                  return (
                    <button
                      key={w}
                      type="button"
                      onClick={() =>
                        commitDraft(
                          (prev) => ({
                            ...prev,
                            weather: {
                              type: w,
                              intensity:
                                w === 'clear'
                                  ? 0
                                  : prev.weather && prev.weather.type !== 'clear'
                                    ? prev.weather.intensity
                                    : 0.7,
                            },
                          }),
                          selected,
                          false,
                        )
                      }
                      className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-sky-400/80 bg-sky-500/20 text-sky-300'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {WEATHER_PRESETS[w].name}
                    </button>
                  );
                })}
              </div>
              {draft.weather && draft.weather.type !== 'clear' && (
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={draft.weather.intensity}
                  onChange={(e) => {
                    const intensity = Number(e.target.value);
                    commitDraft(
                      (prev) => ({
                        ...prev,
                        weather: {
                          type: prev.weather?.type ?? 'rain',
                          intensity,
                        },
                      }),
                      selected,
                      false,
                    );
                  }}
                  className="mt-2 w-full accent-sky-400"
                />
              )}
            </div>

            <div className="border-t border-white/10 pt-2.5">
              <div className="font-mono-tabular text-xs text-slate-400">
                {spine.length} Road Points · {draft.pads.length} Pads · {draft.obstacles.length} Obstacles
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const last = spine[spine.length - 1] ?? {
                      x: draft.startPos.x,
                      y: 0,
                      z: draft.startPos.z,
                      width: 11,
                    };
                    commitDraft(
                      (prev) => ({
                        ...prev,
                        roadSpines: [
                          [
                            ...(prev.roadSpines[0] ?? []),
                            {
                              x: Math.min(155, last.x + 16),
                              y: last.y,
                              z: last.z,
                              width: last.width,
                            },
                          ],
                        ],
                      }),
                      { kind: 'road', index: spine.length },
                      true,
                      true,
                    );
                    setOpenMenu(null);
                  }}
                  className="flex items-center gap-1 rounded-md border border-white/14 bg-white/6 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Extend Road</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    commitDraft((prev) => ({ ...prev, obstacles: [] }), null, true, true);
                    setOpenMenu(null);
                  }}
                  className="rounded-md border border-white/14 bg-white/6 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/12 cursor-pointer"
                >
                  Clear Obstacles
                </button>
                {onDuplicate && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenu(null);
                      onDuplicate(buildFinalRoute());
                    }}
                    className="flex items-center gap-1 rounded-md border border-white/14 bg-white/6 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Clone</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Dropdown 2: Tools & Placement */}
        {openMenu === 'tool' && (
          <div className="absolute left-0 top-full mt-2 w-[min(360px,calc(100vw-1.5rem))] rounded-xl border border-white/14 bg-[#0f131a]/96 p-3.5 shadow-2xl space-y-3 sm:left-24">
            <div>
              <div className="text-xs font-medium text-slate-400">
                Navigation &amp; Editing
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => selectTool('select')}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                    tool === 'select'
                      ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Move className="h-3.5 w-3.5" />
                  <span>Move / Select</span>
                </button>
                <button
                  type="button"
                  onClick={() => selectTool('pan')}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                    tool === 'pan'
                      ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Hand className="h-3.5 w-3.5" />
                  <span>Pan Map</span>
                </button>
              </div>
            </div>

            <div className="border-t border-white/10 pt-2.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>Add Road / Yard Pad</span>
                <span className="font-mono-tabular text-amber-300">
                  Height {newNodeElev.toFixed(1)}m
                </span>
              </div>
              <input
                type="range"
                min={-4}
                max={18}
                step={0.5}
                value={newNodeElev}
                onChange={(e) => setNewNodeElev(Number(e.target.value))}
                className="mt-1.5 w-full accent-amber-500"
              />
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => selectTool('road')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                    tool === 'road'
                      ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Road Point</span>
                </button>
                <button
                  type="button"
                  onClick={() => selectTool('pad')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium cursor-pointer ${
                    tool === 'pad'
                      ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                      : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Yard Pad</span>
                </button>
              </div>
            </div>

            <div className="border-t border-white/10 pt-2.5">
              <div className="text-xs font-medium text-slate-400">
                Place Obstacle
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                {(Object.entries(OBSTACLE_PRESETS) as [
                  ObstacleKind,
                  (typeof OBSTACLE_PRESETS)[ObstacleKind],
                ][]).map(([k, preset]) => {
                  const active = tool === 'obstacle' && obstacleKind === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setObstacleKind(k);
                        setTool('obstacle');
                        setOpenMenu(null);
                      }}
                      className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        active
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                          : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Dropdown 3: 3D Camera & Zoom Presets */}
        {openMenu === 'view' && (
          <div className="absolute left-0 top-full mt-2 w-[min(280px,calc(100vw-1.5rem))] rounded-xl border border-white/14 bg-[#0f131a]/96 p-3.5 shadow-2xl space-y-2.5 sm:left-48">
            <div className="text-xs font-medium text-slate-400">Camera Angles</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  manager?.setEditorCameraPreset('iso');
                  setOpenMenu(null);
                }}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                3/4 Isometric
              </button>
              <button
                type="button"
                onClick={() => {
                  manager?.setEditorCameraPreset('top');
                  setOpenMenu(null);
                }}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                Top-Down Plan
              </button>
              <button
                type="button"
                onClick={() => {
                  manager?.setEditorCameraPreset('side');
                  setOpenMenu(null);
                }}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                Side Slope View
              </button>
              <button
                type="button"
                onClick={() => {
                  manager?.setEditorCameraPreset('reset');
                  setOpenMenu(null);
                }}
                className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                Reset View
              </button>
            </div>

            <div className="flex items-center gap-1.5 border-t border-white/10 pt-2.5">
              <button
                type="button"
                onClick={() => manager?.zoomCameraBy(-12)}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                <ZoomIn className="h-3.5 w-3.5" />
                <span>Zoom In</span>
              </button>
              <button
                type="button"
                onClick={() => manager?.zoomCameraBy(12)}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                <ZoomOut className="h-3.5 w-3.5" />
                <span>Zoom Out</span>
              </button>
            </div>

            {selected && (
              <button
                type="button"
                onClick={() => {
                  manager?.focusSelectedInEditor();
                  setOpenMenu(null);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25 cursor-pointer"
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>Center on Selected</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom Floating Selection Bar (Slim, leaves 3D center unobstructed) */}
      {selected ? (
        <div className="pointer-events-auto mx-auto w-full max-w-2xl rounded-xl border border-white/14 bg-[#0f131a]/94 px-3.5 py-2.5 shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <div className="text-sm font-semibold text-amber-300">
              {selected.kind === 'start'
                ? 'Start Zone A (Rig Spawn)'
                : selected.kind === 'target'
                  ? 'Target Bay B'
                  : selected.kind === 'road'
                    ? `Road Point #${selected.index + 1}`
                    : selected.kind === 'pad'
                      ? `Yard Pad #${selected.index + 1}`
                      : OBSTACLE_PRESETS[selectedObstacle?.kind ?? 'container'].label}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                title="Focus Camera"
                onClick={() => manager?.focusSelectedInEditor()}
                className="flex h-7 items-center gap-1 rounded-md border border-white/12 bg-white/5 px-2 text-xs text-slate-200 hover:bg-white/12 cursor-pointer"
              >
                <Crosshair className="h-3 w-3" />
                <span className="hidden sm:inline">Focus</span>
              </button>
              {selected.kind === 'road' && (
                <button
                  type="button"
                  onClick={() => insertRoadNodeAfter(selected.index)}
                  className="flex h-7 items-center gap-1 rounded-md border border-sky-400/35 bg-sky-500/15 px-2 text-xs font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>Insert Next</span>
                </button>
              )}
              {(selected.kind === 'road' ||
                selected.kind === 'pad' ||
                selected.kind === 'obstacle') && (
                <button
                  type="button"
                  onClick={deleteSelected}
                  className="flex h-7 items-center gap-1 rounded-md border border-red-400/30 bg-red-500/15 px-2 text-xs font-medium text-red-300 hover:bg-red-500/30 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="button"
                aria-label="Deselect"
                onClick={() => {
                  setSelected(null);
                  selectedRef.current = null;
                  manager?.updateEditorDraft(draftRef.current, null, false);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/12 bg-white/5 text-slate-300 hover:bg-white/12 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Selection Properties */}
          {selected.kind === 'start' && (
            <div className="mt-2">
              <div className="flex justify-between text-xs text-slate-300">
                <span>Start Heading</span>
                <span className="font-mono-tabular">
                  {Math.round((draft.startPos.yaw * 180) / Math.PI)}°
                </span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={5}
                value={Math.round((draft.startPos.yaw * 180) / Math.PI)}
                onChange={(e) => {
                  const yaw = (Number(e.target.value) * Math.PI) / 180;
                  commitDraft(
                    (prev) => ({ ...prev, startPos: { ...prev.startPos, yaw } }),
                    selected,
                    false,
                  );
                }}
                className="mt-1 w-full accent-sky-400"
              />
            </div>
          )}

          {selected.kind === 'target' && (
            <div className="mt-2 flex flex-wrap items-center gap-4">
              <div className="min-w-[180px] flex-1">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Bay Orientation</span>
                  <span className="font-mono-tabular">
                    {Math.round((draft.target.yaw * 180) / Math.PI)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={Math.round((draft.target.yaw * 180) / Math.PI)}
                  onChange={(e) => {
                    const yaw = (Number(e.target.value) * Math.PI) / 180;
                    commitDraft(
                      (prev) => ({ ...prev, target: { ...prev.target, yaw } }),
                      selected,
                      false,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.target.requireReverse}
                  onChange={(e) => {
                    const requireReverse = e.target.checked;
                    commitDraft(
                      (prev) => ({ ...prev, target: { ...prev.target, requireReverse } }),
                      selected,
                      false,
                    );
                  }}
                  className="accent-amber-500"
                />
                <span>Require Reverse Dock</span>
              </label>
            </div>
          )}

          {selectedRoadNode && selected.kind === 'road' && (
            <div className="mt-2 grid grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Elevation (Y)</span>
                  <span className="font-mono-tabular text-amber-300">
                    {selectedRoadNode.y.toFixed(1)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={-4}
                  max={18}
                  step={0.5}
                  value={selectedRoadNode.y}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    commitDraft(
                      (prev) => {
                        const s = [...(prev.roadSpines[0] ?? [])];
                        s[selected.index] = { ...s[selected.index], y };
                        return { ...prev, roadSpines: [s] };
                      },
                      selected,
                      true,
                      true,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Road Width</span>
                  <span className="font-mono-tabular">
                    {selectedRoadNode.width.toFixed(1)} m
                  </span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={16}
                  step={0.5}
                  value={selectedRoadNode.width}
                  onChange={(e) => {
                    const width = Number(e.target.value);
                    commitDraft(
                      (prev) => {
                        const s = [...(prev.roadSpines[0] ?? [])];
                        s[selected.index] = { ...s[selected.index], width };
                        return { ...prev, roadSpines: [s] };
                      },
                      selected,
                      true,
                      true,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>
            </div>
          )}

          {selectedPad && selected.kind === 'pad' && (
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Height (Y)</span>
                  <span className="font-mono-tabular text-amber-300">
                    {selectedPad.y.toFixed(1)}m
                  </span>
                </div>
                <input
                  type="range"
                  min={-4}
                  max={18}
                  step={0.5}
                  value={selectedPad.y}
                  onChange={(e) => {
                    const y = Number(e.target.value);
                    commitDraft(
                      (prev) => {
                        const pads = [...prev.pads];
                        pads[selected.index] = { ...pads[selected.index], y };
                        return { ...prev, pads };
                      },
                      selected,
                      true,
                      true,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Width</span>
                  <span className="font-mono-tabular">{selectedPad.width}m</span>
                </div>
                <input
                  type="range"
                  min={14}
                  max={48}
                  step={2}
                  value={selectedPad.width}
                  onChange={(e) => {
                    const width = Number(e.target.value);
                    commitDraft(
                      (prev) => {
                        const pads = [...prev.pads];
                        pads[selected.index] = { ...pads[selected.index], width };
                        return { ...prev, pads };
                      },
                      selected,
                      true,
                      true,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Length</span>
                  <span className="font-mono-tabular">{selectedPad.length}m</span>
                </div>
                <input
                  type="range"
                  min={14}
                  max={48}
                  step={2}
                  value={selectedPad.length}
                  onChange={(e) => {
                    const length = Number(e.target.value);
                    commitDraft(
                      (prev) => {
                        const pads = [...prev.pads];
                        pads[selected.index] = { ...pads[selected.index], length };
                        return { ...prev, pads };
                      },
                      selected,
                      true,
                      true,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Angle</span>
                  <span className="font-mono-tabular">
                    {Math.round((selectedPad.yaw * 180) / Math.PI)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={Math.round((selectedPad.yaw * 180) / Math.PI)}
                  onChange={(e) => {
                    const yaw = (Number(e.target.value) * Math.PI) / 180;
                    commitDraft(
                      (prev) => {
                        const pads = [...prev.pads];
                        pads[selected.index] = { ...pads[selected.index], yaw };
                        return { ...prev, pads };
                      },
                      selected,
                      true,
                      true,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>
            </div>
          )}

          {selectedObstacle && selected.kind === 'obstacle' && (
            <div className="mt-2 flex flex-wrap items-center gap-4">
              <div className="min-w-[180px] flex-1">
                <div className="flex justify-between text-xs text-slate-300">
                  <span>Rotation</span>
                  <span className="font-mono-tabular">
                    {Math.round((selectedObstacle.yaw * 180) / Math.PI)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={5}
                  value={Math.round((selectedObstacle.yaw * 180) / Math.PI)}
                  onChange={(e) => {
                    const yaw = (Number(e.target.value) * Math.PI) / 180;
                    commitDraft(
                      (prev) => {
                        const obs = [...prev.obstacles];
                        obs[selected.index] = { ...obs[selected.index], yaw };
                        return { ...prev, obstacles: obs };
                      },
                      selected,
                      false,
                    );
                  }}
                  className="mt-1 w-full accent-amber-500"
                />
              </div>

              {selectedObstacle.kind === 'container' && (
                <div className="flex items-center gap-1.5">
                  {CONTAINER_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() =>
                        commitDraft(
                          (prev) => {
                            const obs = [...prev.obstacles];
                            obs[selected.index] = { ...obs[selected.index], color: hex };
                            return { ...prev, obstacles: obs };
                          },
                          selected,
                          true,
                          true,
                        )
                      }
                      className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                        selectedObstacle.color === hex ? 'border-white scale-110' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Container color ${hex}`}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="pointer-events-none mx-auto rounded-lg bg-[#0f131a]/82 px-3 py-1 text-center text-xs text-slate-300">
          {toolHint}
        </div>
      )}
    </div>
  );
};
