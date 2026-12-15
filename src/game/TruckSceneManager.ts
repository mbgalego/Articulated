import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TruckAudioEngine } from './audio';
import {
  BuildupTracker,
  BuildupUniforms,
  patchBuildupMaterial,
} from './BuildupSystem';
import {
  BIOME_PALETTES,
  computeGrip,
  EnvironmentDirector,
  isNightBiome,
  pickRandomWeatherConfig,
} from './environment';
import {
  loadGlbDoubleTrailerModel,
  loadGlbTractorModel,
  loadGlbTrailerModel,
} from './glbLoader';
import { getLiveryById } from './liveries';
import {
  createObstacleMesh,
  createTractorModel,
  createTrailerModel,
  TractorModelRefs,
  TrailerModelRefs,
} from './models';
import { PerformanceTracker } from './performance';
import {
  createInitialPhysicsState,
  normalizeAngle,
  syncCoupledTrailerPositions,
  TRUCK_SPECS,
  TruckPhysicsEngine,
} from './physics';
import { RenderPipeline } from './RenderPipeline';
import {
  CARGO_CATALOG,
  effectivePayloadKg,
  isDoubleTrailerId,
  TRAILER_SPECS,
} from './rigSpecs';
import { buildTerrainField, ROUTES } from './routes';
import {
  computeLiveScore,
  computeModifiers,
  computeScoreBreakdown,
  evaluateParkingPrecision,
} from './scoring';
import {
  DEFAULT_LIVERY_SELECTION,
  DEFAULT_LOADOUT,
  DEFAULT_SETTINGS,
  LoadoutPreference,
} from './SettingsManager';
import { createProceduralTextures, ProceduralTextures } from './textures';
import { TireMarkSystem } from './TireMarks';
import {
  ControlInput,
  EditorSelection,
  EditorTool,
  FleetSelection,
  GameSettings,
  HudTelemetry,
  LiverySelection,
  MenuShowcaseFocus,
  PayloadClass,
  QualityTier,
  RouteDef,
  ScoreBreakdown,
  SessionConfig,
  TerrainField,
  TractorId,
  TrailerId,
  TruckPhysicsState,
  WeatherConfig,
  WeatherOverride,
} from './types';
import { WeatherManager } from './weather';
import { WeatherParticleSystem } from './weatherParticles';

export interface EditorCallbacks {
  onSelect: (sel: EditorSelection) => void;
  onMoveItem: (sel: NonNullable<EditorSelection>, x: number, z: number) => void;
  onPlaceAt: (x: number, z: number) => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

interface SurfaceUniforms {
  uWetness: { value: number };
  uSnowCover: { value: number };
  uWetNoise: { value: THREE.Texture };
}

function patchSurfaceWetnessMaterial(
  mat: THREE.MeshStandardMaterial,
  uniforms: SurfaceUniforms,
  key: string,
): void {
  mat.customProgramCacheKey = () => `articulated_surface_${key}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWetness = uniforms.uWetness;
    shader.uniforms.uSnowCover = uniforms.uSnowCover;
    shader.uniforms.uWetNoise = uniforms.uWetNoise;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSurfaceWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vSurfaceWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uWetness;
uniform float uSnowCover;
uniform sampler2D uWetNoise;
varying vec3 vSurfaceWorldPos;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float surfPuddle = texture2D(uWetNoise, vSurfaceWorldPos.xz * 0.045).r;
diffuseColor.rgb *= mix(1.0, 0.78, clamp(uWetness * (0.45 + 0.55 * surfPuddle), 0.0, 0.9));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.95), clamp(uSnowCover * (0.38 + 0.35 * surfPuddle), 0.0, 0.72));`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
float wetPuddleRough = texture2D(uWetNoise, vSurfaceWorldPos.xz * 0.045).r;
roughnessFactor = mix(roughnessFactor, 0.14, clamp(uWetness * (0.5 + 0.65 * wetPuddleRough), 0.0, 0.88));`,
      );
  };
  mat.needsUpdate = true;
}

function createSoftSmokeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.32)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface ExhaustPuff {
  sprite: THREE.Sprite;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export class TruckSceneManager {
  private container: HTMLElement;
  private pipeline: RenderPipeline;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private textures: ProceduralTextures;
  private physics = new TruckPhysicsEngine();
  public audio = new TruckAudioEngine();

  private envDirector!: EnvironmentDirector;
  private weatherManager: WeatherManager;
  private weatherParticles: WeatherParticleSystem;
  private tireMarks: TireMarkSystem;
  private buildupTracker = new BuildupTracker();
  private buildupUniforms: BuildupUniforms = {
    uMudLevel: { value: 0 },
    uSnowLevel: { value: 0 },
  };
  private surfaceUniforms!: SurfaceUniforms;
  private perfTracker = new PerformanceTracker();

  private settings: GameSettings;
  private liverySelection: LiverySelection;
  private weatherOverride: WeatherOverride | null;
  private rolledRandomWeather: WeatherConfig | null = null;
  private pendingRandomRollOnPlay = false;
  private sessionConfig: SessionConfig;

  private get renderer(): THREE.WebGLRenderer {
    return this.pipeline.renderer;
  }

  private get isSoftwareGl(): boolean {
    return this.pipeline.isSoftwareGl;
  }

  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;
  private leftHeadlight!: THREE.SpotLight;
  private rightHeadlight!: THREE.SpotLight;

  private routeGroup = new THREE.Group();
  private editorGroup = new THREE.Group();
  private editorHandlePickables: THREE.Object3D[] = [];
  private editorObstaclePickables: THREE.Object3D[] = [];
  private terrainMesh: THREE.Mesh | null = null;
  private startGroupRef: THREE.Group | null = null;
  private targetGroupRef: THREE.Group | null = null;

  private fleet: FleetSelection;
  private tractorRefs!: TractorModelRefs;
  private trailerRefs!: TrailerModelRefs;
  private tractorLoadSeq = 0;
  private trailerLoadSeq = 0;
  private sharedTextureSet = new Set<THREE.Texture>();
  private exhaustPuffs: ExhaustPuff[] = [];
  private exhaustSpawnTimer = 0;
  private dustPuffs: ExhaustPuff[] = [];
  private dustSpawnTimer = 0;
  private spillDrops: ExhaustPuff[] = [];
  private spillSpawnTimer = 0;
  private smokeTex: THREE.CanvasTexture | null = null;

  private targetZoneBeacons: THREE.MeshStandardMaterial[] = [];
  private targetZoneFloorMat!: THREE.MeshBasicMaterial;

  private currentRoute: RouteDef = ROUTES[0];
  private terrain!: TerrainField;
  private state!: TruckPhysicsState;

  // Menu & Camera state
  private menuMode = true;
  private menuFocus: MenuShowcaseFocus = 'overview';
  private menuAutoOrbit = true;
  private menuOrbitResumeAt = 0;
  private cameraMode: 'iso' | 'rear' = 'iso';
  private spotterYawOffset = 0.34;
  private camAzimuth = Math.PI * 0.25;
  private targetCamAzimuth = Math.PI * 0.25;
  private camPitch = 0.34;
  private targetCamPitch = 0.34;
  private camDistance = 23;
  private targetCamDistance = 23;
  private camLookTarget = new THREE.Vector3();
  private cameraShake = 0;

  // Live 3D Editor state
  private editorActive = false;
  private editorTool: EditorTool = 'select';
  private editorSelected: EditorSelection = null;
  private editorCallbacks: EditorCallbacks | null = null;
  private editorPanOffset = new THREE.Vector3();
  private editorTargetPanOffset = new THREE.Vector3();
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private dragPlaneHit = new THREE.Vector3();
  private editorDrag: {
    pointerId: number;
    mode: 'item' | 'pan' | 'orbit' | 'place';
    target: EditorSelection;
    offsetX: number;
    offsetZ: number;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    movedDist: number;
  } | null = null;
  private lastTerrainRebuildMs = 0;
  private pendingRebuildTimer: number | null = null;

  // Input state
  private keys: Record<string, boolean> = {};
  private virtualInput: ControlInput = {
    throttle: 0,
    brake: 0,
    reverse: 0,
    steer: 0,
    steerTargetNorm: null,
    handbrake: false,
  };
  private isDraggingCamera = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private prevPinchDist: number | null = null;
  private prevPinchMid: { x: number; y: number } | null = null;

  // Game progress
  private elapsedSec = 0;
  private worldTimeSec = 0;
  private alignmentTimer = 0;
  private completed = false;
  private lastScoreBreakdown: ScoreBreakdown | undefined;
  private lastTelemetryEmit = 0;
  private frameId = 0;
  private lastTime = performance.now();
  private disposed = false;

  private onTelemetry: (t: HudTelemetry) => void;
  private onContextLoss: (lost: boolean) => void;

  constructor(
    container: HTMLElement,
    onTelemetry: (t: HudTelemetry) => void,
    onContextLoss: (lost: boolean) => void,
    initialFleet: FleetSelection = { tractorId: 'glb_hauler', trailerId: 'glb_trailer' },
    initialLoadout: LoadoutPreference = DEFAULT_LOADOUT,
    initialSettings: GameSettings = DEFAULT_SETTINGS,
    initialLivery: LiverySelection = DEFAULT_LIVERY_SELECTION,
  ) {
    this.container = container;
    this.onTelemetry = onTelemetry;
    this.onContextLoss = onContextLoss;
    this.fleet = { ...initialFleet };
    this.settings = { ...initialSettings };
    this.liverySelection = { ...initialLivery };
    this.weatherOverride = initialLoadout.weatherOverride
      ? { ...initialLoadout.weatherOverride }
      : null;
    if (this.weatherOverride?.type === 'random') {
      this.rolledRandomWeather = pickRandomWeatherConfig();
    }
    this.sessionConfig = {
      trailerId: this.fleet.trailerId,
      payloadClass: initialLoadout.payloadClass,
      weather: this.resolveWeatherConfig(ROUTES[0]),
    };

    this.scene = new THREE.Scene();
    const aspect = Math.max(0.1, container.clientWidth / Math.max(1, container.clientHeight));
    this.camera = new THREE.PerspectiveCamera(34, aspect, 0.5, 720);

    this.pipeline = new RenderPipeline(
      container,
      this.scene,
      this.camera,
      this.settings.quality,
      this.settings.dynamicResolution,
    );

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.textures = createProceduralTextures(
      this.pipeline.getMaxAnisotropy(),
    );
    for (const val of Object.values(this.textures)) {
      if (val && (val as THREE.Texture).isTexture) {
        this.sharedTextureSet.add(val as THREE.Texture);
      }
    }
    this.surfaceUniforms = {
      uWetness: { value: 0 },
      uSnowCover: { value: 0 },
      uWetNoise: { value: this.textures.wetNoise },
    };

    this.setupLighting();
    this.envDirector = new EnvironmentDirector(
      this.scene,
      this.renderer,
      this.hemiLight,
      this.keyLight,
      this.rimLight,
    );
    this.weatherManager = new WeatherManager(this.sessionConfig.weather);
    this.weatherParticles = new WeatherParticleSystem(this.scene);
    this.weatherParticles.setQuality(this.pipeline.getQuality());
    this.tireMarks = new TireMarkSystem(this.scene);

    this.setupTruckModels();
    this.scene.add(this.routeGroup);
    this.scene.add(this.editorGroup);

    this.loadRoute(ROUTES[0]);
    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastTime = performance.now();
    this.tick();
  }

  private resolveWeatherConfig(route: RouteDef): WeatherConfig {
    if (this.weatherOverride?.type === 'random') {
      if (!this.rolledRandomWeather) {
        this.rolledRandomWeather = pickRandomWeatherConfig();
      }
      return { ...this.rolledRandomWeather };
    }
    return this.weatherOverride
      ? { ...this.weatherOverride }
      : route.weather
        ? { ...route.weather }
        : { type: 'clear', intensity: 0 };
  }

  private rebuildSessionState(route: RouteDef): void {
    this.sessionConfig = {
      trailerId: this.fleet.trailerId,
      payloadClass: this.sessionConfig.payloadClass,
      weather: this.resolveWeatherConfig(route),
    };
    this.state = createInitialPhysicsState(route, this.terrain, this.sessionConfig);
  }

  public getEffectiveQuality(): QualityTier {
    return this.pipeline.getQuality();
  }

  public isSoftwareWebGL(): boolean {
    return this.pipeline.isSoftwareGl;
  }

  public configureSession(partial: {
    payloadClass?: PayloadClass;
    weatherOverride?: WeatherOverride | null;
  }): void {
    if (partial.payloadClass !== undefined) {
      this.sessionConfig = {
        ...this.sessionConfig,
        payloadClass: partial.payloadClass,
      };
      if (this.state) {
        this.state.payloadClass = partial.payloadClass;
      }
    }
    if (partial.weatherOverride !== undefined) {
      this.weatherOverride = partial.weatherOverride
        ? { ...partial.weatherOverride }
        : null;
      if (this.weatherOverride?.type === 'random') {
        this.rolledRandomWeather = pickRandomWeatherConfig();
        this.pendingRandomRollOnPlay = false;
      } else {
        this.rolledRandomWeather = null;
      }
      const nextWeather = this.resolveWeatherConfig(this.currentRoute);
      this.sessionConfig = {
        ...this.sessionConfig,
        weather: nextWeather,
      };
      if (this.menuMode || this.elapsedSec < 0.25) {
        this.weatherManager.reset(nextWeather);
      } else {
        this.weatherManager.setWeather(nextWeather);
      }
      const wState = this.weatherManager.getState();
      this.surfaceUniforms.uWetness.value = wState.wetness;
      this.surfaceUniforms.uSnowCover.value = wState.snowCover;
      this.envDirector.apply(this.currentRoute, wState);
    }
    if (this.state) {
      this.emitTelemetry(true);
    }
  }

  public applySettings(next: GameSettings): void {
    this.settings = { ...next };
    this.pipeline.setQuality(next.quality);
    this.pipeline.setDynamicResolution(next.dynamicResolution);
    this.weatherParticles.setQuality(this.pipeline.getQuality());
    this.updateShadowFrustumSize();
    if (this.state) {
      this.emitTelemetry(true);
    }
  }

  public applyLivery(sel: LiverySelection): void {
    const tractorChanged = sel.tractorLiveryId !== this.liverySelection.tractorLiveryId;
    const trailerChanged =
      sel.trailerLiveryId !== this.liverySelection.trailerLiveryId ||
      sel.secondTrailerLiveryId !== this.liverySelection.secondTrailerLiveryId;
    this.liverySelection = { ...sel };
    if (tractorChanged) {
      this.applyTractorChoice(this.fleet.tractorId);
    }
    if (trailerChanged) {
      this.applyTrailerChoice(this.fleet.trailerId);
    }
  }

  private setupLighting(): void {
    this.hemiLight = new THREE.HemisphereLight(0xcbe2f8, 0x5c5346, 0.72);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 2.1);
    this.keyLight.position.set(36, 54, 28);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 2048;
    this.keyLight.shadow.mapSize.height = 2048;
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 140;
    const d = 28;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0004;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(0x9ec5eb, 0.62);
    this.rimLight.position.set(-40, 24, -35);
    this.scene.add(this.rimLight);

    // Tractor SpotLight Headlights (activated on night levels)
    this.leftHeadlight = new THREE.SpotLight(0xfff4d2, 0, 82, 0.44, 0.72, 1.05);
    this.leftHeadlight.castShadow = false;
    this.scene.add(this.leftHeadlight);
    this.scene.add(this.leftHeadlight.target);

    this.rightHeadlight = new THREE.SpotLight(0xfff4d2, 0, 82, 0.44, 0.72, 1.05);
    this.rightHeadlight.castShadow = false;
    this.scene.add(this.rightHeadlight);
    this.scene.add(this.rightHeadlight.target);
  }

  private isNightRoute(route: RouteDef = this.currentRoute): boolean {
    return isNightBiome(route.environmentTint);
  }

  private isDoubleTrailer(): boolean {
    return isDoubleTrailerId(this.fleet.trailerId);
  }

  private updateShadowFrustumSize(): void {
    const quality = this.pipeline?.getQuality() ?? 'high';
    this.keyLight.castShadow = !this.isSoftwareGl && quality !== 'low';
    const d = this.isDoubleTrailer() ? 35 : 28;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.updateProjectionMatrix();
  }

  private patchVehicleBuildup(
    lowerMats: THREE.MeshStandardMaterial[],
    roofMats: THREE.MeshStandardMaterial[],
  ): void {
    for (const m of lowerMats) {
      patchBuildupMaterial(m, 'lower', this.buildupUniforms);
    }
    for (const m of roofMats) {
      patchBuildupMaterial(m, 'roof', this.buildupUniforms);
    }
  }

  private applyTractorChoice(id: TractorId): void {
    const seq = ++this.tractorLoadSeq;
    const maxAniso = this.pipeline.getMaxAnisotropy();
    const livery = getLiveryById(this.liverySelection.tractorLiveryId);

    const swapIn = (refs: TractorModelRefs) => {
      if (this.tractorRefs) {
        this.disposeObjectGroup(this.tractorRefs.root, this.tractorRefs.decalTextures);
      }
      this.tractorRefs = refs;
      this.tractorRefs.root.rotation.order = 'YXZ';
      this.patchVehicleBuildup(refs.lowerBuildupMaterials, refs.roofBuildupMaterials);
      this.scene.add(this.tractorRefs.root);
      this.syncMenuModelVisibility();
      if (this.state) {
        this.syncTruckVisuals(0.016);
      }
    };

    if (id === 'glb_hauler') {
      if (!this.tractorRefs) {
        swapIn(createTractorModel('long_nose', this.textures, livery, maxAniso));
      }
      loadGlbTractorModel('/models/tractor.glb', maxAniso, livery)
        .then((refs) => {
          if (this.disposed || seq !== this.tractorLoadSeq) {
            this.disposeObjectGroup(refs.root, refs.decalTextures);
            return;
          }
          swapIn(refs);
        })
        .catch(() => {
          if (!this.disposed && seq === this.tractorLoadSeq) {
            swapIn(createTractorModel('long_nose', this.textures, livery, maxAniso));
          }
        });
      return;
    }

    swapIn(createTractorModel(id, this.textures, livery, maxAniso));
  }

  private applyTrailerChoice(id: TrailerId): void {
    const seq = ++this.trailerLoadSeq;
    const maxAniso = this.pipeline.getMaxAnisotropy();
    const livery = getLiveryById(this.liverySelection.trailerLiveryId);
    const secondLivery = getLiveryById(
      this.liverySelection.secondTrailerLiveryId ?? this.liverySelection.trailerLiveryId,
    );

    const swapIn = (refs: TrailerModelRefs) => {
      if (this.trailerRefs) {
        this.disposeObjectGroup(this.trailerRefs.root, this.trailerRefs.decalTextures);
        if (this.trailerRefs.secondRoot) {
          this.disposeObjectGroup(
            this.trailerRefs.secondRoot,
            this.trailerRefs.secondDecalTextures,
          );
        }
      }
      this.trailerRefs = refs;
      this.trailerRefs.root.rotation.order = 'YXZ';
      this.patchVehicleBuildup(refs.lowerBuildupMaterials, refs.roofBuildupMaterials);
      this.scene.add(this.trailerRefs.root);
      if (this.trailerRefs.secondRoot) {
        this.trailerRefs.secondRoot.rotation.order = 'YXZ';
        this.scene.add(this.trailerRefs.secondRoot);
      }
      this.updateShadowFrustumSize();
      this.syncMenuModelVisibility();
      if (this.state) {
        this.syncTruckVisuals(0.016);
      }
    };

    if (id === 'glb_trailer' || id === 'glb_double') {
      const fallbackId = id === 'glb_double' ? 'double_van' : 'box_van';
      swapIn(createTrailerModel(fallbackId, this.textures, livery, secondLivery, maxAniso));

      const loaderPromise =
        id === 'glb_double'
          ? loadGlbDoubleTrailerModel(
              '/models/trailer_1.glb',
              '/models/trailer_2.glb',
              maxAniso,
              livery,
              secondLivery,
            )
          : loadGlbTrailerModel('/models/trailer.glb', maxAniso, livery);

      loaderPromise
        .then((refs) => {
          if (this.disposed || seq !== this.trailerLoadSeq) {
            this.disposeObjectGroup(refs.root, refs.decalTextures);
            if (refs.secondRoot) {
              this.disposeObjectGroup(refs.secondRoot, refs.secondDecalTextures);
            }
            return;
          }
          swapIn(refs);
        })
        .catch(() => {
          // Keep procedural fallback if GLB fails to load
        });
      return;
    }

    swapIn(createTrailerModel(id, this.textures, livery, secondLivery, maxAniso));
  }

  private setupTruckModels(): void {
    this.applyTractorChoice(this.fleet.tractorId);
    this.applyTrailerChoice(this.fleet.trailerId);

    this.smokeTex = createSoftSmokeTexture();

    // Soft sprite diesel exhaust puff pool
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: 0x3b4452,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.exhaustPuffs.push({ sprite, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1 });
    }

    // Soft sprite off-road dust puff pool
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: 0xb89f7d,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.dustPuffs.push({ sprite, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1 });
    }

    // Soft sprite liquid spill droplet pool
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex,
        color: 0xdbeafe,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this.spillDrops.push({ sprite, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1 });
    }
  }

  private disposeMaterialTextures(mat: THREE.Material): void {
    const std = mat as THREE.MeshStandardMaterial;
    const maps = [
      std.map,
      std.normalMap,
      std.roughnessMap,
      std.metalnessMap,
      std.aoMap,
      std.emissiveMap,
    ];
    for (const tex of maps) {
      if (tex && !this.sharedTextureSet.has(tex)) {
        tex.dispose();
      }
    }
  }

  private disposeObjectGroup(
    group: THREE.Object3D,
    extraTextures?: THREE.Texture[],
  ): void {
    this.scene.remove(group);
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => {
            this.disposeMaterialTextures(mat);
            mat.dispose();
          });
        } else if (m.material) {
          this.disposeMaterialTextures(m.material);
          m.material.dispose();
        }
      }
    });
    if (extraTextures) {
      for (const tex of extraTextures) {
        if (tex && !this.sharedTextureSet.has(tex)) {
          tex.dispose();
        }
      }
    }
  }

  public setFleet(nextFleet: FleetSelection): void {
    const tractorChanged = nextFleet.tractorId !== this.fleet.tractorId;
    const trailerChanged = nextFleet.trailerId !== this.fleet.trailerId;
    if (!tractorChanged && !trailerChanged) return;

    this.fleet = { ...nextFleet };
    this.sessionConfig = {
      ...this.sessionConfig,
      trailerId: this.fleet.trailerId,
    };

    if (tractorChanged) {
      this.applyTractorChoice(this.fleet.tractorId);
    }

    if (trailerChanged) {
      this.applyTrailerChoice(this.fleet.trailerId);
    }

    if (this.state) {
      if (trailerChanged) {
        syncCoupledTrailerPositions(this.state, this.terrain, this.fleet.trailerId);
      }
      this.syncMenuModelVisibility();
      if (this.menuMode) {
        const m = this.getMenuFocusMetrics();
        this.targetCamPitch = m.pitch;
        this.targetCamDistance = m.distance;
      }
      this.syncTruckVisuals(0.016);
      this.emitTelemetry(true);
    }
  }

  public loadRoute(route: RouteDef): void {
    if (this.weatherOverride?.type === 'random') {
      this.rolledRandomWeather = pickRandomWeatherConfig();
      this.pendingRandomRollOnPlay = false;
    }
    this.weatherManager.reset(this.resolveWeatherConfig(route));
    this.tireMarks.reset();
    this.buildupTracker.reset();
    this.buildupUniforms.uMudLevel.value = 0;
    this.buildupUniforms.uSnowLevel.value = 0;
    this.weatherParticles.clearSpray();
    this.pipeline.freezeDrs(500);
    this.rebuildRouteGeometry(route);
    this.resetTruck();
  }

  private rebuildRouteGeometry(route: RouteDef): void {
    this.currentRoute = route;
    this.clearRouteGroup();

    const palette = BIOME_PALETTES[route.environmentTint];
    const isNight = this.isNightRoute(route);
    const wState = this.weatherManager.getState();
    this.surfaceUniforms.uWetness.value = wState.wetness;
    this.surfaceUniforms.uSnowCover.value = wState.snowCover;
    this.envDirector.apply(route, wState);

    this.terrain = buildTerrainField(route);
    this.buildTerrainMesh(palette);
    this.buildTexturedRoadsAndPads(route);
    this.buildStartAndTargetZones(route);
    this.buildObstacles(route);
    this.buildPerimeterFoliage(route, palette);
    this.buildPerimeterMarkers(route);
    if (isNight) {
      this.buildNightAtmosphere(route);
    }
  }

  public enterEditorMode(route: RouteDef, callbacks: EditorCallbacks): void {
    this.clearAllInputs();
    this.editorActive = true;
    this.editorCallbacks = callbacks;
    this.editorTool = 'select';
    this.editorSelected = null;
    this.completed = false;
    this.physics.reset();
    this.tireMarks.reset();
    this.weatherParticles.clearSpray();
    this.weatherManager.reset(this.resolveWeatherConfig(route));

    const panClamp = Math.min(115, route.boundsRadius * 0.72);
    const cx = Math.max(-panClamp, Math.min(panClamp, (route.startPos.x + route.target.x) * 0.35));
    const cz = Math.max(-panClamp, Math.min(panClamp, (route.startPos.z + route.target.z) * 0.35));
    this.editorPanOffset.set(cx, 0, cz);
    this.editorTargetPanOffset.set(cx, 0, cz);
    this.targetCamAzimuth = Math.PI * 0.25;
    this.camAzimuth = Math.PI * 0.25;
    this.targetCamPitch = 0.72;
    this.camPitch = 0.72;
    this.targetCamDistance = 72;
    this.camDistance = 72;

    this.rebuildRouteGeometry(route);
    this.rebuildSessionState(route);
    this.syncTruckVisuals(0.016);
    this.rebuildEditorHandles(route, null);
  }

  public exitEditorMode(routeToLoad: RouteDef): void {
    this.editorActive = false;
    this.menuMode = false;
    this.editorCallbacks = null;
    this.editorSelected = null;
    this.editorDrag = null;
    if (this.pendingRebuildTimer !== null) {
      clearTimeout(this.pendingRebuildTimer);
      this.pendingRebuildTimer = null;
    }
    this.clearEditorGroup();
    this.targetCamDistance = this.isDoubleTrailer() ? 38 : 34;
    this.loadRoute(routeToLoad);
  }

  public setEditorTool(tool: EditorTool): void {
    this.editorTool = tool;
    this.editorDrag = null;
  }

  public setEditorCameraPreset(preset: 'iso' | 'top' | 'side' | 'reset'): void {
    if (!this.editorActive) return;
    if (preset === 'iso') {
      this.targetCamAzimuth = Math.PI * 0.25;
      this.targetCamPitch = 0.68;
      this.targetCamDistance = 64;
    } else if (preset === 'top') {
      this.targetCamPitch = 1.46;
      this.targetCamDistance = 96;
    } else if (preset === 'side') {
      this.targetCamPitch = 0.22;
      this.targetCamDistance = 58;
    } else if (preset === 'reset') {
      this.editorTargetPanOffset.set(0, 0, 0);
      this.targetCamAzimuth = Math.PI * 0.25;
      this.targetCamPitch = 0.68;
      this.targetCamDistance = 72;
    }
  }

  public focusSelectedInEditor(): void {
    if (!this.editorActive || !this.editorSelected) return;
    const sel = this.editorSelected;
    let x = 0;
    let z = 0;
    if (sel.kind === 'start') {
      x = this.currentRoute.startPos.x;
      z = this.currentRoute.startPos.z;
    } else if (sel.kind === 'target') {
      x = this.currentRoute.target.x;
      z = this.currentRoute.target.z;
    } else if (sel.kind === 'road') {
      const n = (this.currentRoute.roadSpines[0] ?? [])[sel.index];
      if (n) {
        x = n.x;
        z = n.z;
      }
    } else if (sel.kind === 'pad') {
      const p = this.currentRoute.pads[sel.index];
      if (p) {
        x = p.x;
        z = p.z;
      }
    } else if (sel.kind === 'obstacle') {
      const o = this.currentRoute.obstacles[sel.index];
      if (o) {
        x = o.x;
        z = o.z;
      }
    }
    this.editorTargetPanOffset.set(x, 0, z);
  }

  public updateEditorDraft(
    route: RouteDef,
    selected: EditorSelection,
    rebuildTerrain = true,
    immediate = false,
  ): void {
    if (!this.editorActive) return;
    const prevObsCount = this.currentRoute.obstacles.length;
    const prevBiome = this.currentRoute.environmentTint;
    const prevWeatherType = this.currentRoute.weather?.type;
    this.currentRoute = route;
    this.editorSelected = selected;

    if (prevWeatherType !== route.weather?.type) {
      this.weatherManager.reset(this.resolveWeatherConfig(route));
      const wState = this.weatherManager.getState();
      this.surfaceUniforms.uWetness.value = wState.wetness;
      this.surfaceUniforms.uSnowCover.value = wState.snowCover;
      this.envDirector.apply(route, wState);
    }

    const needsFull = rebuildTerrain || prevBiome !== route.environmentTint || prevObsCount !== route.obstacles.length;

    if (!needsFull) {
      // Fast 60fps path for moving/rotating start, target, or existing obstacles
      this.rebuildSessionState(route);
      this.syncTruckVisuals(0.016);

      if (this.startGroupRef) {
        const sy = this.terrain.heightAt(route.startPos.x, route.startPos.z);
        this.startGroupRef.position.set(route.startPos.x, sy + 0.04, route.startPos.z);
        this.startGroupRef.rotation.y = route.startPos.yaw;
      }
      if (this.targetGroupRef) {
        const ty = this.terrain.heightAt(route.target.x, route.target.z);
        this.targetGroupRef.position.set(route.target.x, ty + 0.05, route.target.z);
        this.targetGroupRef.rotation.y = route.target.yaw;
      }
      for (let i = 0; i < route.obstacles.length; i++) {
        const obs = route.obstacles[i];
        const m = this.editorObstaclePickables[i];
        if (m) {
          const gy = this.terrain.heightAt(obs.x, obs.z);
          m.position.set(obs.x, gy, obs.z);
          m.rotation.y = obs.yaw;
        }
      }
      this.rebuildEditorHandles(route, selected);
      return;
    }

    // Immediate or throttled terrain + road rebuild so dragging road nodes / pads is smooth
    this.rebuildEditorHandles(route, selected);
    const now = performance.now();
    if (immediate || now - this.lastTerrainRebuildMs >= 55) {
      if (this.pendingRebuildTimer !== null) {
        clearTimeout(this.pendingRebuildTimer);
        this.pendingRebuildTimer = null;
      }
      this.lastTerrainRebuildMs = now;
      this.rebuildRouteGeometry(route);
      this.rebuildSessionState(route);
      this.syncTruckVisuals(0.016);
      this.rebuildEditorHandles(route, selected);
    } else if (this.pendingRebuildTimer === null) {
      this.pendingRebuildTimer = window.setTimeout(() => {
        this.pendingRebuildTimer = null;
        if (!this.editorActive) return;
        this.lastTerrainRebuildMs = performance.now();
        this.rebuildRouteGeometry(this.currentRoute);
        this.rebuildSessionState(this.currentRoute);
        this.syncTruckVisuals(0.016);
        this.rebuildEditorHandles(this.currentRoute, this.editorSelected);
      }, 60);
    }
  }

  public resetTruck(): void {
    this.physics.reset();
    this.clearAllInputs();
    this.tireMarks.reset();
    this.buildupTracker.reset();
    this.buildupUniforms.uMudLevel.value = 0;
    this.buildupUniforms.uSnowLevel.value = 0;
    this.weatherParticles.clearSpray();
    this.weatherManager.reset(this.resolveWeatherConfig(this.currentRoute));
    const wState = this.weatherManager.getState();
    this.surfaceUniforms.uWetness.value = wState.wetness;
    this.surfaceUniforms.uSnowCover.value = wState.snowCover;
    this.envDirector.apply(this.currentRoute, wState);
    this.rebuildSessionState(this.currentRoute);
    this.elapsedSec = 0;
    this.alignmentTimer = 0;
    this.completed = false;
    this.lastScoreBreakdown = undefined;

    for (const d of this.dustPuffs) {
      d.life = 0;
      d.sprite.visible = false;
    }

    const wasAtMap = this.menuMode && this.menuFocus === 'map';

    if (this.menuMode) {
      const m = this.getMenuFocusMetrics();
      if (!wasAtMap) {
        this.targetCamAzimuth = this.currentRoute.startPos.yaw - Math.PI * 0.68;
        this.camAzimuth = this.targetCamAzimuth;
        this.camPitch = m.pitch;
        this.camDistance = m.distance;
        this.camLookTarget.set(m.cx, m.cy, m.cz);
      }
      this.targetCamPitch = m.pitch;
      this.targetCamDistance = m.distance;
    } else if (this.cameraMode === 'rear') {
      const rearYaw = this.state.hasSecondTrailer
        ? this.state.trailer2Yaw
        : this.state.trailerYaw;
      this.spotterYawOffset = 0.34;
      this.targetCamAzimuth = rearYaw + this.spotterYawOffset;
      this.camAzimuth = this.targetCamAzimuth;
      this.targetCamPitch = 0.44;
      this.camPitch = 0.44;
      const rearDist = this.isDoubleTrailer() ? 30 : 25;
      this.targetCamDistance = rearDist;
      this.camDistance = rearDist;
    } else {
      // Orient camera to a flattering 3/4 isometric angle behind-right of the truck
      this.targetCamAzimuth = this.currentRoute.startPos.yaw - Math.PI * 0.72;
      this.camAzimuth = this.targetCamAzimuth;
      this.targetCamPitch = 0.64;
      this.camPitch = 0.64;
      const driveDist = this.isDoubleTrailer() ? 38 : 34;
      this.targetCamDistance = driveDist;
      this.camDistance = driveDist;
    }

    if (!this.menuMode) {
      const rearX = this.state.hasSecondTrailer ? this.state.trailer2X : this.state.trailerX;
      const rearY = this.state.hasSecondTrailer ? this.state.trailer2Y : this.state.trailerY;
      const rearZ = this.state.hasSecondTrailer ? this.state.trailer2Z : this.state.trailerZ;
      const midX = (this.state.tractorX + rearX) * 0.5;
      const midY = (this.state.tractorY + rearY) * 0.5 + 1.5;
      const midZ = (this.state.tractorZ + rearZ) * 0.5;
      this.camLookTarget.set(midX, midY, midZ);
    }

    this.syncMenuModelVisibility();
    this.syncTruckVisuals(0.016);
    this.emitTelemetry(true);
  }

  private clearGroupChildren(group: THREE.Group): void {
    while (group.children.length > 0) {
      const obj = group.children[0];
      group.remove(obj);
      obj.traverse((child) => {
        const asAny = child as THREE.Mesh & THREE.Line & THREE.Points;
        if (asAny.isMesh || asAny.isLine || asAny.isPoints) {
          asAny.geometry?.dispose();
          if (Array.isArray(asAny.material)) {
            asAny.material.forEach((mat) => mat.dispose());
          } else {
            asAny.material?.dispose();
          }
        }
        if ((child as THREE.Light).isLight) {
          (child as THREE.Light).dispose?.();
        }
      });
    }
  }

  private clearRouteGroup(): void {
    this.targetZoneBeacons = [];
    this.editorObstaclePickables = [];
    this.terrainMesh = null;
    this.startGroupRef = null;
    this.targetGroupRef = null;
    this.clearGroupChildren(this.routeGroup);
  }

  private clearEditorGroup(): void {
    this.editorHandlePickables = [];
    this.clearGroupChildren(this.editorGroup);
  }

  private buildTerrainMesh(palette: {
    grassLow: number;
    grassHigh: number;
    rock: number;
  }): void {
    const { size, resolution, heights, roadMask } = this.terrain;
    const geo = new THREE.PlaneGeometry(size, size, resolution, resolution);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cRoad = new THREE.Color(0x323740);
    const cShoulder = new THREE.Color(0x5e584e);
    const cGrassL = new THREE.Color(palette.grassLow);
    const cGrassH = new THREE.Color(palette.grassHigh);
    const cRock = new THREE.Color(palette.rock);
    const tmp = new THREE.Color();
    const norm = { x: 0, y: 1, z: 0 };

    const stride = resolution + 1;
    for (let iz = 0; iz < stride; iz++) {
      for (let ix = 0; ix < stride; ix++) {
        const idx = iz * stride + ix;
        const wx = pos.getX(idx);
        const wz = pos.getZ(idx);
        const y = heights[idx];
        pos.setY(idx, y);

        const rm = roadMask[idx];
        this.terrain.normalAt(wx, wz, norm);
        const steepness = 1 - norm.y;

        if (rm > 0.72) {
          tmp.copy(cShoulder).lerp(cRoad, (rm - 0.72) / 0.28);
        } else if (rm > 0.12) {
          const t = (rm - 0.12) / 0.6;
          tmp.copy(cGrassL).lerp(cShoulder, t);
        } else {
          const hBlend = Math.max(0, Math.min(1, (y + 2) / 14));
          tmp.copy(cGrassL).lerp(cGrassH, hBlend);
          if (steepness > 0.08) {
            tmp.lerp(cRock, Math.min(1, (steepness - 0.08) * 4.5));
          }
        }

        colors[idx * 3] = tmp.r;
        colors[idx * 3 + 1] = tmp.g;
        colors[idx * 3 + 2] = tmp.b;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: this.textures.terrainNoise,
      roughness: 0.9,
      metalness: 0.02,
    });
    patchSurfaceWetnessMaterial(mat, this.surfaceUniforms, 'terrain');

    const terrainMesh = new THREE.Mesh(geo, mat);
    terrainMesh.receiveShadow = true;
    this.terrainMesh = terrainMesh;
    this.routeGroup.add(terrainMesh);
  }

  private buildTexturedRoadsAndPads(route: RouteDef): void {
    // 1. Concrete Yard Pads with tiled slab texture
    const padMat = new THREE.MeshStandardMaterial({
      map: this.textures.concretePad,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    patchSurfaceWetnessMaterial(padMat, this.surfaceUniforms, 'pad');

    for (const pad of route.pads) {
      const geo = new THREE.PlaneGeometry(pad.width, pad.length);
      geo.rotateX(-Math.PI / 2);
      const uv = geo.attributes.uv;
      const tileSize = 9.0;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(
          i,
          uv.getX(i) * (pad.width / tileSize),
          uv.getY(i) * (pad.length / tileSize),
        );
      }
      const mesh = new THREE.Mesh(geo, padMat);
      mesh.position.set(pad.x, pad.y + 0.025, pad.z);
      mesh.rotation.y = pad.yaw;
      mesh.receiveShadow = true;
      this.routeGroup.add(mesh);
    }

    // 2. Textured Asphalt Road Ribbons following Catmull-Rom spines
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.textures.roadAsphalt,
      roughness: 0.85,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    patchSurfaceWetnessMaterial(roadMat, this.surfaceUniforms, 'road');

    for (const spine of route.roadSpines) {
      if (spine.length < 2) continue;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < spine.length; i++) {
        pts.push(new THREE.Vector3(spine[i].x, spine[i].y, spine[i].z));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const totalLen = Math.max(4, curve.getLength());
      const steps = Math.max(24, Math.min(220, Math.round(totalLen / 1.35)));

      const positions: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      let accumDist = 0;
      let prevP: THREE.Vector3 | null = null;

      const sampleWidthAt = (u: number): number => {
        const scaled = u * (spine.length - 1);
        const idx = Math.min(spine.length - 2, Math.floor(scaled));
        const frac = scaled - idx;
        return spine[idx].width + (spine[idx + 1].width - spine[idx].width) * frac;
      };

      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const p = curve.getPointAt(u);
        if (prevP) {
          accumDist += Math.hypot(p.x - prevP.x, p.z - prevP.z);
        }
        prevP = p;

        const tan = curve.getTangentAt(u);
        const horizLen = Math.hypot(tan.x, tan.z) || 1;
        const fx = tan.x / horizLen;
        const fz = tan.z / horizLen;
        // Right vector in XZ
        const rx = fz;
        const rz = -fx;

        const halfW = sampleWidthAt(u) * 0.48;
        const vCoord = accumDist / 10.5;

        const lx = p.x - rx * halfW;
        const lz = p.z - rz * halfW;
        const ly = this.terrain.heightAt(lx, lz) + 0.045;

        const cx = p.x;
        const cz = p.z;
        const cy = this.terrain.heightAt(cx, cz) + 0.05;

        const rrx = p.x + rx * halfW;
        const rrz = p.z + rz * halfW;
        const rry = this.terrain.heightAt(rrx, rrz) + 0.045;

        positions.push(lx, ly, lz, cx, cy, cz, rrx, rry, rrz);
        uvs.push(0, vCoord, 0.5, vCoord, 1, vCoord);

        if (i < steps) {
          const base = i * 3;
          const next = (i + 1) * 3;
          // Left strip
          indices.push(base, base + 1, next, base + 1, next + 1, next);
          // Right strip
          indices.push(base + 1, base + 2, next + 1, base + 2, next + 2, next + 1);
        }
      }

      const roadGeo = new THREE.BufferGeometry();
      roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      roadGeo.setIndex(indices);
      roadGeo.computeVertexNormals();

      const roadMesh = new THREE.Mesh(roadGeo, roadMat);
      roadMesh.receiveShadow = true;
      this.routeGroup.add(roadMesh);
    }
  }

  private buildStartAndTargetZones(route: RouteDef): void {
    // 1. Start Zone A markings
    const startY = this.terrain.heightAt(route.startPos.x, route.startPos.z);
    const startGroup = new THREE.Group();
    startGroup.position.set(route.startPos.x, startY + 0.04, route.startPos.z);
    startGroup.rotation.y = route.startPos.yaw;

    const startMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const startOutline = this.createBayOutline(4.4, 15.5, 0.2, startMat);
    startOutline.position.z = -2.2;
    startGroup.add(startOutline);
    this.startGroupRef = startGroup;
    this.routeGroup.add(startGroup);

    // 2. Target Zone B bay & beacons
    const ty = this.terrain.heightAt(route.target.x, route.target.z);
    const targetGroup = new THREE.Group();
    targetGroup.position.set(route.target.x, ty + 0.05, route.target.z);
    targetGroup.rotation.y = route.target.yaw;

    this.targetZoneFloorMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.16,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const floorFill = new THREE.Mesh(
      new THREE.PlaneGeometry(route.target.width, route.target.length),
      this.targetZoneFloorMat,
    );
    floorFill.rotation.x = -Math.PI / 2;
    targetGroup.add(floorFill);

    const borderMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    targetGroup.add(
      this.createBayOutline(route.target.width, route.target.length, 0.24, borderMat),
    );

    // Directional chevron inside Target Bay showing required truck nose direction
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 1.4);
    arrowShape.lineTo(1.1, -0.3);
    arrowShape.lineTo(0.42, -0.3);
    arrowShape.lineTo(0.42, -1.4);
    arrowShape.lineTo(-0.42, -1.4);
    arrowShape.lineTo(-0.42, -0.3);
    arrowShape.lineTo(-1.1, -0.3);
    arrowShape.closePath();

    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(-Math.PI / 2);
    // Rotate shape so +Y shape tip points to +Z (forward)
    arrowGeo.rotateY(Math.PI);
    const arrowMesh = new THREE.Mesh(arrowGeo, borderMat);
    arrowMesh.position.set(0, 0.02, route.target.length * 0.25);
    targetGroup.add(arrowMesh);

    // 4 Corner Beacon Bollards
    const hw = route.target.width * 0.5 + 0.25;
    const hl = route.target.length * 0.5 + 0.25;
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.6,
      metalness: 0.5,
    });
    for (const [cx, cz] of [
      [-hw, -hl],
      [hw, -hl],
      [-hw, hl],
      [hw, hl],
    ]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.4, 10), postMat);
      post.position.set(cx, 0.7, cz);
      post.castShadow = true;
      targetGroup.add(post);

      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.4,
        roughness: 0.2,
      });
      this.targetZoneBeacons.push(beaconMat);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), beaconMat);
      bulb.position.set(cx, 1.48, cz);
      targetGroup.add(bulb);
    }

    this.targetGroupRef = targetGroup;
    this.routeGroup.add(targetGroup);
  }

  private createBayOutline(
    w: number,
    l: number,
    thickness: number,
    mat: THREE.Material,
  ): THREE.Group {
    const g = new THREE.Group();
    const top = new THREE.Mesh(new THREE.PlaneGeometry(w, thickness), mat);
    top.rotation.x = -Math.PI / 2;
    top.position.z = l * 0.5;
    g.add(top);

    const bot = new THREE.Mesh(new THREE.PlaneGeometry(w, thickness), mat);
    bot.rotation.x = -Math.PI / 2;
    bot.position.z = -l * 0.5;
    g.add(bot);

    const left = new THREE.Mesh(new THREE.PlaneGeometry(thickness, l), mat);
    left.rotation.x = -Math.PI / 2;
    left.position.x = -w * 0.5;
    g.add(left);

    const right = new THREE.Mesh(new THREE.PlaneGeometry(thickness, l), mat);
    right.rotation.x = -Math.PI / 2;
    right.position.x = w * 0.5;
    g.add(right);
    return g;
  }

  private buildObstacles(route: RouteDef): void {
    route.obstacles.forEach((obs, idx) => {
      const gy = this.terrain.heightAt(obs.x, obs.z);
      const mesh = createObstacleMesh(obs, gy, this.textures);
      mesh.userData.editorRef = { kind: 'obstacle', index: idx } satisfies NonNullable<EditorSelection>;
      this.editorObstaclePickables.push(mesh);
      this.routeGroup.add(mesh);
    });
  }

  private rebuildEditorHandles(route: RouteDef, selected: EditorSelection): void {
    this.clearEditorGroup();
    if (!this.editorActive) return;

    const spine = route.roadSpines[0] ?? [];

    // 1. Road spine elevation curve guide
    if (spine.length >= 2) {
      const pts = spine.map((n) => new THREE.Vector3(n.x, n.y + 0.35, n.z));
      const curve = new THREE.CatmullRomCurve3(pts);
      const curvePts = curve.getPoints(Math.max(24, spine.length * 10));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(curvePts);
      const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
      this.editorGroup.add(new THREE.Line(lineGeo, lineMat));
    }

    // 2. Road node 3D pins
    const pinGeo = new THREE.SphereGeometry(1.15, 16, 12);
    const stemGeo = new THREE.CylinderGeometry(0.14, 0.14, 2.2, 8);
    const ringGeo = new THREE.RingGeometry(1.15, 1.65, 24);
    ringGeo.rotateX(-Math.PI / 2);

    spine.forEach((n, idx) => {
      const isSel = selected?.kind === 'road' && selected.index === idx;
      const color = isSel ? 0xf59e0b : 0x38bdf8;
      const pinMat = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: isSel ? 1.1 : 0.45,
        roughness: 0.25,
      });
      const groundY = this.terrain ? this.terrain.heightAt(n.x, n.z) : n.y;
      const baseY = Math.max(groundY, n.y);

      const handle = new THREE.Group();
      handle.position.set(n.x, baseY, n.z);
      handle.userData.editorRef = { kind: 'road', index: idx } satisfies NonNullable<EditorSelection>;

      const stem = new THREE.Mesh(stemGeo, pinMat);
      stem.position.y = 1.1;
      handle.add(stem);

      const orb = new THREE.Mesh(pinGeo, pinMat);
      orb.position.y = 2.4;
      if (isSel) orb.scale.setScalar(1.22);
      handle.add(orb);

      const ring = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({ color: isSel ? 0xffffff : color, side: THREE.DoubleSide }),
      );
      ring.position.y = 0.14;
      handle.add(ring);

      this.editorGroup.add(handle);
      this.editorHandlePickables.push(handle);
    });

    // 3. Yard Pad handles & borders
    const padPinGeo = new THREE.OctahedronGeometry(1.25, 0);
    route.pads.forEach((pad, idx) => {
      const isSel = selected?.kind === 'pad' && selected.index === idx;
      const color = isSel ? 0xf59e0b : 0x94a3b8;
      const borderMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: isSel ? 0.95 : 0.45,
        polygonOffset: true,
        polygonOffsetFactor: -4,
      });
      const border = this.createBayOutline(pad.width, pad.length, isSel ? 0.35 : 0.2, borderMat);
      border.position.set(pad.x, pad.y + 0.1, pad.z);
      border.rotation.y = pad.yaw;
      this.editorGroup.add(border);

      const beaconMat = new THREE.MeshStandardMaterial({
        color: isSel ? 0xfbbf24 : 0xcbd5e1,
        emissive: isSel ? 0xf59e0b : 0x475569,
        emissiveIntensity: isSel ? 1.0 : 0.4,
        roughness: 0.3,
      });
      const beacon = new THREE.Mesh(padPinGeo, beaconMat);
      beacon.position.set(pad.x, pad.y + 2.1, pad.z);
      beacon.userData.editorRef = { kind: 'pad', index: idx } satisfies NonNullable<EditorSelection>;
      this.editorGroup.add(beacon);
      this.editorHandlePickables.push(beacon);
    });

    // 4. Start Zone A elevated beacon (above truck cab)
    {
      const sy = this.terrain ? this.terrain.heightAt(route.startPos.x, route.startPos.z) : 0;
      const isSel = selected?.kind === 'start';
      const startMat = new THREE.MeshStandardMaterial({
        color: isSel ? 0xffffff : 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: isSel ? 1.2 : 0.65,
        roughness: 0.2,
      });
      const startHandle = new THREE.Group();
      startHandle.position.set(route.startPos.x, sy, route.startPos.z);
      startHandle.userData.editorRef = { kind: 'start' } satisfies NonNullable<EditorSelection>;

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.9, 8), startMat);
      pole.position.y = 2.45;
      startHandle.add(pole);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.0, 12), startMat);
      cap.rotation.x = Math.PI;
      cap.position.y = 5.4;
      startHandle.add(cap);

      this.editorGroup.add(startHandle);
      this.editorHandlePickables.push(startHandle);
    }

    // 5. Target Bay B elevated beacon
    {
      const ty = this.terrain ? this.terrain.heightAt(route.target.x, route.target.z) : 0;
      const isSel = selected?.kind === 'target';
      const targetMat = new THREE.MeshStandardMaterial({
        color: isSel ? 0xffffff : 0xfbbf24,
        emissive: 0xf59e0b,
        emissiveIntensity: isSel ? 1.2 : 0.65,
        roughness: 0.2,
      });
      const targetHandle = new THREE.Group();
      targetHandle.position.set(route.target.x, ty, route.target.z);
      targetHandle.userData.editorRef = { kind: 'target' } satisfies NonNullable<EditorSelection>;

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.6, 8), targetMat);
      pole.position.y = 1.8;
      targetHandle.add(pole);

      const cap = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 0), targetMat);
      cap.position.y = 4.1;
      targetHandle.add(cap);

      this.editorGroup.add(targetHandle);
      this.editorHandlePickables.push(targetHandle);
    }

    // 6. Selected Obstacle Wireframe Highlight Box
    if (selected?.kind === 'obstacle') {
      const obs = route.obstacles[selected.index];
      if (obs) {
        const gy = this.terrain ? this.terrain.heightAt(obs.x, obs.z) : 0;
        const boxGeo = new THREE.BoxGeometry(
          obs.width + 0.5,
          obs.height + 0.45,
          obs.length + 0.5,
        );
        const edgesGeo = new THREE.EdgesGeometry(boxGeo);
        boxGeo.dispose();
        const edges = new THREE.LineSegments(
          edgesGeo,
          new THREE.LineBasicMaterial({ color: 0xfbbf24 }),
        );
        edges.position.set(obs.x, gy + (obs.height + 0.45) * 0.5, obs.z);
        edges.rotation.y = obs.yaw;
        this.editorGroup.add(edges);
      }
    }
  }

  private buildPerimeterFoliage(
    route: RouteDef,
    palette: { grassLow: number; rock: number },
  ): void {
    // Instanced pine trees & rocks around road slopes and outer ridge
    const treeCount = 190;
    const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.2, 7);
    trunkGeo.translate(0, 1.1, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b382a, roughness: 0.92 });

    const crownGeo = new THREE.ConeGeometry(1.65, 5.2, 8);
    crownGeo.translate(0, 4.2, 0);
    const crownMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.85,
      flatShading: true,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
    trunks.castShadow = !this.isSoftwareGl;
    crowns.castShadow = !this.isSoftwareGl;
    crowns.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    let placed = 0;
    let seed = route.index * 97 + 13;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    for (let attempt = 0; attempt < 1400 && placed < treeCount; attempt++) {
      const angle = rand() * Math.PI * 2;
      const dist = 16 + rand() * (route.boundsRadius + 24);
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;

      // Never spawn on road, shoulder, or inside obstacles/target
      if (this.terrain.isRoadAt(x, z) > 0.02) continue;
      if (Math.hypot(x - route.target.x, z - route.target.z) < 16) continue;
      if (Math.hypot(x - route.startPos.x, z - route.startPos.z) < 16) continue;

      const y = this.terrain.heightAt(x, z);
      const scale = 0.82 + rand() * 0.58;
      dummy.position.set(x, y - 0.15, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale * (0.9 + rand() * 0.25), scale);
      dummy.updateMatrix();

      trunks.setMatrixAt(placed, dummy.matrix);
      crowns.setMatrixAt(placed, dummy.matrix);

      color.setHex(palette.grassLow).offsetHSL(
        (rand() - 0.5) * 0.04,
        (rand() - 0.5) * 0.08,
        (rand() - 0.5) * 0.08,
      );
      crowns.setColorAt(placed, color);
      placed++;
    }

    trunks.count = placed;
    crowns.count = placed;
    trunks.instanceMatrix.needsUpdate = true;
    crowns.instanceMatrix.needsUpdate = true;
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    crowns.computeBoundingSphere();

    this.routeGroup.add(trunks);
    this.routeGroup.add(crowns);
  }

  private buildPerimeterMarkers(route: RouteDef): void {
    // Visible orange-capped perimeter bollards around the circular boundary so players never hit an unseen wall
    const maxCount = 36;
    const radius = Math.max(40, route.boundsRadius - 1.2);

    const postGeo = new THREE.CylinderGeometry(0.16, 0.22, 1.5, 8);
    postGeo.translate(0, 0.75, 0);
    const postMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.7,
      metalness: 0.35,
    });

    const capGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.35, 8);
    capGeo.translate(0, 1.5, 0);
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });

    const posts = new THREE.InstancedMesh(postGeo, postMat, maxCount);
    const caps = new THREE.InstancedMesh(capGeo, capMat, maxCount);
    const dummy = new THREE.Object3D();
    let placed = 0;

    for (let i = 0; i < maxCount; i++) {
      const a = (i / maxCount) * Math.PI * 2;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      if (this.terrain.isRoadAt(x, z) > 0.25) continue;
      const y = this.terrain.heightAt(x, z);
      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(placed, dummy.matrix);
      caps.setMatrixAt(placed, dummy.matrix);
      placed++;
    }

    posts.count = placed;
    caps.count = placed;
    posts.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    posts.computeBoundingSphere();
    caps.computeBoundingSphere();

    this.routeGroup.add(posts);
    this.routeGroup.add(caps);
  }

  private buildNightAtmosphere(route: RouteDef): void {
    // 1. Procedural Starfield Dome + Crescent Moon
    const starCount = 380;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    let seed = route.index * 193 + 41;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const tmpCol = new THREE.Color();
    for (let i = 0; i < starCount; i++) {
      const theta = rand() * Math.PI * 2;
      const phi = 0.14 + rand() * 1.15; // keep above horizon
      const r = 250 + rand() * 50;
      starPos[i * 3] = Math.cos(theta) * Math.cos(phi) * r;
      starPos[i * 3 + 1] = Math.sin(phi) * r + 10;
      starPos[i * 3 + 2] = Math.sin(theta) * Math.cos(phi) * r;

      const tint = rand();
      if (tint > 0.8) {
        tmpCol.setHex(0xbae6fd);
      } else if (tint > 0.6) {
        tmpCol.setHex(0xfef3c7);
      } else {
        tmpCol.setHex(0xf1f5f9);
      }
      const bright = 0.55 + rand() * 0.45;
      starCol[i * 3] = tmpCol.r * bright;
      starCol[i * 3 + 1] = tmpCol.g * bright;
      starCol[i * 3 + 2] = tmpCol.b * bright;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({
      size: 1.55,
      sizeAttenuation: false,
      vertexColors: true,
      fog: false,
      transparent: true,
      opacity: 0.9,
    });
    const stars = new THREE.Points(starGeo, starMat);
    this.routeGroup.add(stars);

    const moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(5.5, 18, 14),
      new THREE.MeshBasicMaterial({ color: 0xdbeafe, fog: false }),
    );
    moonMesh.position.set(155, 165, 130);
    this.routeGroup.add(moonMesh);

    // 2. Yard Floodlight Towers (max 4 PointLights: Start, Target Bay B, and up to 2 intermediate pads)
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.5,
      metalness: 0.72,
    });
    const lampLensMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    });

    const lightAnchors: { x: number; z: number; aimX: number; aimZ: number; intensity: number }[] = [];

    // Place a tower offset to the left-side shoulder of Start Depot A
    {
      const yaw = route.startPos.yaw;
      const lx = Math.cos(yaw);
      const lz = -Math.sin(yaw);
      const px = route.startPos.x + lx * 8.5;
      const pz = route.startPos.z + lz * 8.5;
      lightAnchors.push({
        x: px,
        z: pz,
        aimX: route.startPos.x,
        aimZ: route.startPos.z,
        intensity: 15,
      });
    }

    // Place a tower illuminating Target Bay B
    {
      const yaw = route.target.yaw;
      const lx = Math.cos(yaw);
      const lz = -Math.sin(yaw);
      const offset = route.target.width * 0.5 + 5.8;
      const px = route.target.x - lx * offset;
      const pz = route.target.z - lz * offset;
      lightAnchors.push({
        x: px,
        z: pz,
        aimX: route.target.x,
        aimZ: route.target.z,
        intensity: 18,
      });
    }

    // Add up to 2 mid-route pad lights if distant from Start and Bay B
    for (const pad of route.pads) {
      if (lightAnchors.length >= 4) break;
      const px = pad.x + pad.width * 0.44;
      const pz = pad.z + pad.length * 0.36;
      const nearExisting = lightAnchors.some((a) => Math.hypot(a.x - px, a.z - pz) < 28);
      if (nearExisting) continue;
      lightAnchors.push({ x: px, z: pz, aimX: pad.x, aimZ: pad.z, intensity: 14 });
    }

    const poleGeo = new THREE.CylinderGeometry(0.11, 0.17, 9.2, 8);
    const armGeo = new THREE.BoxGeometry(0.14, 0.14, 1.4);
    const headGeo = new THREE.BoxGeometry(0.7, 0.16, 0.42);
    const lensGeo = new THREE.PlaneGeometry(0.6, 0.34);

    for (const anchor of lightAnchors) {
      const gy = this.terrain.heightAt(anchor.x, anchor.z);
      const tower = new THREE.Group();
      tower.position.set(anchor.x, gy, anchor.z);
      tower.rotation.y = Math.atan2(anchor.aimX - anchor.x, anchor.aimZ - anchor.z);

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 4.6;
      tower.add(pole);

      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.set(0, 9.15, 0.62);
      tower.add(arm);

      const head = new THREE.Mesh(headGeo, poleMat);
      head.position.set(0, 9.1, 1.25);
      head.rotation.x = 0.25;
      tower.add(head);

      const lens = new THREE.Mesh(lensGeo, lampLensMat);
      lens.rotation.x = Math.PI / 2 + 0.25;
      lens.position.set(0, 9.0, 1.27);
      tower.add(lens);

      const ptLight = new THREE.PointLight(0xffdfa8, anchor.intensity, 52, 1.28);
      ptLight.position.set(0, 8.6, 1.45);
      ptLight.castShadow = false;
      tower.add(ptLight);

      this.routeGroup.add(tower);
    }

    // 3. Glowing Roadside Curve Reflector Posts along road shoulders
    const postPositions: { x: number; y: number; z: number; isAmber: boolean }[] = [];
    for (const spine of route.roadSpines) {
      if (spine.length < 2) continue;
      const pts = spine.map((n) => new THREE.Vector3(n.x, n.y, n.z));
      const curve = new THREE.CatmullRomCurve3(pts);
      const len = curve.getLength();
      const count = Math.max(6, Math.min(26, Math.floor(len / 16)));
      for (let i = 1; i < count; i++) {
        const u = i / count;
        const p = curve.getPointAt(u);
        const tan = curve.getTangentAt(u);
        const hLen = Math.hypot(tan.x, tan.z) || 1;
        const rx = tan.z / hLen;
        const rz = -tan.x / hLen;

        const scaled = u * (spine.length - 1);
        const idx = Math.min(spine.length - 2, Math.floor(scaled));
        const frac = scaled - idx;
        const width = spine[idx].width + (spine[idx + 1].width - spine[idx].width) * frac;
        const edgeDist = width * 0.5 + 0.65;

        for (const side of [-1, 1]) {
          const wx = p.x + rx * edgeDist * side;
          const wz = p.z + rz * edgeDist * side;
          if (Math.hypot(wx - route.target.x, wz - route.target.z) < 12) continue;
          if (Math.hypot(wx - route.startPos.x, wz - route.startPos.z) < 12) continue;
          const wy = this.terrain.heightAt(wx, wz);
          postPositions.push({ x: wx, y: wy, z: wz, isAmber: side > 0 });
        }
      }
    }

    if (postPositions.length > 0) {
      const delPostGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.95, 6);
      delPostGeo.translate(0, 0.475, 0);
      const delPostMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
      const postInst = new THREE.InstancedMesh(delPostGeo, delPostMat, postPositions.length);

      const bandGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.16, 6);
      bandGeo.translate(0, 0.82, 0);
      const bandMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
      });
      const bandInst = new THREE.InstancedMesh(bandGeo, bandMat, postPositions.length);

      const dummy = new THREE.Object3D();
      const cAmber = new THREE.Color(0xf59e0b);
      const cWhite = new THREE.Color(0xe2e8f0);

      postPositions.forEach((pp, idx) => {
        dummy.position.set(pp.x, pp.y - 0.05, pp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        postInst.setMatrixAt(idx, dummy.matrix);
        bandInst.setMatrixAt(idx, dummy.matrix);
        bandInst.setColorAt(idx, pp.isAmber ? cAmber : cWhite);
      });

      postInst.instanceMatrix.needsUpdate = true;
      bandInst.instanceMatrix.needsUpdate = true;
      if (bandInst.instanceColor) bandInst.instanceColor.needsUpdate = true;
      postInst.computeBoundingSphere();
      bandInst.computeBoundingSphere();

      this.routeGroup.add(postInst);
      this.routeGroup.add(bandInst);
    }
  }

  public setVirtualInput(partial: Partial<ControlInput>): void {
    Object.assign(this.virtualInput, partial);
  }

  public toggleGear(): void {
    if (!this.state) return;
    const nextGear = this.state.gear === 'D' ? 'R' : 'D';
    this.state.gear = nextGear;
    const gasHeld = Math.max(this.virtualInput.throttle, this.virtualInput.reverse);
    if (gasHeld > 0) {
      if (nextGear === 'R') {
        this.virtualInput.reverse = gasHeld;
        this.virtualInput.throttle = 0;
      } else {
        this.virtualInput.throttle = gasHeld;
        this.virtualInput.reverse = 0;
      }
    }
    this.emitTelemetry(true);
  }

  private syncMenuModelVisibility(): void {
    const showTractor = !this.menuMode || this.editorActive || this.menuFocus !== 'trailer';
    const showTrailer = !this.menuMode || this.editorActive || this.menuFocus !== 'tractor';
    if (this.tractorRefs) {
      this.tractorRefs.root.visible = showTractor;
    }
    if (this.trailerRefs) {
      this.trailerRefs.root.visible = showTrailer;
      if (this.trailerRefs.secondRoot) {
        this.trailerRefs.secondRoot.visible = showTrailer;
      }
    }
  }

  private getMenuFocusMetrics(): {
    cx: number;
    cy: number;
    cz: number;
    pitch: number;
    distance: number;
  } {
    const s = this.state;
    if (this.menuFocus === 'tractor' && s) {
      const fx = Math.sin(s.tractorYaw);
      const fz = Math.cos(s.tractorYaw);
      return {
        cx: s.tractorX + fx * 1.45,
        cy: s.tractorY + 1.55,
        cz: s.tractorZ + fz * 1.45,
        pitch: 0.28,
        distance: 12.5,
      };
    }

    if (this.menuFocus === 'trailer' && s) {
      const fx2 = Math.sin(s.trailerYaw);
      const fz2 = Math.cos(s.trailerYaw);
      if (s.hasSecondTrailer) {
        const fx3 = Math.sin(s.trailer2Yaw);
        const fz3 = Math.cos(s.trailer2Yaw);
        const t1x = s.trailerX + fx2 * 2.5;
        const t1z = s.trailerZ + fz2 * 2.5;
        const t2x = s.trailer2X + fx3 * 2.5;
        const t2z = s.trailer2Z + fz3 * 2.5;
        return {
          cx: (t1x + t2x) * 0.5,
          cy: (s.trailerY + s.trailer2Y) * 0.5 + 1.65,
          cz: (t1z + t2z) * 0.5,
          pitch: 0.31,
          distance: 24.5,
        };
      }
      return {
        cx: s.trailerX + fx2 * 3.15,
        cy: s.trailerY + 1.65,
        cz: s.trailerZ + fz2 * 3.15,
        pitch: 0.29,
        distance: 18.5,
      };
    }

    if (this.menuFocus === 'map') {
      const r = this.currentRoute;
      let minX = Math.min(r.startPos.x, r.target.x);
      let maxX = Math.max(r.startPos.x, r.target.x);
      let minZ = Math.min(r.startPos.z, r.target.z);
      let maxZ = Math.max(r.startPos.z, r.target.z);
      for (const spine of r.roadSpines) {
        for (const n of spine) {
          if (n.x < minX) minX = n.x;
          if (n.x > maxX) maxX = n.x;
          if (n.z < minZ) minZ = n.z;
          if (n.z > maxZ) maxZ = n.z;
        }
      }
      for (const pad of r.pads) {
        if (pad.x < minX) minX = pad.x;
        if (pad.x > maxX) maxX = pad.x;
        if (pad.z < minZ) minZ = pad.z;
        if (pad.z > maxZ) maxZ = pad.z;
      }
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const cy = this.terrain ? this.terrain.heightAt(cx, cz) + 1.0 : 1.0;
      const span = Math.max(42, Math.hypot(maxX - minX, maxZ - minZ));
      return {
        cx,
        cy,
        cz,
        pitch: 0.56,
        distance: Math.max(46, Math.min(160, span * 0.94)),
      };
    }

    // Default 'overview'
    if (s) {
      const rearX = s.hasSecondTrailer ? s.trailer2X : s.trailerX;
      const rearY = s.hasSecondTrailer ? s.trailer2Y : s.trailerY;
      const rearZ = s.hasSecondTrailer ? s.trailer2Z : s.trailerZ;
      const wF = s.hasSecondTrailer ? 0.54 : 0.58;
      const wR = 1 - wF;
      return {
        cx: s.tractorX * wF + rearX * wR,
        cy: s.tractorY * wF + rearY * wR + 1.8,
        cz: s.tractorZ * wF + rearZ * wR,
        pitch: 0.34,
        distance: this.isDoubleTrailer() ? 27 : 22,
      };
    }

    return { cx: 0, cy: 1.8, cz: 0, pitch: 0.34, distance: 23 };
  }

  public setMenuFocus(focus: MenuShowcaseFocus): void {
    this.menuFocus = focus;
    this.syncMenuModelVisibility();
    if (this.menuMode && this.state) {
      const m = this.getMenuFocusMetrics();
      this.targetCamPitch = m.pitch;
      this.targetCamDistance = m.distance;
    }
  }

  public setMenuAutoOrbit(enabled: boolean): void {
    this.menuAutoOrbit = enabled;
    if (enabled) {
      this.menuOrbitResumeAt = 0;
    }
  }

  public resetMenuCamera(): void {
    if (!this.menuMode || !this.state) return;
    const m = this.getMenuFocusMetrics();
    this.targetCamAzimuth = this.currentRoute.startPos.yaw - Math.PI * 0.68;
    this.targetCamPitch = m.pitch;
    this.targetCamDistance = m.distance;
    this.menuOrbitResumeAt = 0;
  }

  public setMenuMode(active: boolean): void {
    if (this.menuMode === active) return;
    this.menuMode = active;
    if (active) {
      this.cameraMode = 'iso';
      this.menuFocus = 'overview';
      this.menuAutoOrbit = true;
      this.menuOrbitResumeAt = 0;
      this.resetTruck();
      this.pendingRandomRollOnPlay = this.weatherOverride?.type === 'random';
    } else {
      if (this.weatherOverride?.type === 'random' && this.pendingRandomRollOnPlay) {
        this.rolledRandomWeather = pickRandomWeatherConfig();
        this.pendingRandomRollOnPlay = false;
        const nextWeather = this.resolveWeatherConfig(this.currentRoute);
        this.sessionConfig = {
          ...this.sessionConfig,
          weather: nextWeather,
        };
        this.weatherManager.reset(nextWeather);
        const wState = this.weatherManager.getState();
        this.surfaceUniforms.uWetness.value = wState.wetness;
        this.surfaceUniforms.uSnowCover.value = wState.snowCover;
        this.envDirector.apply(this.currentRoute, wState);
      }
      this.syncMenuModelVisibility();
      this.clearAllInputs();
      this.lastTime = performance.now();
      this.resetCameraAngle();
      this.emitTelemetry(true);
    }
  }

  public setCameraMode(mode: 'iso' | 'rear'): void {
    if (this.cameraMode === mode) return;
    this.cameraMode = mode;
    if (!this.editorActive && !this.menuMode) {
      if (mode === 'rear') {
        this.spotterYawOffset = 0.34;
        const rearYaw = this.state.hasSecondTrailer
          ? this.state.trailer2Yaw
          : this.state.trailerYaw;
        this.targetCamAzimuth = rearYaw + this.spotterYawOffset;
        this.targetCamPitch = 0.44;
        this.targetCamDistance = this.isDoubleTrailer() ? 30 : 25;
      } else {
        this.targetCamAzimuth = this.state.tractorYaw - Math.PI * 0.72;
        this.targetCamPitch = 0.64;
        this.targetCamDistance = this.isDoubleTrailer() ? 38 : 34;
      }
      this.emitTelemetry(true);
    }
  }

  public toggleCameraMode(): void {
    this.setCameraMode(this.cameraMode === 'iso' ? 'rear' : 'iso');
  }

  public rotateCameraBy(deltaRad: number): void {
    if (this.menuMode) {
      this.menuOrbitResumeAt = performance.now() + 4000;
    }
    if (this.cameraMode === 'rear' && !this.menuMode && !this.editorActive) {
      this.spotterYawOffset += deltaRad;
    } else {
      this.targetCamAzimuth += deltaRad;
    }
  }

  public zoomCameraBy(deltaDist: number): void {
    if (this.menuMode) {
      this.menuOrbitResumeAt = performance.now() + 4000;
    }
    const minDist = this.editorActive
      ? 14
      : this.menuMode
        ? this.menuFocus === 'map'
          ? 20
          : 5.5
        : 18;
    const maxDist = this.editorActive ? 185 : this.menuMode ? 185 : 64;
    this.targetCamDistance = Math.max(minDist, Math.min(maxDist, this.targetCamDistance + deltaDist));
  }

  public resetCameraAngle(): void {
    if (this.editorActive) {
      this.setEditorCameraPreset('reset');
      return;
    }
    if (this.cameraMode === 'rear' && !this.menuMode) {
      this.spotterYawOffset = 0.34;
      const rearYaw = this.state.hasSecondTrailer
        ? this.state.trailer2Yaw
        : this.state.trailerYaw;
      this.targetCamAzimuth = rearYaw + this.spotterYawOffset;
      this.targetCamPitch = 0.44;
      this.targetCamDistance = this.isDoubleTrailer() ? 30 : 25;
      return;
    }
    this.targetCamAzimuth = this.state.tractorYaw - Math.PI * 0.72;
    this.targetCamPitch = 0.64;
    this.targetCamDistance = this.isDoubleTrailer() ? 38 : 34;
  }

  private clearAllInputs(): void {
    this.keys = {};
    this.virtualInput.throttle = 0;
    this.virtualInput.reverse = 0;
    this.virtualInput.brake = 0;
    this.virtualInput.steer = 0;
    this.virtualInput.steerTargetNorm = null;
    this.virtualInput.handbrake = false;
    this.activePointers.clear();
    this.isDraggingCamera = false;
    this.prevPinchDist = null;
    this.prevPinchMid = null;
    this.editorDrag = null;
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('resize', this.handleResize);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  private handleWindowBlur = (): void => {
    this.clearAllInputs();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearAllInputs();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    this.keys[e.code] = true;
    if (e.code === 'KeyC') {
      this.resetCameraAngle();
    } else if (!this.editorActive && !this.menuMode && e.code === 'KeyV') {
      this.toggleCameraMode();
    } else if (!this.editorActive && !this.menuMode && e.code === 'KeyR' && !e.metaKey && !e.ctrlKey) {
      this.resetTruck();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    this.keys = {};
  };

  private updatePointerNdc(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
  }

  private pickEditorItem(clientX: number, clientY: number): EditorSelection {
    this.updatePointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const findRef = (hits: THREE.Intersection[]): EditorSelection => {
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.editorRef) {
            return obj.userData.editorRef as NonNullable<EditorSelection>;
          }
          obj = obj.parent;
        }
      }
      return null;
    };

    const handleHits = this.raycaster.intersectObjects(this.editorHandlePickables, true);
    const fromHandles = findRef(handleHits);
    if (fromHandles) return fromHandles;

    const obsHits = this.raycaster.intersectObjects(this.editorObstaclePickables, true);
    return findRef(obsHits);
  }

  private getEditorCoordLimit(): number {
    return Math.max(150, (this.terrain?.size ?? 360) * 0.45 - 10);
  }

  private getEditorPanLimit(): number {
    return Math.max(145, this.getEditorCoordLimit() - 4);
  }

  private pickEditorTerrainXZ(clientX: number, clientY: number): { x: number; z: number } | null {
    this.updatePointerNdc(clientX, clientY);
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const limit = this.getEditorCoordLimit();

    if (this.terrainMesh) {
      const hits = this.raycaster.intersectObject(this.terrainMesh, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        return {
          x: Math.max(-limit, Math.min(limit, Math.round(pt.x * 2) / 2)),
          z: Math.max(-limit, Math.min(limit, Math.round(pt.z * 2) / 2)),
        };
      }
    }
    this.dragPlane.set(_vec3A.set(0, 1, 0), 0);
    if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragPlaneHit)) {
      return {
        x: Math.max(-limit, Math.min(limit, Math.round(this.dragPlaneHit.x * 2) / 2)),
        z: Math.max(-limit, Math.min(limit, Math.round(this.dragPlaneHit.z * 2) / 2)),
      };
    }
    return null;
  }

  private getEditorItemPosition(sel: NonNullable<EditorSelection>): { x: number; y: number; z: number } {
    if (sel.kind === 'start') {
      const { x, z } = this.currentRoute.startPos;
      return { x, y: this.terrain.heightAt(x, z), z };
    }
    if (sel.kind === 'target') {
      const { x, z } = this.currentRoute.target;
      return { x, y: this.terrain.heightAt(x, z), z };
    }
    if (sel.kind === 'road') {
      const n = (this.currentRoute.roadSpines[0] ?? [])[sel.index];
      return n ? { x: n.x, y: n.y, z: n.z } : { x: 0, y: 0, z: 0 };
    }
    if (sel.kind === 'pad') {
      const p = this.currentRoute.pads[sel.index];
      return p ? { x: p.x, y: p.y, z: p.z } : { x: 0, y: 0, z: 0 };
    }
    const o = this.currentRoute.obstacles[sel.index];
    return o ? { x: o.x, y: this.terrain.heightAt(o.x, o.z), z: o.z } : { x: 0, y: 0, z: 0 };
  }

  private panByScreenDelta(dx: number, dy: number): void {
    const panScale = this.camDistance * 0.00145;
    // Camera forward projected onto XZ is (-sin(az), -cos(az)); right is (cos(az), -sin(az))
    const sinA = Math.sin(this.camAzimuth);
    const cosA = Math.cos(this.camAzimuth);
    const panLimit = this.getEditorPanLimit();
    const nextX = this.editorTargetPanOffset.x - dx * cosA * panScale - dy * sinA * panScale;
    const nextZ = this.editorTargetPanOffset.z + dx * sinA * panScale - dy * cosA * panScale;
    this.editorTargetPanOffset.x = Math.max(-panLimit, Math.min(panLimit, nextX));
    this.editorTargetPanOffset.z = Math.max(-panLimit, Math.min(panLimit, nextZ));
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.activePointers.size === 2) {
      this.isDraggingCamera = false;
      this.editorDrag = null;
      const pts = Array.from(this.activePointers.values());
      this.prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      this.prevPinchMid = {
        x: (pts[0].x + pts[1].x) * 0.5,
        y: (pts[0].y + pts[1].y) * 0.5,
      };
      return;
    }

    if (this.activePointers.size !== 1) return;
    this.prevPinchDist = null;
    this.prevPinchMid = null;

    if (this.editorActive) {
      // Right-click or Middle-click always orbits
      if (e.button === 2 || e.button === 1) {
        this.editorDrag = {
          pointerId: e.pointerId,
          mode: 'orbit',
          target: null,
          offsetX: 0,
          offsetZ: 0,
          startClientX: e.clientX,
          startClientY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          movedDist: 0,
        };
        return;
      }

      if (this.editorTool === 'pan' || e.shiftKey) {
        this.editorDrag = {
          pointerId: e.pointerId,
          mode: 'pan',
          target: null,
          offsetX: 0,
          offsetZ: 0,
          startClientX: e.clientX,
          startClientY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          movedDist: 0,
        };
        return;
      }

      if (this.editorTool === 'road' || this.editorTool === 'pad' || this.editorTool === 'obstacle') {
        this.editorDrag = {
          pointerId: e.pointerId,
          mode: 'place',
          target: null,
          offsetX: 0,
          offsetZ: 0,
          startClientX: e.clientX,
          startClientY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          movedDist: 0,
        };
        return;
      }

      // Select / Move tool
      const hit = this.pickEditorItem(e.clientX, e.clientY);
      if (hit) {
        this.editorCallbacks?.onSelect(hit);
        const pos = this.getEditorItemPosition(hit);
        this.dragPlane.set(_vec3A.set(0, 1, 0), -pos.y);
        this.updatePointerNdc(e.clientX, e.clientY);
        this.raycaster.setFromCamera(this.pointerNdc, this.camera);
        let offsetX = 0;
        let offsetZ = 0;
        if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragPlaneHit)) {
          offsetX = pos.x - this.dragPlaneHit.x;
          offsetZ = pos.z - this.dragPlaneHit.z;
        }
        this.editorDrag = {
          pointerId: e.pointerId,
          mode: 'item',
          target: hit,
          offsetX,
          offsetZ,
          startClientX: e.clientX,
          startClientY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          movedDist: 0,
        };
      } else {
        this.editorDrag = {
          pointerId: e.pointerId,
          mode: 'orbit',
          target: null,
          offsetX: 0,
          offsetZ: 0,
          startClientX: e.clientX,
          startClientY: e.clientY,
          lastClientX: e.clientX,
          lastClientY: e.clientY,
          movedDist: 0,
        };
      }
      return;
    }

    // Gameplay camera orbit
    this.isDraggingCamera = true;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      if (this.prevPinchDist !== null) {
        const delta = dist - this.prevPinchDist;
        this.zoomCameraBy(-delta * (this.editorActive ? 0.22 : 0.13));
      }
      if (this.editorActive && this.prevPinchMid) {
        this.panByScreenDelta(mid.x - this.prevPinchMid.x, mid.y - this.prevPinchMid.y);
      }
      this.prevPinchDist = dist;
      this.prevPinchMid = mid;
      return;
    }

    if (this.editorActive) {
      const drag = this.editorDrag;
      if (!drag || drag.pointerId !== e.pointerId || this.activePointers.size !== 1) return;
      const stepDist = Math.hypot(e.clientX - drag.lastClientX, e.clientY - drag.lastClientY);
      drag.movedDist += stepDist;
      const dx = e.clientX - drag.lastClientX;
      const dy = e.clientY - drag.lastClientY;
      drag.lastClientX = e.clientX;
      drag.lastClientY = e.clientY;

      if (drag.mode === 'item' && drag.target) {
        this.updatePointerNdc(e.clientX, e.clientY);
        this.raycaster.setFromCamera(this.pointerNdc, this.camera);
        if (this.raycaster.ray.intersectPlane(this.dragPlane, this.dragPlaneHit)) {
          const limit = this.getEditorCoordLimit();
          const nx = Math.max(-limit, Math.min(limit, Math.round((this.dragPlaneHit.x + drag.offsetX) * 2) / 2));
          const nz = Math.max(-limit, Math.min(limit, Math.round((this.dragPlaneHit.z + drag.offsetZ) * 2) / 2));
          this.editorCallbacks?.onMoveItem(drag.target, nx, nz);
        }
      } else if (drag.mode === 'pan') {
        this.panByScreenDelta(dx, dy);
      } else if (drag.mode === 'orbit' || (drag.mode === 'place' && drag.movedDist > 8)) {
        this.targetCamAzimuth -= dx * 0.0075;
        this.targetCamPitch = Math.max(
          0.18,
          Math.min(1.48, this.targetCamPitch + dy * 0.0055),
        );
      }
      return;
    }

    if (!this.isDraggingCamera || this.activePointers.size !== 1) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;

    if (this.cameraMode === 'rear' && !this.menuMode) {
      this.spotterYawOffset -= dx * 0.0075;
    } else {
      this.targetCamAzimuth -= dx * 0.0075;
      if (this.menuMode) {
        this.menuOrbitResumeAt = performance.now() + 4000;
      }
    }
    this.targetCamPitch = Math.max(
      this.menuMode ? 0.14 : 0.34,
      Math.min(1.18, this.targetCamPitch + dy * 0.0055),
    );
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    this.prevPinchDist = null;
    this.prevPinchMid = null;

    if (this.editorActive) {
      const drag = this.editorDrag;
      if (drag && drag.pointerId === e.pointerId) {
        if (drag.mode === 'place' && drag.movedDist <= 8) {
          const pt = this.pickEditorTerrainXZ(e.clientX, e.clientY);
          if (pt) {
            this.editorCallbacks?.onPlaceAt(pt.x, pt.z);
          }
        } else if (drag.mode === 'orbit' && drag.movedDist <= 6 && this.editorTool === 'select') {
          // Clicked empty terrain in Select mode -> deselect
          this.editorCallbacks?.onSelect(null);
        } else if (
          drag.mode === 'item' &&
          (drag.target?.kind === 'road' || drag.target?.kind === 'pad')
        ) {
          // Ensure final full-resolution terrain & road ribbon rebuild after dragging stops
          this.updateEditorDraft(this.currentRoute, this.editorSelected, true, true);
        }
        this.editorDrag = null;
      }
      return;
    }

    if (this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0];
      this.lastPointerX = remaining.x;
      this.lastPointerY = remaining.y;
      this.isDraggingCamera = true;
    } else if (this.activePointers.size === 0) {
      this.isDraggingCamera = false;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoomCameraBy(e.deltaY * (this.editorActive ? 0.05 : 0.025));
  };

  private handleResize = (): void => {
    if (!this.container) return;
    this.pipeline.applySize(true);
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextLoss(true);
  };

  private handleContextRestored = (): void => {
    this.onContextLoss(false);
  };

  private gatherInput(dt: number): ControlInput {
    // Camera orbit via Q/E
    if (this.keys['KeyQ'] || this.keys['BracketLeft']) {
      this.targetCamAzimuth += 1.55 * dt;
    }
    if (this.keys['KeyE'] || this.keys['BracketRight']) {
      this.targetCamAzimuth -= 1.55 * dt;
    }

    const kbThrottle = this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0;
    const kbReverse = this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0;
    const kbLeft = this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0;
    const kbRight = this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0;
    const kbBrake = this.keys['Space'] ? 1 : 0;

    const kbSteer = kbLeft - kbRight;
    if (kbSteer !== 0) {
      this.virtualInput.steerTargetNorm = null;
    }

    return {
      throttle: Math.max(kbThrottle, this.virtualInput.throttle),
      reverse: Math.max(kbReverse, this.virtualInput.reverse),
      brake: Math.max(kbBrake, this.virtualInput.brake),
      steer: Math.max(-1, Math.min(1, kbSteer + this.virtualInput.steer)),
      steerTargetNorm: kbSteer !== 0 ? null : this.virtualInput.steerTargetNorm,
      handbrake: Boolean(kbBrake || this.virtualInput.handbrake),
    };
  }

  private getRigAxles(): { x: number; y: number; z: number }[] {
    const s = this.state;
    const axles = [
      { x: s.tractorX, y: s.tractorY, z: s.tractorZ },
      { x: s.trailerX, y: s.trailerY, z: s.trailerZ },
    ];
    if (s.hasSecondTrailer) {
      axles.push({ x: s.trailer2X, y: s.trailer2Y, z: s.trailer2Z });
    }
    return axles;
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.worldTimeSec += dt;

    const timeOfDay = this.isNightRoute() ? 'night' : 'day';
    const weather = this.weatherManager.update(dt, timeOfDay);
    this.surfaceUniforms.uWetness.value = weather.wetness;
    this.surfaceUniforms.uSnowCover.value = weather.snowCover;
    const env = this.envDirector.apply(this.currentRoute, weather);
    const hasReefer = this.fleet.trailerId === 'reefer';
    let physicsMs = 0;

    if (this.editorActive) {
      // Allow WASD/Arrows to pan & Q/E to orbit while in 3D Editor Mode
      if (this.keys['KeyQ'] || this.keys['BracketLeft']) {
        this.targetCamAzimuth += 1.55 * dt;
      }
      if (this.keys['KeyE'] || this.keys['BracketRight']) {
        this.targetCamAzimuth -= 1.55 * dt;
      }
      const panRight = (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) -
        (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);
      const panFwd = (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) -
        (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
      if (panRight !== 0 || panFwd !== 0) {
        const speed = 36 * dt;
        const sinA = Math.sin(this.camAzimuth);
        const cosA = Math.cos(this.camAzimuth);
        const panLimit = this.getEditorPanLimit();
        this.editorTargetPanOffset.x = Math.max(
          -panLimit,
          Math.min(panLimit, this.editorTargetPanOffset.x + (panRight * cosA - panFwd * sinA) * speed),
        );
        this.editorTargetPanOffset.z = Math.max(
          -panLimit,
          Math.min(panLimit, this.editorTargetPanOffset.z + (-panRight * sinA - panFwd * cosA) * speed),
        );
      }

      this.audio.update(0, 0, false, dt, weather, false);
      this.updateCamera(dt);
      this.weatherParticles.update(
        dt,
        weather,
        this.camLookTarget,
        [],
        0,
        true,
      );
      this.pipeline.render(env, rawDt * 1000, this.camLookTarget, true);
    } else if (this.menuMode) {
      if (
        !this.isDraggingCamera &&
        this.menuAutoOrbit &&
        now >= this.menuOrbitResumeAt
      ) {
        const orbitRate =
          this.menuFocus === 'tractor'
            ? 0.38
            : this.menuFocus === 'trailer'
              ? 0.34
              : this.menuFocus === 'map'
                ? 0.2
                : 0.16;
        this.targetCamAzimuth += orbitRate * dt;
      }
      this.audio.update(0, 0, false, dt, weather, hasReefer);
      this.syncTruckVisuals(dt);
      this.updateExhaust(dt, this.menuFocus === 'trailer' ? 0 : 0.32);
      this.updateDust(dt);
      this.updateSpillDrops(dt);
      this.updateCamera(dt);
      this.weatherParticles.update(
        dt,
        weather,
        this.camLookTarget,
        this.getRigAxles(),
        0,
        true,
      );
      this.pipeline.render(env, rawDt * 1000, this.camLookTarget, false);
    } else {
      const prevImpacts = this.state.impacts;
      const input = this.gatherInput(dt);

      if (!this.completed) {
        const pStart = performance.now();
        this.physics.step(
          this.state,
          input,
          this.terrain,
          this.currentRoute,
          dt,
          weather,
        );
        physicsMs = performance.now() - pStart;
        this.elapsedSec += dt;
      }

      if (this.state.impacts > prevImpacts) {
        this.cameraShake = Math.min(0.55, 0.22 + this.state.lastImpactForce * 0.35);
        this.audio.playImpact(this.state.lastImpactForce);
      }

      const absSpeed = Math.abs(this.state.speed);
      this.audio.update(
        absSpeed,
        this.state.engineLoad,
        this.state.gear === 'R',
        dt,
        weather,
        hasReefer,
      );

      const buildup = this.buildupTracker.update(
        weather,
        this.state.isOffRoad,
        absSpeed,
        dt,
      );
      this.buildupUniforms.uMudLevel.value = buildup.mudLevel;
      this.buildupUniforms.uSnowLevel.value = buildup.snowLevel;

      const grip = computeGrip(weather);
      const isSlipping =
        (this.state.isBraking && absSpeed > 3.0) ||
        Math.abs(this.state.yawRateTractor * this.state.speed) >
          0.45 * TRUCK_SPECS.gravity * grip ||
        (this.state.isOffRoad && absSpeed > 0.8);

      if (isSlipping) {
        const markAlpha = this.state.isOffRoad ? 0.55 : 0.42;
        this.tireMarks.emitAxleMark(
          'tractor',
          this.state.tractorX,
          this.state.tractorY,
          this.state.tractorZ,
          this.state.tractorYaw,
          1.0,
          0.22,
          this.worldTimeSec,
          markAlpha,
          this.state.isOffRoad,
        );
        this.tireMarks.emitAxleMark(
          'trailer',
          this.state.trailerX,
          this.state.trailerY,
          this.state.trailerZ,
          this.state.trailerYaw,
          1.02,
          0.22,
          this.worldTimeSec,
          markAlpha,
          this.state.isOffRoad,
        );
        if (this.state.hasSecondTrailer) {
          this.tireMarks.emitAxleMark(
            'trailer2',
            this.state.trailer2X,
            this.state.trailer2Y,
            this.state.trailer2Z,
            this.state.trailer2Yaw,
            1.02,
            0.22,
            this.worldTimeSec,
            markAlpha,
            this.state.isOffRoad,
          );
        }
      } else {
        this.tireMarks.clearPrev('tractor');
        this.tireMarks.clearPrev('trailer');
        this.tireMarks.clearPrev('trailer2');
      }
      this.tireMarks.update(this.worldTimeSec);

      this.syncTruckVisuals(dt);
      this.updateExhaust(dt);
      this.updateDust(dt);
      this.updateSpillDrops(dt);
      this.updateTargetAlignment(dt);
      this.updateCamera(dt);
      this.weatherParticles.update(
        dt,
        weather,
        this.camLookTarget,
        this.getRigAxles(),
        absSpeed,
        false,
      );

      this.pipeline.render(env, rawDt * 1000, this.camLookTarget, false);

      if (now - this.lastTelemetryEmit > 38) {
        this.lastTelemetryEmit = now;
        this.emitTelemetry(false);
      }
    }

    this.perfTracker.recordFrame(rawDt * 1000, physicsMs);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private syncTruckVisuals(_dt: number): void {
    const s = this.state;

    // Tractor transform
    this.tractorRefs.root.position.set(s.tractorX, s.tractorY, s.tractorZ);
    this.tractorRefs.root.rotation.set(-s.tractorPitch, s.tractorYaw, -s.tractorRoll);

    this.tractorRefs.steerLeft.rotation.y = s.steerAngle;
    this.tractorRefs.steerRight.rotation.y = s.steerAngle;
    for (const w of this.tractorRefs.wheels) {
      w.rotation.x = s.wheelSpin;
    }

    // Trailer 1 transform (coupled at 5th-wheel kingpin!)
    this.trailerRefs.root.position.set(s.trailerX, s.trailerY, s.trailerZ);
    this.trailerRefs.root.rotation.set(-s.trailerPitch, s.trailerYaw, -s.trailerRoll);
    for (const w of this.trailerRefs.wheels) {
      w.rotation.x = s.wheelSpin;
    }

    // Optional Trailer 2 transform (coupled at Lead Trailer 2nd 5th-wheel!)
    if (this.trailerRefs.secondRoot && s.hasSecondTrailer) {
      this.trailerRefs.secondRoot.position.set(s.trailer2X, s.trailer2Y, s.trailer2Z);
      this.trailerRefs.secondRoot.rotation.set(
        -s.trailer2Pitch,
        s.trailer2Yaw,
        -s.trailer2Roll,
      );
      if (this.trailerRefs.secondWheels) {
        for (const w of this.trailerRefs.secondWheels) {
          w.rotation.x = s.wheelSpin;
        }
      }
    }

    // Open-top liquid cargo wave shader & rear sight-glass gauge
    const liqVisual = this.trailerRefs.liquidRefs;
    if (liqVisual) {
      const visc = liqVisual.uniforms.uViscosity.value;
      const sloshX = this.menuMode
        ? Math.sin(this.worldTimeSec * (1.25 - visc * 0.45)) * 0.032 * (1 - visc * 0.35)
        : s.liquidSloshX;
      const sloshZ = this.menuMode
        ? Math.cos(this.worldTimeSec * (0.95 - visc * 0.35)) * 0.024 * (1 - visc * 0.35)
        : s.liquidSloshZ;
      const fillLevel = this.menuMode ? 1 : s.liquidFillLevel;
      const agitation = this.menuMode ? 0.28 * (1 - visc * 0.45) : s.liquidWaveAgitation;

      liqVisual.uniforms.uSloshX.value = sloshX;
      liqVisual.uniforms.uSloshZ.value = sloshZ;
      liqVisual.uniforms.uFillHeight.value =
        liqVisual.vatDepthM * liqVisual.initialFillRatio * fillLevel;
      liqVisual.uniforms.uTime.value = this.worldTimeSec;
      liqVisual.uniforms.uAgitation.value = agitation;

      const gaugeScaleY = Math.max(0.05, liqVisual.vatDepthM * 0.82 * fillLevel);
      liqVisual.gaugeFillMesh.scale.y = gaugeScaleY;
      liqVisual.gaugeMat.emissiveIntensity =
        !this.menuMode && s.liquidSpillRate > 0.02
          ? 1.35
          : fillLevel < 0.65
            ? 1.05
            : 0.75;
    }

    // Brake & reverse lights
    const brakeGlow = s.isBraking ? 2.4 : 0.25;
    this.tractorRefs.brakeLights.emissiveIntensity = brakeGlow;
    this.trailerRefs.brakeLights.emissiveIntensity = brakeGlow;
    if (this.trailerRefs.secondBrakeLights) {
      this.trailerRefs.secondBrakeLights.emissiveIntensity = brakeGlow;
    }

    const revGlow = s.gear === 'R' ? 2.0 : 0.05;
    this.tractorRefs.reverseLights.emissiveIntensity = revGlow;
    this.trailerRefs.reverseLights.emissiveIntensity = revGlow;
    if (this.trailerRefs.secondReverseLights) {
      this.trailerRefs.secondReverseLights.emissiveIntensity = revGlow;
    }

    // Keep shadow frustum tight around the tractor-trailer midpoint
    const rearX = s.hasSecondTrailer ? s.trailer2X : s.trailerX;
    const rearY = s.hasSecondTrailer ? s.trailer2Y : s.trailerY;
    const rearZ = s.hasSecondTrailer ? s.trailer2Z : s.trailerZ;
    const midX = (s.tractorX + rearX) * 0.5;
    const midY = (s.tractorY + rearY) * 0.5;
    const midZ = (s.tractorZ + rearZ) * 0.5;
    this.keyLight.target.position.set(midX, midY, midZ);
    this.keyLight.position.set(midX + 36, midY + 54, midZ + 28);

    // Tractor Headlight Beams (night levels when tractor is visible)
    const headlightsOn = this.isNightRoute() && this.tractorRefs.root.visible;
    if (headlightsOn) {
      this.tractorRefs.root.updateMatrixWorld();
      const beamIntensity = 28;
      this.leftHeadlight.intensity = beamIntensity;
      this.rightHeadlight.intensity = beamIntensity;

      _vec3A.set(0.94, 1.28, 6.02).applyMatrix4(this.tractorRefs.root.matrixWorld);
      _vec3B.set(1.5, -0.35, 36.0).applyMatrix4(this.tractorRefs.root.matrixWorld);
      this.leftHeadlight.position.copy(_vec3A);
      this.leftHeadlight.target.position.copy(_vec3B);

      _vec3A.set(-0.94, 1.28, 6.02).applyMatrix4(this.tractorRefs.root.matrixWorld);
      _vec3B.set(-1.5, -0.35, 36.0).applyMatrix4(this.tractorRefs.root.matrixWorld);
      this.rightHeadlight.position.copy(_vec3A);
      this.rightHeadlight.target.position.copy(_vec3B);
    } else {
      this.leftHeadlight.intensity = 0;
      this.rightHeadlight.intensity = 0;
    }
  }

  private updateExhaust(dt: number, overrideLoad?: number): void {
    const load = overrideLoad ?? this.state.engineLoad;
    if (load > 0.25) {
      this.exhaustSpawnTimer += dt * (4 + load * 9);
      if (this.exhaustSpawnTimer >= 1) {
        this.exhaustSpawnTimer = 0;
        for (const tipLocal of this.tractorRefs.exhaustTips) {
          const free = this.exhaustPuffs.find((p) => p.life <= 0);
          if (!free) break;
          _vec3A.copy(tipLocal).applyMatrix4(this.tractorRefs.root.matrixWorld);
          free.sprite.position.copy(_vec3A);
          free.sprite.scale.setScalar(0.3);
          free.sprite.visible = true;
          free.vx = (Math.random() - 0.5) * 0.5;
          free.vy = 1.45 + Math.random() * 0.7;
          free.vz = (Math.random() - 0.5) * 0.5;
          free.maxLife = 0.65 + Math.random() * 0.3;
          free.life = free.maxLife;
        }
      }
    }

    for (const p of this.exhaustPuffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.visible = false;
        continue;
      }
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.y += p.vy * dt;
      p.sprite.position.z += p.vz * dt;
      const prog = 1 - p.life / p.maxLife;
      p.sprite.scale.setScalar(0.32 + prog * 0.75);
      (p.sprite.material as THREE.SpriteMaterial).opacity = (1 - prog) * 0.2;
    }
  }

  private updateDust(dt: number): void {
    const s = this.state;
    const absSpeed = Math.abs(s.speed);
    if (!this.menuMode && s.isOffRoad && absSpeed > 0.55) {
      this.dustSpawnTimer += dt * (4 + Math.min(12, absSpeed * 1.4));
      if (this.dustSpawnTimer >= 1) {
        this.dustSpawnTimer = 0;
        const rearX = s.hasSecondTrailer ? s.trailer2X : s.trailerX;
        const rearY = s.hasSecondTrailer ? s.trailer2Y : s.trailerY;
        const rearZ = s.hasSecondTrailer ? s.trailer2Z : s.trailerZ;
        const sources = [
          { x: s.tractorX, y: s.tractorY, z: s.tractorZ },
          { x: rearX, y: rearY, z: rearZ },
        ];
        for (const src of sources) {
          const free = this.dustPuffs.find((d) => d.life <= 0);
          if (!free) break;
          free.sprite.position.set(
            src.x + (Math.random() - 0.5) * 1.6,
            src.y + 0.28,
            src.z + (Math.random() - 0.5) * 1.6,
          );
          free.sprite.scale.setScalar(0.45);
          free.sprite.visible = true;
          free.vx = (Math.random() - 0.5) * 1.4;
          free.vy = 0.65 + Math.random() * 0.7;
          free.vz = (Math.random() - 0.5) * 1.4;
          free.maxLife = 0.6 + Math.random() * 0.35;
          free.life = free.maxLife;
        }
      }
    }

    for (const d of this.dustPuffs) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.sprite.visible = false;
        continue;
      }
      d.sprite.position.x += d.vx * dt;
      d.sprite.position.y += d.vy * dt;
      d.sprite.position.z += d.vz * dt;
      const prog = 1 - d.life / d.maxLife;
      d.sprite.scale.setScalar(0.45 + prog * 1.15);
      (d.sprite.material as THREE.SpriteMaterial).opacity = (1 - prog) * 0.25;
    }
  }

  private updateSpillDrops(dt: number): void {
    const s = this.state;
    const liq = this.trailerRefs?.liquidRefs;
    if (!this.menuMode && liq && s.hasLiquidCargo && s.liquidSpillRate > 0.02) {
      this.trailerRefs.root.updateMatrixWorld();
      this.spillSpawnTimer += dt * (10 + s.liquidSpillRate * 32);
      while (this.spillSpawnTimer >= 1) {
        this.spillSpawnTimer -= 1;
        const free = this.spillDrops.find((p) => p.life <= 0);
        if (!free) break;

        const latRim = Math.abs(s.liquidSloshX) * liq.vatHalfWidthM;
        const longRim = Math.abs(s.liquidSloshZ) * liq.vatHalfLengthM;
        const spillLateral = latRim >= longRim * 0.7;

        let lx = 0;
        let lz = liq.tubCenterZ;
        let outX = 0;
        let outZ = 0;

        if (spillLateral && Math.abs(s.liquidSloshX) > 0.01) {
          const side = s.liquidSloshX >= 0 ? 1 : -1;
          lx = side * (liq.vatHalfWidthM + 0.06);
          lz = liq.tubCenterZ + (Math.random() - 0.5) * liq.vatHalfLengthM * 1.35;
          outX = side * (1.15 + s.liquidSpillRate * 1.4);
          outZ = (Math.random() - 0.5) * 0.7;
        } else {
          const end = s.liquidSloshZ >= 0 ? 1 : -1;
          lz = liq.tubCenterZ + end * (liq.vatHalfLengthM + 0.04);
          lx = (Math.random() - 0.5) * liq.vatHalfWidthM * 1.45;
          outZ = end * (1.25 + s.liquidSpillRate * 1.5);
          outX = (Math.random() - 0.5) * 0.75;
        }

        _vec3A
          .set(lx, liq.vatFloorY + liq.vatDepthM + 0.05, lz)
          .applyMatrix4(this.trailerRefs.root.matrixWorld);
        free.sprite.position.copy(_vec3A);

        const sinY = Math.sin(s.trailerYaw);
        const cosY = Math.cos(s.trailerYaw);
        free.vx = outX * cosY + outZ * sinY;
        free.vz = -outX * sinY + outZ * cosY;
        free.vy = 0.7 + Math.random() * 1.05;
        free.maxLife = 0.58 + Math.random() * 0.25;
        free.life = free.maxLife;
        const mat = free.sprite.material as THREE.SpriteMaterial;
        mat.color.setHex(liq.splashColorHex);
        mat.opacity = 0.85;
        free.sprite.scale.setScalar(0.24 + s.liquidSpillRate * 0.16);
        free.sprite.visible = true;
      }
    } else {
      this.spillSpawnTimer = 0;
    }

    for (const d of this.spillDrops) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.sprite.visible = false;
        continue;
      }
      d.vy -= 9.8 * dt;
      d.sprite.position.x += d.vx * dt;
      d.sprite.position.y += d.vy * dt;
      d.sprite.position.z += d.vz * dt;
      const prog = 1 - d.life / d.maxLife;
      d.sprite.scale.setScalar(0.24 + prog * 0.34);
      (d.sprite.material as THREE.SpriteMaterial).opacity = (1 - prog) * 0.75;
    }
  }

  private evaluateTargetAlignment(): {
    distance: number;
    positionAligned: boolean;
    angleAligned: boolean;
  } {
    const t = this.currentRoute.target;
    const s = this.state;

    const fx1 = Math.sin(s.tractorYaw);
    const fz1 = Math.cos(s.tractorYaw);
    const tractorCenterX = s.tractorX + fx1 * 2.5;
    const tractorCenterZ = s.tractorZ + fz1 * 2.5;

    const fx2 = Math.sin(s.trailerYaw);
    const fz2 = Math.cos(s.trailerYaw);
    const trailerCenterX = s.trailerX + fx2 * (s.hasSecondTrailer ? 2.5 : 3.15);
    const trailerCenterZ = s.trailerZ + fz2 * (s.hasSecondTrailer ? 2.5 : 3.15);

    const fx3 = Math.sin(s.trailer2Yaw);
    const fz3 = Math.cos(s.trailer2Yaw);
    const pupCenterX = s.trailer2X + fx3 * 2.5;
    const pupCenterZ = s.trailer2Z + fz3 * 2.5;

    const rigMidX = s.hasSecondTrailer
      ? pupCenterX * 0.52 + tractorCenterX * 0.48
      : trailerCenterX * 0.65 + tractorCenterX * 0.35;
    const rigMidZ = s.hasSecondTrailer
      ? pupCenterZ * 0.52 + tractorCenterZ * 0.48
      : trailerCenterZ * 0.65 + tractorCenterZ * 0.35;

    const dx = rigMidX - t.x;
    const dz = rigMidZ - t.z;
    const distance = Math.hypot(dx, dz);

    // Local coordinates inside Target Bay
    const cos = Math.cos(t.yaw);
    const sin = Math.sin(t.yaw);
    const checkInside = (wx: number, wz: number, latTol: number, longTol: number) => {
      const rx = wx - t.x;
      const rz = wz - t.z;
      const lx = rx * cos - rz * sin;
      const lz = rx * sin + rz * cos;
      return Math.abs(lx) <= latTol && Math.abs(lz) <= longTol;
    };

    let positionAligned = false;
    let angleAligned = false;

    if (s.hasSecondTrailer) {
      const pupIn = checkInside(pupCenterX, pupCenterZ, t.width * 0.46, t.length * 0.46);
      const leadIn = checkInside(trailerCenterX, trailerCenterZ, t.width * 0.46, t.length * 0.45);
      const tractorIn = checkInside(tractorCenterX, tractorCenterZ, t.width * 0.48, t.length * 0.56);
      positionAligned = pupIn && leadIn && tractorIn;

      const t1Err = Math.abs(normalizeAngle(s.trailerYaw - t.yaw));
      const t2Err = Math.abs(normalizeAngle(s.trailer2Yaw - t.yaw));
      const trErr = Math.abs(normalizeAngle(s.tractorYaw - t.yaw));
      angleAligned = t1Err < 0.24 && t2Err < 0.24 && trErr < 0.34;
    } else {
      const trailerIn = checkInside(
        trailerCenterX,
        trailerCenterZ,
        t.width * 0.42,
        t.length * 0.38,
      );
      const tractorIn = checkInside(
        tractorCenterX,
        tractorCenterZ,
        t.width * 0.48,
        t.length * 0.52,
      );
      positionAligned = trailerIn && tractorIn;

      const trailerYawErr = Math.abs(normalizeAngle(s.trailerYaw - t.yaw));
      const tractorYawErr = Math.abs(normalizeAngle(s.tractorYaw - t.yaw));
      angleAligned = trailerYawErr < 0.24 && tractorYawErr < 0.32;
    }

    return { distance, positionAligned, angleAligned };
  }

  private updateTargetAlignment(dt: number): void {
    const { positionAligned, angleAligned } = this.evaluateTargetAlignment();
    const isSlow = Math.abs(this.state.speed) < 0.55;

    if (!this.completed) {
      if (positionAligned && angleAligned && isSlow) {
        this.alignmentTimer = Math.min(1.1, this.alignmentTimer + dt);
        if (this.alignmentTimer >= 1.1) {
          const precisionPercent = evaluateParkingPrecision(
            this.currentRoute,
            this.state,
          );
          this.lastScoreBreakdown = computeScoreBreakdown({
            route: this.currentRoute,
            state: this.state,
            elapsedSec: this.elapsedSec,
            precisionPercent,
          });
          this.completed = true;
          this.audio.playVictory();
          this.emitTelemetry(true);
        }
      } else {
        this.alignmentTimer = Math.max(0, this.alignmentTimer - dt * 1.8);
      }
    }

    // Update target bay beacon color (Amber -> Emerald when aligned!)
    const alignedNow = (positionAligned && angleAligned) || this.completed;
    const beaconColor = alignedNow ? 0x10b981 : 0xf59e0b;
    for (const mat of this.targetZoneBeacons) {
      mat.color.setHex(beaconColor);
      mat.emissive.setHex(beaconColor);
    }
    this.targetZoneFloorMat.color.setHex(beaconColor);
    this.targetZoneFloorMat.opacity = alignedNow ? 0.32 : 0.16;
  }

  private updateCamera(dt: number): void {
    if (!this.editorActive && !this.menuMode && this.cameraMode === 'rear') {
      const rearYaw = this.state.hasSecondTrailer
        ? this.state.trailer2Yaw
        : this.state.trailerYaw;
      this.targetCamAzimuth = rearYaw + this.spotterYawOffset;
      const diff = normalizeAngle(this.targetCamAzimuth - this.camAzimuth);
      this.camAzimuth += diff * (1 - Math.exp(-8 * dt));
    } else {
      this.camAzimuth = THREE.MathUtils.damp(this.camAzimuth, this.targetCamAzimuth, 10, dt);
    }

    this.camPitch = THREE.MathUtils.damp(this.camPitch, this.targetCamPitch, 10, dt);
    this.camDistance = THREE.MathUtils.damp(this.camDistance, this.targetCamDistance, 10, dt);

    if (this.editorActive) {
      this.editorPanOffset.x = THREE.MathUtils.damp(
        this.editorPanOffset.x,
        this.editorTargetPanOffset.x,
        9,
        dt,
      );
      this.editorPanOffset.z = THREE.MathUtils.damp(
        this.editorPanOffset.z,
        this.editorTargetPanOffset.z,
        9,
        dt,
      );
      const focusX = this.editorPanOffset.x;
      const focusZ = this.editorPanOffset.z;
      const focusY = this.terrain.heightAt(focusX, focusZ) + 1.5;

      this.camLookTarget.x = THREE.MathUtils.damp(this.camLookTarget.x, focusX, 9, dt);
      this.camLookTarget.y = THREE.MathUtils.damp(this.camLookTarget.y, focusY, 9, dt);
      this.camLookTarget.z = THREE.MathUtils.damp(this.camLookTarget.z, focusZ, 9, dt);
    } else if (this.menuMode) {
      const m = this.getMenuFocusMetrics();
      let focusX = m.cx;
      let focusY = m.cy;
      let focusZ = m.cz;

      if (this.container.clientWidth >= 768) {
        // Shift look target slightly left so the 3D subject sits centered in the open viewport beside the left panel
        const shift =
          this.menuFocus === 'map'
            ? 8.5
            : this.menuFocus === 'tractor'
              ? 1.7
              : this.menuFocus === 'trailer'
                ? 2.6
                : 3.1;
        const cosA = Math.cos(this.camAzimuth);
        const sinA = Math.sin(this.camAzimuth);
        focusX -= cosA * shift;
        focusZ += sinA * shift;
      } else {
        // On mobile portrait, panel sits in bottom ~45% -> keep 3D subject framed in upper viewport
        focusY -= this.menuFocus === 'map' ? 6.0 : this.menuFocus === 'overview' ? 2.1 : 1.7;
      }

      this.camLookTarget.x = THREE.MathUtils.damp(this.camLookTarget.x, focusX, 7.5, dt);
      this.camLookTarget.y = THREE.MathUtils.damp(this.camLookTarget.y, focusY, 7.5, dt);
      this.camLookTarget.z = THREE.MathUtils.damp(this.camLookTarget.z, focusZ, 7.5, dt);
    } else {
      const s = this.state;
      const rearX = s.hasSecondTrailer ? s.trailer2X : s.trailerX;
      const rearY = s.hasSecondTrailer ? s.trailer2Y : s.trailerY;
      const rearZ = s.hasSecondTrailer ? s.trailer2Z : s.trailerZ;
      const wF =
        this.cameraMode === 'rear'
          ? 0.28
          : s.hasSecondTrailer
            ? 0.54
            : 0.58;
      const wR = 1 - wF;
      const focusX = s.tractorX * wF + rearX * wR;
      const focusY = s.tractorY * wF + rearY * wR + 1.5;
      const focusZ = s.tractorZ * wF + rearZ * wR;

      this.camLookTarget.x = THREE.MathUtils.damp(this.camLookTarget.x, focusX, 7.5, dt);
      this.camLookTarget.y = THREE.MathUtils.damp(this.camLookTarget.y, focusY, 7.5, dt);
      this.camLookTarget.z = THREE.MathUtils.damp(this.camLookTarget.z, focusZ, 7.5, dt);
    }

    const horizDist = Math.cos(this.camPitch) * this.camDistance;
    const vertDist = Math.sin(this.camPitch) * this.camDistance;

    let shakeX = 0;
    let shakeY = 0;
    if (!this.editorActive && !this.menuMode && this.cameraShake > 0.005) {
      shakeX = (Math.random() - 0.5) * this.cameraShake;
      shakeY = (Math.random() - 0.5) * this.cameraShake;
      this.cameraShake *= Math.exp(-9 * dt);
    }

    _vec3B.set(
      this.camLookTarget.x + Math.sin(this.camAzimuth) * horizDist + shakeX,
      this.camLookTarget.y + vertDist + shakeY,
      this.camLookTarget.z + Math.cos(this.camAzimuth) * horizDist,
    );

    // Ensure camera never dips beneath surrounding terrain
    const groundBelowCam = this.terrain.heightAt(_vec3B.x, _vec3B.z);
    if (_vec3B.y < groundBelowCam + 2.5) {
      _vec3B.y = groundBelowCam + 2.5;
    }

    this.camera.position.copy(_vec3B);
    this.camera.lookAt(this.camLookTarget);

    if (this.editorActive) {
      this.keyLight.target.position.copy(this.camLookTarget);
      this.keyLight.position.set(
        this.camLookTarget.x + 36,
        this.camLookTarget.y + 54,
        this.camLookTarget.z + 28,
      );
    }
  }

  private emitTelemetry(force: boolean): void {
    const { distance, positionAligned, angleAligned } = this.evaluateTargetAlignment();
    const s = this.state;
    const degAz = (((this.camAzimuth * 180) / Math.PI) % 360 + 360) % 360;

    if (!force && this.disposed) return;

    const liveScore = this.lastScoreBreakdown
      ? this.lastScoreBreakdown.finalScore
      : computeLiveScore({
          route: this.currentRoute,
          state: s,
          elapsedSec: this.elapsedSec,
        });

    const trailerSpec = TRAILER_SPECS[s.trailerId] ?? TRAILER_SPECS.box_van;
    const cargo = CARGO_CATALOG[s.payloadClass] ?? CARGO_CATALOG.standard;
    const payloadKg = effectivePayloadKg(trailerSpec, cargo);
    const weather = this.weatherManager.getState();
    const mods = computeModifiers(s);
    const drsScale = this.pipeline.getDrsScale();
    const perf = this.settings.showPerfOverlay
      ? this.perfTracker.snapshot(
          this.renderer,
          this.pipeline.getQuality(),
          drsScale,
          this.isSoftwareGl,
        )
      : undefined;

    this.onTelemetry({
      speedKmh: Math.abs(s.speed) * 3.6,
      gear: s.gear,
      gradePercent: s.gradePercent,
      kingpinDeg: (s.kingpinAngle * 180) / Math.PI,
      kingpin2Deg: s.hasSecondTrailer ? (s.kingpin2Angle * 180) / Math.PI : undefined,
      steerNorm: s.steerAngle / TRUCK_SPECS.maxSteerAngle,
      isJackknifeWarning: s.isJackknifeWarning,
      isJackknifeLocked: s.isJackknifeLocked,
      isOffRoad: s.isOffRoad,
      offRoadSeconds: s.offRoadSeconds,
      impacts: s.impacts,
      elapsedSec: this.elapsedSec,
      liveScore,
      distanceToTarget: distance,
      alignmentProgress: Math.min(1, this.alignmentTimer / 1.1),
      positionAligned,
      angleAligned,
      completed: this.completed,
      cameraAzimuthDeg: degAz,
      cameraMode: this.cameraMode,
      payloadClass: s.payloadClass,
      payloadKg,
      cgHeightM: cargo.cgHeightM,
      weatherType: weather.type,
      weatherIntensity: weather.intensity,
      gripFactor: computeGrip(weather),
      windSpeedMs: weather.windSpeedMs,
      cleanRunMultiplier: mods.cleanRunMultiplier,
      cleanConditionsMet: mods.conditionsMet,
      liquidName: trailerSpec.liquid?.liquidName,
      liquidFillPercent: trailerSpec.liquid
        ? Math.round(s.liquidFillLevel * 100)
        : undefined,
      liquidSpilling: trailerSpec.liquid ? s.liquidSpillRate > 0.02 : undefined,
      liquidViscosity: trailerSpec.liquid?.viscosity,
      drsScale,
      perf,
      scoreBreakdown: this.completed ? this.lastScoreBreakdown : undefined,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);

    if (this.pendingRebuildTimer !== null) {
      clearTimeout(this.pendingRebuildTimer);
      this.pendingRebuildTimer = null;
    }
    if (this.tractorRefs) {
      this.disposeObjectGroup(this.tractorRefs.root, this.tractorRefs.decalTextures);
    }
    if (this.trailerRefs) {
      this.disposeObjectGroup(this.trailerRefs.root, this.trailerRefs.decalTextures);
      if (this.trailerRefs.secondRoot) {
        this.disposeObjectGroup(
          this.trailerRefs.secondRoot,
          this.trailerRefs.secondDecalTextures,
        );
      }
    }
    for (const p of this.exhaustPuffs) {
      this.scene.remove(p.sprite);
      (p.sprite.material as THREE.Material)?.dispose();
    }
    for (const d of this.dustPuffs) {
      this.scene.remove(d.sprite);
      (d.sprite.material as THREE.Material)?.dispose();
    }
    for (const sp of this.spillDrops) {
      this.scene.remove(sp.sprite);
      (sp.sprite.material as THREE.Material)?.dispose();
    }
    this.smokeTex?.dispose();
    this.smokeTex = null;
    this.clearEditorGroup();
    this.clearRouteGroup();
    this.weatherParticles.dispose();
    this.tireMarks.dispose();
    this.leftHeadlight.dispose();
    this.rightHeadlight.dispose();
    this.scene.remove(this.leftHeadlight);
    this.scene.remove(this.leftHeadlight.target);
    this.scene.remove(this.rightHeadlight);
    this.scene.remove(this.rightHeadlight.target);
    this.textures.dispose();
    this.audio.dispose();
    this.pipeline.dispose();
  }
}
