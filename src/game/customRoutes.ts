import { RouteDef } from './types';

const CUSTOM_ROUTES_KEY = 'kingpin_haul_custom_routes_v1';

export function loadCustomRoutes(): RouteDef[] {
  try {
    const raw = localStorage.getItem(CUSTOM_ROUTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RouteDef[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomRoutes(routes: RouteDef[]): void {
  try {
    localStorage.setItem(CUSTOM_ROUTES_KEY, JSON.stringify(routes));
  } catch {
    // Ignore storage quota issues
  }
}

export function createBlankCustomRoute(nextIndex: number): RouteDef {
  return {
    id: `custom_${Date.now()}`,
    index: nextIndex,
    name: `Custom Route ${nextIndex}`,
    subtitle: 'Custom Maneuvering Course',
    difficulty: 'Technical',
    description: 'Player-created route.',
    boundsRadius: 135,
    environmentTint: 'quarry',
    weather: { type: 'clear', intensity: 0 },
    startPos: { x: -48, z: 40, yaw: 0 },
    target: {
      x: 46,
      z: -38,
      yaw: Math.PI * 0.5,
      width: 4.8,
      length: 18.0,
      requireReverse: false,
      label: 'Bay B',
    },
    pads: [
      { x: -48, y: 0, z: 36, width: 22, length: 30, yaw: 0 },
      { x: 46, y: 4, z: -38, width: 32, length: 24, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -48, y: 0, z: 42, width: 11.5 },
        { x: -44, y: 0.5, z: 12, width: 11 },
        { x: -12, y: 4.5, z: -6, width: 11 },
        { x: 20, y: 4.0, z: -38, width: 11 },
        { x: 48, y: 4.0, z: -38, width: 11.5 },
      ],
    ],
    obstacles: [
      {
        id: `obs_${Date.now()}_1`,
        kind: 'container',
        x: -22,
        z: 10,
        width: 2.6,
        length: 11,
        height: 2.9,
        yaw: 0.3,
        color: '#b93829',
      },
      {
        id: `obs_${Date.now()}_2`,
        kind: 'barrier',
        x: 8,
        z: -22,
        width: 0.9,
        length: 4.2,
        height: 1.05,
        yaw: 0.8,
      },
    ],
  };
}

export function cloneRouteAsCustom(source: RouteDef, nextIndex: number): RouteDef {
  const copy = JSON.parse(JSON.stringify(source)) as RouteDef;
  copy.id = `custom_${Date.now()}`;
  copy.index = nextIndex;
  copy.name = `${source.name} (Custom)`;
  return copy;
}
