import { describe, expect, it } from 'vitest';
import {
  CARGO_CATALOG,
  collisionRadiusM,
  effectivePayloadKg,
  isDoubleTrailerId,
  PAYLOAD_CLASSES,
  TRAILER_CATALOG,
  TRAILER_SPECS,
  TRUCK_SPECS,
  weightMultiplier,
} from '../rigSpecs';
import { TrailerId } from '../types';

const ALL_TRAILER_IDS: TrailerId[] = [
  'glb_trailer',
  'glb_double',
  'box_van',
  'flatbed',
  'tanker',
  'reefer',
  'curtainside',
  'lowboy',
  'dump',
  'open_water',
  'open_slurry',
  'open_bitumen',
  'double_van',
];

describe('rigSpecs', () => {
  it('registers all 13 trailers in TRAILER_SPECS and TRAILER_CATALOG', () => {
    expect(TRAILER_CATALOG).toHaveLength(ALL_TRAILER_IDS.length);
    for (const id of ALL_TRAILER_IDS) {
      expect(TRAILER_SPECS[id]).toBeDefined();
      expect(TRAILER_SPECS[id].id).toBe(id);
      expect(TRAILER_SPECS[id].collision.tractorOffsetsM.length).toBeGreaterThanOrEqual(3);
      expect(TRAILER_SPECS[id].collision.trailerOffsetsM.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('defines open-top liquid vats with ascending density and viscosity', () => {
    const water = TRAILER_SPECS.open_water.liquid!;
    const slurry = TRAILER_SPECS.open_slurry.liquid!;
    const bitumen = TRAILER_SPECS.open_bitumen.liquid!;
    expect(water).toBeDefined();
    expect(slurry).toBeDefined();
    expect(bitumen).toBeDefined();
    expect(slurry.densityKgM3).toBeGreaterThan(water.densityKgM3);
    expect(bitumen.densityKgM3).toBeGreaterThan(slurry.densityKgM3);
    expect(slurry.viscosity).toBeGreaterThan(water.viscosity);
    expect(bitumen.viscosity).toBeGreaterThan(slurry.viscosity);
    expect(bitumen.dampingRatio).toBeGreaterThan(water.dampingRatio);
  });

  it('preserves baseline geometry offsets, masses, and collision radii', () => {
    expect(TRUCK_SPECS.tractorMass).toBe(8200);
    expect(TRUCK_SPECS.trailerMass).toBe(16800);
    expect(collisionRadiusM(TRAILER_SPECS.box_van, CARGO_CATALOG.standard)).toBe(1.24);
    expect(collisionRadiusM(TRAILER_SPECS.box_van, CARGO_CATALOG.oversize)).toBe(1.56);

    expect(TRAILER_SPECS.box_van.collision.tractorOffsetsM).toEqual([0, 2.25, 4.55]);
    expect(TRAILER_SPECS.box_van.collision.trailerOffsetsM).toEqual([-0.88, 1.48, 3.85, 6.22, 8.58]);
    expect(TRAILER_SPECS.double_van.collision.trailerOffsetsM).toEqual([-0.18, 1.74, 3.66, 5.58]);
    expect(TRAILER_SPECS.double_van.collision.trailer2OffsetsM).toEqual([-0.18, 1.64, 3.46, 5.28]);
  });

  it('correctly classifies B-Double trailers and caps payload at maxPayloadKg', () => {
    expect(isDoubleTrailerId('glb_double')).toBe(true);
    expect(isDoubleTrailerId('double_van')).toBe(true);
    expect(isDoubleTrailerId('lowboy')).toBe(false);
    expect(isDoubleTrailerId('reefer')).toBe(false);
    expect(isDoubleTrailerId('open_water')).toBe(false);

    expect(effectivePayloadKg(TRAILER_SPECS.box_van, CARGO_CATALOG.oversize)).toBe(24000);
    expect(effectivePayloadKg(TRAILER_SPECS.lowboy, CARGO_CATALOG.oversize)).toBe(24000);
    expect(effectivePayloadKg(TRAILER_SPECS.open_water, CARGO_CATALOG.oversize)).toBe(18000);
  });

  it('increases weightMultiplier monotonically across payload classes', () => {
    const multipliers = PAYLOAD_CLASSES.map((cls) => weightMultiplier(CARGO_CATALOG[cls]));
    expect(multipliers).toEqual([0.85, 1, 1.15, 1.35]);
    for (let i = 1; i < multipliers.length; i++) {
      expect(multipliers[i]).toBeGreaterThan(multipliers[i - 1]);
    }
  });
});
