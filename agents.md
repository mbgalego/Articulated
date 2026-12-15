# Articulated — Agent & Project Guide

**Articulated** (`v1.7 · by Miguel Galego`) is a 3D 3/4 isometric articulated semi-truck and B-double maneuvering simulator built with React, TypeScript, Tailwind CSS, and Three.js.

---

## 1. Tech Stack & Scripts

- **Framework**: React 19 + TypeScript + Vite (`vite.config.ts`)
- **3D Engine**: Three.js (`three`, `RoomEnvironment`, `GLTFLoader`, `EffectComposer`, `RenderPass`, `SSAOPass`, `UnrealBloomPass`, `OutputPass`)
- **Styling**: Tailwind CSS v4 (`@import "tailwindcss";` in `src/index.css`)
- **Icons**: `lucide-react`
- **Dev Server**: `npm run dev` (runs on port `3000`)
- **Type Check / Lint**: `npm run lint` (`tsc --noEmit`)
- **Unit Tests**: `npm test` (`vitest run`)
- **Production Build**: `npm run build` (`vite build`)

Always run `npm test`, TypeScript type-checking (`tsc --noEmit`), and production build (`vite build`) after code changes.

---

## 2. Project Structure

```text
├── index.html                   # Page title & OpenGraph metadata ("Articulated")
├── metadata.json                # Studio applet metadata (do not rename)
├── IMPLEMENTATION_PLAN.md       # Technical architecture & phased roadmap
└── src/
    ├── App.tsx                  # Root state ('menu' | 'playing' | 'editor'), loadout, settings & fleet persistence
    ├── components/
    │   ├── TitleMenu.tsx        # Start menu, 3D Fleet/Map showcase with Play Area zone filters, Clean filter & orbit controls
    │   ├── GameHUD.tsx          # Compact 2-row driving HUD with Menu dropdown, Play Area route picker, wheel, pedals & Score modal
    │   ├── TripSetup.tsx        # Pre-trip Cargo Payload Class & Weather Override (incl. Random per Map) modal
    │   ├── SettingsPanel.tsx    # Quality tiers (Low/Medium/High), DRS, DRS HUD toggle, Perf Overlay toggle
    │   └── LevelEditor.tsx      # Live 3D WYSIWYG level editor (roads, pads, obstacles, elevation, route weather, ±155m reach)
    └── game/
        ├── __tests__/           # Vitest unit suites (rigSpecs, environment, scoring, physics, dynamicResolution)
        ├── types.ts             # Core TS interfaces (physics, specs, weather, liveries, telemetry, scoring)
        ├── rigSpecs.ts          # Single source of truth for tractor/trailer axle geometry, liquid specs, collision offsets & cargo classes
        ├── physics.ts           # Deterministic seeded 1st/2nd kingpin physics, elliptical hulls, speed-scaled grip & 2D liquid slosh ODE
        ├── environment.ts       # EnvironmentDirector, biome palettes, weather presets, grip curves & random weather picker
        ├── weather.ts           # WeatherManager state transitions, wetness/snow accumulation & route overrides
        ├── weatherParticles.ts  # Pooled rain, snow, soft distant fog wisps & wheel spray particle systems
        ├── postfx.ts            # Half-res SSAOPass, subtle UnrealBloomPass & OutputPass (cone light shafts disabled)
        ├── RenderPipeline.ts    # Tiered rendering (direct vs EffectComposer), shadow map & DRS pixelRatio scaling
        ├── DynamicResolution.ts # Adaptive frame-time EMA DRS (0.5x–1.0x) with spike rejection
        ├── performance.ts       # Ring-buffer EMA/p95 frame & physics timing + draw-call PerformanceTracker
        ├── SettingsManager.ts   # Persistence for quality settings, loadout, livery & custom convoy sets
        ├── liveries.ts          # 8 fleet liveries, 4 convoy presets, rank/clean-run unlock logic & canvas decals
        ├── BuildupSystem.ts    # Progressive wheel/chassis mud, dust, and winter salt buildup shader patch
        ├── TireMarks.ts         # Persistent instanced skid, wet-track & snow-rut decals
        ├── routes.ts            # 22 built-in routes (incl. 3 expanded Play Area districts) + 360–480m procedural heightfield terrain
        ├── customRoutes.ts      # Custom route creation, cloning & localStorage persistence
        ├── scoring.ts           # Par time, precision %, spill penalty, weight/double/Clean Run multipliers, 0..1000 normalized score
        ├── textures.ts          # Procedural CanvasTexture PBR maps (asphalt, concrete, grass, rock, cab, tires)
        ├── models.ts            # 13 trailer models (incl. 3 open-top liquid vats with wave shader & sight-glass gauge) + tractors
        ├── glbLoader.ts         # Async GLB loader with node wiring, painted material cloning & sequence guard
        ├── audio.ts             # Web Audio engine rumble, reverse beep, rain/wind noise & thermo reefer hum
        └── TruckSceneManager.ts # Three.js scene orchestration, perimeter bollards, pooled exhaust/dust/spill droplets & game loop
```

---

## 3. Physics, Coordinate System & GLB Conventions

- **Coordinate System**: Right-handed Y-up (`+Y` up, `+Z` forward, `+X` left).
- **Rotation Order**: `'YXZ'` on vehicle roots (`rotation.set(-pitch, yaw, -roll)`).
- **Origins & Spec Source (`src/game/rigSpecs.ts`)**:
  - **Tractor**: Origin `(0, 0, 0)` at ground level directly under the rear drive tandem axle center. Front steer axle sits `+4.6m` along `+Z`; 5th-wheel kingpin sits `+0.45m` along `+Z`.
  - **Single Trailers**: Origin `(0, 0, 0)` under rear tandem center. Standard trailers sit `+8.4m` (`lowboy` `+9.0m`, `dump` `+8.0m`) to kingpin along `+Z`.
  - **B-Double Lead Trailer (`trailer_1.glb` / `double_van`)**: Origin under rear tandem center; 1st kingpin `+5.5m` along `+Z`; 2nd 5th-wheel hitch `-1.35m` along `-Z`.
  - **B-Double Pup Trailer (`trailer_2.glb`)**: Origin under rear tandem center; 2nd kingpin `+5.3m` along `+Z`.
- **Dynamic Payload & Weather Physics (`src/game/physics.ts`)**:
  - Uses seeded deterministic PRNG (`mulberry32`) instead of `Math.random()`.
  - Supports 4 payload classes (`light` 4t, `standard` 10t, `heavy` 16t, `oversize` 24t with `1.56m` wide collision radius and High CG HUD alert at `>2.5m`).
  - Integrates weather traction (`clear`, `fog`, `rain`, `storm`, `snow`, `blizzard`), speed-dependent hydroplaning loss, and crosswind lateral yaw forces proportional to trailer `cdAreaM2` and `cgHeightM`.
  - Scales lateral cornering slip and crosswind drift by vehicle speed (`lateralWeatherGrip`, low-speed maneuvering `< 9 km/h` keeps ~95%+ tracking so backing/docking in rain or snow stays controllable, while higher speeds and hard braking exhibit realistic wet/snow understeer and longer stopping distances).
  - Collision detection pairs clamped tractor (`TRACTOR_COLLISION_RADIUS = 1.18m`) and trailer (`computeTrailerCollisionOffsets`) bounding spheres with exact closest-point-on-ellipse hulls for rounded `'boulder'`/`'cone'` obstacles, tapered Jersey `'barrier'` OBBs, and full `route.boundsRadius` perimeter bounds marked visually with orange-capped instanced bollards.
  - **Open-Top Liquid Cargo Dynamics**: `open_water` (`1000 kg/m³`, low viscosity `0.14`), `open_slurry` (`1450 kg/m³`, medium viscosity `0.48`), and `open_bitumen` (`1850 kg/m³`, high viscosity `0.85`) drive a 2D damped slosh harmonic oscillator forced by acceleration, braking, cornering centrifugal load, road camber/grade, off-road bumps, and impacts, dynamically coupling inertial surge back onto the trailer, draining `liquidFillLevel` on rim overflow, and updating effective cargo mass.
- **GLB Named Nodes** (`src/game/glbLoader.ts`):
  - Wheels: node names starting with `wheel_` (rotated on `.rotation.x`).
  - Front steering pivots: `steer_left` / `steer_right` (rotated on `.rotation.y`).
  - Brake / reverse lights: `brake_lights` and `reverse_lights`.
  - Painted cab/trailer materials are cloned before livery tinting so shared procedural/GLB textures are never corrupted or double-disposed.

---

## 4. Gameplay, Rendering & Scoring

- **App Modes (`App.tsx`)**:
  - `'menu'`: Animated 3D viewport with `TitleMenu.tsx`, `TripSetup` (Cargo & Weather), `Settings`, Fleet (`Tractors`, `Trailers`, `Liveries`, `Convoy`), `Map` showcase with Play Area zone filters (`All Areas`, `Port`, `Quarry`, `Alpine`, `Terminal`, `Night`) & `Clean Runs Only` filter across 22 built-in routes (including 3 large-scale Play Area districts on `360–480m` terrains), plus dedicated 3D touch/mouse camera controls (orbit pause/resume, rotate, zoom in/out, reset) and mobile drawer height capped at `45vh`.
  - `'playing'`: Full driving physics, compact 2-row `GameHUD.tsx` (primary bar + single-line telemetry strip with liquid fill/spill indicator + `Menu ▾` dropdown for `Routes` with Play Area zone filters, `Fleet & Skins`, `Cargo & Weather`, `Level Editor`, `Graphics & Settings`, and `Audio`), Rear Spotter Camera (`KeyV`), Reset (`KeyR`), Camera Reset (`KeyC`).
  - `'editor'`: Real-time 3D route & obstacle editor (`LevelEditor.tsx`) with terrain elevation, road spine, yard pads, start/target bays, and per-route weather presets across expanded play areas.
- **Trailers (13 models)** & **Liveries**:
  - Includes `glb_trailer`, `glb_double`, `box_van`, `flatbed`, `tanker`, `reefer` (with thermo hum audio), `curtainside` (high crosswind area), `lowboy` (drop-deck hauler), `dump` (quarry end-dump), 3 open-top liquid vats (`open_water`, `open_slurry`, `open_bitumen`), and `double_van`.
  - Open-top liquid vats feature subdivided volume meshes driven by a vertex/normal `onBeforeCompile` wave & tilt shader, rear illuminated sight-glass gauges, anti-slosh baffle cross-ties, and pooled overflow splash droplets tinted per fluid.
  - 8 fleet liveries & 4 built-in convoy presets (plus custom player convoys), unlocked progressively via Clean Runs and `A`/`S` ranks.
- **Rendering & Performance (`RenderPipeline.ts`, `postfx.ts`)**:
  - Tiered quality (`low` direct render, `medium` 2x2 PCF + tire marks + buildup, `high` half-res SSAO + subtle Bloom) with automatic software WebGL detection (`SwiftShader`/`llvmpipe` locked to `low`).
  - Dynamic Resolution Scaling (`0.5x–1.0x`), road wetness/snow shader accumulation, progressive wheel mud/salt buildup, soft Gaussian sprite exhaust/dust/spill droplets, and pooled weather particles (volumetric cone shafts and dense storm mist blobs removed for clean visibility).
- **Scoring (`src/game/scoring.ts`)**:
  - Base delivery (`1000`), par-time bonus, alignment precision (`0..100%`), penalties (Off-Road `-18/s`, Impacts `-120`, Jackknife `-80`, Liquid Spill up to `-450`), multiplied by B-Double (`×1.35`), Cargo Weight (`×0.85..×1.35`), and Clean Run (`×1.25` for 0 hits + `<0.5s` off-road + 0 jackknifes + `<5%` liquid spill, `×1.10` for partial).
  - Outputs normalized `0..1000` route score (`bestNormalizedScore`), Clean Run badge (`bestCleanRun`), stars (`1–3`), and rank (`S`, `A`, `B`, `C`).

---

## 5. Persistence & Mandatory Engineering Rules

- **Storage Keys** (keep backward compatibility with existing user saves):
  - `kingpin_haul_records_v1`: Per-route best times, hits, scores, normalized scores, clean run flags, ranks, and stars.
  - `kingpin_haul_fleet_v2`: Active tractor and trailer IDs.
  - `kingpin_haul_custom_routes_v1`: User-created and cloned custom routes.
  - `kingpin_haul_settings_v1`: Quality tier, Dynamic Resolution, DRS badge, and Perf overlay flags.
  - `kingpin_haul_loadout_v1`: Selected cargo payload class and optional weather override (`null`, fixed `WeatherConfig`, or `{ type: 'random' }` per map start).
  - `kingpin_haul_livery_v1`: Selected tractor, lead trailer, and pup trailer livery IDs.
  - `kingpin_haul_convoy_v1`: User-created custom convoy livery sets.
- **UI & WebGL Rules**:
  - Never apply CSS `backdrop-filter` / `backdrop-blur` over the active WebGL canvas.
  - Never use decorative `animate-pulse` dots or pill capsules for static metadata (use clean text with `·` separators and `tabular-nums` for numbers).
  - Keep WebGL `<canvas>` mounted in an isolated `div` ref (`mountRef`) and dispose all geometries, materials, textures, composer passes, and particle pools cleanly in `TruckSceneManager.dispose()`.
  - Keep steering wheel drag and keyboard state (`steerTargetNorm`, `keys`) decoupled from React state updaters and guaranteed to reset on `lostpointercapture`, `blur`, `visibilitychange`, menu/route switches, and level completion.
- **MANDATORY RULE — Versioning & `agents.md` Synchronization**:
  - **ALWAYS bump the game version on EVERY single change, fix, or feature** (`v1.5` → `v1.6`, etc.) in both `src/components/TitleMenu.tsx` and `agents.md`. Never skip a version bump.
  - **ALWAYS keep `agents.md` up to date on EVERY change** so that all file paths, test suites, routes, biomes, vehicle specs, storage keys, and mechanics documented here match the actual codebase 100%.
  - Keep `metadata.json` name unchanged (`"Articulated"` only in `index.html` and UI).

