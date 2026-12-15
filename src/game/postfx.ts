import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { EnvironmentState, QualityTier } from './types';

export class PostFxController {
  private ssaoPass: SSAOPass | null = null;
  private outputPass: OutputPass | null = null;
  private enabled = false;

  public attach(
    composer: EffectComposer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    pixelRatio: number,
  ): void {
    this.dispose();

    const halfW = Math.max(2, Math.floor(width * pixelRatio * 0.5));
    const halfH = Math.max(2, Math.floor(height * pixelRatio * 0.5));
    const ssao = new SSAOPass(scene, camera, halfW, halfH, 16);
    ssao.output = SSAOPass.OUTPUT.Default;
    ssao.kernelRadius = 2.2;
    ssao.minDistance = 0.002;
    ssao.maxDistance = 0.08;
    ssao.enabled = this.enabled;

    const output = new OutputPass();

    composer.addPass(ssao);
    composer.addPass(output);

    this.ssaoPass = ssao;
    this.outputPass = output;
  }

  public setQuality(quality: QualityTier, isSoftwareGl: boolean): void {
    this.enabled = quality === 'high' && !isSoftwareGl;
    if (this.ssaoPass) {
      this.ssaoPass.enabled = this.enabled;
    }
  }

  public isSsaoEnabled(): boolean {
    return this.enabled && this.ssaoPass !== null;
  }

  public setSize(width: number, height: number, pixelRatio: number): void {
    if (this.ssaoPass) {
      const halfW = Math.max(2, Math.floor(width * pixelRatio * 0.5));
      const halfH = Math.max(2, Math.floor(height * pixelRatio * 0.5));
      this.ssaoPass.setSize(halfW, halfH);
    }
  }

  public dispose(): void {
    if (this.ssaoPass) {
      (this.ssaoPass as unknown as { dispose?: () => void }).dispose?.();
      this.ssaoPass = null;
    }
    if (this.outputPass) {
      this.outputPass.dispose?.();
      this.outputPass = null;
    }
  }
}

export class LightShaftsSystem {
  constructor(_scene: THREE.Scene) {
    // Intentionally empty: geometric light-shaft cones obscured overhead 3/4 views.
  }

  public update(
    _focusCenter: THREE.Vector3,
    _env: EnvironmentState,
    _quality: QualityTier,
    _isSoftwareGl: boolean,
  ): void {
    // No-op
  }

  public dispose(): void {
    // No-op
  }
}
