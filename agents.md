# Articulated — Agent & Project Guide

**Articulated** (`v1.2 · by Miguel Galego`) is a 3D 3/4 isometric articulated semi-truck and B-double maneuvering simulator built with React, TypeScript, Tailwind CSS, and Three.js.

---

## 1. Tech Stack & Scripts

- **Framework**: React 19 + TypeScript + Vite (`vite.config.ts`)
- **3D Engine**: Three.js (`three`, `RoomEnvironment`, `GLTFLoader`)
- **Styling**: Tailwind CSS v4 (`@import "tailwindcss";` in `src/index.css`)
- **Icons**: `lucide-react`
- **Dev Server**: `npm run dev` (runs on port `3000`)
- **Type Check / Lint**: `npm run lint` (`tsc --noEmit`)
- **Production Build**: `npm run build` (`vite build`)

Always run both TypeScript type-checking (`tsc --noEmit`) and production build (`vite build`) after code changes.

---

## 2. Project Structure

```text
├── index.html                  # Page title & OpenGraph metadata ("Articulated")
├── metadata.json               # Studio applet metadata (do not rename)
├── public/models/              # External GLB truck & trailer assets
│   ├── tractor.glb             # Pro Rig GLB tractor
│   ├── trailer.glb             # Pro Dry Van GLB single trailer
│   ├── trailer_1.glb           # Pro B-Double GLB lead trailer
│   └── trailer_2.glb           # Pro B-Double GLB pup trailer
└── src/
    ├── App.tsx                 # Root state ('menu' | 'playing' | 'editor'), records & fleet persistence
    ├── components/
    │   ├── TitleMenu.tsx       # Cinematic 3D start menu, live 3D Truck/Trailer & Map orbit showcase
    │   ├── GameHUD.tsx         # Driving HUD, multi-turn steering wheel, pedals, Rear/Iso cam, Score modal
    │   └── LevelEditor.tsx     # Live 3D WYSIWYG level editor (roads, pads, obstacles, elevation, touch/zoom)
    └── game/
        ├── types.ts            # Core TS interfaces (physics, routes, telemetry, scoring, editor)
        ├── physics.ts          # Bicycle tractor + 1st/2nd 5th-wheel kingpin articulation, terrain & collisions
        ├── routes.ts           # 19 built-in routes (day & night biomes) + procedural heightfield/roadMask terrain
        ├── customRoutes.ts     # Custom route creation, cloning & localStorage persistence
        ├── scoring.ts          # Par time, precision %, penalties, B-double multiplier, S/A/B/C rank & stars
        ├── textures.ts         # Procedural CanvasTexture PBR maps (asphalt, concrete, grass, rock, cab, tires)
        ├── models.ts           # Detailed procedural tractors, trailers (LatheGeometry wheels, lugs, trim) & obstacles
        ├── glbLoader.ts        # Async GLB loader with node wiring (wheels, steer pivots, lights)
        ├── audio.ts            # Procedural Web Audio API engine rumble, reverse beep, impacts & chimes
        └── TruckSceneManager.ts # Three.js scene, day/night lighting, headlights, shadows, cameras & game loop
```

---

## 3. Physics, Coordinate System & GLB Conventions

- **Coordinate System**: Right-handed Y-up (`+Y` up, `+Z` forward, `+X` left).
- **Rotation Order**: `'YXZ'` on vehicle roots (`rotation.set(-pitch, yaw, -roll)`).
- **Origins**:
  - **Tractor**: Origin `(0, 0, 0)` at ground level directly under the rear drive tandem axle center. Front steer axle sits `+4.6m` along `+Z`; 5th-wheel kingpin sits `+0.45m` along `+Z`.
  - **Single Trailer (`trailer.glb`)**: Origin `(0, 0, 0)` at ground level under the rear tandem center. Kingpin sits `+8.4m` forward along `+Z`.
  - **B-Double Lead Trailer (`trailer_1.glb`)**: Origin under rear tandem center; 1st kingpin `+5.5m` along `+Z`; 2nd 5th-wheel hitch `-1.35m` along `-Z`.
  - **B-Double Pup Trailer (`trailer_2.glb`)**: Origin under rear tandem center; 2nd kingpin `+5.3m` along `+Z`.
- **GLB Named Nodes** (`src/game/glbLoader.ts`):
  - Wheels: node names starting with `wheel_` (rotated on `.rotation.x` for spin).
  - Front steering pivots: `steer_left` / `steer_right` (rotated on `.rotation.y` for steering angle).
  - Brake / reverse lights: materials or meshes named `brake_lights` and `reverse_lights`.
  - Tractor loading uses sequence cancellation (`tractorLoadSeq` / `trailerLoadSeq`) with procedural fallback if a GLB fails to load.

---

## 4. Gameplay, Scoring & Modes

- **App Modes (`App.tsx`)**:
  - `'menu'`: Animated 3D viewport (`menuMode = true`) with `TitleMenu.tsx`. Switching to **Tractors** / **Trailers** / **Map** calls `TruckSceneManager.setMenuFocus('overview' | 'tractor' | 'trailer' | 'map')` to isolate and orbit the selected 3D subject unobstructed.
  - `'playing'`: Full driving physics, HUD (`GameHUD.tsx`), Rear Spotter Camera (`KeyV` / `Rear` button), Reset (`KeyR`), Camera Reset (`KeyC`).
  - `'editor'`: Real-time 3D route & obstacle editor (`LevelEditor.tsx`) with terrain elevation, road spine, yard pads, start/target bays, and pinch/zoom touch support.
- **Scoring (`src/game/scoring.ts`)**:
  - Combines base delivery (`1000`), route par-time efficiency, Bay B alignment precision (`0..100%`), Clean Road bonus (`+250`), Safe Articulation bonus (`+100`), minus Off-Road penalty (`-18 pts/s` + dust particles when `terrain.isRoadAt(x, z) < 0.25`), obstacle impact penalties (`-120 pts`), and jackknife lock penalties (`-80 pts`).
  - B-Double trailers (`double_van`, `glb_double`) earn a `×1.35` score multiplier.
  - Outputs final score, stars (`1–3`), and rank (`S`, `A`, `B`, `C`).

---

## 5. Persistence & Engineering Rules

- **Storage Keys** (keep intact to preserve user saves):
  - `kingpin_haul_records_v1`: Per-route best times, hits, scores, ranks, and stars.
  - `kingpin_haul_fleet_v2`: Active tractor and trailer IDs.
  - `kingpin_haul_custom_routes_v1`: User-created and cloned custom routes.
- **UI & WebGL Rules**:
  - Never apply CSS `backdrop-filter` / `backdrop-blur` over the active WebGL canvas.
  - Never use decorative `animate-pulse` dots or pill capsules for static metadata (use clean text with `·` separators and `tabular-nums` for numbers).
  - Keep WebGL `<canvas>` mounted in an isolated `div` ref (`mountRef`) and dispose all geometries, materials, textures, and particle pools cleanly in `TruckSceneManager.dispose()`.
  - Keep steering wheel drag and keyboard state (`steerTargetNorm`, `keys`) decoupled from React state updaters and guaranteed to reset on `lostpointercapture`, `blur`, `visibilitychange`, menu/route switches, and level completion.
- **Versioning & Documentation (Mandatory on Every Feature/Change)**:
  - Always increment the app version on every change (`v1.2` → `v1.3`, etc.) in both `src/components/TitleMenu.tsx` and `agents.md`.
  - Always keep `agents.md` synchronized with any new files, routes, biomes, vehicle models, or mechanics added to the project.
  - Keep `metadata.json` name unchanged (`"Articulated"` only in `index.html` and UI).
