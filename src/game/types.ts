export type GearMode = 'D' | 'R' | 'N';

export type MenuShowcaseFocus = 'overview' | 'tractor' | 'trailer' | 'map';

export type EditorTool = 'select' | 'pan' | 'road' | 'pad' | 'obstacle';

export type EditorSelection =
  | { kind: 'start' }
  | { kind: 'target' }
  | { kind: 'road'; index: number }
  | { kind: 'pad'; index: number }
  | { kind: 'obstacle'; index: number }
  | null;

export type TractorId = 'glb_hauler' | 'long_nose' | 'cabover' | 'heavy_offroad';
export type TrailerId =
  | 'glb_trailer'
  | 'glb_double'
  | 'box_van'
  | 'flatbed'
  | 'tanker'
  | 'double_van';

export interface FleetSelection {
  tractorId: TractorId;
  trailerId: TrailerId;
}

export type ObstacleKind =
  | 'container'
  | 'barrier'
  | 'pillar'
  | 'boulder'
  | 'parked_trailer'
  | 'cone';

export interface ObstacleDef {
  id: string;
  kind: ObstacleKind;
  x: number;
  z: number;
  width: number;  // local X extent (meters)
  length: number; // local Z extent (meters)
  height: number; // visual height (meters)
  yaw: number;    // radians
  color?: string;
}

export interface RoadNode {
  x: number;
  y: number; // target elevation in meters
  z: number;
  width: number;
}

export interface YardPad {
  x: number;
  y: number;
  z: number;
  width: number;
  length: number;
  yaw: number;
}

export interface TargetZone {
  x: number;
  z: number;
  yaw: number; // expected tractor/trailer orientation in radians
  width: number;
  length: number;
  requireReverse: boolean;
  label: string;
}

export interface RouteDef {
  id: string;
  index: number;
  name: string;
  subtitle: string;
  difficulty: 'Standard' | 'Technical' | 'Challenging' | 'Expert' | 'Master';
  description: string;
  boundsRadius: number;
  startPos: { x: number; z: number; yaw: number };
  target: TargetZone;
  roadSpines: RoadNode[][];
  pads: YardPad[];
  obstacles: ObstacleDef[];
  environmentTint:
    | 'coastal'
    | 'quarry'
    | 'alpine'
    | 'terminal'
    | 'ridge'
    | 'night_port'
    | 'night_mountain';
}

export interface TerrainField {
  size: number;       // world width/depth (centered at 0,0)
  resolution: number; // grid subdivisions per side
  heights: Float32Array;
  roadMask: Float32Array; // 0 = natural terrain, 1 = paved road/pad
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out?: { x: number; y: number; z: number }): {
    x: number;
    y: number;
    z: number;
  };
  isRoadAt(x: number, z: number): number;
}

export interface ControlInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  reverse: number;  // 0..1
  steer: number;    // -1 (right) .. +1 (left)
  steerTargetNorm?: number | null; // exact multi-turn wheel position (-1..1) when using on-screen wheel
  handbrake: boolean;
}

export interface TruckPhysicsState {
  // Tractor rear tandem axle center in world XZ
  tractorX: number;
  tractorY: number;
  tractorZ: number;
  tractorYaw: number;
  tractorPitch: number;
  tractorRoll: number;
  steerAngle: number; // front wheel steer angle (radians)
  speed: number;      // longitudinal speed m/s (+ forward, - reverse)
  gear: GearMode;
  wheelSpin: number;  // cumulative wheel rotation radians

  // 5th wheel / kingpin world coordinates
  kingpinX: number;
  kingpinY: number;
  kingpinZ: number;
  kingpinAngle: number; // articulation yaw (tractorYaw - trailerYaw), radians

  // Trailer center / rear tandem
  trailerX: number;
  trailerY: number;
  trailerZ: number;
  trailerYaw: number;
  trailerPitch: number;
  trailerRoll: number;

  // Optional 2nd articulated trailer (B-Double)
  hasSecondTrailer: boolean;
  kingpin2X: number;
  kingpin2Y: number;
  kingpin2Z: number;
  kingpin2Angle: number; // articulation yaw (trailerYaw - trailer2Yaw), radians
  trailer2X: number;
  trailer2Y: number;
  trailer2Z: number;
  trailer2Yaw: number;
  trailer2Pitch: number;
  trailer2Roll: number;

  // Dynamics & feedback
  gradePercent: number;       // current road grade % (+ uphill, - downhill)
  engineLoad: number;         // 0..1
  isBraking: boolean;
  isOffRoad: boolean;
  offRoadSeconds: number;
  isJackknifeWarning: boolean;
  isJackknifeLocked: boolean;
  jackknifeCount: number;
  impacts: number;
  lastImpactForce: number;
  lastImpactAt: number;
}

export type ScoreRank = 'S' | 'A' | 'B' | 'C';

export interface ScoreBreakdown {
  baseScore: number;
  timeBonus: number;
  precisionBonus: number;
  cleanRoadBonus: number;
  safeArticulationBonus: number;
  offRoadPenalty: number;
  impactPenalty: number;
  jackknifePenalty: number;
  rigMultiplier: number;
  finalScore: number;
  stars: 1 | 2 | 3;
  rank: ScoreRank;
  precisionPercent: number;
}

export interface HudTelemetry {
  speedKmh: number;
  gear: GearMode;
  gradePercent: number;
  kingpinDeg: number;
  kingpin2Deg?: number;
  steerNorm: number;
  isJackknifeWarning: boolean;
  isJackknifeLocked: boolean;
  isOffRoad: boolean;
  offRoadSeconds: number;
  impacts: number;
  elapsedSec: number;
  liveScore: number;
  distanceToTarget: number;
  alignmentProgress: number; // 0..1 (1 = parked and locked in Zone B)
  positionAligned: boolean;
  angleAligned: boolean;
  completed: boolean;
  cameraAzimuthDeg: number;
  cameraMode: 'iso' | 'rear';
  scoreBreakdown?: ScoreBreakdown;
}

export interface RouteRecord {
  bestTimeSec: number;
  fewestImpacts: number;
  bestScore?: number;
  bestRank?: ScoreRank;
  bestStars?: 1 | 2 | 3;
}
