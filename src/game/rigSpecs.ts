import {
  CargoSpec,
  PayloadClass,
  TractorId,
  TrailerAxleSpec,
  TrailerId,
  TrailerSpecs,
} from './types';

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
  trailerMass: 16800,         // baseline standard laden single trailer (6800 + 10000)
  gravity: 9.81,
  maxForwardSpeed: 14.5,      // ~52 km/h
  maxReverseSpeed: 5.8,       // ~21 km/h
} as const;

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
} as const;

export const TRACTOR_COLLISION_RADIUS = 1.18;
const TRACTOR_COLLISION_OFFSETS = [0.0, 2.25, 4.55];

export function computeTrailerCollisionOffsets(
  axle: TrailerAxleSpec,
  radius = 1.24,
): number[] {
  const minZ = -axle.rearOverhangM + radius * 0.94;
  const maxZ = axle.kingpinToAxleM + axle.frontOverhangM - radius * 0.94;
  const safeMin = Math.min(minZ, maxZ - 1.5);
  const safeMax = Math.max(maxZ, safeMin + 1.5);
  const span = safeMax - safeMin;
  const count = Math.max(4, Math.ceil(span / 2.4) + 1);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    out.push(Number((safeMin + span * t).toFixed(2)));
  }
  return out;
}

const STANDARD_SINGLE_TRAILER_OFFSETS = computeTrailerCollisionOffsets(
  {
    kingpinToAxleM: TRUCK_SPECS.trailerKingpinToAxle,
    frontOverhangM: TRUCK_SPECS.trailerFrontOverhang,
    rearOverhangM: TRUCK_SPECS.trailerRearOverhang,
  },
  1.24,
);
const BDOUBLE_LEAD_OFFSETS = computeTrailerCollisionOffsets(
  {
    kingpinToAxleM: DOUBLE_TRAILER_SPECS.trailer1KingpinToAxle,
    frontOverhangM: DOUBLE_TRAILER_SPECS.trailer1FrontOverhang,
    rearOverhangM: DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle,
  },
  1.24,
);
const BDOUBLE_PUP_OFFSETS = computeTrailerCollisionOffsets(
  {
    kingpinToAxleM: DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle,
    frontOverhangM: DOUBLE_TRAILER_SPECS.trailer2FrontOverhang,
    rearOverhangM: DOUBLE_TRAILER_SPECS.trailer2RearOverhang,
  },
  1.24,
);

export function isDoubleTrailerId(id: TrailerId): boolean {
  return id === 'double_van' || id === 'glb_double';
}

const STANDARD_SINGLE_AXLE: TrailerAxleSpec = {
  kingpinToAxleM: TRUCK_SPECS.trailerKingpinToAxle,
  frontOverhangM: TRUCK_SPECS.trailerFrontOverhang,
  rearOverhangM: TRUCK_SPECS.trailerRearOverhang,
};

const BDOUBLE_LEAD_AXLE: TrailerAxleSpec = {
  kingpinToAxleM: DOUBLE_TRAILER_SPECS.trailer1KingpinToAxle,
  frontOverhangM: DOUBLE_TRAILER_SPECS.trailer1FrontOverhang,
  rearOverhangM: DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle,
};

const BDOUBLE_SECOND_SPEC = {
  kingpinToAxleM: DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle,
  frontOverhangM: DOUBLE_TRAILER_SPECS.trailer2FrontOverhang,
  rearOverhangM: DOUBLE_TRAILER_SPECS.trailer2RearOverhang,
  unladenMassKg: 4400,
  hitchOffsetBehindAxleM: DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle,
};

export const TRAILER_SPECS: Record<TrailerId, TrailerSpecs> = {
  glb_trailer: {
    id: 'glb_trailer',
    name: 'Pro Dry Van GLB',
    subtitle: 'Custom 3D GLB Trailer · Full Trim & Lights',
    unladenMassKg: 6800,
    cgHeightM: 2.1,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 33.5,
    maxPayloadKg: 24000,
    axle: STANDARD_SINGLE_AXLE,
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: STANDARD_SINGLE_TRAILER_OFFSETS,
    },
  },
  glb_double: {
    id: 'glb_double',
    name: 'Pro B-Double GLB',
    subtitle: 'Custom 3D GLB Twin Articulated Trailers',
    unladenMassKg: 6600,
    cgHeightM: 2.15,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 42.0,
    maxPayloadKg: 24000,
    axle: BDOUBLE_LEAD_AXLE,
    isDouble: true,
    second: BDOUBLE_SECOND_SPEC,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: BDOUBLE_LEAD_OFFSETS,
      trailer2OffsetsM: BDOUBLE_PUP_OFFSETS,
    },
  },
  box_van: {
    id: 'box_van',
    name: 'Dry Van Cargo Box',
    subtitle: 'Corrugated Aluminum · Fleet Livery',
    unladenMassKg: 6800,
    cgHeightM: 2.1,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 33.5,
    maxPayloadKg: 24000,
    axle: STANDARD_SINGLE_AXLE,
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: STANDARD_SINGLE_TRAILER_OFFSETS,
    },
  },
  flatbed: {
    id: 'flatbed',
    name: 'Timber Flatbed + Crates',
    subtitle: 'Oak Deck · Strapped Crates & Coils',
    unladenMassKg: 6800,
    cgHeightM: 1.85,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 22.0,
    maxPayloadKg: 24000,
    axle: STANDARD_SINGLE_AXLE,
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: STANDARD_SINGLE_TRAILER_OFFSETS,
    },
  },
  tanker: {
    id: 'tanker',
    name: 'Stainless Steel Tanker',
    subtitle: 'Brushed Cylindrical Shell · Catwalk',
    unladenMassKg: 6800,
    cgHeightM: 2.0,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 29.0,
    maxPayloadKg: 24000,
    axle: STANDARD_SINGLE_AXLE,
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: STANDARD_SINGLE_TRAILER_OFFSETS,
    },
  },
  reefer: {
    id: 'reefer',
    name: 'Thermo Reefer Van',
    subtitle: 'Nose Cooling Unit · Insulated Shell',
    unladenMassKg: 7200,
    cgHeightM: 2.25,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 34.5,
    maxPayloadKg: 24000,
    axle: STANDARD_SINGLE_AXLE,
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: STANDARD_SINGLE_TRAILER_OFFSETS,
    },
  },
  curtainside: {
    id: 'curtainside',
    name: 'Tautliner Curtainsider',
    subtitle: 'Tensioned Side Curtains · High Wind Area',
    unladenMassKg: 7000,
    cgHeightM: 2.15,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 34.0 * 1.3,
    maxPayloadKg: 24000,
    axle: STANDARD_SINGLE_AXLE,
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: STANDARD_SINGLE_TRAILER_OFFSETS,
    },
  },
  lowboy: {
    id: 'lowboy',
    name: 'Lowboy Heavy Drop-Deck',
    subtitle: 'Extended Deck · Low CG Equipment Hauler',
    unladenMassKg: 9000,
    cgHeightM: 1.4,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 24.5,
    maxPayloadKg: 32000,
    axle: {
      kingpinToAxleM: 9.0,
      frontOverhangM: 1.25,
      rearOverhangM: 1.75,
    },
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: computeTrailerCollisionOffsets({
        kingpinToAxleM: 9.0,
        frontOverhangM: 1.25,
        rearOverhangM: 1.75,
      }),
    },
  },
  dump: {
    id: 'dump',
    name: 'Quarry End-Dump',
    subtitle: 'Ribbed Steel Tub · Aggregate Gate',
    unladenMassKg: 8600,
    cgHeightM: 2.05,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 31.0,
    maxPayloadKg: 24000,
    axle: {
      kingpinToAxleM: 8.0,
      frontOverhangM: 1.2,
      rearOverhangM: 1.6,
    },
    isDouble: false,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: computeTrailerCollisionOffsets({
        kingpinToAxleM: 8.0,
        frontOverhangM: 1.2,
        rearOverhangM: 1.6,
      }),
    },
  },
  open_water: {
    id: 'open_water',
    name: 'Open Water Vat',
    subtitle: 'Open Vat · 1000 kg/m³ · Low Viscosity (Fast Slosh)',
    unladenMassKg: 7100,
    cgHeightM: 2.05,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 30.5,
    maxPayloadKg: 18000,
    axle: {
      kingpinToAxleM: 8.2,
      frontOverhangM: 1.25,
      rearOverhangM: 1.65,
    },
    isDouble: false,
    liquid: {
      liquidName: 'Water',
      densityKgM3: 1000,
      viscosity: 0.14,
      naturalFreq: 3.85,
      dampingRatio: 0.12,
      colorHex: 0x1685c2,
      deepColorHex: 0x0c4a6e,
      splashColorHex: 0xdbeafe,
      roughness: 0.07,
      metalness: 0.18,
      opacity: 0.86,
      vatHalfWidthM: 1.1,
      vatHalfLengthM: 5.05,
      vatDepthM: 1.48,
      initialFillRatio: 0.78,
    },
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: computeTrailerCollisionOffsets({
        kingpinToAxleM: 8.2,
        frontOverhangM: 1.25,
        rearOverhangM: 1.65,
      }),
    },
  },
  open_slurry: {
    id: 'open_slurry',
    name: 'Drilling Slurry Vat',
    subtitle: 'Open Vat · 1450 kg/m³ · Medium Viscosity Mud',
    unladenMassKg: 7600,
    cgHeightM: 2.1,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 30.5,
    maxPayloadKg: 24000,
    axle: {
      kingpinToAxleM: 8.2,
      frontOverhangM: 1.25,
      rearOverhangM: 1.65,
    },
    isDouble: false,
    liquid: {
      liquidName: 'Drilling Slurry',
      densityKgM3: 1450,
      viscosity: 0.48,
      naturalFreq: 3.05,
      dampingRatio: 0.42,
      colorHex: 0x6b563c,
      deepColorHex: 0x3b2d1d,
      splashColorHex: 0x9b8262,
      roughness: 0.24,
      metalness: 0.06,
      opacity: 0.97,
      vatHalfWidthM: 1.1,
      vatHalfLengthM: 5.05,
      vatDepthM: 1.48,
      initialFillRatio: 0.78,
    },
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: computeTrailerCollisionOffsets({
        kingpinToAxleM: 8.2,
        frontOverhangM: 1.25,
        rearOverhangM: 1.65,
      }),
    },
  },
  open_bitumen: {
    id: 'open_bitumen',
    name: 'Hot Bitumen Vat',
    subtitle: 'Open Vat · 1850 kg/m³ · High Viscosity Tar',
    unladenMassKg: 8100,
    cgHeightM: 2.15,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 30.5,
    maxPayloadKg: 28000,
    axle: {
      kingpinToAxleM: 8.2,
      frontOverhangM: 1.25,
      rearOverhangM: 1.65,
    },
    isDouble: false,
    liquid: {
      liquidName: 'Hot Bitumen',
      densityKgM3: 1850,
      viscosity: 0.85,
      naturalFreq: 2.25,
      dampingRatio: 0.84,
      colorHex: 0x1a1716,
      deepColorHex: 0x090808,
      splashColorHex: 0x3a2e28,
      roughness: 0.11,
      metalness: 0.36,
      opacity: 0.99,
      vatHalfWidthM: 1.1,
      vatHalfLengthM: 5.05,
      vatDepthM: 1.48,
      initialFillRatio: 0.78,
    },
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: computeTrailerCollisionOffsets({
        kingpinToAxleM: 8.2,
        frontOverhangM: 1.25,
        rearOverhangM: 1.65,
      }),
    },
  },
  double_van: {
    id: 'double_van',
    name: 'B-Double Twin Articulated',
    subtitle: 'Lead Semi + 5th-Wheel Bridge + Pup Box',
    unladenMassKg: 6600,
    cgHeightM: 2.15,
    halfWidthM: TRUCK_SPECS.trailerHalfWidth,
    cdAreaM2: 42.0,
    maxPayloadKg: 24000,
    axle: BDOUBLE_LEAD_AXLE,
    isDouble: true,
    second: BDOUBLE_SECOND_SPEC,
    collision: {
      tractorOffsetsM: TRACTOR_COLLISION_OFFSETS,
      trailerOffsetsM: BDOUBLE_LEAD_OFFSETS,
      trailer2OffsetsM: BDOUBLE_PUP_OFFSETS,
    },
  },
};

export const TRAILER_CATALOG: TrailerSpecs[] = Object.values(TRAILER_SPECS);

export const TRACTOR_CATALOG: {
  id: TractorId;
  name: string;
  subtitle: string;
}[] = [
  {
    id: 'glb_hauler',
    name: 'Pro Rig GLB',
    subtitle: 'Custom 3D GLB Model · Detailed Cab & Chrome',
  },
  {
    id: 'long_nose',
    name: 'Titan Long-Nose',
    subtitle: 'Copper Sleeper · Twin Chrome Stacks',
  },
  {
    id: 'cabover',
    name: 'EuroCab Aero',
    subtitle: 'Cobalt Flat-Nose COE · Aero Fairing',
  },
  {
    id: 'heavy_offroad',
    name: 'Outback Heavy Hauler',
    subtitle: 'Ochre Armored Rig · Bull-Bar & Snorkels',
  },
];

export const CARGO_CATALOG: Record<PayloadClass, CargoSpec> = {
  light: {
    class: 'light',
    label: 'Light Freight · 4 t',
    shortLabel: 'Light 4 t',
    payloadKg: 4000,
    cgHeightM: 1.8,
    cgOffsetZ: 0.5,
    widthM: 2.5,
    heightM: 3.8,
    hazardous: false,
  },
  standard: {
    class: 'standard',
    label: 'Standard Load · 10 t',
    shortLabel: 'Standard 10 t',
    payloadKg: 10000,
    cgHeightM: 2.1,
    cgOffsetZ: 0.0,
    widthM: 2.5,
    heightM: 4.0,
    hazardous: false,
  },
  heavy: {
    class: 'heavy',
    label: 'Heavy Haul · 16 t',
    shortLabel: 'Heavy 16 t',
    payloadKg: 16000,
    cgHeightM: 2.4,
    cgOffsetZ: -0.5,
    widthM: 2.5,
    heightM: 4.2,
    hazardous: false,
  },
  oversize: {
    class: 'oversize',
    label: 'Oversize · 24 t',
    shortLabel: 'Oversize 24 t',
    payloadKg: 24000,
    cgHeightM: 2.8,
    cgOffsetZ: -1.0,
    widthM: 3.2,
    heightM: 4.4,
    hazardous: false,
  },
};

export const PAYLOAD_CLASSES: PayloadClass[] = ['light', 'standard', 'heavy', 'oversize'];

export function collisionRadiusM(trailer: TrailerSpecs, cargo: CargoSpec): number {
  // Baseline single trailer: max(1.28, 2.5/2=1.25) - 0.04 === 1.24 radius.
  return Number((Math.max(trailer.halfWidthM, cargo.widthM * 0.5) - 0.04).toFixed(4));
}

export function weightMultiplier(cargo: CargoSpec): number {
  // light: 0.85, standard: 1.00, heavy: 1.15, oversize: 1.35
  return Math.round((1 + (cargo.payloadKg - 10000) / 40000) * 100) / 100;
}

export function effectivePayloadKg(trailer: TrailerSpecs, cargo: CargoSpec): number {
  return Math.min(cargo.payloadKg, trailer.maxPayloadKg);
}
