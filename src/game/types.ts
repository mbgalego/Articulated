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
  | 'reefer'
  | 'curtainside'
  | 'lowboy'
  | 'dump'
  | 'open_water'
  | 'open_slurry'
  | 'open_bitumen'
  | 'double_van';

export type PayloadClass = 'light' | 'standard' | 'heavy' | 'oversize';

export type WeatherType = 'clear' | 'fog' | 'rain' | 'storm' | 'snow' | 'blizzard';

export type QualityTier = 'low' | 'medium' | 'high';

export interface FleetSelection {
  tractorId: TractorId;
  trailerId: TrailerId;
}

export interface WeatherConfig {
  type: WeatherType;
  intensity: number; // 0..1
}

export type WeatherOverride = WeatherConfig | { type: 'random' };

export interface SessionConfig {
  trailerId: TrailerId;
  payloadClass: PayloadClass;
  weather: WeatherConfig;
}

export interface CargoSpec {
  class: PayloadClass;
  label: string;
  shortLabel: string;
  payloadKg: number;
  cgHeightM: number; // informational; HUD warning when > 2.5m
  cgOffsetZ: number; // informational only
  widthM: number; // drives collision radius
  heightM: number; // informational only
  hazardous: boolean;
}

export interface TrailerAxleSpec {
  kingpinToAxleM: number;
  frontOverhangM: number;
  rearOverhangM: number;
}

export interface LiquidSpec {
  liquidName: string;
  densityKgM3: number;
  viscosity: number; // 0..1 (0 = watery, 1 = thick tar)
  naturalFreq: number; // rad/s slosh resonant frequency
  dampingRatio: number; // dimensionless viscous damping ratio
  colorHex: number;
  deepColorHex: number;
  splashColorHex: number;
  roughness: number;
  metalness: number;
  opacity: number;
  vatHalfWidthM: number;
  vatHalfLengthM: number;
  vatDepthM: number;
  initialFillRatio: number;
}

export interface TrailerSpecs {
  id: TrailerId;
  name: string;
  subtitle: string;
  unladenMassKg: number;
  cgHeightM: number; // used as wind lever arm
  halfWidthM: number;
  cdAreaM2: number; // side area * drag coefficient for crosswind
  maxPayloadKg: number;
  axle: TrailerAxleSpec;
  isDouble: boolean;
  liquid?: LiquidSpec;
  second?: TrailerAxleSpec & {
    unladenMassKg: number;
    hitchOffsetBehindAxleM: number;
  };
  collision: {
    tractorOffsetsM: number[];
    trailerOffsetsM: number[];
    trailer2OffsetsM?: number[];
  };
}

export interface WeatherState {
  type: WeatherType;
  intensity: number; // 0..1
  wetness: number; // 0..1 road water / slush
  snowCover: number; // 0..1 settled snow on road
  temperatureC: number; // informational
  windSpeedMs: number;
  windDirectionRad: number;
  precipitationRate: number; // mm/h (derived from type * intensity)
}

export type BiomeId =
  | 'coastal'
  | 'quarry'
  | 'alpine'
  | 'terminal'
  | 'ridge'
  | 'night_port'
  | 'night_mountain';

export interface EnvironmentState {
  biome: BiomeId;
  timeOfDay: 'day' | 'night';
  weather: WeatherState;
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  exposure: number;
  keyLightColor: number;
  keyLightIntensity: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  rimLightColor: number;
  rimLightIntensity: number;
  envIntensity: number;
  lightShaftStrength: number;
}

export interface GameSettings {
  quality: QualityTier;
  dynamicResolution: boolean;
  showDrsBadge: boolean;
  showPerfOverlay: boolean;
}

export interface LiveryUnlockRule {
  kind: 'default' | 'rank' | 'cleanRuns';
  routeId?: string;
  rank?: ScoreRank;
  count?: number;
}

export interface LiveryDef {
  id: string;
  name: string;
  subtitle: string;
  baseColor: number;
  accentColor: number;
  metallic: number;
  roughness: number;
  stripePattern: 'none' | 'racing' | 'chevron' | 'diagonal';
  reflectiveTape: boolean;
  dotNumber?: string;
  unlock?: LiveryUnlockRule;
}

export interface LiverySelection {
  tractorLiveryId: string;
  trailerLiveryId: string;
  secondTrailerLiveryId?: string;
}

export interface ConvoySkinSet {
  id: string;
  name: string;
  tractorLiveryId: string;
  trailerLiveryId: string;
  secondTrailerLiveryId?: string;
  unlock?: LiveryUnlockRule;
  builtin?: boolean;
}

export interface PerfSnapshot {
  emaFrameMs: number;
  p95FrameMs: number;
  physicsMs: number;
  drawCalls: number;
  triangles: number;
  quality: QualityTier;
  drsScale: number;
  isSoftwareGl: boolean;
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
  width: number; // local X extent (meters)
  length: number; // local Z extent (meters)
  height: number; // visual height (meters)
  yaw: number; // radians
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
  environmentTint: BiomeId;
  weather?: WeatherConfig;
}

export interface TerrainField {
  size: number; // world width/depth (centered at 0,0)
  resolution: number; // grid subdivisions per side
  heights: Float32Array;
  roadMask: Float32Array; // 0 = natural terrain, 1 = paved road/pad
  heightAt(x: number, z: number): number;
  normalAt(
    x: number,
    z: number,
    out?: { x: number; y: number; z: number },
  ): {
    x: number;
    y: number;
    z: number;
  };
  isRoadAt(x: number, z: number): number;
}

export interface ControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  reverse: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  steerTargetNorm?: number | null; // exact multi-turn wheel position (-1..1) when using on-screen wheel
  handbrake: boolean;
}

export interface TruckPhysicsState {
  trailerId: TrailerId;
  payloadClass: PayloadClass;

  // Tractor rear tandem axle center in world XZ
  tractorX: number;
  tractorY: number;
  tractorZ: number;
  tractorYaw: number;
  tractorPitch: number;
  tractorRoll: number;
  yawRateTractor: number;
  steerAngle: number; // front wheel steer angle (radians)
  speed: number; // longitudinal speed m/s (+ forward, - reverse)
  gear: GearMode;
  wheelSpin: number; // cumulative wheel rotation radians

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
  yawRateTrailer: number;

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
  yawRateTrailer2: number;

  // Dynamics & feedback
  gradePercent: number; // current road grade % (+ uphill, - downhill)
  engineLoad: number; // 0..1
  isBraking: boolean;
  isOffRoad: boolean;
  offRoadSeconds: number;
  isJackknifeWarning: boolean;
  isJackknifeLocked: boolean;
  jackknifeCount: number;
  impacts: number;
  lastImpactForce: number;
  lastImpactAt: number;
  hydroplaningLoss: number; // 0..0.35 temporary wet grip loss

  // Open-top liquid cargo slosh & spill state
  hasLiquidCargo: boolean;
  liquidFillLevel: number; // 1.0 (full initial) down to 0.10
  liquidSloshX: number; // lateral surface slope (rad, +X left)
  liquidSloshZ: number; // longitudinal surface slope (rad, +Z front)
  liquidSloshVelX: number;
  liquidSloshVelZ: number;
  liquidWaveAgitation: number; // 0..1 surface chop intensity
  liquidSpillRate: number; // 0..1 normalized instantaneous overflow rate
  liquidSpilledFraction: number; // 0..0.90 cumulative fraction lost
}

export type ScoreRank = 'S' | 'A' | 'B' | 'C';

export interface ScoreBreakdown {
  baseScore: number;
  timeBonus: number;
  precisionBonus: number;
  offRoadPenalty: number;
  impactPenalty: number;
  jackknifePenalty: number;
  spillPenalty: number;
  subtotal: number;
  rigMultiplier: number;
  weightMultiplier: number;
  afterRig: number;
  afterLoad: number;
  cleanRunMultiplier: number;
  cleanRunBonus: number;
  finalScore: number;
  maxPossibleScore: number;
  normalizedScore: number;
  stars: 1 | 2 | 3;
  rank: ScoreRank;
  precisionPercent: number;
  cleanConditionsMet: number;
  liquidDeliveredPercent?: number;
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
  payloadClass: PayloadClass;
  payloadKg: number;
  cgHeightM: number;
  weatherType: WeatherType;
  weatherIntensity: number;
  gripFactor: number;
  windSpeedMs: number;
  cleanRunMultiplier: number;
  cleanConditionsMet: number;
  liquidName?: string;
  liquidFillPercent?: number;
  liquidSpilling?: boolean;
  liquidViscosity?: number;
  drsScale: number;
  perf?: PerfSnapshot;
  scoreBreakdown?: ScoreBreakdown;
}

export interface RouteRecord {
  bestTimeSec: number;
  fewestImpacts: number;
  bestScore?: number;
  bestRank?: ScoreRank;
  bestStars?: 1 | 2 | 3;
  bestNormalizedScore?: number;
  bestCleanRun?: boolean;
}
