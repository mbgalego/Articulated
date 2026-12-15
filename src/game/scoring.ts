import { normalizeAngle } from './physics';
import {
  CARGO_CATALOG,
  isDoubleTrailerId,
  TRAILER_SPECS,
  weightMultiplier as cargoWeightMultiplier,
} from './rigSpecs';
import { RouteDef, ScoreBreakdown, ScoreRank, TruckPhysicsState } from './types';

export const OFF_ROAD_PENALTY_PER_SEC = 18;
export const IMPACT_PENALTY = 120;
export const JACKKNIFE_PENALTY = 80;
export const DOUBLE_RIG_MULTIPLIER = 1.35;
export const CLEAN_RUN_MULTIPLIER = 1.25;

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

export function computeModifiers(state: TruckPhysicsState): {
  rigMultiplier: number;
  weightMultiplier: number;
  cleanRunMultiplier: number;
  conditionsMet: number;
} {
  const rigMultiplier = isDoubleTrailerId(state.trailerId)
    ? DOUBLE_RIG_MULTIPLIER
    : 1.0;
  const cargo = CARGO_CATALOG[state.payloadClass] ?? CARGO_CATALOG.standard;
  const weightMultiplier = cargoWeightMultiplier(cargo);
  const cleanConditions = [
    state.impacts === 0,
    state.offRoadSeconds < 0.5,
    state.jackknifeCount === 0,
  ];
  const liquidClean = !state.hasLiquidCargo || state.liquidSpilledFraction < 0.05;
  const conditionsMet = cleanConditions.filter(Boolean).length;

  const cleanRunMultiplier =
    conditionsMet === 3 && liquidClean
      ? CLEAN_RUN_MULTIPLIER
      : conditionsMet >= 2 && liquidClean
        ? 1.1
        : conditionsMet === 3
          ? 1.1
          : 1.0;

  return {
    rigMultiplier,
    weightMultiplier,
    cleanRunMultiplier,
    conditionsMet,
  };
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

  const spec = TRAILER_SPECS[s.trailerId] ?? TRAILER_SPECS.box_van;
  const leadMidOffset = s.hasSecondTrailer
    ? 2.5
    : spec.axle.kingpinToAxleM * 0.375;

  const fx2 = Math.sin(s.trailerYaw);
  const fz2 = Math.cos(s.trailerYaw);
  const trailerCenterX = s.trailerX + fx2 * leadMidOffset;
  const trailerCenterZ = s.trailerZ + fz2 * leadMidOffset;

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
}): number {
  const { route, state, elapsedSec } = params;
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
  const spillPenalty = state.hasLiquidCargo
    ? Math.round(state.liquidSpilledFraction * 450)
    : 0;

  const subtotal = Math.max(
    100,
    1000 + timeComponent - offRoadPenalty - impactPenalty - jackknifePenalty - spillPenalty,
  );
  const { rigMultiplier, weightMultiplier, cleanRunMultiplier } =
    computeModifiers(state);
  const afterRig = Math.round(subtotal * rigMultiplier);
  const afterLoad = Math.round(afterRig * weightMultiplier);
  const cleanRunBonus = Math.round(afterLoad * (cleanRunMultiplier - 1));
  return afterLoad + cleanRunBonus;
}

export function computeScoreBreakdown(params: {
  route: RouteDef;
  state: TruckPhysicsState;
  elapsedSec: number;
  precisionPercent: number;
}): ScoreBreakdown {
  const { route, state, elapsedSec, precisionPercent } = params;
  const parSec = computeRouteParSec(route);

  const baseScore = 1000;
  const timeBonus =
    elapsedSec <= parSec
      ? Math.round(Math.min(450, (parSec - elapsedSec) * 9 + 110))
      : Math.max(0, Math.round(110 - (elapsedSec - parSec) * 4));

  const precisionBonus = Math.round((precisionPercent / 100) * 250);

  const offRoadPenalty = Math.round(
    state.offRoadSeconds * OFF_ROAD_PENALTY_PER_SEC,
  );
  const impactPenalty = state.impacts * IMPACT_PENALTY;
  const jackknifePenalty = state.jackknifeCount * JACKKNIFE_PENALTY;
  const spillPenalty = state.hasLiquidCargo
    ? Math.round(state.liquidSpilledFraction * 450)
    : 0;

  const subtotal = Math.max(
    100,
    baseScore +
      timeBonus +
      precisionBonus -
      offRoadPenalty -
      impactPenalty -
      jackknifePenalty -
      spillPenalty,
  );

  const {
    rigMultiplier,
    weightMultiplier,
    cleanRunMultiplier,
    conditionsMet,
  } = computeModifiers(state);

  const afterRig = Math.round(subtotal * rigMultiplier);
  const afterLoad = Math.round(afterRig * weightMultiplier);
  const cleanRunBonus = Math.round(afterLoad * (cleanRunMultiplier - 1));
  const finalScore = afterLoad + cleanRunBonus;

  const maxPossibleScore = Math.round(
    (1000 + 450 + 250) * rigMultiplier * weightMultiplier * CLEAN_RUN_MULTIPLIER,
  );
  const normalizedScore = Math.max(
    0,
    Math.min(1000, Math.round((finalScore / maxPossibleScore) * 1000)),
  );

  let rank: ScoreRank = 'C';
  let stars: 1 | 2 | 3 = 1;
  const lowSpill = !state.hasLiquidCargo || state.liquidSpilledFraction < 0.08;

  if (
    normalizedScore >= 820 &&
    state.impacts === 0 &&
    state.offRoadSeconds < 0.5 &&
    lowSpill
  ) {
    rank = 'S';
    stars = 3;
  } else if (normalizedScore >= 680 && state.impacts <= 1) {
    rank = 'A';
    stars = 3;
  } else if (normalizedScore >= 520) {
    rank = 'B';
    stars = 2;
  }

  return {
    baseScore,
    timeBonus,
    precisionBonus,
    offRoadPenalty,
    impactPenalty,
    jackknifePenalty,
    spillPenalty,
    subtotal,
    rigMultiplier,
    weightMultiplier,
    afterRig,
    afterLoad,
    cleanRunMultiplier,
    cleanRunBonus,
    finalScore,
    maxPossibleScore,
    normalizedScore,
    stars,
    rank,
    precisionPercent,
    cleanConditionsMet: conditionsMet,
    liquidDeliveredPercent: state.hasLiquidCargo
      ? Math.round(state.liquidFillLevel * 100)
      : undefined,
  };
}
