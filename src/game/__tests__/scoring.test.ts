import { describe, expect, it } from 'vitest';
import { createInitialPhysicsState } from '../physics';
import { buildTerrainField, ROUTES } from '../routes';
import {
  CLEAN_RUN_MULTIPLIER,
  computeLiveScore,
  computeModifiers,
  computeScoreBreakdown,
  DOUBLE_RIG_MULTIPLIER,
} from '../scoring';
import { RouteRecord } from '../types';

describe('scoring & clean run modifiers', () => {
  const route = ROUTES[0];
  const terrain = buildTerrainField(route);

  it('computes modifiers for clean, partial, and penalized runs', () => {
    const clean = createInitialPhysicsState(route, terrain, {
      trailerId: 'double_van',
      payloadClass: 'oversize',
      weather: { type: 'clear', intensity: 0 },
    });
    const cleanMods = computeModifiers(clean);
    expect(cleanMods.rigMultiplier).toBe(DOUBLE_RIG_MULTIPLIER);
    expect(cleanMods.weightMultiplier).toBe(1.35);
    expect(cleanMods.cleanRunMultiplier).toBe(CLEAN_RUN_MULTIPLIER);
    expect(cleanMods.conditionsMet).toBe(3);

    clean.impacts = 1;
    expect(computeModifiers(clean).cleanRunMultiplier).toBe(1.1);
    expect(computeModifiers(clean).conditionsMet).toBe(2);

    clean.jackknifeCount = 1;
    expect(computeModifiers(clean).cleanRunMultiplier).toBe(1.0);
    expect(computeModifiers(clean).conditionsMet).toBe(1);
  });

  it('produces consistent breakdown math, normalized 0..1000 score, and S/A/B/C ranks', () => {
    const state = createInitialPhysicsState(route, terrain, {
      trailerId: 'box_van',
      payloadClass: 'standard',
      weather: { type: 'clear', intensity: 0 },
    });

    const sBreakdown = computeScoreBreakdown({
      route,
      state,
      elapsedSec: 12,
      precisionPercent: 98,
    });
    expect(sBreakdown.afterRig).toBe(Math.round(sBreakdown.subtotal * sBreakdown.rigMultiplier));
    expect(sBreakdown.afterLoad).toBe(Math.round(sBreakdown.afterRig * sBreakdown.weightMultiplier));
    expect(sBreakdown.finalScore).toBe(sBreakdown.afterLoad + sBreakdown.cleanRunBonus);
    expect(sBreakdown.normalizedScore).toBeGreaterThanOrEqual(820);
    expect(sBreakdown.normalizedScore).toBeLessThanOrEqual(1000);
    expect(sBreakdown.rank).toBe('S');
    expect(sBreakdown.stars).toBe(3);

    state.impacts = 1;
    const aBreakdown = computeScoreBreakdown({
      route,
      state,
      elapsedSec: 25,
      precisionPercent: 85,
    });
    expect(aBreakdown.rank).toBe('A');

    state.impacts = 3;
    state.offRoadSeconds = 12;
    state.jackknifeCount = 2;
    const cBreakdown = computeScoreBreakdown({
      route,
      state,
      elapsedSec: 180,
      precisionPercent: 10,
    });
    expect(cBreakdown.normalizedScore).toBeGreaterThanOrEqual(0);
    expect(cBreakdown.normalizedScore).toBeLessThanOrEqual(1000);
    expect(cBreakdown.rank).toBe('C');
    expect(cBreakdown.stars).toBe(1);

    const live = computeLiveScore({ route, state, elapsedSec: 20 });
    expect(Number.isFinite(live)).toBe(true);
    expect(live).toBeGreaterThan(0);
  });

  it('remains compatible with legacy RouteRecord JSON without v1.3 fields', () => {
    const legacyRecord: RouteRecord = JSON.parse(
      '{"bestTimeSec":42.5,"fewestImpacts":0,"bestScore":1480,"bestRank":"A","bestStars":3}',
    );
    expect(legacyRecord.bestTimeSec).toBe(42.5);
    expect(legacyRecord.bestNormalizedScore).toBeUndefined();
    expect(legacyRecord.bestCleanRun).toBeUndefined();
  });

  it('penalizes spilled liquid cargo on open-top liquid trailers', () => {
    const cleanWater = createInitialPhysicsState(route, terrain, {
      trailerId: 'open_water',
      payloadClass: 'standard',
      weather: { type: 'clear', intensity: 0 },
    });
    const spilledWater = createInitialPhysicsState(route, terrain, {
      trailerId: 'open_water',
      payloadClass: 'standard',
      weather: { type: 'clear', intensity: 0 },
    });
    spilledWater.liquidFillLevel = 0.65;
    spilledWater.liquidSpilledFraction = 0.35;

    const fullBd = computeScoreBreakdown({
      route,
      state: cleanWater,
      elapsedSec: 18,
      precisionPercent: 95,
    });
    const spillBd = computeScoreBreakdown({
      route,
      state: spilledWater,
      elapsedSec: 18,
      precisionPercent: 95,
    });

    expect(fullBd.spillPenalty).toBe(0);
    expect(fullBd.liquidDeliveredPercent).toBe(100);
    expect(spillBd.spillPenalty).toBeGreaterThan(100);
    expect(spillBd.liquidDeliveredPercent).toBe(65);
    expect(spillBd.finalScore).toBeLessThan(fullBd.finalScore);
  });
});
