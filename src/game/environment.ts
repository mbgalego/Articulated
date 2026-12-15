import * as THREE from 'three';
import {
  BiomeId,
  EnvironmentState,
  RouteDef,
  WeatherConfig,
  WeatherState,
  WeatherType,
} from './types';

export interface BiomePalette {
  sky: number;
  fog: number;
  grassLow: number;
  grassHigh: number;
  rock: number;
  lightShaftStrength: number;
}

export const BIOME_PALETTES: Record<BiomeId, BiomePalette> = {
  coastal: {
    sky: 0xc8d8e6,
    fog: 0xc2d3e2,
    grassLow: 0x4b6344,
    grassHigh: 0x5c7351,
    rock: 0x6c727a,
    lightShaftStrength: 0.24,
  },
  quarry: {
    sky: 0xd9cbb8,
    fog: 0xd4c5b2,
    grassLow: 0x7d6b52,
    grassHigh: 0x917c60,
    rock: 0x6b6057,
    lightShaftStrength: 0.14,
  },
  alpine: {
    sky: 0xbdd1e4,
    fog: 0xb7cce0,
    grassLow: 0x3f5b42,
    grassHigh: 0x557154,
    rock: 0x666d78,
    lightShaftStrength: 0.42,
  },
  terminal: {
    sky: 0xc4cdd8,
    fog: 0xbfc9d4,
    grassLow: 0x4b5548,
    grassHigh: 0x5a6355,
    rock: 0x646c75,
    lightShaftStrength: 0.08,
  },
  ridge: {
    sky: 0xd4c7ba,
    fog: 0xcebfae,
    grassLow: 0x576143,
    grassHigh: 0x746b53,
    rock: 0x5f5a56,
    lightShaftStrength: 0.36,
  },
  night_port: {
    sky: 0x060b16,
    fog: 0x091020,
    grassLow: 0x1b2628,
    grassHigh: 0x26343a,
    rock: 0x2b3442,
    lightShaftStrength: 0.0,
  },
  night_mountain: {
    sky: 0x050812,
    fog: 0x080e1c,
    grassLow: 0x172421,
    grassHigh: 0x22312e,
    rock: 0x29303b,
    lightShaftStrength: 0.0,
  },
};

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
  skyBlend: number;          // 0..1 blend weight toward skyTint at intensity 1
  lightDim: number;          // 0..1 multiplier on key light at intensity 1
  defaultTemperatureC: number;
}

export const WEATHER_PRESETS: Record<WeatherType, WeatherPreset> = {
  clear: {
    type: 'clear',
    name: 'Clear',
    baseGrip: 1.0,
    precipitationRate: 0,
    wetnessRate: 0,
    snowRate: 0,
    dryingRate: 0.025,
    fogFactor: 1.0,
    sprayFactor: 0.25,
    particleKind: 'none',
    windBaseMs: 2.0,
    skyTint: 0xffffff,
    skyBlend: 0.0,
    lightDim: 1.0,
    defaultTemperatureC: 16,
  },
  fog: {
    type: 'fog',
    name: 'Coastal Fog',
    baseGrip: 0.95,
    precipitationRate: 0,
    wetnessRate: 0.015,
    snowRate: 0,
    dryingRate: 0.008,
    fogFactor: 1.35,
    sprayFactor: 0.35,
    particleKind: 'mist',
    windBaseMs: 3.5,
    skyTint: 0xb6c2cc,
    skyBlend: 0.48,
    lightDim: 0.78,
    defaultTemperatureC: 11,
  },
  rain: {
    type: 'rain',
    name: 'Rain',
    baseGrip: 0.82,
    precipitationRate: 4,
    wetnessRate: 0.12,
    snowRate: 0,
    dryingRate: 0.02,
    fogFactor: 1.15,
    sprayFactor: 1.0,
    particleKind: 'rain',
    windBaseMs: 7.5,
    skyTint: 0x7a8a9c,
    skyBlend: 0.55,
    lightDim: 0.68,
    defaultTemperatureC: 9,
  },
  storm: {
    type: 'storm',
    name: 'Thunderstorm',
    baseGrip: 0.72,
    precipitationRate: 10,
    wetnessRate: 0.2,
    snowRate: 0,
    dryingRate: 0.02,
    fogFactor: 1.25,
    sprayFactor: 1.45,
    particleKind: 'rain',
    windBaseMs: 14.5,
    skyTint: 0x4b5869,
    skyBlend: 0.72,
    lightDim: 0.52,
    defaultTemperatureC: 7,
  },
  snow: {
    type: 'snow',
    name: 'Snowfall',
    baseGrip: 0.55,
    precipitationRate: 3,
    wetnessRate: 0.02,
    snowRate: 0.06,
    dryingRate: 0.01,
    fogFactor: 1.2,
    sprayFactor: 0.9,
    particleKind: 'snow',
    windBaseMs: 8.5,
    skyTint: 0xcbd5e1,
    skyBlend: 0.5,
    lightDim: 0.72,
    defaultTemperatureC: -2,
  },
  blizzard: {
    type: 'blizzard',
    name: 'Blizzard',
    baseGrip: 0.45,
    precipitationRate: 8,
    wetnessRate: 0.03,
    snowRate: 0.12,
    dryingRate: 0.01,
    fogFactor: 1.45,
    sprayFactor: 1.35,
    particleKind: 'snow',
    windBaseMs: 18.0,
    skyTint: 0x9aa6b5,
    skyBlend: 0.75,
    lightDim: 0.54,
    defaultTemperatureC: -9,
  },
};

export function createClearWeatherState(): WeatherState {
  return {
    type: 'clear',
    intensity: 0,
    wetness: 0,
    snowCover: 0,
    temperatureC: 16,
    windSpeedMs: 0,
    windDirectionRad: 0.7,
    precipitationRate: 0,
  };
}

const RANDOM_WEATHER_POOL: WeatherType[] = [
  'clear',
  'fog',
  'rain',
  'storm',
  'snow',
  'blizzard',
];

export function pickRandomWeatherConfig(rng: () => number = Math.random): WeatherConfig {
  const idx = Math.min(
    RANDOM_WEATHER_POOL.length - 1,
    Math.max(0, Math.floor(rng() * RANDOM_WEATHER_POOL.length)),
  );
  const type = RANDOM_WEATHER_POOL[idx];
  if (type === 'clear') {
    return { type: 'clear', intensity: 0 };
  }
  const intensity = Math.round((0.4 + rng() * 0.55) * 20) / 20;
  return { type, intensity: Math.max(0.4, Math.min(0.95, intensity)) };
}

export function computeGrip(w: WeatherState): number {
  const preset = WEATHER_PRESETS[w.type];
  const wetGrip = 1 - 0.25 * w.wetness;
  const snowGrip = 1 - 0.55 * w.snowCover;
  return Math.min(1, Math.max(0.35, Math.min(preset.baseGrip, wetGrip, snowGrip)));
}

function lerpColorHex(baseHex: number, targetHex: number, t: number): number {
  if (t <= 0) return baseHex;
  if (t >= 1) return targetHex;
  const br = (baseHex >> 16) & 0xff;
  const bg = (baseHex >> 8) & 0xff;
  const bb = baseHex & 0xff;
  const tr = (targetHex >> 16) & 0xff;
  const tg = (targetHex >> 8) & 0xff;
  const tb = targetHex & 0xff;
  const r = Math.round(br + (tr - br) * t);
  const g = Math.round(bg + (tg - bg) * t);
  const b = Math.round(bb + (tb - bb) * t);
  return (r << 16) | (g << 8) | b;
}

export function isNightBiome(biome: BiomeId): boolean {
  return biome === 'night_port' || biome === 'night_mountain';
}

export function resolveEnvironment(
  biome: BiomeId,
  timeOfDay: 'day' | 'night',
  weather: WeatherState,
): EnvironmentState {
  const palette = BIOME_PALETTES[biome];
  const preset = WEATHER_PRESETS[weather.type];
  const isNight = timeOfDay === 'night';
  const intensity = Math.max(0, Math.min(1, weather.intensity));

  const baseSky = palette.sky;
  const baseFog = palette.fog;
  const baseFogDensity = isNight ? 0.0038 : 0.0035;
  const baseExposure = isNight ? 1.15 : 1.08;
  const baseKeyColor = isNight ? 0x8cb8eb : 0xfff1d6;
  const baseKeyIntensity = isNight ? 0.76 : 2.1;
  const baseHemiSky = isNight ? 0x3a5a8c : 0xcbe2f8;
  const baseHemiGround = isNight ? 0x0f172a : 0x5c5346;
  const baseHemiIntensity = isNight ? 0.42 : 0.72;
  const baseRimColor = isNight ? 0x38588c : 0x9ec5eb;
  const baseRimIntensity = isNight ? 0.3 : 0.62;
  const baseEnvIntensity = isNight ? 0.24 : 1.0;

  if (weather.type === 'clear' || intensity <= 0) {
    return {
      biome,
      timeOfDay,
      weather,
      skyColor: baseSky,
      fogColor: baseFog,
      fogDensity: baseFogDensity,
      exposure: baseExposure,
      keyLightColor: baseKeyColor,
      keyLightIntensity: baseKeyIntensity,
      hemiSkyColor: baseHemiSky,
      hemiGroundColor: baseHemiGround,
      hemiIntensity: baseHemiIntensity,
      rimLightColor: baseRimColor,
      rimLightIntensity: baseRimIntensity,
      envIntensity: baseEnvIntensity,
      lightShaftStrength: palette.lightShaftStrength,
    };
  }

  const blend = preset.skyBlend * intensity * (isNight ? 0.35 : 1.0);
  const tintTarget = isNight ? lerpColorHex(baseSky, preset.skyTint, 0.22) : preset.skyTint;
  const skyColor = lerpColorHex(baseSky, tintTarget, blend);
  const fogColor = lerpColorHex(baseFog, tintTarget, blend);
  const fogDensity = baseFogDensity * (1 + (preset.fogFactor - 1) * intensity);
  const lightMult = 1 - (1 - preset.lightDim) * intensity;

  return {
    biome,
    timeOfDay,
    weather,
    skyColor,
    fogColor,
    fogDensity,
    exposure: baseExposure + (isNight ? 0 : (1 - lightMult) * 0.08),
    keyLightColor: lerpColorHex(baseKeyColor, 0xdbe6f2, intensity * 0.35),
    keyLightIntensity: baseKeyIntensity * lightMult,
    hemiSkyColor: lerpColorHex(baseHemiSky, tintTarget, blend * 0.6),
    hemiGroundColor: baseHemiGround,
    hemiIntensity: baseHemiIntensity * (0.75 + 0.25 * lightMult),
    rimLightColor: baseRimColor,
    rimLightIntensity: baseRimIntensity * (0.65 + 0.35 * lightMult),
    envIntensity: baseEnvIntensity * (0.55 + 0.45 * lightMult),
    lightShaftStrength: palette.lightShaftStrength * Math.max(0, 1 - intensity * 0.9),
  };
}

export class EnvironmentDirector {
  private currentState: EnvironmentState;

  constructor(
    private scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
    private hemiLight: THREE.HemisphereLight,
    private keyLight: THREE.DirectionalLight,
    private rimLight: THREE.DirectionalLight,
  ) {
    this.currentState = resolveEnvironment('coastal', 'day', createClearWeatherState());
  }

  public getState(): EnvironmentState {
    return this.currentState;
  }

  public apply(route: RouteDef, weather: WeatherState): EnvironmentState {
    const timeOfDay = isNightBiome(route.environmentTint) ? 'night' : 'day';
    const next = resolveEnvironment(route.environmentTint, timeOfDay, weather);
    this.currentState = next;

    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.setHex(next.skyColor);
    } else {
      this.scene.background = new THREE.Color(next.skyColor);
    }

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(next.fogColor);
      this.scene.fog.density = next.fogDensity;
    } else {
      this.scene.fog = new THREE.FogExp2(next.fogColor, next.fogDensity);
    }

    this.scene.environmentIntensity = next.envIntensity;
    this.renderer.toneMappingExposure = next.exposure;

    this.hemiLight.color.setHex(next.hemiSkyColor);
    this.hemiLight.groundColor.setHex(next.hemiGroundColor);
    this.hemiLight.intensity = next.hemiIntensity;

    this.keyLight.color.setHex(next.keyLightColor);
    this.keyLight.intensity = next.keyLightIntensity;

    this.rimLight.color.setHex(next.rimLightColor);
    this.rimLight.intensity = next.rimLightIntensity;

    return next;
  }
}
