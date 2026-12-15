import * as THREE from 'three';
import { WeatherState } from './types';

export interface BuildupState {
  mudLevel: number;  // 0..1
  snowLevel: number; // 0..1
}

export interface BuildupUniforms {
  uMudLevel: { value: number };
  uSnowLevel: { value: number };
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export class BuildupTracker {
  public state: BuildupState = { mudLevel: 0, snowLevel: 0 };

  public reset(): void {
    this.state.mudLevel = 0;
    this.state.snowLevel = 0;
  }

  public update(
    weather: WeatherState,
    isOffRoad: boolean,
    speedAbs: number,
    dt: number,
  ): BuildupState {
    if (dt <= 0) return this.state;

    const moving = speedAbs > 0.45 ? Math.min(1.2, 0.35 + speedAbs / 12) : 0;

    if (isOffRoad && moving > 0) {
      const rate = weather.wetness > 0.4 ? 0.05 : 0.02;
      this.state.mudLevel = clamp01(this.state.mudLevel + rate * moving * dt);
    } else if (weather.wetness > 0.55 && moving > 0) {
      this.state.mudLevel = clamp01(this.state.mudLevel + 0.008 * moving * dt);
    } else if (!isOffRoad && weather.wetness < 0.25 && moving > 0) {
      this.state.mudLevel = clamp01(this.state.mudLevel - 0.005 * dt);
    }

    const snowFactor = Math.max(
      weather.type === 'snow' || weather.type === 'blizzard' ? weather.intensity : 0,
      weather.snowCover,
    );
    if (snowFactor > 0.08 && (weather.type === 'snow' || weather.type === 'blizzard' || weather.temperatureC <= 1)) {
      const rate = 0.03 * snowFactor * (moving > 0 ? 1 : 0.35);
      this.state.snowLevel = clamp01(this.state.snowLevel + rate * dt);
    } else if (weather.temperatureC > 2 || weather.type === 'rain' || weather.type === 'storm') {
      const melt = weather.type === 'rain' || weather.type === 'storm' ? 0.04 : 0.01;
      this.state.snowLevel = clamp01(this.state.snowLevel - melt * dt);
    }

    return this.state;
  }
}

export function patchBuildupMaterial(
  mat: THREE.MeshStandardMaterial,
  mode: 'lower' | 'roof',
  uniforms: BuildupUniforms,
): void {
  const key = `articulated_buildup_${mode}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMudLevel = uniforms.uMudLevel;
    shader.uniforms.uSnowLevel = uniforms.uSnowLevel;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBuildupWorldNormal;`,
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
vBuildupWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uMudLevel;
uniform float uSnowLevel;
varying vec3 vBuildupWorldNormal;`,
      )
      .replace(
        '#include <color_fragment>',
        mode === 'lower'
          ? `#include <color_fragment>
vec3 mudTint = vec3(0.24, 0.17, 0.11);
diffuseColor.rgb = mix(diffuseColor.rgb, mudTint, clamp(uMudLevel * 0.72, 0.0, 0.72));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.90, 0.94), clamp(uSnowLevel * 0.42, 0.0, 0.42));`
          : `#include <color_fragment>
float upMask = smoothstep(0.35, 0.85, vBuildupWorldNormal.y);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.98), clamp(uSnowLevel * upMask * 0.78, 0.0, 0.78));`,
      );
  };
  mat.needsUpdate = true;
}
