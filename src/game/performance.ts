import * as THREE from 'three';
import { PerfSnapshot, QualityTier } from './types';

export class PerformanceTracker {
  private emaFrameMs = 16.7;
  private emaPhysicsMs = 0;
  private windowFrames: number[] = [];
  private readonly maxSamples = 90;

  public recordFrame(frameMs: number, physicsMs: number): void {
    if (frameMs > 0 && frameMs <= 250) {
      this.emaFrameMs += (frameMs - this.emaFrameMs) * 0.08;
      this.windowFrames.push(frameMs);
      if (this.windowFrames.length > this.maxSamples) {
        this.windowFrames.shift();
      }
    }
    if (physicsMs >= 0) {
      this.emaPhysicsMs += (physicsMs - this.emaPhysicsMs) * 0.12;
    }
  }

  public getP95FrameMs(): number {
    if (this.windowFrames.length === 0) return this.emaFrameMs;
    const sorted = [...this.windowFrames].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return sorted[idx];
  }

  public snapshot(
    renderer: THREE.WebGLRenderer,
    quality: QualityTier,
    drsScale: number,
    isSoftwareGl: boolean,
  ): PerfSnapshot {
    return {
      emaFrameMs: Number(this.emaFrameMs.toFixed(1)),
      p95FrameMs: Number(this.getP95FrameMs().toFixed(1)),
      physicsMs: Number(this.emaPhysicsMs.toFixed(2)),
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      quality,
      drsScale,
      isSoftwareGl,
    };
  }
}
