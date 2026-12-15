import * as THREE from 'three';
import { WEATHER_PRESETS } from './environment';
import { QualityTier, WeatherState } from './types';

function createSoftSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.5, 'rgba(240,248,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const MAX_RAIN = 700;
const MAX_SNOW = 550;
const MAX_MIST = 90;
const MAX_SPRAY = 64;

export class WeatherParticleSystem {
  private group = new THREE.Group();
  private softTex: THREE.CanvasTexture;

  // Rain streaks (LineSegments)
  private rainGeo: THREE.BufferGeometry;
  private rainMat: THREE.LineBasicMaterial;
  private rainMesh: THREE.LineSegments;
  private rainPositions = new Float32Array(MAX_RAIN * 6);
  private rainOrigins = new Float32Array(MAX_RAIN * 3);

  // Snowflakes (Points)
  private snowGeo: THREE.BufferGeometry;
  private snowMat: THREE.PointsMaterial;
  private snowMesh: THREE.Points;
  private snowPositions = new Float32Array(MAX_SNOW * 3);
  private snowSeeds = new Float32Array(MAX_SNOW);

  // Ground mist (Points)
  private mistGeo: THREE.BufferGeometry;
  private mistMat: THREE.PointsMaterial;
  private mistMesh: THREE.Points;
  private mistPositions = new Float32Array(MAX_MIST * 3);
  private mistPhases = new Float32Array(MAX_MIST);

  // Wheel spray puffs (Points pooled)
  private sprayGeo: THREE.BufferGeometry;
  private sprayMat: THREE.PointsMaterial;
  private sprayMesh: THREE.Points;
  private sprayPositions = new Float32Array(MAX_SPRAY * 3);
  private sprayVel = new Float32Array(MAX_SPRAY * 3);
  private sprayLife = new Float32Array(MAX_SPRAY);
  private sprayHead = 0;
  private spraySpawnAccum = 0;

  private simTime = 0;
  private quality: QualityTier = 'high';

  constructor(scene: THREE.Scene) {
    this.softTex = createSoftSpriteTexture();
    const boxW = 46;
    const boxH = 24;

    // 1. Rain streaks
    for (let i = 0; i < MAX_RAIN; i++) {
      const rx = (Math.random() - 0.5) * boxW;
      const ry = Math.random() * boxH;
      const rz = (Math.random() - 0.5) * boxW;
      this.rainOrigins[i * 3] = rx;
      this.rainOrigins[i * 3 + 1] = ry;
      this.rainOrigins[i * 3 + 2] = rz;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.rainPositions, 3),
    );
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe0f5,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.rainMesh = new THREE.LineSegments(this.rainGeo, this.rainMat);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.group.add(this.rainMesh);

    // 2. Snowflakes
    for (let i = 0; i < MAX_SNOW; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * boxW;
      this.snowPositions[i * 3 + 1] = Math.random() * boxH;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * boxW;
      this.snowSeeds[i] = Math.random() * Math.PI * 2;
    }
    this.snowGeo = new THREE.BufferGeometry();
    this.snowGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.snowPositions, 3),
    );
    this.snowMat = new THREE.PointsMaterial({
      map: this.softTex,
      color: 0xf8fafc,
      size: 0.36,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.snowMesh = new THREE.Points(this.snowGeo, this.snowMat);
    this.snowMesh.frustumCulled = false;
    this.snowMesh.visible = false;
    this.group.add(this.snowMesh);

    // 3. Fog ground mist
    for (let i = 0; i < MAX_MIST; i++) {
      this.mistPositions[i * 3] = (Math.random() - 0.5) * 60;
      this.mistPositions[i * 3 + 1] = 1.2 + Math.random() * 2.8;
      this.mistPositions[i * 3 + 2] = (Math.random() - 0.5) * 60;
      this.mistPhases[i] = Math.random() * Math.PI * 2;
    }
    this.mistGeo = new THREE.BufferGeometry();
    this.mistGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.mistPositions, 3),
    );
    this.mistMat = new THREE.PointsMaterial({
      map: this.softTex,
      color: 0xd8e2ec,
      size: 2.8,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
    });
    this.mistMesh = new THREE.Points(this.mistGeo, this.mistMat);
    this.mistMesh.frustumCulled = false;
    this.mistMesh.visible = false;
    this.group.add(this.mistMesh);

    // 4. Wheel water/slush spray
    for (let i = 0; i < MAX_SPRAY; i++) {
      this.sprayPositions[i * 3 + 1] = -999;
      this.sprayLife[i] = 0;
    }
    this.sprayGeo = new THREE.BufferGeometry();
    this.sprayGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.sprayPositions, 3),
    );
    this.sprayMat = new THREE.PointsMaterial({
      map: this.softTex,
      color: 0xcbd5e1,
      size: 0.52,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    this.sprayMesh = new THREE.Points(this.sprayGeo, this.sprayMat);
    this.sprayMesh.frustumCulled = false;
    this.sprayMesh.visible = false;
    this.group.add(this.sprayMesh);

    scene.add(this.group);
  }

  public setQuality(quality: QualityTier): void {
    this.quality = quality;
  }

  public clearSpray(): void {
    for (let i = 0; i < MAX_SPRAY; i++) {
      this.sprayLife[i] = 0;
      this.sprayPositions[i * 3 + 1] = -999;
    }
    (this.sprayGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public update(
    dt: number,
    weather: WeatherState,
    focusCenter: THREE.Vector3,
    rigAxles: { x: number; y: number; z: number }[],
    speedAbs: number,
    isMenuOrEditor: boolean,
  ): void {
    this.simTime += dt;
    const preset = WEATHER_PRESETS[weather.type];
    const qualityScale =
      this.quality === 'low' ? 0.25 : this.quality === 'medium' ? 0.6 : 1.0;

    const windX = Math.sin(weather.windDirectionRad) * weather.windSpeedMs;
    const windZ = Math.cos(weather.windDirectionRad) * weather.windSpeedMs;
    const boxW = 46;
    const boxH = 24;

    // 1. Rain streaks
    if (preset.particleKind === 'rain' && weather.intensity > 0.02) {
      this.rainMesh.visible = true;
      const count = Math.max(
        20,
        Math.floor(MAX_RAIN * weather.intensity * qualityScale),
      );
      this.rainGeo.setDrawRange(0, count * 2);
      this.rainMat.opacity = 0.28 + 0.28 * weather.intensity;

      const fallSpeed = 24 + weather.intensity * 8;
      const streakLen = 0.9 + weather.intensity * 0.5;
      const dxStreak = (windX / fallSpeed) * streakLen;
      const dzStreak = (windZ / fallSpeed) * streakLen;

      for (let i = 0; i < count; i++) {
        let rx = this.rainOrigins[i * 3] + windX * dt;
        let ry = this.rainOrigins[i * 3 + 1] - fallSpeed * dt;
        let rz = this.rainOrigins[i * 3 + 2] + windZ * dt;

        if (ry < 0) ry += boxH;
        if (rx > boxW * 0.5) rx -= boxW;
        else if (rx < -boxW * 0.5) rx += boxW;
        if (rz > boxW * 0.5) rz -= boxW;
        else if (rz < -boxW * 0.5) rz += boxW;

        this.rainOrigins[i * 3] = rx;
        this.rainOrigins[i * 3 + 1] = ry;
        this.rainOrigins[i * 3 + 2] = rz;

        const wx = focusCenter.x + rx;
        const wy = focusCenter.y + ry - 2;
        const wz = focusCenter.z + rz;

        const p = i * 6;
        this.rainPositions[p] = wx;
        this.rainPositions[p + 1] = wy;
        this.rainPositions[p + 2] = wz;
        this.rainPositions[p + 3] = wx - dxStreak;
        this.rainPositions[p + 4] = wy + streakLen;
        this.rainPositions[p + 5] = wz - dzStreak;
      }
      (this.rainGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    // 2. Snowflakes
    if (preset.particleKind === 'snow' && weather.intensity > 0.02) {
      this.snowMesh.visible = true;
      const count = Math.max(
        20,
        Math.floor(MAX_SNOW * weather.intensity * qualityScale),
      );
      this.snowGeo.setDrawRange(0, count);
      const fallSpeed = weather.type === 'blizzard' ? 6.5 : 3.2;

      for (let i = 0; i < count; i++) {
        const seed = this.snowSeeds[i];
        let sx =
          this.snowPositions[i * 3] -
          focusCenter.x +
          (windX * 0.75 + Math.sin(this.simTime * 1.6 + seed) * 1.1) * dt;
        let sy = this.snowPositions[i * 3 + 1] - (focusCenter.y - 2) - fallSpeed * dt;
        let sz =
          this.snowPositions[i * 3 + 2] -
          focusCenter.z +
          (windZ * 0.75 + Math.cos(this.simTime * 1.3 + seed) * 1.1) * dt;

        if (!Number.isFinite(sx) || Math.abs(sx) > boxW) {
          sx = (Math.random() - 0.5) * boxW;
        }
        if (!Number.isFinite(sz) || Math.abs(sz) > boxW) {
          sz = (Math.random() - 0.5) * boxW;
        }
        if (!Number.isFinite(sy) || sy < 0 || sy > boxH) {
          sy = boxH * (0.6 + Math.random() * 0.4);
        }
        if (sx > boxW * 0.5) sx -= boxW;
        else if (sx < -boxW * 0.5) sx += boxW;
        if (sz > boxW * 0.5) sz -= boxW;
        else if (sz < -boxW * 0.5) sz += boxW;

        this.snowPositions[i * 3] = focusCenter.x + sx;
        this.snowPositions[i * 3 + 1] = focusCenter.y - 2 + sy;
        this.snowPositions[i * 3 + 2] = focusCenter.z + sz;
      }
      (this.snowGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.snowMesh.visible = false;
    }

    // 3. Distant low-opacity fog wisps (only in fog preset, well away from the truck)
    if (
      this.quality !== 'low' &&
      preset.particleKind === 'mist' &&
      weather.intensity > 0.1
    ) {
      this.mistMesh.visible = true;
      const count = Math.floor(MAX_MIST * 0.55 * weather.intensity * qualityScale);
      this.mistGeo.setDrawRange(0, count);
      this.mistMat.opacity = 0.055 * weather.intensity;

      for (let i = 0; i < count; i++) {
        const ph = this.mistPhases[i];
        const ang = ph + this.simTime * 0.04;
        const rad = 20 + (i % 8) * 2.8;
        this.mistPositions[i * 3] = focusCenter.x + Math.cos(ang) * rad;
        this.mistPositions[i * 3 + 1] =
          focusCenter.y + 0.45 + Math.sin(this.simTime * 0.5 + ph) * 0.35;
        this.mistPositions[i * 3 + 2] = focusCenter.z + Math.sin(ang) * rad;
      }
      (this.mistGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else {
      this.mistMesh.visible = false;
    }

    // 4. Wheel spray behind driven/trailer axles
    const wetOrSnow = Math.min(1, weather.wetness + weather.snowCover * 0.85);
    if (!isMenuOrEditor && wetOrSnow > 0.08 && speedAbs > 1.8 && rigAxles.length > 0) {
      const rate =
        speedAbs * wetOrSnow * preset.sprayFactor * 4.5 * qualityScale;
      this.spraySpawnAccum += rate * dt;
      while (this.spraySpawnAccum >= 1) {
        this.spraySpawnAccum -= 1;
        for (const axle of rigAxles) {
          const idx = this.sprayHead;
          this.sprayHead = (this.sprayHead + 1) % MAX_SPRAY;
          this.sprayPositions[idx * 3] = axle.x + (Math.random() - 0.5) * 2.1;
          this.sprayPositions[idx * 3 + 1] = axle.y + 0.28;
          this.sprayPositions[idx * 3 + 2] = axle.z + (Math.random() - 0.5) * 1.4;
          this.sprayVel[idx * 3] = (Math.random() - 0.5) * 1.4 + windX * 0.15;
          this.sprayVel[idx * 3 + 1] = 0.7 + Math.random() * 1.0;
          this.sprayVel[idx * 3 + 2] = (Math.random() - 0.5) * 1.4 + windZ * 0.15;
          this.sprayLife[idx] = 0.45 + Math.random() * 0.25;
        }
      }
    }

    let anyAlive = false;
    for (let i = 0; i < MAX_SPRAY; i++) {
      const life = this.sprayLife[i];
      if (life <= 0) continue;
      anyAlive = true;
      const nextLife = life - dt;
      this.sprayLife[i] = nextLife;
      if (nextLife <= 0) {
        this.sprayPositions[i * 3 + 1] = -999;
      } else {
        this.sprayPositions[i * 3] += this.sprayVel[i * 3] * dt;
        this.sprayPositions[i * 3 + 1] += this.sprayVel[i * 3 + 1] * dt;
        this.sprayPositions[i * 3 + 2] += this.sprayVel[i * 3 + 2] * dt;
        this.sprayVel[i * 3 + 1] -= 2.6 * dt;
      }
    }
    this.sprayMesh.visible = anyAlive;
    if (anyAlive) {
      this.sprayMat.opacity = 0.1 + 0.14 * wetOrSnow;
      (this.sprayGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    this.rainGeo.dispose();
    this.rainMat.dispose();
    this.snowGeo.dispose();
    this.snowMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
    this.sprayGeo.dispose();
    this.sprayMat.dispose();
    this.softTex.dispose();
  }
}
