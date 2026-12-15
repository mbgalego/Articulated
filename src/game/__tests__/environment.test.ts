import { describe, expect, it } from 'vitest';
import {
  BIOME_PALETTES,
  computeGrip,
  createClearWeatherState,
  isNightBiome,
  pickRandomWeatherConfig,
  resolveEnvironment,
  WEATHER_PRESETS,
} from '../environment';
import { WeatherState, WeatherType } from '../types';

describe('environment & weather presets', () => {
  it('resolves clear day and night environments using biome palettes', () => {
    const clear = createClearWeatherState();
    const dayEnv = resolveEnvironment('alpine', 'day', clear);
    expect(dayEnv.skyColor).toBe(BIOME_PALETTES.alpine.sky);
    expect(dayEnv.fogColor).toBe(BIOME_PALETTES.alpine.fog);
    expect(dayEnv.lightShaftStrength).toBe(BIOME_PALETTES.alpine.lightShaftStrength);
    expect(dayEnv.timeOfDay).toBe('day');

    const nightEnv = resolveEnvironment('night_port', 'night', clear);
    expect(isNightBiome('night_port')).toBe(true);
    expect(isNightBiome('night_mountain')).toBe(true);
    expect(isNightBiome('coastal')).toBe(false);
    expect(nightEnv.skyColor).toBe(BIOME_PALETTES.night_port.sky);
    expect(nightEnv.lightShaftStrength).toBe(0);
    expect(nightEnv.keyLightIntensity).toBeLessThan(dayEnv.keyLightIntensity);
  });

  it('computes monotonically decreasing grip across worsening weather presets and clamps to [0.35, 1]', () => {
    const order: WeatherType[] = ['clear', 'fog', 'rain', 'storm', 'snow', 'blizzard'];
    const grips = order.map((type) => {
      const state: WeatherState = {
        ...createClearWeatherState(),
        type,
        intensity: type === 'clear' ? 0 : 1,
        wetness: type === 'rain' || type === 'storm' ? 1 : 0,
        snowCover: type === 'snow' ? 0.85 : type === 'blizzard' ? 1 : 0,
      };
      return computeGrip(state);
    });

    for (const g of grips) {
      expect(g).toBeGreaterThanOrEqual(0.35);
      expect(g).toBeLessThanOrEqual(1.0);
    }
    for (let i = 1; i < grips.length; i++) {
      expect(grips[i]).toBeLessThanOrEqual(grips[i - 1]);
    }
    expect(grips[0]).toBe(1);
    expect(grips[grips.length - 1]).toBeCloseTo(0.45, 5);
    expect(WEATHER_PRESETS.blizzard.baseGrip).toBe(0.45);

    const blackIce = computeGrip({
      ...createClearWeatherState(),
      type: 'blizzard',
      intensity: 1,
      snowCover: 1.5,
    });
    expect(blackIce).toBe(0.35);
  });

  it('attenuates sunlight and sun shafts as storm intensity increases', () => {
    const base = resolveEnvironment('alpine', 'day', createClearWeatherState());
    const storm = resolveEnvironment('alpine', 'day', {
      ...createClearWeatherState(),
      type: 'storm',
      intensity: 1,
      wetness: 0.9,
    });
    expect(storm.keyLightIntensity).toBeLessThan(base.keyLightIntensity);
    expect(storm.fogDensity).toBeGreaterThan(base.fogDensity);
    expect(storm.lightShaftStrength).toBeLessThan(base.lightShaftStrength);
  });

  it('picks valid weather types and intensities across random rolls', () => {
    const typeRolls = [0.0, 0.2, 0.4, 0.6, 0.8, 0.99];
    const picked = new Set<WeatherType>();
    for (const typeRoll of typeRolls) {
      let step = 0;
      const cfg = pickRandomWeatherConfig(() => (step++ === 0 ? typeRoll : 0.5));
      picked.add(cfg.type);
      if (cfg.type === 'clear') {
        expect(cfg.intensity).toBe(0);
      } else {
        expect(cfg.intensity).toBeGreaterThanOrEqual(0.4);
        expect(cfg.intensity).toBeLessThanOrEqual(0.95);
      }
    }
    expect(picked.size).toBe(6);
  });
});
