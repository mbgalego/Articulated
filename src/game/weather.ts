import { WEATHER_PRESETS } from './environment';
import { WeatherConfig, WeatherState } from './types';

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export class WeatherManager {
  private state: WeatherState;
  private simTime = 0;

  constructor(initial: WeatherConfig = { type: 'clear', intensity: 0 }) {
    this.state = this.buildState(initial);
  }

  private buildState(config: WeatherConfig): WeatherState {
    const preset = WEATHER_PRESETS[config.type] ?? WEATHER_PRESETS.clear;
    const intensity = config.type === 'clear' ? 0 : clamp01(config.intensity);
    const initialWet =
      config.type === 'rain' || config.type === 'storm'
        ? Math.min(0.55, 0.25 * intensity + 0.15)
        : config.type === 'fog'
          ? 0.12 * intensity
          : 0;
    const initialSnow =
      config.type === 'snow' || config.type === 'blizzard'
        ? Math.min(0.45, 0.25 * intensity + 0.1)
        : 0;

    return {
      type: config.type,
      intensity,
      wetness: initialWet,
      snowCover: initialSnow,
      temperatureC: preset.defaultTemperatureC,
      windSpeedMs: preset.windBaseMs * (0.4 + 0.6 * intensity),
      windDirectionRad: 0.75,
      precipitationRate: preset.precipitationRate * intensity,
    };
  }

  public getState(): WeatherState {
    return this.state;
  }

  public setWeather(config: WeatherConfig): void {
    const preset = WEATHER_PRESETS[config.type] ?? WEATHER_PRESETS.clear;
    const intensity = config.type === 'clear' ? 0 : clamp01(config.intensity);
    this.state.type = config.type;
    this.state.intensity = intensity;
    this.state.temperatureC = preset.defaultTemperatureC;
    this.state.precipitationRate = preset.precipitationRate * intensity;
    this.state.windSpeedMs = preset.windBaseMs * (0.4 + 0.6 * intensity);
  }

  public reset(config: WeatherConfig): void {
    this.simTime = 0;
    this.state = this.buildState(config);
  }

  public update(dt: number, timeOfDay: 'day' | 'night'): WeatherState {
    if (dt <= 0) return this.state;
    this.simTime += dt;

    const s = this.state;
    const preset = WEATHER_PRESETS[s.type] ?? WEATHER_PRESETS.clear;
    const intensity = s.type === 'clear' ? 0 : clamp01(s.intensity);

    s.precipitationRate = preset.precipitationRate * intensity;
    const targetTemp = preset.defaultTemperatureC - (timeOfDay === 'night' ? 3 : 0);
    s.temperatureC += (targetTemp - s.temperatureC) * Math.min(1, dt * 0.25);

    if (preset.wetnessRate > 0 && intensity > 0) {
      s.wetness = clamp01(s.wetness + preset.wetnessRate * intensity * dt);
    } else {
      s.wetness = clamp01(s.wetness - preset.dryingRate * dt);
    }

    if (preset.snowRate > 0 && intensity > 0) {
      s.snowCover = clamp01(s.snowCover + preset.snowRate * intensity * dt);
    } else if (s.temperatureC > 2 || s.type === 'rain' || s.type === 'storm') {
      const meltRate = s.type === 'rain' || s.type === 'storm' ? 0.04 : 0.01;
      s.snowCover = clamp01(s.snowCover - meltRate * dt);
    }

    // Deterministic seeded wind gust oscillation
    const gustWave =
      0.5 +
      0.32 * Math.sin(this.simTime * 0.43 + 1.1) +
      0.18 * Math.sin(this.simTime * 1.17 + 2.4);
    const windMult = 0.72 + 0.56 * gustWave;
    s.windSpeedMs =
      s.type === 'clear'
        ? preset.windBaseMs * windMult
        : preset.windBaseMs * (0.35 + 0.65 * intensity) * windMult;
    s.windDirectionRad = 0.75 + 0.28 * Math.sin(this.simTime * 0.14);

    return s;
  }
}
