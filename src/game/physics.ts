import { computeGrip, createClearWeatherState } from './environment';
import {
  CARGO_CATALOG,
  collisionRadiusM,
  computeTrailerCollisionOffsets,
  DOUBLE_TRAILER_SPECS,
  effectivePayloadKg,
  isDoubleTrailerId,
  TRACTOR_COLLISION_RADIUS,
  TRAILER_SPECS,
  TRUCK_SPECS,
} from './rigSpecs';
import {
  ControlInput,
  ObstacleDef,
  PayloadClass,
  RouteDef,
  SessionConfig,
  TerrainField,
  TrailerId,
  TruckPhysicsState,
  WeatherState,
} from './types';

export { DOUBLE_TRAILER_SPECS, isDoubleTrailerId, TRUCK_SPECS };

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEFAULT_SESSION_CONFIG: SessionConfig = {
  trailerId: 'glb_trailer',
  payloadClass: 'standard',
  weather: { type: 'clear', intensity: 0 },
};

export function createInitialPhysicsState(
  route: RouteDef,
  terrain: TerrainField,
  configOrIsDouble: SessionConfig | boolean = DEFAULT_SESSION_CONFIG,
): TruckPhysicsState {
  const trailerId: TrailerId =
    typeof configOrIsDouble === 'boolean'
      ? configOrIsDouble
        ? 'glb_double'
        : 'glb_trailer'
      : configOrIsDouble.trailerId;
  const payloadClass: PayloadClass =
    typeof configOrIsDouble === 'boolean' ? 'standard' : configOrIsDouble.payloadClass;

  const spec = TRAILER_SPECS[trailerId] ?? TRAILER_SPECS.glb_trailer;
  const isDouble = spec.isDouble;

  const { x, z, yaw } = route.startPos;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const l1 = spec.axle.kingpinToAxleM;
  const h2 = spec.second?.hitchOffsetBehindAxleM ?? DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
  const l2 = spec.second?.kingpinToAxleM ?? DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;

  const kpX = x + fx * TRUCK_SPECS.kingpinOffset;
  const kpZ = z + fz * TRUCK_SPECS.kingpinOffset;
  const trX = kpX - fx * l1;
  const trZ = kpZ - fz * l1;

  const kp2X = trX - fx * h2;
  const kp2Z = trZ - fz * h2;
  const tr2X = kp2X - fx * l2;
  const tr2Z = kp2Z - fz * l2;

  const tractorY = terrain.heightAt(x, z);
  const kpY = terrain.heightAt(kpX, kpZ);
  const trailerY = terrain.heightAt(trX, trZ);
  const kp2Y = terrain.heightAt(kp2X, kp2Z);
  const trailer2Y = terrain.heightAt(tr2X, tr2Z);

  return {
    trailerId,
    payloadClass,
    tractorX: x,
    tractorY,
    tractorZ: z,
    tractorYaw: yaw,
    tractorPitch: 0,
    tractorRoll: 0,
    yawRateTractor: 0,
    steerAngle: 0,
    speed: 0,
    gear: 'D',
    wheelSpin: 0,
    kingpinX: kpX,
    kingpinY: kpY,
    kingpinZ: kpZ,
    kingpinAngle: 0,
    trailerX: trX,
    trailerY,
    trailerZ: trZ,
    trailerYaw: yaw,
    trailerPitch: 0,
    trailerRoll: 0,
    yawRateTrailer: 0,
    hasSecondTrailer: isDouble,
    kingpin2X: kp2X,
    kingpin2Y: kp2Y,
    kingpin2Z: kp2Z,
    kingpin2Angle: 0,
    trailer2X: tr2X,
    trailer2Y,
    trailer2Z: tr2Z,
    trailer2Yaw: yaw,
    trailer2Pitch: 0,
    trailer2Roll: 0,
    yawRateTrailer2: 0,
    gradePercent: 0,
    engineLoad: 0,
    isBraking: false,
    isOffRoad: false,
    offRoadSeconds: 0,
    isJackknifeWarning: false,
    isJackknifeLocked: false,
    jackknifeCount: 0,
    impacts: 0,
    lastImpactForce: 0,
    lastImpactAt: -10,
    hydroplaningLoss: 0,
    hasLiquidCargo: Boolean(spec.liquid),
    liquidFillLevel: 1,
    liquidSloshX: 0,
    liquidSloshZ: 0,
    liquidSloshVelX: 0,
    liquidSloshVelZ: 0,
    liquidWaveAgitation: 0,
    liquidSpillRate: 0,
    liquidSpilledFraction: 0,
  };
}

export function syncCoupledTrailerPositions(
  s: TruckPhysicsState,
  terrain: TerrainField,
  trailerIdOverride?: TrailerId,
): void {
  if (trailerIdOverride) {
    s.trailerId = trailerIdOverride;
  }
  const spec = TRAILER_SPECS[s.trailerId] ?? TRAILER_SPECS.glb_trailer;
  const isDouble = spec.isDouble;
  s.hasSecondTrailer = isDouble;
  s.hasLiquidCargo = Boolean(spec.liquid);
  if (trailerIdOverride) {
    s.liquidFillLevel = 1;
    s.liquidSloshX = 0;
    s.liquidSloshZ = 0;
    s.liquidSloshVelX = 0;
    s.liquidSloshVelZ = 0;
    s.liquidWaveAgitation = 0;
    s.liquidSpillRate = 0;
    s.liquidSpilledFraction = 0;
  }

  const l1 = spec.axle.kingpinToAxleM;
  const h2 = spec.second?.hitchOffsetBehindAxleM ?? DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
  const l2 = spec.second?.kingpinToAxleM ?? DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;

  const fx1 = Math.sin(s.tractorYaw);
  const fz1 = Math.cos(s.tractorYaw);
  s.kingpinX = s.tractorX + fx1 * TRUCK_SPECS.kingpinOffset;
  s.kingpinZ = s.tractorZ + fz1 * TRUCK_SPECS.kingpinOffset;
  s.kingpinY = s.tractorY + Math.sin(s.tractorPitch) * TRUCK_SPECS.kingpinOffset;

  const fx2 = Math.sin(s.trailerYaw);
  const fz2 = Math.cos(s.trailerYaw);
  s.trailerX = s.kingpinX - fx2 * l1;
  s.trailerZ = s.kingpinZ - fz2 * l1;
  s.trailerY = terrain.heightAt(s.trailerX, s.trailerZ);

  if (isDouble) {
    s.trailer2Yaw = s.trailerYaw;
    s.kingpin2Angle = 0;
    s.kingpin2X = s.trailerX - fx2 * h2;
    s.kingpin2Z = s.trailerZ - fz2 * h2;
    s.kingpin2Y = s.trailerY - Math.sin(s.trailerPitch) * h2;
    s.trailer2X = s.kingpin2X - fx2 * l2;
    s.trailer2Z = s.kingpin2Z - fz2 * l2;
    s.trailer2Y = terrain.heightAt(s.trailer2X, s.trailer2Z);
    s.trailer2Pitch = Math.asin(
      Math.max(-0.45, Math.min(0.45, (s.kingpin2Y - s.trailer2Y) / l2)),
    );
    s.trailer2Roll = s.trailerRoll;
  }
}

interface CollisionResult {
  pushX: number;
  pushZ: number;
  normalX: number;
  normalZ: number;
  penetration: number;
}

function circleVsObstacleOBB(
  cx: number,
  cz: number,
  radius: number,
  obs: ObstacleDef,
): CollisionResult | null {
  const dx = cx - obs.x;
  const dz = cz - obs.z;
  const maxExt = Math.max(obs.width, obs.length) + radius + 0.5;
  if (Math.abs(dx) > maxExt || Math.abs(dz) > maxExt) return null;

  const cos = Math.cos(obs.yaw);
  const sin = Math.sin(obs.yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  let localNx = 0;
  let localNz = 0;
  let pen = 0;

  if (obs.kind === 'boulder' || obs.kind === 'cone') {
    // Rounded obstacles use tight elliptical/circular hulls matching visual silhouettes
    const rx = obs.kind === 'cone' ? 0.28 : Math.max(0.4, obs.width * 0.43);
    const rz = obs.kind === 'cone' ? 0.28 : Math.max(0.4, obs.length * 0.43);
    const ex = lx / rx;
    const ez = lz / rz;
    const normSq = ex * ex + ez * ez;

    if (normSq <= 1) {
      const dist = Math.hypot(lx, lz);
      if (dist > 1e-5) {
        localNx = lx / dist;
        localNz = lz / dist;
        const edgeR = 1 / Math.hypot(localNx / rx, localNz / rz);
        pen = edgeR - dist + radius;
      } else {
        localNx = 1;
        pen = rx + radius;
      }
    } else {
      // Exact closest point on ellipse via 3 Newton steps along parametric angle t
      let t = Math.atan2(lz * rx, lx * rz);
      for (let it = 0; it < 3; it++) {
        const c = Math.cos(t);
        const s = Math.sin(t);
        const dxE = rx * c - lx;
        const dzE = rz * s - lz;
        const f = -dxE * rx * s + dzE * rz * c;
        const df = rx * rx * s * s + rz * rz * c * c - dxE * rx * c - dzE * rz * s;
        if (Math.abs(df) > 1e-6) {
          t -= Math.max(-0.5, Math.min(0.5, f / df));
        }
      }
      const px = rx * Math.cos(t);
      const pz = rz * Math.sin(t);
      const diffX = lx - px;
      const diffZ = lz - pz;
      const distSq = diffX * diffX + diffZ * diffZ;
      if (distSq >= radius * radius) return null;
      const dist = Math.sqrt(distSq) || 1e-4;
      localNx = diffX / dist;
      localNz = diffZ / dist;
      pen = radius - dist;
    }
  } else {
    // Jersey barriers taper inward above base; trim bevel margin so grazing doesn't snag air
    const hw = obs.kind === 'barrier' ? obs.width * 0.40 : obs.width * 0.5;
    const hl = obs.kind === 'barrier' ? obs.length * 0.47 : obs.length * 0.5;
    const clampedX = Math.max(-hw, Math.min(hw, lx));
    const clampedZ = Math.max(-hl, Math.min(hl, lz));

    const diffX = lx - clampedX;
    const diffZ = lz - clampedZ;
    const distSq = diffX * diffX + diffZ * diffZ;

    if (distSq >= radius * radius) return null;

    if (distSq > 1e-8) {
      const dist = Math.sqrt(distSq);
      localNx = diffX / dist;
      localNz = diffZ / dist;
      pen = radius - dist;
    } else {
      const penX = hw - Math.abs(lx);
      const penZ = hl - Math.abs(lz);
      if (penX < penZ) {
        localNx = lx >= 0 ? 1 : -1;
        pen = penX + radius;
      } else {
        localNz = lz >= 0 ? 1 : -1;
        pen = penZ + radius;
      }
    }
  }

  const worldNx = localNx * cos + localNz * sin;
  const worldNz = -localNx * sin + localNz * cos;

  return {
    pushX: worldNx * pen,
    pushZ: worldNz * pen,
    normalX: worldNx,
    normalZ: worldNz,
    penetration: pen,
  };
}

export class TruckPhysicsEngine {
  private reverseHoldTimer = 0;
  private forwardHoldTimer = 0;
  private simTime = 0;
  private rng = mulberry32(0x41525449);

  public reset(): void {
    this.reverseHoldTimer = 0;
    this.forwardHoldTimer = 0;
    this.simTime = 0;
    this.rng = mulberry32(0x41525449);
  }

  public step(
    state: TruckPhysicsState,
    input: ControlInput,
    terrain: TerrainField,
    route: RouteDef,
    dt: number,
    weather: WeatherState = createClearWeatherState(),
  ): void {
    const spec = TRAILER_SPECS[state.trailerId] ?? TRAILER_SPECS.glb_trailer;
    state.hasSecondTrailer = spec.isDouble;

    const subSteps = 3;
    const subDt = Math.min(dt, 0.05) / subSteps;
    for (let i = 0; i < subSteps; i++) {
      this.stepSingle(state, input, terrain, route, subDt, weather);
    }
  }

  private stepSingle(
    s: TruckPhysicsState,
    input: ControlInput,
    terrain: TerrainField,
    route: RouteDef,
    dt: number,
    weather: WeatherState,
  ): void {
    this.simTime += dt;
    const trailer = TRAILER_SPECS[s.trailerId] ?? TRAILER_SPECS.glb_trailer;
    const cargo = CARGO_CATALOG[s.payloadClass] ?? CARGO_CATALOG.standard;
    const isDouble = trailer.isDouble;

    const l1 = trailer.axle.kingpinToAxleM;
    const l2 = trailer.second?.kingpinToAxleM ?? DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;
    const h2 = trailer.second?.hitchOffsetBehindAxleM ?? DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;

    const leadUnladen = trailer.unladenMassKg;
    const pupUnladen = isDouble && trailer.second ? trailer.second.unladenMassKg : 0;
    const totalUnladen = leadUnladen + pupUnladen;
    const liqSpec = trailer.liquid;
    s.hasLiquidCargo = Boolean(liqSpec);
    const liquidMassScale = liqSpec ? s.liquidFillLevel : 1;
    const payloadTotal = effectivePayloadKg(trailer, cargo) * liquidMassScale;
    const payloadLead = isDouble ? payloadTotal * (leadUnladen / totalUnladen) : payloadTotal;
    const payloadPup = isDouble ? payloadTotal - payloadLead : 0;
    const m1 = leadUnladen + payloadLead;
    const m2 = pupUnladen + payloadPup;
    const totalMass = TRUCK_SPECS.tractorMass + m1 + m2;
    const prevSpeedForSlosh = s.speed;
    const prevImpactsForSlosh = s.impacts;

    const baselineMass = TRUCK_SPECS.tractorMass + (isDouble ? 21000 : 16800);
    const speedFactor = Math.max(
      0.65,
      Math.min(1.0, 1 - 0.25 * (totalMass / baselineMass - 1)),
    );
    const maxForwardSpeed = TRUCK_SPECS.maxForwardSpeed * speedFactor;
    const maxReverseSpeed = TRUCK_SPECS.maxReverseSpeed * speedFactor;

    // 1. Smooth steering actuator
    const steerSpeed = 2.45;
    if (input.steerTargetNorm !== undefined && input.steerTargetNorm !== null) {
      const targetSteer = input.steerTargetNorm * TRUCK_SPECS.maxSteerAngle;
      const diff = targetSteer - s.steerAngle;
      const maxStep = 6.5 * dt;
      s.steerAngle += Math.max(-maxStep, Math.min(maxStep, diff));
    } else if (Math.abs(input.steer) > 0.05) {
      const targetSteer = input.steer * TRUCK_SPECS.maxSteerAngle;
      const diff = targetSteer - s.steerAngle;
      const maxStep = steerSpeed * dt;
      s.steerAngle += Math.max(-maxStep, Math.min(maxStep, diff));
    } else {
      const centeringRate = 3.8 + Math.min(3.5, Math.abs(s.speed) * 0.45);
      s.steerAngle *= Math.exp(-centeringRate * dt);
      if (Math.abs(s.steerAngle) < 0.004) s.steerAngle = 0;
    }

    // 2. Smart Gear Logic (D / R)
    const nearStop = Math.abs(s.speed) < 0.28;
    if (s.gear === 'D') {
      if (input.reverse > 0.1 && nearStop) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer > 0.18) {
          s.gear = 'R';
          this.reverseHoldTimer = 0;
        }
      } else {
        this.reverseHoldTimer = 0;
      }
    } else if (s.gear === 'R') {
      if (input.throttle > 0.1 && nearStop) {
        this.forwardHoldTimer += dt;
        if (this.forwardHoldTimer > 0.18) {
          s.gear = 'D';
          this.forwardHoldTimer = 0;
        }
      } else {
        this.forwardHoldTimer = 0;
      }
    }

    // 3. Terrain slope & grade sampling
    const fx1 = Math.sin(s.tractorYaw);
    const fz1 = Math.cos(s.tractorYaw);

    const frontX = s.tractorX + fx1 * TRUCK_SPECS.wheelbase;
    const frontZ = s.tractorZ + fz1 * TRUCK_SPECS.wheelbase;
    const yRear = terrain.heightAt(s.tractorX, s.tractorZ);
    const yFront = terrain.heightAt(frontX, frontZ);

    const sinPitch1 = Math.max(
      -0.45,
      Math.min(0.45, (yFront - yRear) / TRUCK_SPECS.wheelbase),
    );
    s.gradePercent =
      (sinPitch1 / Math.sqrt(Math.max(0.01, 1 - sinPitch1 * sinPitch1))) * 100;

    const prevKp1X = s.tractorX + fx1 * TRUCK_SPECS.kingpinOffset;
    const prevKp1Z = s.tractorZ + fz1 * TRUCK_SPECS.kingpinOffset;
    const prevKp1Y = terrain.heightAt(prevKp1X, prevKp1Z);

    const prevTrailer1Yaw = s.trailerYaw;
    const fx2 = Math.sin(s.trailerYaw);
    const fz2 = Math.cos(s.trailerYaw);
    const rx2 = Math.cos(s.trailerYaw);
    const rz2 = -Math.sin(s.trailerYaw);

    const trTandemX = prevKp1X - fx2 * l1;
    const trTandemZ = prevKp1Z - fz2 * l1;
    const yTrailerTandem = terrain.heightAt(trTandemX, trTandemZ);

    const sinPitch2 = Math.max(
      -0.45,
      Math.min(0.45, (prevKp1Y - yTrailerTandem) / l1),
    );

    const kp2PrevX = trTandemX - fx2 * h2;
    const kp2PrevZ = trTandemZ - fz2 * h2;
    const kp2PrevY = terrain.heightAt(kp2PrevX, kp2PrevZ);
    const fx3 = Math.sin(s.trailer2Yaw);
    const fz3 = Math.cos(s.trailer2Yaw);
    const rx3 = Math.cos(s.trailer2Yaw);
    const rz3 = -Math.sin(s.trailer2Yaw);
    const tr2TandemX = kp2PrevX - fx3 * l2;
    const tr2TandemZ = kp2PrevZ - fz3 * l2;
    const yTrailer2Tandem = isDouble
      ? terrain.heightAt(tr2TandemX, tr2TandemZ)
      : yTrailerTandem;
    const sinPitch3 = isDouble
      ? Math.max(-0.45, Math.min(0.45, (kp2PrevY - yTrailer2Tandem) / l2))
      : 0;

    // Road surface & weather grip / hydroplaning
    let roadSurface = Math.min(
      terrain.isRoadAt(s.tractorX, s.tractorZ),
      terrain.isRoadAt(trTandemX, trTandemZ),
    );
    if (isDouble) {
      roadSurface = Math.min(roadSurface, terrain.isRoadAt(tr2TandemX, tr2TandemZ));
    }
    s.isOffRoad = roadSurface < 0.25;
    if (s.isOffRoad && Math.abs(s.speed) > 0.28) {
      s.offRoadSeconds += dt;
    }

    const absSpeed = Math.abs(s.speed);
    const baseWeatherGrip = computeGrip(weather);
    if (absSpeed > 11 && weather.wetness > 0.7 && roadSurface > 0.6) {
      s.hydroplaningLoss += (0.35 - s.hydroplaningLoss) * Math.min(1, 2.2 * dt);
    } else {
      s.hydroplaningLoss *= Math.exp(-3.5 * dt);
      if (s.hydroplaningLoss < 0.002) s.hydroplaningLoss = 0;
    }

    const effectiveGrip = Math.max(0.35, baseWeatherGrip * (1 - s.hydroplaningLoss));
    const traction = 0.4 + 0.6 * effectiveGrip;

    // 4. Longitudinal Force Balance
    let driveForce = 0;
    let brakeForce = 0;
    let engineLoad = 0;
    let isBraking = false;
    const powerScale = isDouble ? 1.12 : 1.0;

    if (input.handbrake) {
      brakeForce = 245000 * traction;
      isBraking = true;
    } else if (s.gear === 'D') {
      if (input.throttle > 0.02) {
        const speedRatio = Math.max(0, s.speed / maxForwardSpeed);
        const torqueMult = 1.15 - 0.55 * Math.min(1, speedRatio);
        driveForce = input.throttle * 145000 * powerScale * torqueMult * traction;
        engineLoad = input.throttle * (0.45 + 0.55 * Math.max(0, sinPitch1 * 3));
      }
      if (input.brake > 0.02 || input.reverse > 0.02) {
        const bAmt = Math.max(input.brake, input.reverse);
        brakeForce = bAmt * 225000 * traction;
        isBraking = true;
      }
    } else if (s.gear === 'R') {
      if (input.reverse > 0.02) {
        const revRatio = Math.max(0, -s.speed / maxReverseSpeed);
        const torqueMult = 1.1 - 0.5 * Math.min(1, revRatio);
        driveForce = -input.reverse * 118000 * powerScale * torqueMult * traction;
        engineLoad = input.reverse * 0.65;
      }
      if (input.brake > 0.02 || input.throttle > 0.02) {
        const bAmt = Math.max(input.brake, input.throttle);
        brakeForce = bAmt * 225000 * traction;
        isBraking = true;
      }
    }

    const psi1 = normalizeAngle(s.tractorYaw - s.trailerYaw);
    const psi2 = isDouble ? normalizeAngle(s.trailerYaw - s.trailer2Yaw) : 0;
    const gravTractor = -TRUCK_SPECS.tractorMass * TRUCK_SPECS.gravity * sinPitch1;
    const gravTrailer1 = -m1 * TRUCK_SPECS.gravity * sinPitch2 * Math.cos(psi1);
    const gravTrailer2 = isDouble
      ? -m2 * TRUCK_SPECS.gravity * sinPitch3 * Math.cos(psi2) * Math.cos(psi1)
      : 0;
    const totalGradeForce = gravTractor + gravTrailer1 + gravTrailer2;

    const rollingCoeff = 0.014 + (1 - roadSurface) * 0.045;
    const rollingDrag =
      -Math.sign(s.speed) * totalMass * TRUCK_SPECS.gravity * rollingCoeff;
    const aeroAndDrivetrainDrag = -s.speed * 1350 - s.speed * Math.abs(s.speed) * 42;

    const netAccelNoBrake =
      (driveForce +
        totalGradeForce +
        (Math.abs(s.speed) > 0.02 ? rollingDrag : 0) +
        aeroAndDrivetrainDrag) /
      totalMass;

    s.speed += netAccelNoBrake * dt;

    if (brakeForce > 0) {
      const maxBrakeDelta = (brakeForce / totalMass) * dt;
      if (Math.abs(s.speed) <= maxBrakeDelta) {
        s.speed = 0;
      } else {
        s.speed -= Math.sign(s.speed) * maxBrakeDelta;
      }
    } else if (
      Math.abs(s.speed) < 0.04 &&
      Math.abs(driveForce) < 100 &&
      Math.abs(totalGradeForce) < totalMass * TRUCK_SPECS.gravity * 0.03
    ) {
      s.speed = 0;
    }

    s.speed = Math.max(-maxReverseSpeed, Math.min(maxForwardSpeed, s.speed));
    s.isBraking = isBraking;
    s.engineLoad = Math.min(1, Math.max(0, engineLoad));

    // Deterministic crosswind + seeded hydroplane yaw wobble
    let windYawAccelTrailer = 0;
    let windYawAccelTractor = 0;
    if (weather.windSpeedMs > 0.05) {
      const rho = 1.225;
      const windX = Math.sin(weather.windDirectionRad) * weather.windSpeedMs;
      const windZ = Math.cos(weather.windDirectionRad) * weather.windSpeedMs;
      const relX = windX - fx2 * s.speed;
      const relZ = windZ - fz2 * s.speed;
      const vSide = relX * rx2 + relZ * rz2;
      const forceLat = 0.5 * rho * trailer.cdAreaM2 * vSide * Math.abs(vSide);
      const rawAccel = (forceLat * trailer.cgHeightM) / (totalMass * 4.0);
      const windMotionRamp = Math.min(1, Math.max(0, (absSpeed - 1.2) / 5.3));
      const motionScale = 0.03 + 0.97 * windMotionRamp;
      windYawAccelTrailer = Math.max(-0.9, Math.min(0.9, rawAccel)) * motionScale;
      windYawAccelTractor = windYawAccelTrailer * 0.25;
    }

    let hydroWobble = 0;
    if (s.hydroplaningLoss > 0.01) {
      const rVal = this.rng() * 2 - 1;
      hydroWobble = rVal * s.hydroplaningLoss * 0.32;
    }

    // 5. Tractor Kinematics & Ackermann Steering Yaw
    // Tires retain high static/rolling lateral grip at low yard speeds (< 9 km/h)
    // and progressively exhibit wet/snow cornering understeer as speed builds.
    const highSpeedSlipFactor = Math.min(1, Math.max(0, (absSpeed - 2.5) / 10.5));
    const slipDemand = Math.min(
      1,
      highSpeedSlipFactor + (isBraking && absSpeed > 2.2 ? 0.35 : 0),
    );
    const lateralWeatherGrip = 1 - (1 - effectiveGrip) * (0.06 + 0.94 * slipDemand);

    const speedGrip = 1 / (1 + 0.012 * s.speed * s.speed);
    const surfaceGrip = (0.84 + 0.16 * roadSurface) * lateralWeatherGrip;
    const yawRateTractor =
      (s.speed / TRUCK_SPECS.wheelbase) * Math.tan(s.steerAngle) * speedGrip * surfaceGrip -
      windYawAccelTractor * dt +
      hydroWobble * 0.35;

    s.tractorYaw = normalizeAngle(s.tractorYaw + yawRateTractor * dt);
    const nfx1 = Math.sin(s.tractorYaw);
    const nfz1 = Math.cos(s.tractorYaw);
    const nrx1 = Math.cos(s.tractorYaw);
    const nrz1 = -Math.sin(s.tractorYaw);

    s.tractorX += nfx1 * s.speed * dt;
    s.tractorZ += nfz1 * s.speed * dt;
    s.wheelSpin += (s.speed / 0.52) * dt;
    s.yawRateTractor = yawRateTractor;

    // 6. Kingpin 1 Articulation & Trailer 1 Dynamics
    const vKpX = nfx1 * s.speed + nrx1 * (yawRateTractor * TRUCK_SPECS.kingpinOffset);
    const vKpZ = nfz1 * s.speed + nrz1 * (yawRateTractor * TRUCK_SPECS.kingpinOffset);
    const vKpLat = vKpX * rx2 + vKpZ * rz2;

    const downhillPushTorque1 =
      sinPitch2 < -0.02 && absSpeed > 0.4
        ? -sinPitch2 * Math.sin(psi1) * 0.42 * Math.min(1, absSpeed / 4)
        : 0;

    const trailerGrip = (0.94 + 0.06 * roadSurface) * lateralWeatherGrip;
    let yawRateTrailer = (vKpLat / l1) * trailerGrip - downhillPushTorque1;
    yawRateTrailer -= windYawAccelTrailer * dt;
    yawRateTrailer += hydroWobble;

    s.trailerYaw = normalizeAngle(s.trailerYaw + yawRateTrailer * dt);
    s.yawRateTrailer = yawRateTrailer;

    const wasJackknifeLocked = s.isJackknifeLocked;
    let newPsi1 = normalizeAngle(s.tractorYaw - s.trailerYaw);
    s.isJackknifeLocked = false;
    if (Math.abs(newPsi1) > TRUCK_SPECS.maxKingpinAngle) {
      const sign = Math.sign(newPsi1);
      const excess = Math.abs(newPsi1) - TRUCK_SPECS.maxKingpinAngle;
      s.trailerYaw = normalizeAngle(s.tractorYaw - sign * TRUCK_SPECS.maxKingpinAngle);
      s.tractorYaw = normalizeAngle(s.tractorYaw - sign * excess * 0.25);
      s.speed *= Math.exp(-3.2 * dt);
      newPsi1 = normalizeAngle(s.tractorYaw - s.trailerYaw);
      s.isJackknifeLocked = true;
    }
    s.kingpinAngle = newPsi1;

    const finalFx1 = Math.sin(s.tractorYaw);
    const finalFz1 = Math.cos(s.tractorYaw);
    s.kingpinX = s.tractorX + finalFx1 * TRUCK_SPECS.kingpinOffset;
    s.kingpinZ = s.tractorZ + finalFz1 * TRUCK_SPECS.kingpinOffset;

    const finalFx2 = Math.sin(s.trailerYaw);
    const finalFz2 = Math.cos(s.trailerYaw);
    s.trailerX = s.kingpinX - finalFx2 * l1;
    s.trailerZ = s.kingpinZ - finalFz2 * l1;

    // 6b. Kingpin 2 Articulation & Rear Pup Trailer Dynamics (if B-Double)
    let newPsi2 = 0;
    let yawRateTrailer2 = 0;
    if (isDouble) {
      const vKp1EffX = (s.kingpinX - prevKp1X) / dt;
      const vKp1EffZ = (s.kingpinZ - prevKp1Z) / dt;
      const effYawRate1 = normalizeAngle(s.trailerYaw - prevTrailer1Yaw) / dt;

      const d12 = l1 + h2;
      const vKp2X = vKp1EffX - d12 * effYawRate1 * finalFz2;
      const vKp2Z = vKp1EffZ + d12 * effYawRate1 * finalFx2;

      const vKp2Lat = vKp2X * rx3 + vKp2Z * rz3;
      const downhillPushTorque2 =
        sinPitch3 < -0.02 && Math.abs(s.speed) > 0.4
          ? -sinPitch3 * Math.sin(psi2) * 0.36 * Math.min(1, Math.abs(s.speed) / 4)
          : 0;

      yawRateTrailer2 =
        (vKp2Lat / l2) * trailerGrip - downhillPushTorque2 - windYawAccelTrailer * 0.8 * dt;
      s.trailer2Yaw = normalizeAngle(s.trailer2Yaw + yawRateTrailer2 * dt);

      newPsi2 = normalizeAngle(s.trailerYaw - s.trailer2Yaw);
      if (Math.abs(newPsi2) > DOUBLE_TRAILER_SPECS.maxKingpin2Angle) {
        const sign = Math.sign(newPsi2);
        const excess = Math.abs(newPsi2) - DOUBLE_TRAILER_SPECS.maxKingpin2Angle;
        s.trailer2Yaw = normalizeAngle(
          s.trailerYaw - sign * DOUBLE_TRAILER_SPECS.maxKingpin2Angle,
        );
        s.trailerYaw = normalizeAngle(s.trailerYaw - sign * excess * 0.18);
        s.speed *= Math.exp(-3.0 * dt);
        newPsi2 = normalizeAngle(s.trailerYaw - s.trailer2Yaw);
        s.isJackknifeLocked = true;
      }
      s.kingpin2Angle = newPsi2;

      const n2Fx2 = Math.sin(s.trailerYaw);
      const n2Fz2 = Math.cos(s.trailerYaw);
      s.trailerX = s.kingpinX - n2Fx2 * l1;
      s.trailerZ = s.kingpinZ - n2Fz2 * l1;
      s.kingpin2X = s.trailerX - n2Fx2 * h2;
      s.kingpin2Z = s.trailerZ - n2Fz2 * h2;

      const nFx3 = Math.sin(s.trailer2Yaw);
      const nFz3 = Math.cos(s.trailer2Yaw);
      s.trailer2X = s.kingpin2X - nFx3 * l2;
      s.trailer2Z = s.kingpin2Z - nFz3 * l2;
    } else {
      s.kingpin2Angle = 0;
      s.trailer2Yaw = s.trailerYaw;
    }
    s.yawRateTrailer2 = yawRateTrailer2;

    if (s.isJackknifeLocked && !wasJackknifeLocked) {
      s.jackknifeCount += 1;
    }

    s.isJackknifeWarning =
      Math.abs(newPsi1) >= TRUCK_SPECS.warningKingpinAngle ||
      (isDouble && Math.abs(newPsi2) >= DOUBLE_TRAILER_SPECS.warningKingpin2Angle);

    // 7. Obstacle & World Boundary Collisions (spec-driven offsets & radius)
    this.resolveCollisions(s, route);

    // 8. Finalize 3D suspension heights, pitch & roll
    const fX = Math.sin(s.tractorYaw);
    const fZ = Math.cos(s.tractorYaw);
    const rX = Math.cos(s.tractorYaw);
    const rZ = -Math.sin(s.tractorYaw);

    s.tractorY = terrain.heightAt(s.tractorX, s.tractorZ);
    const fy = terrain.heightAt(
      s.tractorX + fX * TRUCK_SPECS.wheelbase,
      s.tractorZ + fZ * TRUCK_SPECS.wheelbase,
    );
    const ly = terrain.heightAt(
      s.tractorX + rX * TRUCK_SPECS.tractorHalfWidth,
      s.tractorZ + rZ * TRUCK_SPECS.tractorHalfWidth,
    );
    const ry = terrain.heightAt(
      s.tractorX - rX * TRUCK_SPECS.tractorHalfWidth,
      s.tractorZ - rZ * TRUCK_SPECS.tractorHalfWidth,
    );

    const targetPitch1 = Math.asin(
      Math.max(-0.45, Math.min(0.45, (fy - s.tractorY) / TRUCK_SPECS.wheelbase)),
    );
    const targetRoll1 = Math.asin(
      Math.max(-0.35, Math.min(0.35, (ry - ly) / (TRUCK_SPECS.tractorHalfWidth * 2))),
    );
    const accelDive = -netAccelNoBrake * 0.004;
    const cornerRoll = yawRateTractor * s.speed * 0.008;

    const damp = 1 - Math.exp(-14 * dt);
    s.tractorPitch += (targetPitch1 + accelDive - s.tractorPitch) * damp;
    s.tractorRoll += (targetRoll1 + cornerRoll - s.tractorRoll) * damp;

    s.kingpinX = s.tractorX + fX * TRUCK_SPECS.kingpinOffset;
    s.kingpinZ = s.tractorZ + fZ * TRUCK_SPECS.kingpinOffset;
    s.kingpinY = s.tractorY + Math.sin(s.tractorPitch) * TRUCK_SPECS.kingpinOffset;

    const tfX = Math.sin(s.trailerYaw);
    const tfZ = Math.cos(s.trailerYaw);
    const trX = Math.cos(s.trailerYaw);
    const trZ = -Math.sin(s.trailerYaw);

    s.trailerX = s.kingpinX - tfX * l1;
    s.trailerZ = s.kingpinZ - tfZ * l1;
    s.trailerY = terrain.heightAt(s.trailerX, s.trailerZ);

    const targetPitch2 = Math.asin(
      Math.max(-0.45, Math.min(0.45, (s.kingpinY - s.trailerY) / l1)),
    );
    const tly = terrain.heightAt(
      s.trailerX + trX * trailer.halfWidthM,
      s.trailerZ + trZ * trailer.halfWidthM,
    );
    const try_ = terrain.heightAt(
      s.trailerX - trX * trailer.halfWidthM,
      s.trailerZ - trZ * trailer.halfWidthM,
    );
    const targetRoll2 = Math.asin(
      Math.max(-0.35, Math.min(0.35, (try_ - tly) / (trailer.halfWidthM * 2))),
    );

    s.trailerPitch += (targetPitch2 - s.trailerPitch) * damp;
    s.trailerRoll += (targetRoll2 - s.trailerRoll) * damp;

    // 9. Open-top Liquid Cargo Slosh & Overflow Dynamics
    if (liqSpec) {
      const actualLongAccel = Math.max(
        -12,
        Math.min(12, (s.speed - prevSpeedForSlosh) / Math.max(1e-4, dt)),
      );
      const latAccel = yawRateTrailer * s.speed;

      const eqZ = Math.max(
        -0.22,
        Math.min(
          0.22,
          (-actualLongAccel / TRUCK_SPECS.gravity) * 0.14 - Math.sin(s.trailerPitch) * 0.3,
        ),
      );
      const eqX = Math.max(
        -0.34,
        Math.min(
          0.34,
          (-latAccel / TRUCK_SPECS.gravity) * 0.44 + Math.sin(s.trailerRoll) * 0.45,
        ),
      );

      if (s.impacts > prevImpactsForSlosh) {
        const shock =
          Math.min(1.5, 0.38 + s.lastImpactForce * 0.42) *
          (1 - liqSpec.viscosity * 0.45);
        s.liquidSloshVelZ += shock * (s.speed >= 0 ? 0.55 : -0.55);
        s.liquidSloshVelX += (this.rng() * 2 - 1) * shock * 0.65;
        s.liquidWaveAgitation = Math.min(1, s.liquidWaveAgitation + shock * 0.65);
      }

      if (s.isOffRoad && absSpeed > 0.85) {
        const bump = Math.min(1, absSpeed / 6) * (1 - liqSpec.viscosity * 0.5);
        s.liquidSloshVelX += (this.rng() * 2 - 1) * bump * 0.9 * dt * 20;
        s.liquidSloshVelZ += (this.rng() * 2 - 1) * bump * 0.45 * dt * 20;
        s.liquidWaveAgitation = Math.min(1, s.liquidWaveAgitation + bump * 0.65 * dt);
      }

      const omega = liqSpec.naturalFreq;
      const c = 2 * liqSpec.dampingRatio * omega;
      const accZ = omega * omega * (eqZ - s.liquidSloshZ) - c * s.liquidSloshVelZ;
      const accX = omega * omega * (eqX - s.liquidSloshX) - c * s.liquidSloshVelX;

      s.liquidSloshVelZ += accZ * dt;
      s.liquidSloshZ = Math.max(-0.22, Math.min(0.22, s.liquidSloshZ + s.liquidSloshVelZ * dt));
      s.liquidSloshVelX += accX * dt;
      s.liquidSloshX = Math.max(-0.34, Math.min(0.34, s.liquidSloshX + s.liquidSloshVelX * dt));

      const sloshSpeed =
        Math.abs(s.liquidSloshVelX) * 0.45 + Math.abs(s.liquidSloshVelZ) * 0.9;
      const targetAgitation = Math.min(1, sloshSpeed * (1.15 - liqSpec.viscosity * 0.55));
      const agRate = targetAgitation > s.liquidWaveAgitation ? 6.5 : 1.1 + liqSpec.viscosity * 2.8;
      s.liquidWaveAgitation += (targetAgitation - s.liquidWaveAgitation) * (1 - Math.exp(-agRate * dt));

      const currentFillRatio = liqSpec.initialFillRatio * s.liquidFillLevel;
      const freeboardM = (1 - currentFillRatio) * liqSpec.vatDepthM;
      const crestRiseM =
        Math.abs(s.liquidSloshX) * liqSpec.vatHalfWidthM +
        Math.abs(s.liquidSloshZ) * liqSpec.vatHalfLengthM +
        s.liquidWaveAgitation * 0.085;
      const overflowM = Math.max(0, crestRiseM - freeboardM);

      if (overflowM > 0 && s.liquidFillLevel > 0.1) {
        const viscDrainFactor = 1.12 - liqSpec.viscosity * 0.48;
        const spillIntensity = Math.min(1, overflowM * 2.4 * viscDrainFactor);
        const drainPerSec = Math.min(0.28, overflowM * 0.55 * viscDrainFactor);
        s.liquidFillLevel = Math.max(0.1, s.liquidFillLevel - drainPerSec * dt);
        s.liquidSpillRate = spillIntensity;
      } else {
        s.liquidSpillRate *= Math.exp(-8 * dt);
        if (s.liquidSpillRate < 0.005) s.liquidSpillRate = 0;
      }
      s.liquidSpilledFraction = Math.max(0, 1 - s.liquidFillLevel);

      // Slosh inertial coupling back onto vehicle chassis & longitudinal surge
      const densityScale = (liqSpec.densityKgM3 / 1000) * s.liquidFillLevel;
      s.speed -= s.liquidSloshVelZ * 0.095 * densityScale * dt;
      s.trailerRoll += -s.liquidSloshX * 0.16 * densityScale;
      s.trailerPitch += s.liquidSloshZ * 0.07 * densityScale;
    } else {
      s.liquidFillLevel = 1;
      s.liquidSloshX = 0;
      s.liquidSloshZ = 0;
      s.liquidSloshVelX = 0;
      s.liquidSloshVelZ = 0;
      s.liquidWaveAgitation = 0;
      s.liquidSpillRate = 0;
      s.liquidSpilledFraction = 0;
    }

    if (isDouble) {
      s.kingpin2X = s.trailerX - tfX * h2;
      s.kingpin2Z = s.trailerZ - tfZ * h2;
      s.kingpin2Y = s.trailerY - Math.sin(s.trailerPitch) * h2;

      const t2fX = Math.sin(s.trailer2Yaw);
      const t2fZ = Math.cos(s.trailer2Yaw);
      const t2rX = Math.cos(s.trailer2Yaw);
      const t2rZ = -Math.sin(s.trailer2Yaw);

      s.trailer2X = s.kingpin2X - t2fX * l2;
      s.trailer2Z = s.kingpin2Z - t2fZ * l2;
      s.trailer2Y = terrain.heightAt(s.trailer2X, s.trailer2Z);

      const targetPitch3 = Math.asin(
        Math.max(-0.45, Math.min(0.45, (s.kingpin2Y - s.trailer2Y) / l2)),
      );
      const t2ly = terrain.heightAt(
        s.trailer2X + t2rX * trailer.halfWidthM,
        s.trailer2Z + t2rZ * trailer.halfWidthM,
      );
      const t2ry = terrain.heightAt(
        s.trailer2X - t2rX * trailer.halfWidthM,
        s.trailer2Z - t2rZ * trailer.halfWidthM,
      );
      const targetRoll3 = Math.asin(
        Math.max(-0.35, Math.min(0.35, (t2ry - t2ly) / (trailer.halfWidthM * 2))),
      );

      s.trailer2Pitch += (targetPitch3 - s.trailer2Pitch) * damp;
      s.trailer2Roll += (targetRoll3 - s.trailer2Roll) * damp;
    }
  }

  private resolveCollisions(s: TruckPhysicsState, route: RouteDef): void {
    const trailer = TRAILER_SPECS[s.trailerId] ?? TRAILER_SPECS.glb_trailer;
    const cargo = CARGO_CATALOG[s.payloadClass] ?? CARGO_CATALOG.standard;
    const isDouble = trailer.isDouble;

    const fx1 = Math.sin(s.tractorYaw);
    const fz1 = Math.cos(s.tractorYaw);
    const l1 = trailer.axle.kingpinToAxleM;
    const h2 = trailer.second?.hitchOffsetBehindAxleM ?? DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
    const l2 = trailer.second?.kingpinToAxleM ?? DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;

    const tractorOffsets = trailer.collision.tractorOffsetsM;
    const tractorRadius = TRACTOR_COLLISION_RADIUS;
    const trailerRadius = collisionRadiusM(trailer, cargo);
    const trailerOffsets =
      trailerRadius > 1.26
        ? computeTrailerCollisionOffsets(trailer.axle, trailerRadius)
        : trailer.collision.trailerOffsetsM;
    const trailer2Offsets =
      isDouble && trailer.second && trailerRadius > 1.26
        ? computeTrailerCollisionOffsets(trailer.second, trailerRadius)
        : (trailer.collision.trailer2OffsetsM ?? []);

    let hitImpact = 0;

    for (const off of tractorOffsets) {
      const cx = s.tractorX + fx1 * off;
      const cz = s.tractorZ + fz1 * off;
      for (const obs of route.obstacles) {
        const res = circleVsObstacleOBB(cx, cz, tractorRadius, obs);
        if (res) {
          s.tractorX += res.pushX;
          s.tractorZ += res.pushZ;
          const vn = (fx1 * res.normalX + fz1 * res.normalZ) * s.speed;
          if (vn < 0) {
            hitImpact = Math.max(hitImpact, Math.abs(vn));
            s.speed -= vn * 1.15 * (fx1 * res.normalX + fz1 * res.normalZ);
            s.speed *= 0.65;
          }
          const rx1 = Math.cos(s.tractorYaw);
          const rz1 = -Math.sin(s.tractorYaw);
          const latPush = res.normalX * rx1 + res.normalZ * rz1;
          s.tractorYaw = normalizeAngle(
            s.tractorYaw - latPush * res.penetration * (off / 5.5) * 0.35,
          );
        }
      }
    }

    s.kingpinX = s.tractorX + Math.sin(s.tractorYaw) * TRUCK_SPECS.kingpinOffset;
    s.kingpinZ = s.tractorZ + Math.cos(s.tractorYaw) * TRUCK_SPECS.kingpinOffset;
    let fx2 = Math.sin(s.trailerYaw);
    let fz2 = Math.cos(s.trailerYaw);
    s.trailerX = s.kingpinX - fx2 * l1;
    s.trailerZ = s.kingpinZ - fz2 * l1;

    for (const off of trailerOffsets) {
      const cx = s.trailerX + fx2 * off;
      const cz = s.trailerZ + fz2 * off;
      for (const obs of route.obstacles) {
        const res = circleVsObstacleOBB(cx, cz, trailerRadius, obs);
        if (res) {
          const arm = l1 - off;
          const rx2 = Math.cos(s.trailerYaw);
          const rz2 = -Math.sin(s.trailerYaw);
          const latPush = res.normalX * rx2 + res.normalZ * rz2;
          const longPush = res.normalX * fx2 + res.normalZ * fz2;

          if (arm > 1.0) {
            const dYaw = (-latPush * res.penetration) / Math.max(2.5, arm);
            s.trailerYaw = normalizeAngle(s.trailerYaw + dYaw * 0.85);
            s.tractorX += res.pushX * 0.25;
            s.tractorZ += res.pushZ * 0.25;
          } else {
            s.tractorX += res.pushX * 0.8;
            s.tractorZ += res.pushZ * 0.8;
          }

          const vn = (fx2 * res.normalX + fz2 * res.normalZ) * s.speed;
          if (Math.abs(vn) > 0.25 || Math.abs(longPush) > 0.3) {
            hitImpact = Math.max(hitImpact, Math.abs(s.speed));
            s.speed *= 0.62;
          } else if (res.penetration > 0.04) {
            hitImpact = Math.max(hitImpact, 0.8);
            s.speed *= 0.82;
          }
        }
      }
    }

    if (isDouble) {
      s.kingpinX = s.tractorX + Math.sin(s.tractorYaw) * TRUCK_SPECS.kingpinOffset;
      s.kingpinZ = s.tractorZ + Math.cos(s.tractorYaw) * TRUCK_SPECS.kingpinOffset;
      fx2 = Math.sin(s.trailerYaw);
      fz2 = Math.cos(s.trailerYaw);
      s.trailerX = s.kingpinX - fx2 * l1;
      s.trailerZ = s.kingpinZ - fz2 * l1;
      s.kingpin2X = s.trailerX - fx2 * h2;
      s.kingpin2Z = s.trailerZ - fz2 * h2;

      const fx3 = Math.sin(s.trailer2Yaw);
      const fz3 = Math.cos(s.trailer2Yaw);
      s.trailer2X = s.kingpin2X - fx3 * l2;
      s.trailer2Z = s.kingpin2Z - fz3 * l2;

      for (const off of trailer2Offsets) {
        const cx = s.trailer2X + fx3 * off;
        const cz = s.trailer2Z + fz3 * off;
        for (const obs of route.obstacles) {
          const res = circleVsObstacleOBB(cx, cz, trailerRadius, obs);
          if (res) {
            const arm2 = l2 - off;
            const rx3 = Math.cos(s.trailer2Yaw);
            const rz3 = -Math.sin(s.trailer2Yaw);
            const latPush = res.normalX * rx3 + res.normalZ * rz3;
            const longPush = res.normalX * fx3 + res.normalZ * fz3;

            if (arm2 > 0.9) {
              const dYaw2 = (-latPush * res.penetration) / Math.max(2.2, arm2);
              s.trailer2Yaw = normalizeAngle(s.trailer2Yaw + dYaw2 * 0.85);
              s.tractorX += res.pushX * 0.16;
              s.tractorZ += res.pushZ * 0.16;
            } else {
              const rx2 = Math.cos(s.trailerYaw);
              const rz2 = -Math.sin(s.trailerYaw);
              const lat1 = res.normalX * rx2 + res.normalZ * rz2;
              s.trailerYaw = normalizeAngle(s.trailerYaw - lat1 * res.penetration * 0.12);
              s.tractorX += res.pushX * 0.45;
              s.tractorZ += res.pushZ * 0.45;
            }

            const vn = (fx3 * res.normalX + fz3 * res.normalZ) * s.speed;
            if (Math.abs(vn) > 0.25 || Math.abs(longPush) > 0.3) {
              hitImpact = Math.max(hitImpact, Math.abs(s.speed));
              s.speed *= 0.65;
            } else if (res.penetration > 0.04) {
              hitImpact = Math.max(hitImpact, 0.75);
              s.speed *= 0.84;
            }
          }
        }
      }
    }

    const limit = route.boundsRadius;
    const distFromOrigin = Math.hypot(s.tractorX, s.tractorZ);
    if (distFromOrigin > limit) {
      const nx = s.tractorX / distFromOrigin;
      const nz = s.tractorZ / distFromOrigin;
      const excess = distFromOrigin - limit;
      s.tractorX -= nx * excess;
      s.tractorZ -= nz * excess;
      s.speed *= 0.6;
    }

    if (hitImpact > 0.55 && this.simTime - s.lastImpactAt > 0.75) {
      s.impacts += 1;
      s.lastImpactForce = Math.min(1, hitImpact / 6);
      s.lastImpactAt = this.simTime;
    }
  }
}
