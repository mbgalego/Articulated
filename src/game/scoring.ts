import { normalizeAngle } from './physics';
import { RouteDef, ScoreBreakdown, ScoreRank, TruckPhysicsState } from './types';

export const OFF_ROAD_PENALTY_PER_SEC = 18;
export const IMPACT_PENALTY = 120;
export const JACKKNIFE_PENALTY = 80;
export const DOUBLE_RIG_MULTIPLIER = 1.35;

export function computeRouteParSec(route: RouteDef): number {
  let totalDist = 0;
  for (const spine of route.roadSpines) {
    for (let i = 1; i < spine.length; i++) {
      totalDist += Math.hypot(
        spine[i].x - spine[i - 1].x,
        spine[i].z - spine[i - 1].z,
      );
    }
  }
  const directDist = Math.hypot(
    route.target.x - route.startPos.x,
    route.target.z - route.startPos.z,
  );
  const effectiveDist = Math.max(totalDist, directDist * 1.15);
  return Math.max(24, Math.round(effectiveDist / 4.8 + 12));
}

export function evaluateParkingPrecision(
  route: RouteDef,
  s: TruckPhysicsState,
): number {
  const t = route.target;
  const cos = Math.cos(t.yaw);
  const sin = Math.sin(t.yaw);

  const localOffset = (wx: number, wz: number) => {
    const rx = wx - t.x;
    const rz = wz - t.z;
    return {
      lx: rx * cos - rz * sin,
      lz: rx * sin + rz * cos,
    };
  };

  const fx2 = Math.sin(s.trailerYaw);
  const fz2 = Math.cos(s.trailerYaw);
  const trailerCenterX = s.trailerX + fx2 * (s.hasSecondTrailer ? 2.5 : 3.15);
  const trailerCenterZ = s.trailerZ + fz2 * (s.hasSecondTrailer ? 2.5 : 3.15);

  let posErrorNorm = 0;
  let yawErrorRad = Math.abs(normalizeAngle(s.trailerYaw - t.yaw));

  if (s.hasSecondTrailer) {
    const fx3 = Math.sin(s.trailer2Yaw);
    const fz3 = Math.cos(s.trailer2Yaw);
    const pupCenterX = s.trailer2X + fx3 * 2.5;
    const pupCenterZ = s.trailer2Z + fz3 * 2.5;
    const pupLoc = localOffset(pupCenterX, pupCenterZ);
    const leadLoc = localOffset(trailerCenterX, trailerCenterZ);
    const latErr = (Math.abs(pupLoc.lx) + Math.abs(leadLoc.lx)) * 0.5;
    const longErr = (Math.abs(pupLoc.lz) + Math.abs(leadLoc.lz)) * 0.5;
    posErrorNorm = Math.min(
      1,
      Math.hypot(latErr / (t.width * 0.45), longErr / (t.length * 0.45)) * 0.7,
    );
    yawErrorRad =
      (yawErrorRad + Math.abs(normalizeAngle(s.trailer2Yaw - t.yaw))) * 0.5;
  } else {
    const trLoc = localOffset(trailerCenterX, trailerCenterZ);
    posErrorNorm = Math.min(
      1,
      Math.hypot(
        Math.abs(trLoc.lx) / (t.width * 0.42),
        Math.abs(trLoc.lz) / (t.length * 0.38),
      ) * 0.75,
    );
  }

  const angleErrorNorm = Math.min(1, yawErrorRad / 0.24);
  const precision = (1 - (posErrorNorm * 0.55 + angleErrorNorm * 0.45)) * 100;
  return Math.max(0, Math.min(100, Math.round(precision)));
}

export function computeLiveScore(params: {
  route: RouteDef;
  state: TruckPhysicsState;
  elapsedSec: number;
  isDouble: boolean;
}): number {
  const { route, state, elapsedSec, isDouble } = params;
  const parSec = computeRouteParSec(route);
  const timeComponent =
    elapsedSec <= parSec
      ? Math.round(Math.min(400, (parSec - elapsedSec) * 6 + 80))
      : Math.max(-180, Math.round(80 - (elapsedSec - parSec) * 4));

  const offRoadPenalty = Math.round(
    state.offRoadSeconds * OFF_ROAD_PENALTY_PER_SEC,
  );
  const impactPenalty = state.impacts * IMPACT_PENALTY;
  const jackknifePenalty = state.jackknifeCount * JACKKNIFE_PENALTY;

  const raw = Math.max(
    0,
    1000 + timeComponent - offRoadPenalty - impactPenalty - jackknifePenalty,
  );
  const mult = isDouble ? DOUBLE_RIG_MULTIPLIER : 1.0;
  return Math.round(raw * mult);
}

export function computeScoreBreakdown(params: {
  route: RouteDef;
  state: TruckPhysicsState;
  elapsedSec: number;
  isDouble: boolean;
  precisionPercent: number;
}): ScoreBreakdown {
  const { route, state, elapsedSec, isDouble, precisionPercent } = params;
  const parSec = computeRouteParSec(route);

  const baseScore = 1000;
  const timeBonus =
    elapsedSec <= parSec
      ? Math.round(Math.min(450, (parSec - elapsedSec) * 9 + 110))
      : Math.max(0, Math.round(110 - (elapsedSec - parSec) * 4));

  const precisionBonus = Math.round((precisionPercent / 100) * 250);
  const cleanRoadBonus =
    state.impacts === 0 && state.offRoadSeconds < 0.5 ? 250 : 0;
  const safeArticulationBonus = state.jackknifeCount === 0 ? 100 : 0;

  const offRoadPenalty = Math.round(
    state.offRoadSeconds * OFF_ROAD_PENALTY_PER_SEC,
  );
  const impactPenalty = state.impacts * IMPACT_PENALTY;
  const jackknifePenalty = state.jackknifeCount * JACKKNIFE_PENALTY;

  const subtotal = Math.max(
    100,
    baseScore +
      timeBonus +
      precisionBonus +
      cleanRoadBonus +
      safeArticulationBonus -
      offRoadPenalty -
      impactPenalty -
      jackknifePenalty,
  );

  const rigMultiplier = isDouble ? DOUBLE_RIG_MULTIPLIER : 1.0;
  const finalScore = Math.round(subtotal * rigMultiplier);

  let rank: ScoreRank = 'C';
  let stars: 1 | 2 | 3 = 1;

  if (finalScore >= 1650 && state.impacts === 0 && state.offRoadSeconds < 1.0) {
    rank = 'S';
    stars = 3;
  } else if (finalScore >= 1320 && state.impacts <= 1) {
    rank = 'A';
    stars = 3;
  } else if (finalScore >= 940) {
    rank = 'B';
    stars = 2;
  }

  return {
    baseScore,
    timeBonus,
    precisionBonus,
    cleanRoadBonus,
    safeArticulationBonus,
    offRoadPenalty,
    impactPenalty,
    jackknifePenalty,
    rigMultiplier,
    finalScore,
    stars,
    rank,
    precisionPercent,
  };
}
