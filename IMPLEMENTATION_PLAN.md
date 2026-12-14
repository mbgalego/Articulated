# Articulated — Detailed Implementation Plan (Revised)

**Features in scope (Phase 0–2):**
- Dynamic Cargo Weight (mass / power / braking)
- Weather System (state, grip physics, particles, wet roads, audio)
- Dynamic Resolution
- Clean Run Bonus (consolidated scoring + normalization)
- Liveries & Decals
- Convoy Skins (local presets)
- Trailer Variants (2 in Phase 1, 2 conditional in Phase 2)
- Tire Marks & Mud/Snow Buildup (visual polish)
- SSAO + Light Shafts (quality-gated post FX)

**Deferred / dropped (see §10):**
- Web Worker Physics (gated on Phase 0 profiling)
- SSR
- Volumetric ray-marched fog + `GodRaysPass`
- Terrain rutting / deformation
- Bridge clearance validation / 3D collisions
- Windshield ice + wiper simulation
- Autocarrier / livestock trailers
- Multiplayer convoy sync
- CG-driven rollover physics

**Guiding rules:**
- Every new mechanic reads from one source of truth: `RigSpec` (vehicle/cargo) and `EnvironmentState` (biome × time-of-day × weather).
- Nothing new owns `scene.fog`, sky, exposure, or pixel ratio except `EnvironmentDirector` and `RenderPipeline`.
- Any numeric claim in the Definition of Done must be measurable with the Phase 0 perf harness or a Vitest test.
- `agents.md` rules apply to every phase: bump version in `TitleMenu.tsx` + `agents.md`, sync docs, preserve storage keys, dispose all new resources.

---

## 0. Foundations (Phase 0)

These are prerequisites for nearly every feature. Do not start §1–§9 without them.

### 0.1 RigSpecs — one source of truth for vehicle geometry and mass

Today `physics.ts` hardcodes `TRUCK_SPECS` / `DOUBLE_TRAILER_SPECS`, collision offsets are hardcoded per single/double (`physics.ts` L728–731), and `TRAILER_CATALOG` in `models.ts` has no physics data.

**New file:** `src/game/rigSpecs.ts` (keep `types.ts` type-only).

```typescript
// src/game/types.ts — additions
export type PayloadClass = 'light' | 'standard' | 'heavy' | 'oversize';

export interface SessionConfig {
  trailerId: TrailerId;
  payloadClass: PayloadClass;
  weather: { type: WeatherType; intensity: number };
}

export interface CargoSpec {
  class: PayloadClass;
  label: string;
  payloadKg: number;
  cgHeightM: number;      // informational; HUD warning only (see §10 rollover note)
  cgOffsetZ: number;      // informational only
  widthM: number;         // drives collision radius
  heightM: number;        // informational only (no bridge geometry)
  hazardous: boolean;     // reserved
}

export interface TrailerAxleSpec {
  kingpinToAxleM: number;
  frontOverhangM: number;
  rearOverhangM: number;
}

export interface TrailerSpecs {
  id: TrailerId;
  name: string;
  subtitle: string;
  unladenMassKg: number;
  cgHeightM: number;      // used as wind lever arm; not a rollover simulation
  halfWidthM: number;
  cdAreaM2: number;       // side area × drag coefficient for crosswind
  maxPayloadKg: number;
  axle: TrailerAxleSpec;  // lead trailer, or single trailer
  isDouble: boolean;
  second?: TrailerAxleSpec & {
    unladenMassKg: number;
    hitchOffsetBehindAxleM: number; // -1.35 for B-double lead bridge
  };
  collision: {
    tractorOffsetsM: number[];
    trailerOffsetsM: number[];
    trailer2OffsetsM?: number[];
  };
}
```

**Mass calibration rule:** the *standard* load must reproduce today's handling baseline, so existing routes/scores/feel don't silently shift.

| Trailer | Unladen | Standard payload (10 t) | Laden bracket | Today's constant |
|---|---|---|---|---|
| Single (`glb_trailer`, `box_van`, `flatbed`, `tanker`) | 6800 kg | 10000 kg | 16800 kg | `TRUCK_SPECS.trailerMass = 16800` |
| B-double (`glb_double`, `double_van`) | lead 6600 + pup 4400 = 11000 kg | 10000 kg split proportional to unladen (60/40) | 21000 kg | `10800 + 10200 = 21000` |
| `reefer` (new) | 7200 kg | 10000 kg | 17200 kg | — |
| `curtainside` (new) | 7000 kg | 10000 kg | 17000 kg | — |
| `lowboy` (Phase 2 conditional) | 9000 kg, CG −0.4 m | 10000 kg | 19000 kg | — |
| `dump` (Phase 2 conditional) | 8600 kg | 10000 kg | 18600 kg | — |

- Existing trailer IDs must produce **identical** axle geometry and collision offsets to current constants (`TRUCK_SPECS.trailerKingpinToAxle`, `trailerFrontOverhang`, `trailerRearOverhang`, `DOUBLE_TRAILER_SPECS.*`, arrays at `physics.ts` L728–730, radius 1.24). Enforce with a parity test.
- `TRAILER_CATALOG` in `models.ts` is replaced by a projection of `TRAILER_SPECS` (`Object.values(TRAILER_SPECS)`), so UI and physics cannot drift.
- `models.ts` reads axle dimensions from `TRAILER_SPECS[id].axle` instead of `TRUCK_SPECS` constants.

```typescript
// src/game/rigSpecs.ts
export const CARGO_CATALOG: Record<PayloadClass, CargoSpec> = {
  light:    { class: 'light',    label: 'Light Freight · 4 t',  payloadKg: 4000,  cgHeightM: 1.8, cgOffsetZ: 0.5,  widthM: 2.5, heightM: 3.8, hazardous: false },
  standard: { class: 'standard', label: 'Standard Load · 10 t', payloadKg: 10000, cgHeightM: 2.1, cgOffsetZ: 0.0,  widthM: 2.5, heightM: 4.0, hazardous: false },
  heavy:    { class: 'heavy',    label: 'Heavy Haul · 16 t',    payloadKg: 16000, cgHeightM: 2.4, cgOffsetZ: -0.5, widthM: 2.5, heightM: 4.2, hazardous: false },
  oversize: { class: 'oversize', label: 'Oversize · 24 t',      payloadKg: 24000, cgHeightM: 2.8, cgOffsetZ: -1.0, widthM: 3.2, heightM: 4.4, hazardous: false },
};

export function collisionRadiusM(trailer: TrailerSpecs, cargo: CargoSpec): number {
  // Baseline single trailer: max(1.28, 2.5/2=1.25) ≈ current 1.24 radius.
  return Math.max(trailer.halfWidthM, cargo.widthM * 0.5) - 0.04;
}
```

**Physics refactor (`src/game/physics.ts`):**
- `TruckPhysicsState` gains `trailerId: TrailerId`, `payloadClass: PayloadClass`. `hasSecondTrailer` is derived from `isDoubleTrailerId(state.trailerId)`.
- `TruckPhysicsEngine.step(state, input, terrain, route, dt, weather)` — drop the separate `isDouble` argument; derive everything from `TRAILER_SPECS[state.trailerId]` and `CARGO_CATALOG[state.payloadClass]`.
- `createInitialPhysicsState(route, terrain, config: SessionConfig)` — replaces the current `(route, terrain, isDoubleTrailer)` signature.
- `TruckSceneManager` currently recreates state in several places (`resetTruck` L778, `loadRoute`→`resetTruck`, `exitEditorMode`, editor fast path L722 and throttled rebuild L758/767, `setFleet` coupling sync L528–556). Route all of them through one private `rebuildSessionState(config)` helper. Add public `configureSession(partial: Partial<SessionConfig>)`.
- `syncCoupledTrailerPositions(s, terrain)` derives double/single from `s.trailerId`.
- Add to `TruckPhysicsState`: `yawRateTractor`, `yawRateTrailer`, `yawRateTrailer2` (rad/s, last sub-step) — needed by telemetry, tire marks, and weather wind torque. Keep them numbers (serializable).

### 0.2 EnvironmentDirector — one owner of sky, fog, lights, exposure

Today `BIOME_PALETTES` (`TruckSceneManager.ts` L57–110) plus `rebuildRouteGeometry` (L~568) set `scene.background`, `scene.fog`, light colors/intensities, `scene.environmentIntensity`, and `toneMappingExposure`, using `isNightRoute()`. Weather presets must not become a second owner.

**New file:** `src/game/environment.ts`

```typescript
export interface WeatherState {
  type: WeatherType;
  intensity: number;        // 0..1
  wetness: number;          // 0..1 road water / slush
  snowCover: number;        // 0..1 settled snow on road
  temperatureC: number;     // informational
  windSpeedMs: number;
  windDirectionRad: number;
  precipitationRate: number; // mm/h (derived from type × intensity)
}

export interface EnvironmentState {
  biome: RouteDef['environmentTint'];
  timeOfDay: 'day' | 'night';
  weather: WeatherState;
  // Derived (computed, never persisted):
  skyColor: number;
  fogColor: number;
  fogDensity: number;       // FogExp2 density
  exposure: number;
  keyLightColor: number;
  keyLightIntensity: number;
  hemiIntensity: number;
  envIntensity: number;
}
```

- `resolveEnvironment(biome, timeOfDay, weather): EnvironmentState` is a **pure function**: starts from the existing `BIOME_PALETTES` values and applies weather preset deltas/palette overrides. It reproduces current clear-day values exactly (test it).
- `EnvironmentDirector` holds current `EnvironmentState` and is the only code that writes `scene.background`, `scene.fog`, lights, `scene.environmentIntensity`, and `renderer.toneMappingExposure`. `rebuildRouteGeometry` delegates those lines to it.
- Weather visuals (particles, wet material, audio) read from the director; they never mutate it.
- `RouteDef` gains optional `weather?: { type: WeatherType; intensity: number }`. Missing → `{ type: 'clear', intensity: 0 }`. Custom routes saved under `kingpin_haul_custom_routes_v1` remain valid because the field is optional.

### 0.3 RenderPipeline — renderer, composer, resize, pixel ratio, quality tier

**New file:** `src/game/RenderPipeline.ts`

- Owns `WebGLRenderer` creation/config currently in the `TruckSceneManager` constructor (L~242–269), `handleResize` (L2247–2256), pixel ratio, and an optional `EffectComposer`.
- Qualities: `'low' | 'medium' | 'high'`. `isSoftwareGl` forces `'low'`. Default `'high'` on hardware GL.
- Single `applySize()` computes `w × h × dpr × drsScale` and updates renderer, camera aspect, composer, and all passes. Only called on actual change (resize, DRS scale change, quality change) — never every frame.
- Software-GL behavior stays as today: no shadows, no post FX, existing `afterDraw` throttle (L2394–2414) untouched.
- `dispose()` disposes composer render targets and passes before `renderer.dispose()`.

### 0.4 Scoring pipeline — ordered, additive, normalized

Replace inconsistent bonus handling before adding cargo/clean-run modifiers.

**`src/game/scoring.ts`:**
- Remove `cleanRoadBonus` (+250) and `safeArticulationBonus` (+100) as separate concepts; they are folded into a single **Clean Run** modifier (§4).
- Pipeline:

```typescript
const subtotal = Math.max(100, baseScore + timeBonus + precisionBonus - offRoadPenalty - impactPenalty - jackknifePenalty);
const afterRig = Math.round(subtotal * rigMultiplier);
const afterLoad = Math.round(afterRig * weightMultiplier);
const cleanRunBonus = Math.round(afterLoad * (cleanRunMultiplier - 1));
const finalScore = afterLoad + cleanRunBonus;
```

- `maxPossibleScore(rig, payload)` = `Math.round((1000 + 450 + 250) * rigMultiplier * weightMultiplier * 1.25)`.
- `normalizedScore = Math.round((finalScore / maxPossibleScore) * 1000)`.
- Rank/stars are computed from `normalizedScore` (not raw score) so heavy oversize B-doubles and light singles share one scale. Initial thresholds: S ≥ 820 with `impacts === 0 && offRoadSeconds < 0.5`; A ≥ 680 with `impacts <= 1`; B ≥ 520; else C. Tune against reference runs in tests.
- `computeLiveScore` uses the same modifier pipeline (without precision, as today) so the HUD live score and final score move consistently.
- `RouteRecord` (storage key `kingpin_haul_records_v1` unchanged) gains optional `bestNormalizedScore?: number` and `bestCleanRun?: boolean`. Existing fields (`bestScore`, `bestRank`, …) are retained and updated as before; old saves load with defaults.

### 0.5 Trip setup + settings state (App-level)

- `App.tsx` currently has `appMode: 'menu' | 'playing' | 'editor'`. Do **not** add a new mode; add a `TripSetup` overlay (accessible from `TitleMenu` "Start Haul" and from `GameHUD`) that edits `SessionConfig` and calls `manager.configureSession(...)`.
- `GameSettings` (`{ quality, dynamicResolution, showDrsBadge, showPerfOverlay }`) stored in new key `kingpin_haul_settings_v1`; loadout stored in new key `kingpin_haul_loadout_v1`. Existing keys stay untouched.
- `src/game/SettingsManager.ts`: typed load/save with try/catch, defaults on parse failure or missing fields.

### 0.6 Tests and perf baseline

- Add dev dependencies `vitest` and script `"test": "vitest run"` (keep `lint` = `tsc --noEmit`, `build` = `vite build`).
- `src/game/__tests__/physics.test.ts`: no NaN across scripted inputs; kingpin limits (`±80°`, `±78°`); determinism with seeded PRNG; reset clears timers/PRNG; mass increase lowers acceleration and lengthens stopping distance.
- `src/game/__tests__/scoring.test.ts`: line items sum to `finalScore`; normalized score in `0..1000`; rank monotonicity; legacy `RouteRecord` JSON still loads.
- `src/game/__tests__/rigSpecs.test.ts`: every `TrailerId` has a spec; existing IDs match old constants exactly; collision offsets cover trailer length.
- `src/game/__tests__/environment.test.ts`: `resolveEnvironment(biome, 'day', clear)` equals current `BIOME_PALETTES` values; grip monotonic in wetness/snow.
- Dev-only perf overlay (`?perf=1`) fed by `src/game/performance.ts`: EMA frame ms, p95 frame ms, physics step ms, `renderer.info.render` (calls/triangles), active quality/DRS scale. This is the measurement source for the remaining phases.

---

## 1. Dynamic Cargo Weight

### 1.1 Scope

Payload class changes **mass, top speed, acceleration, and stopping distance** through the existing longitudinal model. CG height and offset are stored and shown in the HUD but do not alter physics in this scope (the kinematic model has no roll or lateral load transfer; see §10 for a future rollover module).

### 1.2 Data Model

Defined in §0.1 (`CargoSpec`, `CARGO_CATALOG`, `state.payloadClass`). Payload is clamped to `TrailerSpecs.maxPayloadKg` when selected (all current trailers support up to 24 t; `lowboy` could allow more later).

### 1.3 Physics Integration (`src/game/physics.ts`)

1. Resolve specs at the top of `stepSingle`:

```typescript
const trailer = TRAILER_SPECS[s.trailerId];
const cargo = CARGO_CATALOG[s.payloadClass];
const leadUnladen = trailer.unladenMassKg;
const pupUnladen = trailer.isDouble && trailer.second ? trailer.second.unladenMassKg : 0;
const totalUnladen = leadUnladen + pupUnladen;
const payloadLead = trailer.isDouble ? cargo.payloadKg * (leadUnladen / totalUnladen) : cargo.payloadKg;
const payloadPup = trailer.isDouble ? cargo.payloadKg - payloadLead : 0;
const m1 = leadUnladen + payloadLead;
const m2 = pupUnladen + payloadPup;
const totalMass = TRUCK_SPECS.tractorMass + m1 + m2;
```

2. Speed/power derate (computed once per step):
   - `baselineMass = TRUCK_SPECS.tractorMass + (trailer.isDouble ? 21000 : 16800)` (standard load).
   - `speedFactor = clamp(1 - 0.25 * (totalMass / baselineMass - 1), 0.65, 1.0)`.
   - `maxForwardSpeed = TRUCK_SPECS.maxForwardSpeed * speedFactor`; `maxReverseSpeed = TRUCK_SPECS.maxReverseSpeed * speedFactor`.
   - Use these locals in **all three** places that currently reference the constants: `speedRatio` for torque falloff (L~403 / L~415), and the final clamp (L~477–480). Leave the `145000`/`118000`/`225000`/`245000` forces unchanged — heavier loads slow down naturally via `F/m`.
3. Braking: keep fixed brake force (realistic; longer stops with mass). Grip scaling from weather is applied in §2.
4. Steering: unchanged. Do not add a "slower steering" factor — it is not a mass effect and hurts maneuvering gameplay.
5. `gravTrailer1/2` already use `m1/m2`; no CG term is added.

### 1.4 Scoring

```typescript
export function weightMultiplier(cargo: CargoSpec): number {
  return 1 + (cargo.payloadKg - 10000) / 40000; // light 0.85, standard 1.00, heavy 1.15, oversize 1.35
}
```

Applied in the §0.4 pipeline after `rigMultiplier`. Shown as its own line in the score breakdown.

### 1.5 UI/UX

- `TripSetup` overlay: cargo class picker with payload mass, CG height, and a note when `cgHeightM > 2.5` ("High center of gravity — rollover risk is not simulated"). Do not claim bridge clearance; no bridge data exists.
- HUD compact status strip: payload class + mass (`tabular-nums`). Follow `agents.md` UI rules: no pills, no `animate-pulse`, no `backdrop-blur` over the canvas.
- Show collision-width difference visually only (no extra warning) — oversize actually uses the wider collision radius from `collisionRadiusM`.

---

## 2. Weather System

### 2.1 Data Model and Presets

`WeatherState` is defined in §0.2. Presets live in `src/game/environment.ts`:

```typescript
export interface WeatherPreset {
  type: WeatherType;
  name: string;
  baseGrip: number;
  precipitationRate: number; // mm/h at intensity 1
  wetnessRate: number;       // per second toward saturation at intensity 1
  snowRate: number;          // per second snow cover at intensity 1
  dryingRate: number;        // per second when not precipitating
  fogFactor: number;         // multiplier on biome fog density
  sprayFactor: number;       // particle spray rate multiplier
  particleKind: 'none' | 'rain' | 'snow' | 'mist';
  windBaseMs: number;
  skyTint: number;
  lightDim: number;          // 0..1 multiplier on key light
}
```

| Type | baseGrip | precipitationRate | wetnessRate | snowRate | fogFactor | particleKind |
|---|---|---|---|---|---|---|
| clear | 1.00 | 0 | 0 | 0 | 1.0 | none |
| fog | 0.95 | 0 | 0 | 0 | 1.35 | mist |
| rain | 0.82 | 4 | 0.12 | 0 | 1.15 | rain |
| storm | 0.72 | 10 | 0.20 | 0 | 1.25 | rain |
| snow | 0.55 | 3 | 0 | 0.06 | 1.20 | snow |
| blizzard | 0.45 | 8 | 0 | 0.12 | 1.45 | snow |

`WeatherManager` (in `src/game/weather.ts`) owns `WeatherState` and integrates each frame: wetness rises toward 1 at `wetnessRate × intensity`, dries toward 0 at `dryingRate` otherwise; `snowCover` rises at `snowRate × intensity` and melts at 0.01/s when temperature > 2 °C; wind gusts from a seeded noise function (seeded for determinism when tests fix state).

### 2.2 Physics Integration (`src/game/physics.ts`, `step` signature gains `weather: WeatherState`)

```typescript
export function computeGrip(w: WeatherState): number {
  const preset = WEATHER_PRESETS[w.type];
  const wetGrip = 1 - 0.25 * w.wetness;
  const snowGrip = 1 - 0.55 * w.snowCover;
  return Math.min(1, Math.max(0.35, Math.min(preset.baseGrip, wetGrip, snowGrip)));
}
```

1. **Grip:** `grip = computeGrip(weather)`;
   `surfaceGrip = (0.84 + 0.16 * roadSurface) * grip` (L486);
   `trailerGrip = (0.94 + 0.06 * roadSurface) * grip` (L510).
2. **Traction-limited drive/brake:** multiply `driveForce`, service `brakeForce`, and handbrake `brakeForce` by `traction = 0.4 + 0.6 * grip`. This is what actually lengthens stopping distances in this kinematic model.
3. **Crosswind:** deterministic force on the trailer body using drag form, not the old `v² · 0.15`:

```typescript
const rho = 1.225;
const windX = Math.sin(weather.windDirectionRad) * weather.windSpeedMs;
const windZ = Math.cos(weather.windDirectionRad) * weather.windSpeedMs;
const relX = windX - Math.sin(s.trailerYaw) * s.speed;
const relZ = windZ - Math.cos(s.trailerYaw) * s.speed;
const sideX = Math.cos(s.trailerYaw);
const sideZ = -Math.sin(s.trailerYaw);
const vSide = relX * sideX + relZ * sideZ;              // signed lateral airflow
const forceLat = 0.5 * rho * trailer.cdAreaM2 * vSide * Math.abs(vSide); // N
const yawAccelWind = (forceLat * trailer.cgHeightM) / (totalMass * 4.0); // effective inertia factor
// Applied as extra yawRate on the trailer (sign opposite lateral force), scaled by dt.
```

   Tractor receives 25% of the same lateral force converted to yaw rate; trailers read `cdAreaM2` from their spec (`curtainside` uses ×1.3 area, `flatbed` smaller area).
4. **Hydroplaning (seeded):** engine owns a `mulberry32` PRNG seeded from a constant on `reset()`. If `|s.speed| > 11 m/s` (≈ 40 km/h), `weather.wetness > 0.7`, and `roadSurface > 0.6`: decay a `gripLoss` value toward `0.35` and add a small lateral yaw wobble proportional to `gripLoss`; when out of conditions, `gripLoss` decays to 0. Never call `Math.random()` inside physics.
5. No lateral-velocity fields are added; wind/hydroplaning use the yaw-rate channels added in §0.1.

### 2.3 Visuals (`src/game/weather.ts`, `src/game/weatherParticles.ts`)

**New files:**
- `src/game/weather.ts` — `WeatherManager` (state integration, reads `EnvironmentDirector` output).
- `src/game/weatherParticles.ts` — pooled particle systems following the existing `exhaustPuffs`/`dustPuffs` pattern in `TruckSceneManager.ts`: rain streaks around camera, snow flakes, wheel spray emitters at drive/trailer axles (`rate ∝ |speed| × (wetness + snowCover) × sprayFactor`), ground mist for fog.

**Wet road (no SSR):** modify the terrain material's roughness/normal response via `onBeforeCompile` with a `uWetness` uniform (lower roughness, boost env-map specular, darken albedo by ~10%); blend puddle patches using existing procedural noise texture. Do not create a second asphalt texture pipeline on shared `CanvasTexture`s; add a small dedicated roughness/noise texture in `textures.ts` and register it for disposal.

**Environment:** all sky/fog/light changes go through `EnvironmentDirector` (§0.2). Night routes keep headlights; fog density multiplies biome base density by `fogFactor`.

**Not in scope:** SSR (dropped, §10), wiper animation, snow depth geometry.

### 2.4 Audio (`src/game/audio.ts`)

Extend `TruckAudioEngine` using the existing procedural Web Audio graph:
- Rain on roof: looping filtered noise buffer, gain ∝ `precipitationRate` (cap at storm level).
- Thunder: scheduled low-pass noise bursts at seeded random intervals when `type === 'storm'`.
- Wind howl: band-passed noise gain/center frequency ∝ `windSpeedMs`.
- Wet tire hiss: noise gain ∝ `|speed| × wetness`.

All nodes connect through the existing master gain and are stopped cleanly in `setEnabled(false)`/dispose.

---

## 3. Dynamic Resolution

### 3.1 Corrected Controller (`src/game/DynamicResolution.ts`, used by `RenderPipeline`)

Key fixes over the first draft:
- On a 60 Hz display, "avgFPS > 63 → upscale" can never trigger. Use frame-time budget + hysteresis instead of raw FPS comparison.
- Ignore tab-switch spikes and route-rebuild/compile hitches.
- Distinguish CPU-bound frames (no benefit from lowering resolution) by also requiring GPU-ish frame smoothing: only *decrease* after sustained overrun; keep increase conservative.
- Never call `setPixelRatio`/`setSize` unless the scale actually changed; route through `RenderPipeline.applySize()` so composer/pass render targets resize too.
- Disabled on software GL (`isSoftwareGl` forces quality `'low'` and the loop is throttled by `afterDraw`).

```typescript
export class DynamicResolution {
  private minScale = 0.5;
  private maxScale = 1.0;
  private scale = 1.0;
  private emaMs = 16.7;
  private overSec = 0;
  private underSec = 0;

  update(rawDtMs: number, displayHz: number): { scale: number; changed: boolean } {
    if (rawDtMs <= 0 || rawDtMs > 250) { this.overSec = 0; this.underSec = 0; return { scale: this.scale, changed: false }; }
    const budgetMs = 1000 / Math.min(60, displayHz); // target 60 fps even on 120/144 Hz panels
    const dt = rawDtMs / 1000;
    this.emaMs += (rawDtMs - this.emaMs) * 0.06;

    if (this.emaMs > budgetMs * 1.12) { this.overSec += dt; this.underSec = 0; }
    else if (this.emaMs < budgetMs * 0.85) { this.underSec += dt; this.overSec = 0; }
    else { this.overSec = Math.max(0, this.overSec - dt); this.underSec = Math.max(0, this.underSec - dt); }

    const prev = this.scale;
    if (this.overSec > 0.8 && this.scale > this.minScale) {
      this.scale = Math.max(this.minScale, this.scale - 0.1);
      this.overSec = 0;
    } else if (this.underSec > 2.0 && this.scale < this.maxScale) {
      this.scale = Math.min(this.maxScale, this.scale + 0.05);
      this.underSec = 0;
    }
    return { scale: this.scale, changed: this.scale !== prev };
  }
}
```

- `displayHz`: median rAF interval over the first 30 frames after load, clamped to `[60, 165]`.
- Effective pixel ratio: `min(window.devicePixelRatio, 2) * scale` on hardware GL (`1 * scale` on software GL, though DRS is off there).
- Hard disable during `editorActive` terrain rebuild windows and for 500 ms after route load.

### 3.2 UI

- `SettingsPanel`: "Dynamic Resolution" toggle (stored in `kingpin_haul_settings_v1`).
- HUD: optional small `DRS 70%` indicator (`showDrsBadge`, default off on `'low'` quality).
- No extra settings menu threading beyond `App.tsx` → `SettingsPanel` → `manager.applySettings(...)`.

---

## 4. Clean Run Bonus & Score Normalization

Replaces the overlapping `cleanRoadBonus` (+250) + `safeArticulationBonus` (+100) in `scoring.ts` L127–129.

### 4.1 Rules

Three independent conditions, tracked live from `TruckPhysicsState`:
1. `impacts === 0`
2. `offRoadSeconds < 0.5`
3. `jackknifeCount === 0`

| Conditions met | `cleanRunMultiplier` | HUD |
|---|---|---|
| 3 of 3 | 1.25 | "CLEAN RUN ×1.25" |
| 2 of 3 | 1.10 | "CLEAN RUN ×1.10" |
| 0–1 | 1.00 | nothing |

### 4.2 Implementation

```typescript
export const CLEAN_RUN_MULTIPLIER = 1.25;

export function computeModifiers(state: TruckPhysicsState) {
  const rigMultiplier = isDoubleTrailerId(state.trailerId) ? DOUBLE_RIG_MULTIPLIER : 1.0;
  const weightMultiplier = cargoWeightMultiplier(CARGO_CATALOG[state.payloadClass]);
  const conditionsMet = [
    state.impacts === 0,
    state.offRoadSeconds < 0.5,
    state.jackknifeCount === 0,
  ].filter(Boolean).length;
  const cleanRunMultiplier = conditionsMet === 3 ? CLEAN_RUN_MULTIPLIER : conditionsMet === 2 ? 1.10 : 1.0;
  return { rigMultiplier, weightMultiplier, cleanRunMultiplier, conditionsMet };
}
```

- `ScoreBreakdown` fields: `baseScore`, `timeBonus`, `precisionBonus`, `offRoadPenalty`, `impactPenalty`, `jackknifePenalty`, `subtotal`, `rigMultiplier`, `weightMultiplier`, `afterLoad`, `cleanRunMultiplier`, `cleanRunBonus`, `finalScore`, `maxPossibleScore`, `normalizedScore`, `precisionPercent`, `stars`, `rank`, `cleanConditionsMet`. Line items must sum to `finalScore` by construction (test).
- `subtotal = max(100, baseScore + timeBonus + precisionBonus - offRoadPenalty - impactPenalty - jackknifePenalty)`.
- Rank from `normalizedScore` as specified in §0.4. Legacy absolute records still display; new personal bests compare `bestNormalizedScore` when both present, else fall back to `bestScore`.
- Live HUD score uses `computeLiveScore` with the same `computeModifiers` pipeline.

### 4.3 UI & Records

- `GameHUD`: live clean-run badge; breakdown modal updated for new rows (`× weight`, `× rig`, `Clean Run`); `TitleMenu` route records show normalized score when available.
- "Clean Runs Only" filter on the route record list uses `RouteRecord.bestCleanRun`, populated when a completion has `conditionsMet === 3`.
- "Perfectionist" achievement (10 clean runs) is out of scope unless an achievements store is added later; do not hardcode unlocks against non-existent systems.

---

## 5. Liveries & Decals

### 5.1 Data Model (`src/game/liveries.ts`)

```typescript
export interface LiveryDef {
  id: string;
  name: string;
  baseColor: number;
  accentColor: number;
  metallic: number;
  roughness: number;
  stripePattern: 'none' | 'racing' | 'chevron' | 'diagonal';
  reflectiveTape: boolean;
  dotNumber?: string;
  unlock?: { kind: 'default' } | { kind: 'rank'; routeId?: string; rank: ScoreRank } | { kind: 'cleanRuns'; count: number };
}
```

- No `THREE.*` types in data definitions; decals are procedural (canvas textures generated at load), not URLs.
- `evaluateUnlock(livery, records)` reads existing `RouteRecord`s (`bestRank`, `bestCleanRun`). No career tier system exists; do not reference one.

### 5.2 Application

- `createTractorModel(id, textures, palette)` and `createTrailerModel(id, textures, palette)` in `models.ts` accept an optional palette used when constructing body materials. This avoids `traverse` + `userData` mutation on shared materials.
- `*ModelRefs` exposes `bodyMaterials: THREE.MeshStandardMaterial[]` (or `paintSlots: { base, accent }`) so HUD re-skin and disposal can reach them without traversing GLB internals.
- **GLB tractor/trailer:** `glbLoader.ts` clones body materials before applying palette; identify body meshes by node/material name convention (`body`, `cab`, `paint`, `trailer_box`), documented in `glbLoader.ts`. Fall back to leaving unmatched materials untouched (never mutate shared GLB materials in place).
- **Decals on flat panels:** trailer side panels and cab doors get offset plane meshes (`z-fighting` avoided by 1–2 cm offset and `polygonOffset`) textured with a generated canvas containing stripe pattern, reflective tape strips (red/white), DOT text, and simple geometric company marks. No `DecalGeometry` projection needed; triplanar shader decals are unnecessary for this scope.
- Trailer rear gets reflective tape strip material on the bumper/rear panel.

### 5.3 UI

- Fleet/garage selector (inside existing `GameHUD` fleet overlay and `TitleMenu` fleet section — no new `FleetSelector.tsx` file) lists liveries with swatches and lock state from `evaluateUnlock(records)`.
- Selection persisted in `kingpin_haul_fleet_v2`? No — keep that key shape intact; store `{ tractorLiveryId, trailerLiveryId }` in new key `kingpin_haul_livery_v1`.
- Applying a livery only swaps paint/decal textures; never disposes textures still referenced by the other body (track ownership in `RenderPipeline`/model refs).

---

## 6. Convoy Skins (Local Presets)

```typescript
export interface ConvoySkinSet {
  id: string;
  name: string;
  tractorLiveryId: string;
  trailerLiveryId: string;
  secondTrailerLiveryId?: string;
  unlock?: LiveryDef['unlock'];
}
```

- Built-in preset list in `liveries.ts`; "Convoy" tab in the existing fleet overlay applies all livery IDs in one click plus optional matching tractor/trailer choice.
- User-created combinations saved in `kingpin_haul_convoy_v1` (array of `ConvoySkinSet` with `builtin: false`).
- **No multiplayer/lobby sync** — this game has no networking layer; remove that requirement entirely.

---

## 7. Trailer Variants

All variants are spec-driven from `TRAILER_SPECS` (§0.1); no hardcoded per-ID physics branches.

### 7.1 Phase 1 Variants (box-derived, low modeling cost)

| Variant | Unladen | CG | Unique behavior / visuals |
|---|---|---|---|
| `reefer` | 7200 kg | 2.25 m | Refrigeration unit box on nose; compressor hum audio loop; slightly higher unladen mass only |
| `curtainside` | 7000 kg | 2.15 m | Curtain side panels with vertical tension straps; `cdAreaM2 × 1.3` (more crosswind effect via §2.2 formula); no new physics |

- Models: extend `createTrailerModel` switch in `models.ts` reusing the existing single box chassis builder functions; geometry lengths from `TRAILER_SPECS[id].axle`.
- `TRAILER_CATALOG` entries come from specs so the fleet UI picks them up automatically (applies in `TitleMenu.tsx` and `GameHUD.tsx` trailer lists).
- Models must set userData/refs for livery paint slots (§5).

### 7.2 Phase 2 Conditional Variants

Only if Phase 1 is complete and perf/modeling budget remains:
- `lowboy`: drop-deck geometry, unladen 9000 kg, longer axle (`kingpinToAxleM: 9.0`), lower CG 1.4 m, larger `maxPayloadKg`; collision offsets recomputed from length via helper.
- `dump`: flatbed-derived with raised side boards; no tip-hydraulic physics state (a raised bed would need CG/rollover modeling that does not exist — visibility in fleet UI only, or simple non-physics visual toggle if kept).

### 7.3 Dropped

`autocarrier` and `livestock` require genuinely new multi-level/vented silhouettes and extra wheel layouts; defer until after Phase 2 review.

---

## 8. Tire Marks & Mud/Snow Buildup

### 8.1 Slip Signals

`physics.ts` exports new state fields from §0.1 (`yawRateTrailer`, `yawRateTrailer2`, `yawRateTractor`). Mark emission uses:
- braking: `state.isBraking && |state.speed| > 3`;
- lateral scrub: `|yawRateTrailer * state.speed| > 0.45 * 9.81 * effectiveGrip`;
- off-road dust/mud: `roadSurface < 0.25`.

No "wheelSpeed vs vehicleSpeed" slip ratio is invented; the kinematic model does not expose wheel angular velocity separately.

### 8.2 Tire Marks (`src/game/TireMarks.ts`)

- Pooled ring buffer, **no per-frame geometry rebuild**: `MAX_SEGMENTS = 4096` quads in one `BufferGeometry` (`position`, `uv`, `aBirth`, `aAlpha`); circular head pointer; `setDrawRange` only grows until full, then overwrites oldest.
- Each emitted quad spans the previous and current contact points for each driven axle (drive tandem + trailer tandem), y sampled from `terrain.heightAt` so marks follow slopes. Width from `TRUCK_SPECS`/trailer spec.
- Material: single custom shader (or `MeshBasicMaterial` with `onBeforeCompile`) multiplying scene color; opacity = `aAlpha * smoothstep(maxAge, maxAge - fade, now - aBirth)`, `maxAge = 120 s`; dark rubber on `roadSurface > 0.5`, lighter dust on off-road.
- Reset on `resetTruck()`/route load; dispose buffers in `dispose()`.

### 8.3 Mud / Snow Buildup (`src/game/BuildupSystem.ts`)

- `BuildupState { mudLevel, snowLevel }` per vehicle (chassis/tires only; windshield ice dropped, see §10).
- Accumulation driven by the same inputs as everything else: `weather.wetness`, `weather.snowCover`, `roadSurface`, `|speed|`, and `dt`. Rates tuned to game pace (max speed 52 km/h), expressed per second: e.g. off-road mud `+0.02/s` dry, `+0.05/s` when `wetness > 0.4`; snow `+0.03/s × max(intensity, snowCover)` when on-road/off-road during snow weather; drying slowly `-0.005/s` on dry paved roads. Cap at 1.
- Visual: `uMudLevel` / `uSnowLevel` uniforms on cloned tire and lower-chassis materials via `onBeforeCompile` color mix (`mix(tireColor, mudColor, uMudLevel)`), plus horizontal snow tint on roof/hood/trailer-roof material slots exposed by `*ModelRefs`. No per-frame decal projection.
- Optional simple dust/mud particle spray reuses existing particle pool when off-road (already exists as `dustPuffs`).

---

## 9. Post FX: SSAO + Light Shafts (Phase 2, quality-gated)

### 9.1 Composer Setup (`src/game/RenderPipeline.ts` / `src/game/postfx.ts`)

- SSR is dropped (§10). Only SSAO and optional light shafts remain, enabled at `quality === 'high'` (SSAO maybe `'medium'` if budget allows), never on software GL.
- Use MSAA render target; always append `OutputPass` (three.js post-processing renders offscreen, so tone mapping + sRGB conversion must be re-applied):

```typescript
const rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, type: THREE.HalfFloatType });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
// Half-resolution AO. Verify constructor/params against installed three@0.187 once node_modules is installed;
// prefer GTAOPass if it provides sufficient quality at lower cost.
const aoPass = new SSAOPass(scene, camera, Math.floor(w * 0.5), Math.floor(h * 0.5));
composer.addPass(aoPass);
composer.addPass(new OutputPass());
```

- Pass outputs composited onto the beauty pass; verify `SSAOPass` `output` mode produces blended AO (not raw AO) on r187 before committing. Re-check after adding `OutputPass` that the image matches the pre-post pipeline brightness (Playwright screenshot).
- `RenderPipeline.applySize()` updates `rt`, composer, and pass sizes with DRS scale.
- Measure GPU cost with the perf overlay: A/B frame time on target hardware; requirement is < 1.5 ms p95 added at 1080p and none on `'low'`.

### 9.2 Light Shafts

- `GodRaysPass` does not exist in three.js; do not reference it.
- Implement a small custom half-res pass: screen-space radial blur from the projected key-light direction, masked by depth (bright sky/backfaces only), or cheaper: additive translucent cone meshes under the sun direction for alpine/ridge/coastal biomes. Start with the cone/sprite approach; only add screen-space pass if perf budget allows.
- Biome intensities from the old table can remain as `lightShaftStrength` in `BIOME_PALETTES`, consumed by `EnvironmentDirector`.

### 9.3 Volumetric Fog — Dropped

Existing `FogExp2` (density 0.0046 day / 0.0049 night) remains the fog model, with density modulated by `EnvironmentDirector` using weather `fogFactor`. No ray-march shader, no temporal reprojection, no noise texture 3D.

---

## 10. Deferred / Dropped Work (with rationale)

| Item | Decision | Rationale / gate to revive |
|---|---|---|
| Web Worker Physics | **Deferred** | Current physics is a few hundred arithmetic ops at 180 substeps/s and rendering dominates. Gate: Phase 0 perf overlay shows physics step p95 > 2 ms on reference hardware. If revived: extract `createTerrainFieldFromArrays()` (current `TerrainField` has closure methods that cannot be structured-cloned), use `postMessage` only (no `SharedArrayBuffer`/COOP-COEP requirement), fixed 60 Hz accumulator with state interpolation, worker-side elapsed time, state sequence numbers, and `reset()` parity. |
| SSR (`SSRPass`) | **Dropped** | Fixed isometric 3/4 camera over mostly rough asphalt; three's `SSRPass` requires a ground reflector mesh and adds color pipeline complexity for little visible payoff. Wet roads use roughness/specular modulation + env map instead. |
| Volumetric fog / ray-march / `GodRaysPass` | **Dropped** | `GodRaysPass` is not a three.js addon; 64-step raymarch at 450 m far plane has banding and high cost; conflicts with existing `FogExp2`. Replaced by `EnvironmentDirector` fog modulation + cheap light shafts. |
| Terrain rutting / deformation | **Dropped** | Terrain vertex grid is 240 m / 200 = 1.2 m cells (`routes.ts` L120–121), too coarse for 0.25 m ruts; physics heights come from `terrain.heightAt`, so visual displacement would float wheels. Revisit only with a dedicated high-res displacement field shared with physics. |
| Bridge clearance validation, 3D overhead collision | **Dropped** | No bridge/overhead data in `RouteDef`; collision is 2D circles vs OBB and ignores `ObstacleDef.height`. Width is enforced via `collisionRadiusM` instead. |
| Windshield ice + wiper sim | **Dropped** | Cameras are iso/rear only; wipers exist only as static procedural meshes not exposed on refs; no cockpit view. Revisit if a cockpit/close camera is added. |
| CG rollover physics | **Deferred** | Kinematic model has no lateral velocity/roll dynamics. If needed, add lateral-accel estimator and rollover threshold using `cgHeightM`/`halfWidthM` plus a roll-angle visual; don't claim it before then. |
| Autocarrier / livestock trailers | **Deferred** | High modeling cost relative to gameplay value; revisit after Phase 2 review. |
| Multiplayer convoy sync | **Dropped** | No networking exists in the project. |
| DOT/company texture URLs, `career.tier` unlocks | **Replaced** | Procedural canvas decals; unlocks derive from existing `RouteRecord`s. |
| Multiplayer / achievements store | **Deferred** | No persistence layer for achievements; `bestCleanRun` record field is the only clean-run persistence needed now. |

---

## Implementation Phases

### Phase 0 — Foundations (~1 week)

| Task | Files | Done when |
|---|---|---|
| RigSpecs registry, state carries `trailerId`/`payloadClass`, `step`/`createInitialPhysicsState` signatures, collision from specs, 4 scene-manager state call sites unified | `rigSpecs.ts` (new), `types.ts`, `physics.ts`, `models.ts`, `scoring.ts`, `TruckSceneManager.ts` | Parity tests pass; existing routes/behaviour unchanged for standard single & B-double |
| EnvironmentDirector + `RouteDef.weather?` + `resolveEnvironment` | `environment.ts` (new), `types.ts`, `TruckSceneManager.ts` | Clear-day/night output equals current `BIOME_PALETTES` values in tests |
| RenderPipeline: renderer/composer/resize/pixel-ratio/quality/dispose | `RenderPipeline.ts` (new), `TruckSceneManager.ts` | Window resize + quality switching work; software GL unchanged |
| Session/settings persistence + `TripSetup`/`SettingsPanel` skeleton in `App.tsx` | `SettingsManager.ts` (new), `App.tsx`, `TitleMenu.tsx`, `GameHUD.tsx` | New storage keys load with defaults; old keys unchanged |
| Scoring pipeline + Vitest + perf overlay | `scoring.ts`, `performance.ts` (new), `__tests__/*`, `package.json` | `npm test` green; perf overlay reports frame/p95/physics ms |
| Repo checklist applied | `agents.md`, `TitleMenu.tsx` | Version bumped, docs updated, `tsc --noEmit` + `vite build` pass |

### Phase 1 — Core Gameplay (weeks 2–4)

| Task | Files | Depends on |
|---|---|---|
| Cargo classes + mass/power/braking physics + HUD/trip setup UI | `rigSpecs.ts`, `physics.ts`, `scoring.ts`, `TripSetup` | Phase 0 |
| Weather state + grip/traction/wind/seeded hydroplaning + particles + wet road material | `environment.ts`, `weather.ts`, `weatherParticles.ts`, `physics.ts`, `textures.ts`, `TruckSceneManager.ts` | Phase 0 Environment |
| Clean Run consolidated scoring + normalization + breakdown UI + records fields | `scoring.ts`, `GameHUD.tsx`, `TitleMenu.tsx`, `App.tsx` | Phase 0 scoring |
| Dynamic Resolution controller + settings toggle + optional badge | `DynamicResolution.ts`, `RenderPipeline.ts`, `SettingsPanel`, `GameHUD.tsx` | Phase 0 RenderPipeline |
| Liveries: palette-driven models, procedural stripe/tape/DOT panels, GLB material clone, garage picker, unlocks from records | `liveries.ts` (new), `models.ts`, `glbLoader.ts`, `GameHUD.tsx`, `TitleMenu.tsx` | Phase 0 RigSpecs |
| Convoy presets (local) + fleet overlay tab | `liveries.ts`, `GameHUD.tsx`, `TitleMenu.tsx` | Liveries |
| Trailer variants: `reefer`, `curtainside` (specs + procedural models + livery slots) | `rigSpecs.ts`, `models.ts`, `TruckSceneManager.ts`, fleet UI | Phase 0 RigSpecs |

### Phase 2 — Visual Polish & Conditional Content (weeks 5–7)

| Task | Files | Depends on |
|---|---|---|
| Post FX: half-res SSAO + `OutputPass`, quality gating, perf A/B | `postfx.ts` (new), `RenderPipeline.ts` | Phase 0 |
| Light shafts (cone/sprite or half-res radial blur) | `environment.ts`, `postfx.ts` | Post FX |
| Tire marks pooled ring buffer + slip signals + reset/dispose | `TireMarks.ts` (new), `physics.ts`, `TruckSceneManager.ts` | Phase 1 physics |
| Mud/snow buildup on tires/chassis | `BuildupSystem.ts` (new), `models.ts`, `TruckSceneManager.ts` | Weather + livery model refs |
| Weather audio (rain/thunder/wind/tire hiss) | `audio.ts`, `weather.ts` | Weather |
| Conditional trailers: `lowboy`, `dump` | `rigSpecs.ts`, `models.ts` | Phase 1 complete + budget |
| QA: perf pass, balance tuning of rank thresholds and buildup rates, full docs sync | tests, `agents.md` | All |

---

## Technical Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| RigSpec refactor changes existing handling subtly | Regressions across all 19 routes | Parity tests on old constants/geometry; standard payload calibrated to reproduce current masses; keep old standard single/B-double feel as reference |
| `EffectComposer` changes color/tone mapping or loses MSAA | Visual regression on all hardware | MSAA render target + `OutputPass`; Playwright screenshot compare vs pre-PostFX; post FX disabled on `'low'` |
| `SSAOPass`/`GTAOPass` API differs on three r187 | Wasted integration time | Verify constructor/params against installed `node_modules` before coding; isolate behind `postfx.ts` |
| Dynamic Resolution oscillates or never upscales | Bad image quality / no benefit | Frame-time EMA + hysteresis + tab-switch guard; tested on simulated 60/120 Hz dt streams |
| Scoring rebalance changes historical ranks | Player records look inconsistent | Keep old record fields intact; add `bestNormalizedScore` optional; compare normalized when present; document thresholds |
| Weather physics makes routes unwinnable at low grip | Frustration/balance | Grip floor 0.35; traction scaling bounded; weather per-route optional and clear by default; thresholds tested on reference runs |
| Livery material sharing bleeds across tractor/trailer or GLB | Visual bugs | Palette at build time for procedural models; clone materials for GLB; ownership tracked in refs |
| New textures/render targets leak on route change | Memory growth, violates `agents.md` | Disposal checklist per phase; `RenderPipeline.dispose()` + model refs `dispose()`; software GL smoke test |
| Scope creep (12 features / 12 weeks) | Unfinished work | Phase gates: Phase 0 must pass before Phase 1; Phase 2 items conditional; deferred table is explicit |

---

## Definition of Done per Feature

Every item additionally requires: `npm run lint` (`tsc --noEmit`) and `npm run build` pass, new resources disposed cleanly, version bumped in `TitleMenu.tsx` + `agents.md`, and `agents.md` updated.

| Feature | Criteria |
|---|---|
| Foundations | Rig parity tests pass; clear-day/night environment identical to current values; perf overlay reports frame/p95/physics ms; Vitest green |
| Dynamic Cargo Weight | 4 payload classes selectable pre-trip; standard single = 16.8 t laden and standard B-double = 21.0 t laden matching baseline; monotonic acceleration/top-speed/stopping-distance tests pass; HUD shows class + mass; weight multiplier appears in breakdown and breakdown sums exactly to `finalScore` |
| Weather System | 6 types; wetness/snowCover evolve; `computeGrip` unit-tested monotonic; braking/drive traction scales with grip; wind formula bounded and deterministic; rain/snow/spray particles + wet-road material gated by quality; audio nodes respond and stop cleanly; physics never calls `Math.random()` |
| Dynamic Resolution | On simulated 60 Hz frame stream, sustained p95 > 20 ms lowers scale within ~2 s, sustained < 14 ms recovers, tab spikes ignored, `applySize` called only on change; 60 Hz displays recover; toggle persists; disabled on software GL |
| Clean Run Bonus | Multipliers 1.25/1.10/1.0 for 3/2/0–1 conditions; live badge and modal rows match; normalized score/rank tested; legacy `RouteRecord` JSON loads; "Clean Runs Only" filter uses `bestCleanRun` |
| Liveries & Decals | ≥ 8 liveries with at least 4 initially unlocked; stripes/reflective tape/DOT render on trailer panels + tractor paint; unlocks evaluated from existing records; GLB models recolor without mutating shared materials; selection persists in new key |
| Convoy Skins | Built-in sets apply tractor+trailer liveries in one click; custom sets persist locally; no network code |
| Trailer Variants | `reefer` and `curtainside` selectable in fleet UI; specs drive physics/model/collision; `curtainside` shows higher crosswind response via `cdAreaM2`; baseline IDs unchanged |
| Tire Marks | Marks emit on hard braking or lateral scrub; fade over 120 s; pooled buffer with no per-frame geometry rebuild; cleared on reset; work on paved and off-road |
| Mud/Snow Buildup | Visible accumulation on tires/chassis driven by `wetness`/`snowCover`/`roadSurface`; clears/dries slowly; no texture memory growth over 10-minute soak |
| SSAO + Light Shafts | SSAO visible at `'high'` only, disabled on `'low'`/software GL; `OutputPass` color matches pre-post baseline; added p95 frame cost < 1.5 ms at 1080p on reference hardware; light shafts visible in alpine/ridge |
| Testing & Optimization | All Vitest suites green; perf overlay budgets recorded in plan follow-up; bundle size delta reviewed; build succeeds |

---

## Repo Rules Checklist (every PR)

- Keep storage keys intact: `kingpin_haul_records_v1`, `kingpin_haul_fleet_v2`, `kingpin_haul_custom_routes_v1`.
- New keys: `kingpin_haul_settings_v1`, `kingpin_haul_loadout_v1`, `kingpin_haul_livery_v1`, `kingpin_haul_convoy_v1`.
- Bump version in `src/components/TitleMenu.tsx` and `agents.md` on every feature/change.
- Update `agents.md` file list/mechanics whenever files, routes, vehicles, or systems change.
- No `backdrop-filter`/`backdrop-blur` over the active WebGL canvas; no `animate-pulse` decorative dots/pills; `tabular-nums` for numbers.
- Dispose all geometries/materials/textures/render targets/audio nodes in `TruckSceneManager.dispose()` and route rebuild paths.
- Keep `metadata.json` name unchanged; "Articulated" only in `index.html` and UI.
- Run `npm run lint` and `npm run build` after every change.

---

## File Structure Summary

```text
src/game/
├── types.ts                  # + PayloadClass, SessionConfig, CargoSpec, TrailerSpecs, WeatherState,
│                             #   RouteDef.weather?, extended TruckPhysicsState, ScoreBreakdown, RouteRecord
├── rigSpecs.ts               # NEW: TRAILER_SPECS, CARGO_CATALOG, collisionRadiusM, weightMultiplier
├── physics.ts                # refactor to specs; step(..., weather); seeded PRNG; wind/traction/grip
├── environment.ts            # NEW: BIOME_PALETTES, WEATHER_PRESETS, resolveEnvironment, EnvironmentDirector, computeGrip
├── scoring.ts                # consolidated Clean Run + weight/rig pipeline + normalization
├── TruckSceneManager.ts      # RenderPipeline/EnvironmentDirector integration, session state factory, new visuals
├── RenderPipeline.ts         # NEW: renderer/composer/resize/quality/dispose
├── DynamicResolution.ts      # NEW: frame-time controller
├── postfx.ts                 # NEW: half-res SSAO + OutputPass + light shafts
├── performance.ts            # NEW: perf overlay instrumentation
├── SettingsManager.ts        # NEW: storage keys + load/save
├── weather.ts                # NEW: WeatherManager, weather state integration
├── weatherParticles.ts       # NEW: pooled rain/snow/spray/mist
├── TireMarks.ts              # NEW: pooled ring-buffer skid marks
├── BuildupSystem.ts          # NEW: mud/snow accumulation
├── liveries.ts               # NEW: LiveryDef catalog, procedural decal canvases, unlock evaluator, ConvoySkinSet
├── models.ts                 # palette param, TRAILER_SPECS-driven dimensions, trailer variants, material refs
├── glbLoader.ts              # body material cloning for liveries
├── textures.ts               # + wetness noise/roughness helper texture (disposed)
├── audio.ts                  # + weather audio loops/bursts
├── types.ts                  # (single entry; previously duplicated in summary)
├── customRoutes.ts           # optional weather field defaults
└── __tests__/
    ├── physics.test.ts
    ├── scoring.test.ts
    ├── rigSpecs.test.ts
    └── environment.test.ts

src/components/
├── TripSetup.tsx             # NEW: cargo class + weather override + session summary overlay
├── SettingsPanel.tsx         # NEW: quality, dynamic resolution, DRS badge
├── TitleMenu.tsx             # + livery/convoy pickers, record normalized scores
├── GameHUD.tsx               # + compact status strip, clean-run badge, breakdown rows, fleet tabs
├── LevelEditor.tsx           # optional per-route weather dropdown (defaults clear)
└── App.tsx                   # session/settings/livery state, persistence, manager wiring
```

---

*Revised: 2026-12-14*
*Status: Planning — Ready for Phase 0 Implementation*
