import * as THREE from 'three';
import { ConvoySkinSet, LiveryDef, LiveryUnlockRule, RouteRecord, ScoreRank } from './types';

export const LIVERY_CATALOG: LiveryDef[] = [
  {
    id: 'classic_copper',
    name: 'Titan Copper',
    subtitle: 'Factory Burnished Orange & Charcoal',
    baseColor: 0xd9581e,
    accentColor: 0xf59e0b,
    metallic: 0.36,
    roughness: 0.28,
    stripePattern: 'racing',
    reflectiveTape: true,
    dotNumber: 'DOT 481920',
    unlock: { kind: 'default' },
  },
  {
    id: 'cobalt_aero',
    name: 'Euro Cobalt',
    subtitle: 'Fleet Blue & Silver Aero Band',
    baseColor: 0x1d4ed8,
    accentColor: 0x38bdf8,
    metallic: 0.38,
    roughness: 0.24,
    stripePattern: 'diagonal',
    reflectiveTape: true,
    dotNumber: 'DOT 772410',
    unlock: { kind: 'default' },
  },
  {
    id: 'outback_ochre',
    name: 'Outback Ochre',
    subtitle: 'Heavy Quarry Amber & Slate',
    baseColor: 0xb45309,
    accentColor: 0xfbbf24,
    metallic: 0.28,
    roughness: 0.44,
    stripePattern: 'chevron',
    reflectiveTape: true,
    dotNumber: 'DOT 309815',
    unlock: { kind: 'default' },
  },
  {
    id: 'arctic_white',
    name: 'Nordic Freight',
    subtitle: 'Clean White & Navy Fleet Band',
    baseColor: 0xe7ebf0,
    accentColor: 0x1b3556,
    metallic: 0.22,
    roughness: 0.36,
    stripePattern: 'racing',
    reflectiveTape: true,
    dotNumber: 'DOT 514092',
    unlock: { kind: 'default' },
  },
  {
    id: 'emerald_express',
    name: 'Alpine Emerald',
    subtitle: 'Timber Pass Carrier Green',
    baseColor: 0x047857,
    accentColor: 0xa7f3d0,
    metallic: 0.4,
    roughness: 0.28,
    stripePattern: 'diagonal',
    reflectiveTape: true,
    dotNumber: 'DOT 620418',
    unlock: { kind: 'cleanRuns', count: 1 },
  },
  {
    id: 'crimson_freight',
    name: 'Redline Express',
    subtitle: 'Priority Express Crimson',
    baseColor: 0xb91c1c,
    accentColor: 0xfef08a,
    metallic: 0.42,
    roughness: 0.24,
    stripePattern: 'racing',
    reflectiveTape: true,
    dotNumber: 'DOT 883104',
    unlock: { kind: 'cleanRuns', count: 3 },
  },
  {
    id: 'midnight_stealth',
    name: 'Nighthawk Graphite',
    subtitle: 'Satin Gunmetal & Ice Cyan Trim',
    baseColor: 0x1e293b,
    accentColor: 0x38bdf8,
    metallic: 0.58,
    roughness: 0.4,
    stripePattern: 'chevron',
    reflectiveTape: true,
    dotNumber: 'DOT 904112',
    unlock: { kind: 'rank', rank: 'A' },
  },
  {
    id: 'apex_gold',
    name: 'Kingpin Gold',
    subtitle: 'Championship Metallic Gold',
    baseColor: 0xca8a04,
    accentColor: 0x0f172a,
    metallic: 0.72,
    roughness: 0.2,
    stripePattern: 'chevron',
    reflectiveTape: true,
    dotNumber: 'DOT 000001',
    unlock: { kind: 'rank', rank: 'S' },
  },
];

export const CONVOY_PRESETS: ConvoySkinSet[] = [
  {
    id: 'convoy_titan',
    name: 'Titan Classic Convoy',
    tractorLiveryId: 'classic_copper',
    trailerLiveryId: 'arctic_white',
    secondTrailerLiveryId: 'arctic_white',
    builtin: true,
  },
  {
    id: 'convoy_euro',
    name: 'Euro Aero Express',
    tractorLiveryId: 'cobalt_aero',
    trailerLiveryId: 'cobalt_aero',
    secondTrailerLiveryId: 'arctic_white',
    builtin: true,
  },
  {
    id: 'convoy_outback',
    name: 'Outback Heavy Hauler',
    tractorLiveryId: 'outback_ochre',
    trailerLiveryId: 'outback_ochre',
    secondTrailerLiveryId: 'outback_ochre',
    builtin: true,
  },
  {
    id: 'convoy_nighthawk',
    name: 'Nighthawk Precision Fleet',
    tractorLiveryId: 'midnight_stealth',
    trailerLiveryId: 'midnight_stealth',
    secondTrailerLiveryId: 'midnight_stealth',
    unlock: { kind: 'rank', rank: 'A' },
    builtin: true,
  },
];

const RANK_ORDER: Record<ScoreRank, number> = {
  C: 1,
  B: 2,
  A: 3,
  S: 4,
};

export function getLiveryById(id: string): LiveryDef {
  return LIVERY_CATALOG.find((l) => l.id === id) ?? LIVERY_CATALOG[0];
}

export function isUnlockRuleMet(
  rule: LiveryUnlockRule | undefined,
  records: Record<string, RouteRecord>,
): boolean {
  if (!rule || rule.kind === 'default') return true;
  const values = Object.values(records);
  if (rule.kind === 'cleanRuns') {
    const cleanCount = values.filter((r) => Boolean(r.bestCleanRun)).length;
    return cleanCount >= (rule.count ?? 1);
  }
  if (rule.kind === 'rank') {
    const req = RANK_ORDER[rule.rank ?? 'A'];
    if (rule.routeId) {
      const rec = records[rule.routeId];
      return Boolean(rec?.bestRank && RANK_ORDER[rec.bestRank] >= req);
    }
    return values.some((r) => r.bestRank && RANK_ORDER[r.bestRank] >= req);
  }
  return true;
}

export function evaluateUnlock(
  livery: LiveryDef,
  records: Record<string, RouteRecord>,
): boolean {
  return isUnlockRuleMet(livery.unlock, records);
}

export function describeUnlockRule(rule: LiveryUnlockRule | undefined): string {
  if (!rule || rule.kind === 'default') return 'Unlocked';
  if (rule.kind === 'cleanRuns') {
    const c = rule.count ?? 1;
    return `Complete ${c} Clean Run${c > 1 ? 's' : ''}`;
  }
  if (rule.kind === 'rank') {
    return `Earn Rank ${rule.rank ?? 'A'} on any route`;
  }
  return 'Unlocked';
}

function hexToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export function createTrailerDecalTexture(
  livery: LiveryDef,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  const baseCss = hexToCss(livery.baseColor);
  const accentCss = hexToCss(livery.accentColor);

  if (livery.stripePattern === 'racing') {
    ctx.fillStyle = baseCss;
    ctx.fillRect(0, 96, 512, 42);
    ctx.fillStyle = accentCss;
    ctx.fillRect(0, 142, 512, 14);
  } else if (livery.stripePattern === 'diagonal') {
    ctx.fillStyle = baseCss;
    ctx.beginPath();
    ctx.moveTo(40, 165);
    ctx.lineTo(155, 85);
    ctx.lineTo(512, 85);
    ctx.lineTo(512, 130);
    ctx.lineTo(170, 130);
    ctx.lineTo(75, 165);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = accentCss;
    ctx.beginPath();
    ctx.moveTo(95, 165);
    ctx.lineTo(180, 134);
    ctx.lineTo(512, 134);
    ctx.lineTo(512, 150);
    ctx.lineTo(190, 150);
    ctx.lineTo(125, 165);
    ctx.closePath();
    ctx.fill();
  } else if (livery.stripePattern === 'chevron') {
    for (let i = 0; i < 4; i++) {
      const x = 60 + i * 38;
      ctx.fillStyle = i % 2 === 0 ? baseCss : accentCss;
      ctx.beginPath();
      ctx.moveTo(x, 152);
      ctx.lineTo(x + 22, 92);
      ctx.lineTo(x + 42, 92);
      ctx.lineTo(x + 20, 152);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = accentCss;
    ctx.fillRect(216, 114, 296, 12);
  }

  // Geometric company mark
  ctx.fillStyle = accentCss;
  ctx.beginPath();
  ctx.moveTo(40, 46);
  ctx.lineTo(94, 46);
  ctx.lineTo(82, 74);
  ctx.lineTo(28, 74);
  ctx.closePath();
  ctx.fill();

  // DOT registration text
  if (livery.dotNumber) {
    ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(livery.dotNumber, 368, 212);
  }

  // Red / White DOT Conspicuity Reflective Tape along bottom skirt line
  if (livery.reflectiveTape) {
    for (let x = 0; x < 512; x += 32) {
      ctx.fillStyle = (x / 32) % 2 === 0 ? '#dc2626' : '#f8fafc';
      ctx.fillRect(x, 232, 32, 12);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  return tex;
}

export function createCabLiveryTexture(
  livery: LiveryDef,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = hexToCss(livery.baseColor);
  ctx.fillRect(0, 0, 512, 512);

  const accentCss = hexToCss(livery.accentColor);
  if (livery.stripePattern === 'racing') {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 292, 512, 42);
    ctx.fillStyle = accentCss;
    ctx.fillRect(0, 276, 512, 12);
    ctx.fillRect(0, 338, 512, 8);
  } else if (livery.stripePattern === 'diagonal') {
    ctx.fillStyle = accentCss;
    ctx.beginPath();
    ctx.moveTo(0, 290);
    ctx.lineTo(512, 200);
    ctx.lineTo(512, 245);
    ctx.lineTo(0, 335);
    ctx.closePath();
    ctx.fill();
  } else if (livery.stripePattern === 'chevron') {
    ctx.fillStyle = '#18181b';
    for (let x = -256; x < 768; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 370);
      ctx.lineTo(x + 22, 370);
      ctx.lineTo(x - 10, 430);
      ctx.lineTo(x - 32, 430);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = accentCss;
    ctx.fillRect(0, 354, 512, 12);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  return tex;
}
