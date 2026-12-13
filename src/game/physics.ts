import {
  ControlInput,
  ObstacleDef,
  RouteDef,
  TerrainField,
  TrailerId,
  TruckPhysicsState,
} from './types';

export function isDoubleTrailerId(id: TrailerId): boolean {
  return id === 'double_van' || id === 'glb_double';
}

// Real-world scaled semi-truck & 5th-wheel kingpin constants (meters, kg)
export const TRUCK_SPECS = {
  wheelbase: 4.6,             // front steer axle to rear drive tandem center
  kingpinOffset: 0.45,        // 5th wheel sits 0.45m ahead of tractor rear tandem
  tractorFrontOverhang: 1.65, // front bumper ahead of steer axle
  tractorRearOverhang: 1.25,  // frame tail behind rear tandem
  tractorHalfWidth: 1.26,
  trailerKingpinToAxle: 8.4,  // kingpin back to trailer tandem center
  trailerFrontOverhang: 1.35, // nose ahead of kingpin
  trailerRearOverhang: 2.05,  // tail behind trailer tandem
  trailerHalfWidth: 1.28,
  maxSteerAngle: (37 * Math.PI) / 180,
  maxKingpinAngle: (80 * Math.PI) / 180,
  warningKingpinAngle: (64 * Math.PI) / 180,
  tractorMass: 8200,
  trailerMass: 16800,
  gravity: 9.81,
  maxForwardSpeed: 14.5, // ~52 km/h
  maxReverseSpeed: 5.8,  // ~21 km/h
};

// B-Double Twin Articulated Trailer specs (Lead Semi + Rear 5th-Wheel Bridge + Pup Box)
export const DOUBLE_TRAILER_SPECS = {
  trailer1KingpinToAxle: 5.5,
  trailer1FrontOverhang: 1.25,
  hitch2OffsetBehindAxle: 1.35, // 2nd 5th-wheel sits 1.35m behind Lead Trailer tandem
  trailer2KingpinToAxle: 5.3,
  trailer2FrontOverhang: 1.15,
  trailer2RearOverhang: 1.35,
  trailer1Mass: 10800,
  trailer2Mass: 10200,
  maxKingpin2Angle: (78 * Math.PI) / 180,
  warningKingpin2Angle: (62 * Math.PI) / 180,
};

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function createInitialPhysicsState(
  route: RouteDef,
  terrain: TerrainField,
  isDoubleTrailer = false,
): TruckPhysicsState {
  const { x, z, yaw } = route.startPos;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const l1 = isDoubleTrailer
    ? DOUBLE_TRAILER_SPECS.trailer1KingpinToAxle
    : TRUCK_SPECS.trailerKingpinToAxle;

  const kpX = x + fx * TRUCK_SPECS.kingpinOffset;
  const kpZ = z + fz * TRUCK_SPECS.kingpinOffset;
  const trX = kpX - fx * l1;
  const trZ = kpZ - fz * l1;

  const kp2X = trX - fx * DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
  const kp2Z = trZ - fz * DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
  const tr2X = kp2X - fx * DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;
  const tr2Z = kp2Z - fz * DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;

  const tractorY = terrain.heightAt(x, z);
  const kpY = terrain.heightAt(kpX, kpZ);
  const trailerY = terrain.heightAt(trX, trZ);
  const kp2Y = terrain.heightAt(kp2X, kp2Z);
  const trailer2Y = terrain.heightAt(tr2X, tr2Z);

  return {
    tractorX: x,
    tractorY,
    tractorZ: z,
    tractorYaw: yaw,
    tractorPitch: 0,
    tractorRoll: 0,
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
    hasSecondTrailer: isDoubleTrailer,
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
  };
}

export function syncCoupledTrailerPositions(
  s: TruckPhysicsState,
  terrain: TerrainField,
  isDoubleTrailer: boolean,
): void {
  s.hasSecondTrailer = isDoubleTrailer;
  const l1 = isDoubleTrailer
    ? DOUBLE_TRAILER_SPECS.trailer1KingpinToAxle
    : TRUCK_SPECS.trailerKingpinToAxle;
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

  if (isDoubleTrailer) {
    s.trailer2Yaw = s.trailerYaw;
    s.kingpin2Angle = 0;
    s.kingpin2X = s.trailerX - fx2 * DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
    s.kingpin2Z = s.trailerZ - fz2 * DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
    s.kingpin2Y =
      s.trailerY - Math.sin(s.trailerPitch) * DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
    s.trailer2X = s.kingpin2X - fx2 * DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;
    s.trailer2Z = s.kingpin2Z - fz2 * DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;
    s.trailer2Y = terrain.heightAt(s.trailer2X, s.trailer2Z);
    s.trailer2Pitch = Math.asin(
      Math.max(
        -0.45,
        Math.min(0.45, (s.kingpin2Y - s.trailer2Y) / DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle),
      ),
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

  // Transform circle center into obstacle local space (yaw rotates local +Z to world (sin, cos))
  const cos = Math.cos(obs.yaw);
  const sin = Math.sin(obs.yaw);
  // localX = dx * cos - dz * sin; localZ = dx * sin + dz * cos? Let's verify:
  // For Three.js rotation.y = yaw:
  // worldX = lx * cos(yaw) + lz * sin(yaw)
  // worldZ = -lx * sin(yaw) + lz * cos(yaw)
  // Inverse (world -> local):
  // lx = dx * cos(yaw) - dz * sin(yaw)
  // lz = dx * sin(yaw) + dz * cos(yaw)
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  const hw = obs.width * 0.5;
  const hl = obs.length * 0.5;
  const clampedX = Math.max(-hw, Math.min(hw, lx));
  const clampedZ = Math.max(-hl, Math.min(hl, lz));

  let diffX = lx - clampedX;
  let diffZ = lz - clampedZ;
  const distSq = diffX * diffX + diffZ * diffZ;

  if (distSq >= radius * radius) return null;

  let localNx = 0;
  let localNz = 0;
  let pen = 0;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    localNx = diffX / dist;
    localNz = diffZ / dist;
    pen = radius - dist;
  } else {
    // Deep overlap inside OBB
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

  // Transform local normal back to world XZ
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

  public reset(): void {
    this.reverseHoldTimer = 0;
    this.forwardHoldTimer = 0;
    this.simTime = 0;
  }

  public step(
    state: TruckPhysicsState,
    input: ControlInput,
    terrain: TerrainField,
    route: RouteDef,
    dt: number,
    isDoubleTrailer = state.hasSecondTrailer,
  ): void {
    state.hasSecondTrailer = isDoubleTrailer;
    // Sub-step physics for rock-solid kingpin & slope stability
    const subSteps = 3;
    const subDt = Math.min(dt, 0.05) / subSteps;
    for (let i = 0; i < subSteps; i++) {
      this.stepSingle(state, input, terrain, route, subDt, isDoubleTrailer);
    }
  }

  private stepSingle(
    s: TruckPhysicsState,
    input: ControlInput,
    terrain: TerrainField,
    route: RouteDef,
    dt: number,
    isDouble: boolean,
  ): void {
    this.simTime += dt;
    const l1 = isDouble
      ? DOUBLE_TRAILER_SPECS.trailer1KingpinToAxle
      : TRUCK_SPECS.trailerKingpinToAxle;
    const l2 = DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;
    const h2 = DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;

    const m1 = isDouble ? DOUBLE_TRAILER_SPECS.trailer1Mass : TRUCK_SPECS.trailerMass;
    const m2 = isDouble ? DOUBLE_TRAILER_SPECS.trailer2Mass : 0;
    const totalMass = TRUCK_SPECS.tractorMass + m1 + m2;

    // 1. Smooth steering actuator (supports both keyboard steer rate & multi-turn wheel exact lock)
    const steerSpeed = 2.45; // rad/s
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
      // Brisk return-to-center when steering wheel is released
      const centeringRate = 3.8 + Math.min(3.5, Math.abs(s.speed) * 0.45);
      s.steerAngle *= Math.exp(-centeringRate * dt);
      if (Math.abs(s.steerAngle) < 0.004) s.steerAngle = 0;
    }

    // 2. Smart Gear Logic (D / R) + Hill-friendly transitions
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

    // 3. Terrain slope & grade sampling at tractor axles & trailer tandems
    const fx1 = Math.sin(s.tractorYaw);
    const fz1 = Math.cos(s.tractorYaw);
    const rx1 = Math.cos(s.tractorYaw);
    const rz1 = -Math.sin(s.tractorYaw);

    const frontX = s.tractorX + fx1 * TRUCK_SPECS.wheelbase;
    const frontZ = s.tractorZ + fz1 * TRUCK_SPECS.wheelbase;
    const yRear = terrain.heightAt(s.tractorX, s.tractorZ);
    const yFront = terrain.heightAt(frontX, frontZ);

    const sinPitch1 = Math.max(
      -0.45,
      Math.min(0.45, (yFront - yRear) / TRUCK_SPECS.wheelbase),
    );
    s.gradePercent = (sinPitch1 / Math.sqrt(Math.max(0.01, 1 - sinPitch1 * sinPitch1))) * 100;

    // Kingpin 1 & Trailer 1 slope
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

    // Optional Kingpin 2 & Trailer 2 slope
    const kp2PrevX = trTandemX - fx2 * h2;
    const kp2PrevZ = trTandemZ - fz2 * h2;
    const kp2PrevY = terrain.heightAt(kp2PrevX, kp2PrevZ);
    const fx3 = Math.sin(s.trailer2Yaw);
    const fz3 = Math.cos(s.trailer2Yaw);
    const rx3 = Math.cos(s.trailer2Yaw);
    const rz3 = -Math.sin(s.trailer2Yaw);
    const tr2TandemX = kp2PrevX - fx3 * l2;
    const tr2TandemZ = kp2PrevZ - fz3 * l2;
    const yTrailer2Tandem = isDouble ? terrain.heightAt(tr2TandemX, tr2TandemZ) : yTrailerTandem;
    const sinPitch3 = isDouble
      ? Math.max(-0.45, Math.min(0.45, (kp2PrevY - yTrailer2Tandem) / l2))
      : 0;

    // 4. Longitudinal Force Balance (Engine, Brakes, Grade Gravity, Surface Drag)
    let driveForce = 0;
    let brakeForce = 0;
    let engineLoad = 0;
    let isBraking = false;
    const powerScale = isDouble ? 1.12 : 1.0;

    if (input.handbrake) {
      brakeForce = 245000;
      isBraking = true;
    } else if (s.gear === 'D') {
      if (input.throttle > 0.02) {
        const speedRatio = Math.max(0, s.speed / TRUCK_SPECS.maxForwardSpeed);
        const torqueMult = 1.15 - 0.55 * Math.min(1, speedRatio);
        driveForce = input.throttle * 145000 * powerScale * torqueMult;
        engineLoad = input.throttle * (0.45 + 0.55 * Math.max(0, sinPitch1 * 3));
      }
      if (input.brake > 0.02 || input.reverse > 0.02) {
        const bAmt = Math.max(input.brake, input.reverse);
        brakeForce = bAmt * 225000;
        isBraking = true;
      }
    } else if (s.gear === 'R') {
      if (input.reverse > 0.02) {
        const revRatio = Math.max(0, -s.speed / TRUCK_SPECS.maxReverseSpeed);
        const torqueMult = 1.1 - 0.5 * Math.min(1, revRatio);
        driveForce = -input.reverse * 118000 * powerScale * torqueMult;
        engineLoad = input.reverse * 0.65;
      }
      if (input.brake > 0.02 || input.throttle > 0.02) {
        const bAmt = Math.max(input.brake, input.throttle);
        brakeForce = bAmt * 225000;
        isBraking = true;
      }
    }

    // Uphill/downhill gravitational pull along tractor and through kingpins
    const psi1 = normalizeAngle(s.tractorYaw - s.trailerYaw);
    const psi2 = isDouble ? normalizeAngle(s.trailerYaw - s.trailer2Yaw) : 0;
    const gravTractor = -TRUCK_SPECS.tractorMass * TRUCK_SPECS.gravity * sinPitch1;
    const gravTrailer1 = -m1 * TRUCK_SPECS.gravity * sinPitch2 * Math.cos(psi1);
    const gravTrailer2 = isDouble
      ? -m2 * TRUCK_SPECS.gravity * sinPitch3 * Math.cos(psi2) * Math.cos(psi1)
      : 0;
    const totalGradeForce = gravTractor + gravTrailer1 + gravTrailer2;

    // Road vs off-road rolling resistance & off-road penalty tracking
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
    const rollingCoeff = 0.014 + (1 - roadSurface) * 0.045;
    const rollingDrag = -Math.sign(s.speed) * totalMass * TRUCK_SPECS.gravity * rollingCoeff;
    const aeroAndDrivetrainDrag = -s.speed * 1350 - s.speed * Math.abs(s.speed) * 42;

    // Apply forces except brake first
    const netAccelNoBrake =
      (driveForce + totalGradeForce + (Math.abs(s.speed) > 0.02 ? rollingDrag : 0) + aeroAndDrivetrainDrag) /
      totalMass;

    s.speed += netAccelNoBrake * dt;

    // Apply service/parking brakes (can hold stationary on steep hills!)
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
      // Static friction settles on nearly flat ground
      s.speed = 0;
    }

    s.speed = Math.max(
      -TRUCK_SPECS.maxReverseSpeed,
      Math.min(TRUCK_SPECS.maxForwardSpeed, s.speed),
    );
    s.isBraking = isBraking;
    s.engineLoad = Math.min(1, Math.max(0, engineLoad));

    // 5. Tractor Kinematics & Ackermann Steering Yaw
    const speedGrip = 1 / (1 + 0.012 * s.speed * s.speed);
    const surfaceGrip = 0.84 + 0.16 * roadSurface;
    const yawRateTractor =
      (s.speed / TRUCK_SPECS.wheelbase) * Math.tan(s.steerAngle) * speedGrip * surfaceGrip;

    s.tractorYaw = normalizeAngle(s.tractorYaw + yawRateTractor * dt);
    const nfx1 = Math.sin(s.tractorYaw);
    const nfz1 = Math.cos(s.tractorYaw);
    const nrx1 = Math.cos(s.tractorYaw);
    const nrz1 = -Math.sin(s.tractorYaw);

    s.tractorX += nfx1 * s.speed * dt;
    s.tractorZ += nfz1 * s.speed * dt;
    s.wheelSpin += (s.speed / 0.52) * dt; // 0.52m tire radius

    // 6. Kingpin 1 Articulation & Trailer 1 Dynamics
    const vKpX = nfx1 * s.speed + nrx1 * (yawRateTractor * TRUCK_SPECS.kingpinOffset);
    const vKpZ = nfz1 * s.speed + nrz1 * (yawRateTractor * TRUCK_SPECS.kingpinOffset);
    const vKpLat = vKpX * rx2 + vKpZ * rz2;

    const downhillPushTorque1 =
      sinPitch2 < -0.02 && Math.abs(s.speed) > 0.4
        ? -sinPitch2 * Math.sin(psi1) * 0.42 * Math.min(1, Math.abs(s.speed) / 4)
        : 0;

    const trailerGrip = 0.94 + 0.06 * roadSurface;
    let yawRateTrailer = (vKpLat / l1) * trailerGrip;
    yawRateTrailer -= downhillPushTorque1;

    s.trailerYaw = normalizeAngle(s.trailerYaw + yawRateTrailer * dt);

    // Check mechanical 5th-wheel jackknife stop (+-80 deg) on Joint 1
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

    // Recompute exact Kingpin 1 & Trailer 1 positions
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
    if (isDouble) {
      // Exact world velocity of Kingpin 1 after any Joint-1 lock adjustment
      const vKp1EffX = (s.kingpinX - prevKp1X) / dt;
      const vKp1EffZ = (s.kingpinZ - prevKp1Z) / dt;
      const effYawRate1 = normalizeAngle(s.trailerYaw - prevTrailer1Yaw) / dt;

      // Hitch 2 sits D12 behind KP1 along Trailer 1 centerline: KP2 = KP1 - D12 * (fx2, fz2)
      // d/dt(KP2) = vKp1 - D12 * yawRate1 * (rx2, rz2)
      const d12 = l1 + h2;
      const vKp2X = vKp1EffX - d12 * effYawRate1 * finalFz2; // cos(trailerYaw) === finalFz2
      const vKp2Z = vKp1EffZ + d12 * effYawRate1 * finalFx2; // -sin(trailerYaw) === -finalFx2

      const vKp2Lat = vKp2X * rx3 + vKp2Z * rz3;
      const downhillPushTorque2 =
        sinPitch3 < -0.02 && Math.abs(s.speed) > 0.4
          ? -sinPitch3 * Math.sin(psi2) * 0.36 * Math.min(1, Math.abs(s.speed) / 4)
          : 0;

      const yawRateTrailer2 = (vKp2Lat / l2) * trailerGrip - downhillPushTorque2;
      s.trailer2Yaw = normalizeAngle(s.trailer2Yaw + yawRateTrailer2 * dt);

      // Mechanical 2nd 5th-wheel jackknife stop (+-78 deg)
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

    if (s.isJackknifeLocked && !wasJackknifeLocked) {
      s.jackknifeCount += 1;
    }

    s.isJackknifeWarning =
      Math.abs(newPsi1) >= TRUCK_SPECS.warningKingpinAngle ||
      (isDouble && Math.abs(newPsi2) >= DOUBLE_TRAILER_SPECS.warningKingpin2Angle);

    // 7. Obstacle & World Boundary Collisions (Tractor + Trailer 1 + Trailer 2 multi-circle vs OBB)
    this.resolveCollisions(s, route, isDouble);

    // 8. Finalize 3D suspension heights, pitch & roll around the kingpins!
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

    // Exact 3D kingpin 1 saddle height on tractor chassis
    s.kingpinX = s.tractorX + fX * TRUCK_SPECS.kingpinOffset;
    s.kingpinZ = s.tractorZ + fZ * TRUCK_SPECS.kingpinOffset;
    s.kingpinY =
      s.tractorY + Math.sin(s.tractorPitch) * TRUCK_SPECS.kingpinOffset;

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
      s.trailerX + trX * TRUCK_SPECS.trailerHalfWidth,
      s.trailerZ + trZ * TRUCK_SPECS.trailerHalfWidth,
    );
    const try_ = terrain.heightAt(
      s.trailerX - trX * TRUCK_SPECS.trailerHalfWidth,
      s.trailerZ - trZ * TRUCK_SPECS.trailerHalfWidth,
    );
    const targetRoll2 = Math.asin(
      Math.max(
        -0.35,
        Math.min(0.35, (try_ - tly) / (TRUCK_SPECS.trailerHalfWidth * 2)),
      ),
    );

    s.trailerPitch += (targetPitch2 - s.trailerPitch) * damp;
    s.trailerRoll += (targetRoll2 - s.trailerRoll) * damp;

    if (isDouble) {
      // Exact 3D 2nd 5th-wheel saddle height on Lead Trailer rear bridge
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
        s.trailer2X + t2rX * TRUCK_SPECS.trailerHalfWidth,
        s.trailer2Z + t2rZ * TRUCK_SPECS.trailerHalfWidth,
      );
      const t2ry = terrain.heightAt(
        s.trailer2X - t2rX * TRUCK_SPECS.trailerHalfWidth,
        s.trailer2Z - t2rZ * TRUCK_SPECS.trailerHalfWidth,
      );
      const targetRoll3 = Math.asin(
        Math.max(
          -0.35,
          Math.min(0.35, (t2ry - t2ly) / (TRUCK_SPECS.trailerHalfWidth * 2)),
        ),
      );

      s.trailer2Pitch += (targetPitch3 - s.trailer2Pitch) * damp;
      s.trailer2Roll += (targetRoll3 - s.trailer2Roll) * damp;
    }
  }

  private resolveCollisions(
    s: TruckPhysicsState,
    route: RouteDef,
    isDouble: boolean,
  ): void {
    const fx1 = Math.sin(s.tractorYaw);
    const fz1 = Math.cos(s.tractorYaw);
    const l1 = isDouble
      ? DOUBLE_TRAILER_SPECS.trailer1KingpinToAxle
      : TRUCK_SPECS.trailerKingpinToAxle;
    const h2 = DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;
    const l2 = DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;

    // Bounding circles along tractor and trailers centerlines
    const tractorOffsets = [-0.2, 2.2, 4.7];
    const trailerOffsets = isDouble ? [-0.9, 1.4, 3.6, 5.7] : [-1.0, 1.8, 4.6, 7.2, 8.9];
    const trailer2Offsets = [-0.5, 1.8, 4.0, 5.6];
    const radius = 1.24;

    let hitImpact = 0;

    // 1. Check tractor circles against obstacles
    for (const off of tractorOffsets) {
      const cx = s.tractorX + fx1 * off;
      const cz = s.tractorZ + fz1 * off;
      for (const obs of route.obstacles) {
        const res = circleVsObstacleOBB(cx, cz, radius, obs);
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

    // Re-sync kingpin 1 & trailer 1 before trailer 1 collision checks
    s.kingpinX = s.tractorX + Math.sin(s.tractorYaw) * TRUCK_SPECS.kingpinOffset;
    s.kingpinZ = s.tractorZ + Math.cos(s.tractorYaw) * TRUCK_SPECS.kingpinOffset;
    let fx2 = Math.sin(s.trailerYaw);
    let fz2 = Math.cos(s.trailerYaw);
    s.trailerX = s.kingpinX - fx2 * l1;
    s.trailerZ = s.kingpinZ - fz2 * l1;

    // 2. Check trailer 1 circles against obstacles
    for (const off of trailerOffsets) {
      const cx = s.trailerX + fx2 * off;
      const cz = s.trailerZ + fz2 * off;
      for (const obs of route.obstacles) {
        const res = circleVsObstacleOBB(cx, cz, radius, obs);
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

    // 2b. Check rear pup trailer circles against obstacles (if double articulated)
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
          const res = circleVsObstacleOBB(cx, cz, radius, obs);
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

    // 3. Soft world bounds containment
    const limit = route.boundsRadius - 4;
    const distFromOrigin = Math.hypot(s.tractorX, s.tractorZ);
    if (distFromOrigin > limit) {
      const nx = s.tractorX / distFromOrigin;
      const nz = s.tractorZ / distFromOrigin;
      const excess = distFromOrigin - limit;
      s.tractorX -= nx * excess;
      s.tractorZ -= nz * excess;
      s.speed *= 0.5;
    }

    // Register collision impact with cooldown so scrapes don't spam hits
    if (hitImpact > 0.55 && this.simTime - s.lastImpactAt > 0.75) {
      s.impacts += 1;
      s.lastImpactForce = Math.min(1, hitImpact / 6);
      s.lastImpactAt = this.simTime;
    }
  }
}
