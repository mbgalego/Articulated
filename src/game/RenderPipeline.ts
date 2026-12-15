import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { DynamicResolution } from './DynamicResolution';
import { LightShaftsSystem, PostFxController } from './postfx';
import { EnvironmentState, QualityTier } from './types';

export function detectSoftwareWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export class RenderPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isSoftwareGl: boolean;
  private drs = new DynamicResolution();
  private postfx = new PostFxController();
  private lightShafts: LightShaftsSystem;

  private composer: EffectComposer | null = null;
  private renderTarget: THREE.WebGLRenderTarget | null = null;
  private renderPass: RenderPass | null = null;

  private quality: QualityTier = 'high';
  private dynamicResolutionEnabled = true;

  private lastWidth = 0;
  private lastHeight = 0;
  private lastAppliedPixelRatio = 0;

  constructor(
    private container: HTMLElement,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    initialQuality: QualityTier,
    dynamicResolutionEnabled: boolean,
  ) {
    this.isSoftwareGl = detectSoftwareWebGL();
    this.quality = this.isSoftwareGl ? 'low' : initialQuality;
    this.dynamicResolutionEnabled = !this.isSoftwareGl && dynamicResolutionEnabled;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const dom = this.renderer.domElement;
    dom.style.display = 'block';
    dom.style.width = '100%';
    dom.style.height = '100%';
    dom.style.touchAction = 'none';
    container.appendChild(dom);

    this.lightShafts = new LightShaftsSystem(scene);
    this.postfx.setQuality(this.quality, this.isSoftwareGl);
    if (this.quality === 'high' && !this.isSoftwareGl) {
      this.ensureComposer();
    }
    this.applySize(true);
  }

  private ensureComposer(): void {
    if (this.composer || this.isSoftwareGl) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const pr = this.computeEffectivePixelRatio();

    const rt = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(w * pr)),
      Math.max(1, Math.floor(h * pr)),
      {
        samples: 4,
        type: THREE.HalfFloatType,
      },
    );
    const composer = new EffectComposer(this.renderer, rt);
    const renderPass = new RenderPass(this.scene, this.camera);
    composer.addPass(renderPass);

    this.renderTarget = rt;
    this.renderPass = renderPass;
    this.composer = composer;

    this.postfx.attach(composer, this.scene, this.camera, w, h, pr);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    this.postfx.setSize(w, h, pr);
  }

  private disposeComposer(): void {
    this.postfx.dispose();
    this.renderPass?.dispose?.();
    this.renderPass = null;
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    if (this.renderTarget) {
      this.renderTarget.dispose();
      this.renderTarget = null;
    }
  }

  private computeEffectivePixelRatio(): number {
    if (this.isSoftwareGl) return 1;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale =
      this.dynamicResolutionEnabled && this.quality !== 'low' ? this.drs.getScale() : 1.0;
    return Number((baseDpr * scale).toFixed(3));
  }

  public applySize(force = false): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const pr = this.computeEffectivePixelRatio();

    if (
      !force &&
      w === this.lastWidth &&
      h === this.lastHeight &&
      pr === this.lastAppliedPixelRatio
    ) {
      return;
    }

    this.lastWidth = w;
    this.lastHeight = h;
    this.lastAppliedPixelRatio = pr;

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);

    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.postfx.setSize(w, h, pr);
    }
  }

  public setQuality(next: QualityTier): void {
    const effective: QualityTier = this.isSoftwareGl ? 'low' : next;
    if (effective === this.quality) return;
    this.quality = effective;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.postfx.setQuality(effective, this.isSoftwareGl);

    if (effective === 'high' && !this.isSoftwareGl) {
      this.ensureComposer();
    } else if (this.composer) {
      this.disposeComposer();
    }

    if (effective === 'low') {
      this.drs.reset();
    }
    this.applySize(true);
  }

  public setDynamicResolution(enabled: boolean): void {
    const next = !this.isSoftwareGl && enabled;
    if (next === this.dynamicResolutionEnabled) return;
    this.dynamicResolutionEnabled = next;
    if (!next) {
      this.drs.reset();
    }
    this.applySize(true);
  }

  public freezeDrs(durationMs: number): void {
    this.drs.freezeFor(durationMs);
  }

  public getQuality(): QualityTier {
    return this.quality;
  }

  public getDrsScale(): number {
    return this.dynamicResolutionEnabled && this.quality !== 'low' ? this.drs.getScale() : 1.0;
  }

  public getMaxAnisotropy(): number {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  public render(
    env: EnvironmentState,
    rawDtMs: number,
    focusCenter: THREE.Vector3,
    editorActive: boolean,
  ): void {
    if (this.dynamicResolutionEnabled && this.quality !== 'low' && !editorActive) {
      const hz = this.drs.recordDisplayInterval(rawDtMs);
      const res = this.drs.update(rawDtMs, hz, performance.now());
      if (res.changed) {
        this.applySize(true);
      }
    }

    this.lightShafts.update(focusCenter, env, this.quality, this.isSoftwareGl);

    if (this.composer && this.quality === 'high' && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public dispose(): void {
    this.lightShafts.dispose();
    this.disposeComposer();
    this.renderer.dispose();
    const dom = this.renderer.domElement;
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
