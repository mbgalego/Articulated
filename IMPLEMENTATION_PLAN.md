# Articulated — Detailed Implementation Plan

**Selected Features:**
- Dynamic Cargo Weight
- Weather System
- Web Worker Physics
- Dynamic Resolution
- SSR/SSAO
- Volumetric Fog/Light Shafts
- Tire Marks & Deformation
- Dynamic Mud/Snow Buildup
- Liveries & Decals
- Trailer Variants
- Convoy Skins
- Clean Run Bonus

---

## 1. Dynamic Cargo Weight

### 1.1 Data Model

```typescript
// src/game/types.ts — additions
export type PayloadClass = 'light' | 'standard' | 'heavy' | 'oversize';

export interface CargoSpec {
  class: PayloadClass;
  massKg: number;           // added to trailer mass
  cgHeightM: number;        // center of gravity above trailer deck
  cgOffsetZ: number;        // longitudinal offset from kingpin (+ forward)
  widthM: number;           // for wide-load detection
  heightM: number;          // for bridge clearance
  hazardous: boolean;       // affects scoring, routing
  label: string;            // UI display
}

export const CARGO_CATALOG: Record<PayloadClass, CargoSpec> = {
  light:       { class: 'light',       massKg: 8000,  cgHeightM: 1.8, cgOffsetZ: 0.5,  widthM: 2.5, heightM: 3.8, hazardous: false, label: 'Light Freight (8t)' },
  standard:    { class: 'standard',    massKg: 16000, cgHeightM: 2.1, cgOffsetZ: 0.0,  widthM: 2.5, heightM: 4.0, hazardous: false, label: 'Standard Load (16t)' },
  heavy:       { class: 'heavy',       massKg: 24000, cgHeightM: 2.4, cgOffsetZ: -0.5, widthM: 2.5, heightM: 4.2, hazardous: false, label: 'Heavy Haul (24t)' },
  oversize:    { class: 'oversize',    massKg: 32000, cgHeightM: 2.8, cgOffsetZ: -1.0, widthM: 3.5, heightM: 4.5, hazardous: false, label: 'Oversize (32t+)' },
};
```

### 1.2 Physics Integration

**Files to modify:**
- `src/game/physics.ts` — `TRUCK_SPECS`, `DOUBLE_TRAILER_SPECS`, `createInitialPhysicsState`, `TruckPhysicsEngine.stepSingle`
- `src/game/scoring.ts` — `computeLiveScore`, `computeScoreBreakdown` (weight multiplier)
- `src/game/TruckSceneManager.ts` — fleet selection UI, route loading

**Key changes:**
1. Add `cargoSpec: CargoSpec` to `TruckPhysicsState`
2. In `createInitialPhysicsState`: apply `cargoSpec.massKg` to trailer mass, adjust inertia tensor
3. In `stepSingle`: 
   - Update `totalMass` calculation
   - Modify `gravTrailer1` / `gravTrailer2` with new CG height (roll moment)
   - Adjust `maxForwardSpeed` / `maxReverseSpeed` based on power-to-weight
   - Increase `brakeForce` required for same deceleration
   - Widen `maxSteerAngle` effect (slower steering response)
4. Scoring: `weightMultiplier = 1.0 + (cargoSpec.massKg - 16000) / 40000` (standard = 1.0, heavy ≈ 1.2, oversize ≈ 1.4)

### 1.3 UI & UX

- **Pre-trip screen** (between menu and playing): select cargo from catalog
- **HUD indicator**: payload class badge, current weight, CG height warning if > 2.5m
- **Route validation**: warn if `cargoSpec.heightM` > lowest bridge clearance on route

---

## 2. Weather System

### 2.1 Data Model

```typescript
// src/game/types.ts — additions
export type WeatherType = 'clear' | 'rain' | 'storm' | 'fog' | 'snow' | 'blizzard';

export interface WeatherState {
  type: WeatherType;
  intensity: number;        // 0..1
  wetness: number;          // 0..1 (road surface water/slush accumulation)
  temperature: number;      // °C
  windSpeed: number;        // m/s
  windDirection: number;    // radians
  precipitationRate: number; // mm/hr
}

export interface WeatherPreset {
  type: WeatherType;
  name: string;
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  gripMultiplier: number;
  sprayIntensity: number;
  particleConfig: ParticleConfig;
}
```

### 2.2 Physics Integration

**Files to modify:**
- `src/game/physics.ts` — `TruckPhysicsEngine.stepSingle`
- `src/game/TruckSceneManager.ts` — lighting, materials, particles

**Key changes:**
1. Add `weather: WeatherState` to physics step input
2. **Grip modulation**:
   ```typescript
   const weatherGrip = {
     clear: 1.0,
     rain: 0.75,
     storm: 0.65,
     fog: 0.95,
     snow: 0.45,
     blizzard: 0.35,
   }[weather.type] * (1 - weather.intensity * 0.3);
   ```
   Apply to `surfaceGrip`, `trailerGrip`, `speedGrip`
3. **Hydroplaning**: at speed > 60 km/h + rain intensity > 0.6, random lateral perturbation
4. **Wind force**: lateral force = `windSpeed² * 0.15 * Math.sin(windDir - tractorYaw)` on tractor + trailers
5. **Braking**: increase stopping distance by `1 / weatherGrip`

### 2.3 Visual Systems

**New files:**
- `src/game/weather.ts` — `WeatherManager`, particle systems
- `src/game/weatherParticles.ts` — rain, snow, spray, mist
- `src/game/weatherMaterials.ts` — wet road shader, puddle maps

**Integration in `TruckSceneManager`:**
1. `WeatherManager` owns particle systems, updates per frame
2. **Road wetness**: blend `roadAsphalt` texture with `wetAsphalt` (cubemap reflection + specular boost)
3. **Tire spray**: particle emitters at each driven wheel, rate ∝ speed × wetness × grip loss
4. **Wiper animation**: on cab models, driven by `weather.precipitationRate`
5. **Fog**: `scene.fog` density + color from `WeatherPreset`
6. **Sky**: `scene.background` + `scene.environment` rotation for time-of-day

### 2.4 Audio

- Rain on cab roof (low-pass filtered white noise)
- Thunder (positional, random intervals for storm)
- Wind howl (frequency ∝ wind speed)
- Tire hiss on wet asphalt

---

## 3. Web Worker Physics

### 3.1 Architecture

```
Main Thread (Renderer)          Worker Thread (Physics)
├── TruckSceneManager           ├── PhysicsWorker
│   ├── render()                │   ├── TruckPhysicsEngine
│   ├── input handling          │   ├── TerrainField (serialized)
│   └── state interpolation     │   └── step() loop
└── postMessage({type:'step',   └── postMessage({type:'state',
     input, dt})                     state, telemetry})
```

### 3.2 Implementation

**New files:**
- `src/game/physicsWorker.ts` — worker entry point
- `src/game/physicsWorkerProxy.ts` — main-thread proxy class matching `TruckPhysicsEngine` API

**Serialization strategy:**
- `TerrainField`: send `heights` + `roadMask` Float32Arrays once on init (transferable)
- Per-frame: only `ControlInput` + `dt` (tiny)
- Return: `TruckPhysicsState` (structured clone, ~2KB)

**Main thread changes:**
```typescript
// TruckSceneManager.ts
private physicsWorker: Worker;
private physicsProxy: PhysicsWorkerProxy;

async init() {
  this.physicsWorker = new Worker(new URL('./physicsWorker.ts', import.meta.url), { type: 'module' });
  this.physicsProxy = new PhysicsWorkerProxy(this.physicsWorker);
  await this.physicsProxy.init(terrain, initialState);
}

tick() {
  const input = this.virtualInput;
  const dt = Math.min(0.05, now - this.lastTime);
  this.physicsProxy.step(input, dt).then((result) => {
    this.state = result.state;
    this.telemetry = result.telemetry;
    this.syncTruckVisuals(dt);
  });
}
```

**Fallback:** If `Worker` unsupported or `SharedArrayBuffer` unavailable, fall back to same-thread `TruckPhysicsEngine`.

### 3.3 Interpolation

- Physics runs at fixed 60 Hz (or 120 Hz sub-stepped)
- Render at vsync (60/120/144 Hz)
- Main thread interpolates `state` between last two physics frames using `alpha = (now - physicsTime) / physicsDt`

---

## 4. Dynamic Resolution Scaling

### 4.1 Implementation

**File:** `src/game/renderer.ts` (new) or `TruckSceneManager.ts`

```typescript
class DynamicResolution {
  private targetFPS = 60;
  private minScale = 0.5;
  private maxScale = 1.0;
  private currentScale = 1.0;
  private frameTimes: number[] = [];
  
  update(frameTime: number): number {
    this.frameTimes.push(frameTime);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    
    const avgFrameTime = this.frameTimes.reduce((a,b)=>a+b,0) / this.frameTimes.length;
    const avgFPS = 1000 / avgFrameTime;
    
    if (avgFPS < this.targetFPS * 0.9 && this.currentScale > this.minScale) {
      this.currentScale = Math.max(this.minScale, this.currentScale - 0.05);
    } else if (avgFPS > this.targetFPS * 1.05 && this.currentScale < this.maxScale) {
      this.currentScale = Math.min(this.maxScale, this.currentScale + 0.02);
    }
    
    return this.currentScale;
  }
  
  apply(renderer: THREE.WebGLRenderer, container: HTMLElement) {
    renderer.setPixelRatio(this.currentScale * window.devicePixelRatio);
    renderer.setSize(container.clientWidth, container.clientHeight);
  }
}
```

### 4.2 UI

- **Settings toggle**: "Dynamic Resolution" (on/off)
- **HUD indicator**: small "DRS" badge when active + current scale %

---

## 5. SSR / SSAO

### 5.1 Screen-Space Reflections (SSR)

**New file:** `src/game/SSRPass.ts`

```typescript
// Using three.js EffectComposer
import { EffectComposer, RenderPass } from 'three/addons/postprocessing/EffectComposer.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js'; // or custom

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const ssrPass = new SSRPass({
  width: width,
  height: height,
  maxDistance: 80,
  thickness: 1.5,
  opacity: 0.6,
  fresnel: true,
});
composer.addPass(ssrPass);
```

**Integration:**
- Enable only on `!isSoftwareGl` && `qualitySetting >= 'high'`
- SSR targets: wet roads, trailer sides, chrome stacks, puddles
- Fallback: planar reflections for major water surfaces

### 5.2 Screen-Space Ambient Occlusion (SSAO)

**New file:** `src/game/SSAOPass.ts`

```typescript
import { SAOPass } from 'three/examples/jsm/postprocessing/SAOPass.js';

const saoPass = new SAOPass(scene, camera, false, true);
saoPass.params.output = 0; // beauty
saoPass.params.saoBias = 0.5;
saoPass.params.saoIntensity = 0.18;
saoPass.params.saoScale = 1.5;
saoPass.params.saoKernelRadius = 32;
saoPass.params.saoMinResolution = 0;
saoPass.params.saoBlur = true;
saoPass.params.saoBlurRadius = 8;
saoPass.params.saoBlurStdDev = 4;
saoPass.params.saoBlurDepthCutoff = 0.01;
composer.addPass(saoPass);
```

**Performance:** Half-resolution SSAO + bilateral blur; disable on `isSoftwareGl` or `quality < 'medium'`

---

## 6. Volumetric Fog & Light Shafts

### 6.1 Volumetric Fog

**New file:** `src/game/VolumetricFog.ts`

```typescript
// Three.js volumetric fog via ray-marching fullscreen quad
// Uniforms: fogColor, fogDensity, lightPosition, lightColor, lightIntensity,
//           cameraPos, cameraDir, time, noiseTexture3D

const volumetricFogMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uFogColor: { value: new THREE.Color(0xb7cce0) },
    uFogDensity: { value: 0.0046 },
    uLightPos: { value: new THREE.Vector3() },
    uLightColor: { value: new THREE.Color(0xfff1d6) },
    uLightIntensity: { value: 2.1 },
    uCameraPos: { value: new THREE.Vector3() },
    uCameraDir: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uNoise3D: { value: noiseTexture3D },
    uViewProjectionInverse: { value: new THREE.Matrix4() },
  },
  vertexShader: volumetricFogVert,
  fragmentShader: volumetricFogFrag,
  depthWrite: false,
  depthTest: false,
});
```

**Shaders:** 64-step ray march with temporal reprojection (jitter + history)

### 6.2 Light Shafts (God Rays)

**Option A:** Post-process radial blur from light screen position
```typescript
// After main render, before tone mapping
const godRaysPass = new GodRaysPass({
  lightPosition: keyLight.position.clone().project(camera),
  exposure: 0.6,
  decay: 0.93,
  density: 0.96,
  weight: 0.4,
  samples: 60,
});
```

**Option B:** Volumetric light scattering in fog shader (single pass)

### 6.3 Biome Integration

| Biome | Fog Density | Light Shafts | Volumetric |
|-------|-------------|--------------|------------|
| coastal | 0.0046 | low (overcast) | light mist |
| quarry | 0.0052 | medium (dust) | heavy dust |
| alpine | 0.0040 | high (clear air) | crisp shafts |
| terminal | 0.0048 | medium (smog) | industrial haze |
| ridge | 0.0044 | high (sunrise) | golden shafts |
| night_port | 0.0055 | low (moon) | subtle |
| night_mountain | 0.0060 | medium (stars) | crisp |

---

## 7. Tire Marks & Deformation

### 7.1 Tire Marks (Skid Marks)

**New file:** `src/game/TireMarks.ts`

```typescript
interface SkidMark {
  positions: THREE.Vector3[];  // world positions (left/right pairs)
  widths: number[];
  intensities: number[];       // 0..1 (brake force)
  age: number;                 // seconds
  maxAge: number;              // 120s
}

class TireMarkSystem {
  private marks: SkidMark[] = [];
  private geometry: THREE.BufferGeometry;
  private material: THREE.MeshStandardMaterial;
  private maxVertices = 50000;
  
  update(state: TruckPhysicsState, dt: number) {
    // For each wheel with slip > threshold
    //   emit quad segment at contact patch
    // Age out old marks, rebuild buffer
  }
  
  // Slip detection in physics:
  //   longitudinalSlip = (wheelSpeed - vehicleSpeed) / vehicleSpeed
  //   lateralSlip = Math.abs(vehicleVelocity.lateral)
  //   if (longitudinalSlip > 0.15 || lateralSlip > 0.3) -> emit mark
}
```

**Visual:**
- Dark rubber texture on asphalt (multiply blend)
- Lighter dust texture on dirt/gravel
- Fade over time (vertex alpha)

### 7.2 Terrain Deformation (Rutting)

**Approach:** Heightmap displacement texture (render target)

```typescript
// 512x512 render target covering route bounds
// Each frame: draw tire contact patches as small circles with negative height
// Blur + fade each frame
// Sample in terrain vertex shader: height += deformationTexture.sample(worldPos)
```

**Limitations:** Only on paved roads (roadMask > 0.7); max depth 3-5 cm

---

## 8. Dynamic Mud/Snow Buildup

### 8.1 Data Model

```typescript
interface BuildupState {
  mudLevel: number;      // 0..1 (chassis, tires, wheels)
  snowLevel: number;     // 0..1
  iceLevel: number;      // 0..1 (windshield, mirrors)
  lastUpdate: number;
}
```

### 8.2 Accumulation Rules

| Condition | Mud Rate | Snow Rate |
|-----------|----------|-----------|
| Off-road (dirt) | +0.02/s | — |
| Off-road (wet) | +0.05/s | — |
| Snow weather | — | +0.03/s |
| Rain + dirt | +0.01/s | — |
| High speed (>50 km/h) | ×1.5 (spray) | ×1.2 |
| Wipers on | — | -0.1/s (windshield only) |

### 8.3 Visual Implementation

**Tires:** Procedural texture blend
```glsl
// In tire material shader
uniform float uMudLevel;
uniform float uSnowLevel;
vec3 baseColor = mix(tireColor, mudColor, uMudLevel);
baseColor = mix(baseColor, snowColor, uSnowLevel);
```

**Chassis/Body:** Decal system
- Project mud splatter decals on lower panels
- Accumulate snow on horizontal surfaces (roof, hood, trailer roof)
- Use `THREE.DecalGeometry` or shader-based triplanar mapping

**Windshield:** Full-screen quad with ice/mud opacity
- Wiper animation clears swept arc
- Defroster reduces ice over time

---

## 9. Liveries & Decals

### 9.1 Data Model

```typescript
// src/game/types.ts
export interface Livery {
  id: string;
  name: string;
  baseColor: number;           // primary paint
  accentColor: number;         // stripes, trim
  metallic: number;
  roughness: number;
  decals: DecalDef[];
  unlockCondition?: string;    // e.g., "career.tier>=2"
}

export interface DecalDef {
  id: string;
  texture: string;             // URL or procedural
  position: THREE.Vector3;     // local to tractor/trailer
  rotation: THREE.Euler;
  scale: THREE.Vector2;
  layer: number;               // z-order
}
```

### 9.2 Implementation

**New files:**
- `src/game/liveries.ts` — catalog, loader
- `src/game/LiveryApplicator.ts` — applies to `TractorModelRefs` / `TrailerModelRefs`

**Application:**
```typescript
function applyLivery(refs: TractorModelRefs, livery: Livery) {
  // 1. Update base materials (cab, chassis, wheels)
  refs.root.traverse((obj) => {
    if (obj.isMesh && obj.material.isMeshStandardMaterial) {
      const mat = obj.material;
      if (mat.userData.liveryLayer === 'base') {
        mat.color.setHex(livery.baseColor);
        mat.metalness = livery.metallic;
        mat.roughness = livery.roughness;
      } else if (mat.userData.liveryLayer === 'accent') {
        mat.color.setHex(livery.accentColor);
      }
    }
  });
  
  // 2. Apply decals as additional meshes or texture projection
  livery.decals.forEach((decal) => {
    const decalMesh = createDecalMesh(decal);
    refs.root.add(decalMesh);
  });
}
```

### 9.3 Procedural Liveries

- **Stripe patterns**: racing stripes, chevrons, diagonal bars
- **Company logos**: SVG → canvas texture → decal
- **DOT numbers**: procedural text on door
- **Reflective tape**: alternating red/white on trailer rear/sides

### 9.4 UI

- **Garage screen**: livery selector with 3D preview
- **Unlock notifications**: "Livery unlocked: Arctic Wolf"
- **Convoy preview**: show all selected liveries together

---

## 10. Trailer Variants

### 10.1 New Trailer Types

```typescript
// src/game/types.ts — extend TrailerId
export type TrailerId = 
  | 'glb_trailer' | 'glb_double' | 'box_van' | 'flatbed' | 'tanker' | 'double_van'
  | 'reefer' | 'lowboy' | 'curtainside' | 'autocarrier' | 'livestock' | 'dump';

export const TRAILER_CATALOG: { id: TrailerId; name: string; subtitle: string; specs: TrailerSpecs }[] = [
  // ... existing ...
  { id: 'reefer',      name: 'Reefer Unit',       subtitle: 'Refrigerated Box · Compressor Hum', specs: { ... } },
  { id: 'lowboy',      name: 'Lowboy Heavy Haul', subtitle: 'Drop Deck · 40t Capacity',        specs: { ... } },
  { id: 'curtainside', name: 'Curtainsider',      subtitle: 'Tautliner · Side Loading',        specs: { ... } },
  { id: 'autocarrier', name: 'Auto Carrier',      subtitle: 'Double Deck · 8 Cars',            specs: { ... } },
  { id: 'livestock',   name: 'Livestock Hauler',  subtitle: 'Vented · Live Load Shift',        specs: { ... } },
  { id: 'dump',        name: 'End Dump',          subtitle: 'Hydraulic Tip · Aggregate',       specs: { ... } },
];
```

### 10.2 Unique Physics per Variant

| Variant | Mass | CG Height | Special Behavior |
|---------|------|-----------|------------------|
| Reefer | +1500 kg | +0.15 m | Compressor vibration (audio + subtle physics) |
| Lowboy | -500 kg | -0.4 m | Lower deck = lower CG, wider turn radius |
| Curtainside | ±0 | ±0 | Side wind sensitivity ×1.3 |
| Autocarrier | +2000 kg | +0.5 m | High CG = rollover risk, speed-limited |
| Livestock | +1000 kg | +0.2 m | Live load shift: random lateral force 0.5-2 kN |
| Dump | +800 kg | variable | Tip angle state (raised = very high CG) |

### 10.3 Visual Models

- Procedural models in `models.ts` (extend `createTrailerModel`)
- GLB fallbacks for high-detail variants
- Unique animations: reefer compressor, dump hydraulics, curtain side roll

---

## 11. Convoy Skins

### 11.1 Data Model

```typescript
export interface ConvoySkinSet {
  id: string;
  name: string;
  tractorLivery: string;       // livery ID
  trailerLivery: string;       // livery ID (per trailer type)
  secondTrailerLivery?: string;
  unlockCondition?: string;
}
```

### 11.2 Implementation

- **Fleet selector**: "Convoy Sets" tab showing matched tractor+trailer combos
- **One-click apply**: sets both tractor and trailer liveries
- **Custom convoy**: save user-created combinations
- **Multiplayer sync**: convoy skin set ID shared in lobby

---

## 12. Clean Run Bonus

### 12.1 Scoring Changes

```typescript
// src/game/scoring.ts
export const CLEAN_RUN_MULTIPLIER = 1.25;

export function computeScoreBreakdown(params: { ... }): ScoreBreakdown {
  // ... existing ...
  
  const isCleanRun = state.impacts === 0 
    && state.offRoadSeconds < 0.5 
    && state.jackknifeCount === 0;
  
  const cleanRunMultiplier = isCleanRun ? CLEAN_RUN_MULTIPLIER : 1.0;
  const finalScore = Math.round(subtotal * rigMultiplier * cleanRunMultiplier);
  
  return {
    // ... existing ...
    cleanRunBonus: isCleanRun ? Math.round(subtotal * (CLEAN_RUN_MULTIPLIER - 1)) : 0,
    cleanRunMultiplier,
    isCleanRun,
  };
}
```

### 12.2 UI Feedback

- **HUD**: "CLEAN RUN" badge (green) when conditions met during run
- **Victory screen**: "Clean Run ×1.25" line item in breakdown
- **Leaderboard filter**: "Clean Runs Only" toggle
- **Achievement**: "Perfectionist" — 10 clean runs

---

## Implementation Phases

### Phase 1: Foundation (Weeks 1-3)
| Task | Files | Dependencies |
|------|-------|--------------|
| Cargo weight data model + physics integration | `types.ts`, `physics.ts`, `scoring.ts` | — |
| Weather data model + physics grip modulation | `types.ts`, `physics.ts` | — |
| Web Worker physics scaffold | `physicsWorker.ts`, `physicsWorkerProxy.ts` | — |
| Dynamic resolution system | `renderer.ts` / `TruckSceneManager.ts` | — |

### Phase 2: Visual Systems (Weeks 4-6)
| Task | Files | Dependencies |
|------|-------|--------------|
| Weather particle systems (rain, snow, spray) | `weatherParticles.ts`, `WeatherManager.ts` | Phase 1 weather |
| Wet road shader + puddles | `weatherMaterials.ts` | Phase 1 weather |
| SSR/SSAO post-processing | `SSRPass.ts`, `SSAOPass.ts` | — |
| Volumetric fog + light shafts | `VolumetricFog.ts` | — |
| Tire marks system | `TireMarks.ts` | — |

### Phase 3: Content Expansion (Weeks 7-9)
| Task | Files | Dependencies |
|------|-------|--------------|
| Trailer variants (6 new) | `types.ts`, `models.ts`, `physics.ts` | Phase 1 cargo |
| Livery system + decals | `liveries.ts`, `LiveryApplicator.ts`, `models.ts` | — |
| Convoy skins UI | `components/FleetSelector.tsx` (new) | Livery system |
| Mud/snow buildup | `BuildupSystem.ts`, shader updates | Weather particles |

### Phase 4: Polish & Integration (Weeks 10-12)
| Task | Files | Dependencies |
|------|-------|--------------|
| Terrain deformation (rutting) | `TireMarks.ts` extension | Tire marks |
| Clean run bonus + UI | `scoring.ts`, `GameHUD.tsx`, `TitleMenu.tsx` | — |
| Pre-trip cargo selection screen | `components/PreTripScreen.tsx` (new) | Cargo weight |
| Route validation (clearance/weight) | `RouteValidator.ts` (new) | Cargo + trailers |
| Settings persistence + quality presets | `SettingsManager.ts` (new) | All graphics features |
| Testing + optimization | Vitest, Playwright, bundle analysis | All |

---

## Technical Risks & Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| Web Worker `SharedArrayBuffer` requires COOP/COEP headers | Physics fallback needed | Detect at runtime; graceful fallback to main thread |
| SSR/SSAO performance on integrated GPUs | Frame drops | Quality presets; disable below 'medium'; half-res SSAO |
| Volumetric fog shader complexity | Maintenance burden | Start with light shafts only; fog as separate pass |
| Trailer variant physics tuning | Gameplay balance | Expose specs as JSON; hot-reload in editor |
| Livery decal projection on complex geometry | Visual artifacts | Use triplanar shader decals instead of mesh decals |
| Mud/snow buildup texture memory | Mobile OOM | Atlas buildup textures; max 512×512 per trailer |

---

## Definition of Done per Feature

| Feature | Criteria |
|---------|----------|
| Dynamic Cargo Weight | 4 payload classes selectable pre-trip; physics reflects mass/CG; scoring adjusted |
| Weather System | 6 weather types; visual (particles, fog, wet roads); physics (grip, wind); audio |
| Web Worker Physics | Physics runs in worker on supported browsers; <2ms main-thread overhead; fallback works |
| Dynamic Resolution | Maintains 60fps on throttle test; no visible popping; toggle in settings |
| SSR/SSAO | Visible contact shadows + AO on 'high' quality; disabled on 'low'; no artifacts |
| Volumetric Fog | God rays in alpine/ridge; biome-appropriate density; <3ms GPU |
| Tire Marks | Skid marks appear on hard brake/turn; fade over 2min; work on all surfaces |
| Mud/Snow Buildup | Visible accumulation on tires/chassis/glass; weather-dependent; wipers clear windshield |
| Liveries | 10+ liveries; procedural + texture decals; apply to all tractor/trailer combos |
| Trailer Variants | 6 new trailers with unique physics/visuals; selectable in fleet menu |
| Convoy Skins | Matched sets one-click apply; preview in fleet menu |
| Clean Run Bonus | ×1.25 multiplier tracked in HUD + victory screen; leaderboard filter |

---

## File Structure Summary (New Files)

```
src/game/
├── types.ts                    # + CargoSpec, WeatherState, Livery, TrailerSpecs
├── physics.ts                  # + cargo/weather integration
├── physicsWorker.ts            # worker entry
├── physicsWorkerProxy.ts       # main-thread proxy
├── scoring.ts                  # + clean run bonus
├── weather.ts                  # WeatherManager
├── weatherParticles.ts         # Rain, snow, spray, mist
├── weatherMaterials.ts         # Wet road, puddle shaders
├── VolumetricFog.ts            # Fog + light shafts
├── SSRPass.ts                  # Screen-space reflections
├── SSAOPass.ts                 # Screen-space AO
├── TireMarks.ts                # Skid marks + rutting
├── BuildupSystem.ts            # Mud/snow/ice accumulation
├── liveries.ts                 # Livery catalog + loader
├── LiveryApplicator.ts         # Apply to models
├── RouteValidator.ts           # Clearance/weight checks
├── SettingsManager.ts          # Persistence + quality presets
├── models.ts                   # + new trailer variants
├── customRoutes.ts             # + cargo/weather in custom routes
└── types.ts                    # (already listed)

src/components/
├── PreTripScreen.tsx           # Cargo/weather selection
├── FleetSelector.tsx           # + convoy skins tab
├── SettingsMenu.tsx            # Graphics, assists, controls
└── VictoryScreen.tsx           # + clean run breakdown
```

---

*Generated: 2026-12-14*  
*Status: Planning — Ready for Phase 1 Implementation*