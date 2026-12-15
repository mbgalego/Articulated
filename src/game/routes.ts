import { ObstacleDef, RoadNode, RouteDef, TerrainField, YardPad } from './types';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

interface SampledSegment {
  ax: number;
  ay: number;
  az: number;
  aw: number;
  bx: number;
  by: number;
  bz: number;
  bw: number;
}

function sampleSpineSegments(spines: RoadNode[][]): SampledSegment[] {
  const segments: SampledSegment[] = [];
  for (const spine of spines) {
    if (spine.length < 2) continue;
    const pts: RoadNode[] = [];
    const stepsPerSpan = 14;
    for (let i = 0; i < spine.length - 1; i++) {
      const n0 = spine[Math.max(0, i - 1)];
      const n1 = spine[i];
      const n2 = spine[i + 1];
      const n3 = spine[Math.min(spine.length - 1, i + 2)];
      for (let s = 0; s < stepsPerSpan; s++) {
        const t = s / stepsPerSpan;
        pts.push({
          x: catmullRom(n0.x, n1.x, n2.x, n3.x, t),
          y: catmullRom(n0.y, n1.y, n2.y, n3.y, t),
          z: catmullRom(n0.z, n1.z, n2.z, n3.z, t),
          width: catmullRom(n0.width, n1.width, n2.width, n3.width, t),
        });
      }
    }
    pts.push(spine[spine.length - 1]);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      segments.push({
        ax: a.x,
        ay: a.y,
        az: a.z,
        aw: a.width,
        bx: b.x,
        by: b.y,
        bz: b.z,
        bw: b.width,
      });
    }
  }
  return segments;
}

function pointToSegmentDist(
  px: number,
  pz: number,
  seg: SampledSegment,
): { dist: number; y: number; halfWidth: number } {
  const dx = seg.bx - seg.ax;
  const dz = seg.bz - seg.az;
  const lenSq = dx * dx + dz * dz;
  let t = 0;
  if (lenSq > 1e-6) {
    t = ((px - seg.ax) * dx + (pz - seg.az) * dz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const cx = seg.ax + dx * t;
  const cz = seg.az + dz * t;
  const dist = Math.hypot(px - cx, pz - cz);
  const y = seg.ay + (seg.by - seg.ay) * t;
  const halfWidth = (seg.aw + (seg.bw - seg.aw) * t) * 0.5;
  return { dist, y, halfWidth };
}

function pointToPadDist(
  px: number,
  pz: number,
  pad: YardPad,
): { dist: number; y: number } {
  const dx = px - pad.x;
  const dz = pz - pad.z;
  const cos = Math.cos(-pad.yaw);
  const sin = Math.sin(-pad.yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const ox = Math.max(0, Math.abs(lx) - pad.width * 0.5);
  const oz = Math.max(0, Math.abs(lz) - pad.length * 0.5);
  return { dist: Math.hypot(ox, oz), y: pad.y };
}

function naturalBackgroundHeight(x: number, z: number, boundsRadius: number): number {
  const r = Math.hypot(x, z);
  const rolling =
    Math.sin(x * 0.036) * Math.cos(z * 0.034) * 2.1 +
    Math.sin((x + z) * 0.02) * 1.5;
  const rimStart = boundsRadius * 0.88;
  const rimFactor = smoothstep(rimStart, boundsRadius + 40, r);
  const rimRidge = rimFactor * (16 + Math.sin(Math.atan2(z, x) * 5) * 3.8);
  return rolling + rimRidge - 1.2;
}

export function buildTerrainField(route: RouteDef): TerrainField {
  const size = Math.max(
    360,
    Math.ceil(((route.boundsRadius + 75) * 2) / 20) * 20,
  );
  const resolution = Math.min(280, Math.round(size / 1.5));
  const stride = resolution + 1;
  const heights = new Float32Array(stride * stride);
  const roadMask = new Float32Array(stride * stride);
  const segments = sampleSpineSegments(route.roadSpines);
  const half = size * 0.5;
  const cell = size / resolution;

  for (let iz = 0; iz < stride; iz++) {
    const wz = -half + iz * cell;
    for (let ix = 0; ix < stride; ix++) {
      const wx = -half + ix * cell;

      // Find nearest road spine segment or yard pad
      let bestNormDist = Infinity;
      let bestRawDist = Infinity;
      let bestY = 0;
      let bestMargin = 10;

      for (let i = 0; i < segments.length; i++) {
        const res = pointToSegmentDist(wx, wz, segments[i]);
        const edgeDist = res.dist - res.halfWidth;
        if (edgeDist < bestNormDist) {
          bestNormDist = edgeDist;
          bestRawDist = Math.max(0, edgeDist);
          bestY = res.y;
          bestMargin = 12;
        }
      }

      for (let i = 0; i < route.pads.length; i++) {
        const res = pointToPadDist(wx, wz, route.pads[i]);
        const edgeDist = res.dist;
        if (edgeDist < bestNormDist) {
          bestNormDist = edgeDist;
          bestRawDist = edgeDist;
          bestY = res.y;
          bestMargin = 13;
        }
      }

      const bgY = naturalBackgroundHeight(wx, wz, route.boundsRadius);
      let finalY = bgY;
      let mask = 0;

      if (bestRawDist <= 0.1) {
        finalY = bestY;
        mask = 1;
      } else if (bestRawDist < bestMargin) {
        const blend = smoothstep(0, bestMargin, bestRawDist);
        const shoulderY = bestY - blend * 1.1;
        const clampedBg = Math.min(bestY + 18, Math.max(bgY, bestY - 12));
        finalY = shoulderY * (1 - blend) + clampedBg * blend;
        mask = 1 - smoothstep(0, 1.5, bestRawDist);
      } else {
        finalY = Math.min(bgY, bestY + 18);
      }

      const idx = iz * stride + ix;
      heights[idx] = finalY;
      roadMask[idx] = mask;
    }
  }

  const sampleGrid = (arr: Float32Array, x: number, z: number): number => {
    const gx = Math.max(0, Math.min(resolution - 0.001, (x + half) / cell));
    const gz = Math.max(0, Math.min(resolution - 0.001, (z + half) / cell));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const i00 = iz * stride + ix;
    const i10 = i00 + 1;
    const i01 = i00 + stride;
    const i11 = i01 + 1;
    const a = arr[i00] + (arr[i10] - arr[i00]) * fx;
    const b = arr[i01] + (arr[i11] - arr[i01]) * fx;
    return a + (b - a) * fz;
  };

  const heightAt = (x: number, z: number): number => sampleGrid(heights, x, z);
  const isRoadAt = (x: number, z: number): number => sampleGrid(roadMask, x, z);

  const normalAt = (
    x: number,
    z: number,
    out = { x: 0, y: 1, z: 0 },
  ): { x: number; y: number; z: number } => {
    const eps = 0.65;
    const hL = heightAt(x - eps, z);
    const hR = heightAt(x + eps, z);
    const hD = heightAt(x, z - eps);
    const hU = heightAt(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    out.x = nx / len;
    out.y = ny / len;
    out.z = nz / len;
    return out;
  };

  return { size, resolution, heights, roadMask, heightAt, normalAt, isRoadAt };
}

function makeBarrierLine(
  prefix: string,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  spacing = 4.6,
): ObstacleDef[] {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const dist = Math.hypot(dx, dz);
  const count = Math.max(1, Math.floor(dist / spacing));
  const yaw = Math.atan2(dx, dz);
  const list: ObstacleDef[] = [];
  for (let i = 0; i <= count; i++) {
    const t = count === 0 ? 0.5 : i / count;
    list.push({
      id: `${prefix}_${i}`,
      kind: 'barrier',
      x: x1 + dx * t,
      z: z1 + dz * t,
      width: 0.9,
      length: 3.8,
      height: 1.05,
      yaw,
    });
  }
  return list;
}

export const ROUTES: RouteDef[] = [
  {
    id: 'harbor_chicane',
    index: 1,
    name: 'Harbor Freight Chicane',
    subtitle: 'Container Yard · Gentle Ramp & S-Curve',
    difficulty: 'Standard',
    description:
      'Pull out from Depot A, climb the loading causeway, thread the shipping container S-bend without clipping your trailer tail, and park inside Bay B.',
    boundsRadius: 132,
    environmentTint: 'coastal',
    startPos: { x: -46, z: 38, yaw: 0 },
    target: {
      x: 44,
      z: -36,
      yaw: Math.PI * 0.5,
      width: 4.8,
      length: 18.0,
      requireReverse: false,
      label: 'Bay B1 · Forward Berth',
    },
    pads: [
      { x: -46, y: 0, z: 34, width: 22, length: 30, yaw: 0 },
      { x: 42, y: 3.6, z: -36, width: 32, length: 24, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -46, y: 0, z: 42, width: 12 },
        { x: -46, y: 0, z: 18, width: 11 },
        { x: -34, y: 1.0, z: 2, width: 11 },
        { x: -8, y: 2.6, z: 4, width: 11 },
        { x: 14, y: 3.6, z: -12, width: 11 },
        { x: 22, y: 3.6, z: -36, width: 12 },
        { x: 46, y: 3.6, z: -36, width: 12 },
      ],
    ],
    obstacles: [
      // Container stacks forming the S-chicane
      { id: 'c1', kind: 'container', x: -30, z: 16, width: 2.6, length: 12, height: 2.9, yaw: 0.2, color: '#b93829' },
      { id: 'c2', kind: 'container', x: -20, z: -10, width: 2.6, length: 12, height: 2.9, yaw: 1.4, color: '#1d4e73' },
      { id: 'c3', kind: 'container', x: 2, z: 16, width: 2.6, length: 12, height: 2.9, yaw: 1.35, color: '#2e6b4e' },
      { id: 'c4', kind: 'container', x: 4, z: -24, width: 2.6, length: 12, height: 2.9, yaw: 0.15, color: '#b8761c' },
      { id: 'pt1', kind: 'parked_trailer', x: 38, z: -42.6, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'pt2', kind: 'parked_trailer', x: 38, z: -29.4, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'b1', kind: 'barrier', x: -16, z: 11, width: 0.9, length: 4.0, height: 1.05, yaw: 1.5 },
      { id: 'b2', kind: 'barrier', x: 26, z: -20, width: 0.9, length: 4.0, height: 1.05, yaw: 0.1 },
      { id: 'cn1', kind: 'cone', x: -38, z: 12, width: 0.6, length: 0.6, height: 0.85, yaw: 0 },
      { id: 'cn2', kind: 'cone', x: 18, z: -26, width: 0.6, length: 0.6, height: 0.85, yaw: 0 },
      ...makeBarrierLine('hc_w', -57, 38, -57, 12, 4.8),
      ...makeBarrierLine('hc_s', -26, 15, -10, 15, 4.6),
      ...makeBarrierLine('hc_n', 18, -49, 54, -49, 4.8),
    ],
  },
  {
    id: 'quarry_switchback',
    index: 2,
    name: 'Quarry Switchback Climb',
    subtitle: '12% Uphill Grade · Hairpin & Descent',
    difficulty: 'Technical',
    description:
      'Climb the steep 12% quarry haul road, swing wide around the upper crusher hairpin, and control trailer push down the descent into Loading Bay B.',
    boundsRadius: 140,
    environmentTint: 'quarry',
    startPos: { x: -56, z: 46, yaw: 0 },
    target: {
      x: 52,
      z: 36,
      yaw: Math.PI,
      width: 4.8,
      length: 18.0,
      requireReverse: false,
      label: 'Crusher Drop Bay B',
    },
    pads: [
      { x: -56, y: 0, z: 42, width: 22, length: 30, yaw: 0 },
      { x: 0, y: 9.2, z: -50, width: 38, length: 26, yaw: 0 },
      { x: 52, y: 2.0, z: 38, width: 24, length: 30, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -56, y: 0, z: 50, width: 11.5 },
        { x: -56, y: 0.5, z: 24, width: 11 },
        { x: -50, y: 4.2, z: -8, width: 11 },
        { x: -34, y: 8.2, z: -40, width: 11.5 },
        { x: -12, y: 9.2, z: -52, width: 12.5 },
        { x: 14, y: 9.2, z: -50, width: 12.5 },
        { x: 36, y: 7.5, z: -32, width: 11 },
        { x: 48, y: 4.0, z: 2, width: 11 },
        { x: 52, y: 2.0, z: 36, width: 12 },
      ],
    ],
    obstacles: [
      // Boulders & barriers forcing wide swing on hairpin and narrow ramp gates
      { id: 'rk1', kind: 'boulder', x: -38, z: -12, width: 4.2, length: 4.0, height: 2.6, yaw: 0.4 },
      { id: 'rk2', kind: 'boulder', x: 0, z: -34, width: 5.5, length: 4.8, height: 3.2, yaw: 0.8 },
      { id: 'rk3', kind: 'boulder', x: 32, z: -10, width: 4.2, length: 4.2, height: 2.8, yaw: 1.1 },
      { id: 'rk4', kind: 'boulder', x: -24, z: -66, width: 4.8, length: 4.4, height: 3.1, yaw: 0.2 },
      ...makeBarrierLine('qb_l', -43, 6, -40, -14, 5.2),
      ...makeBarrierLine('qb_r', 39, -12, 41, 14, 5.2),
      { id: 'qb_gate1', kind: 'barrier', x: -4, z: -58, width: 0.9, length: 4.0, height: 1.05, yaw: 1.57 },
      { id: 'qb_gate2', kind: 'barrier', x: 44, z: 22, width: 0.9, length: 4.0, height: 1.05, yaw: 0.05 },
      { id: 'qb_gate3', kind: 'barrier', x: 60, z: 22, width: 0.9, length: 4.0, height: 1.05, yaw: -0.05 },
      ...makeBarrierLine('qb_s', -66, 38, -66, 12, 4.8),
      ...makeBarrierLine('qb_top', -26, -64, 18, -64, 4.8),
    ],
  },
  {
    id: 'alpine_viaduct',
    index: 3,
    name: 'Alpine Ridge & Alley Dock',
    subtitle: 'Uphill Climb · Bridge · 90° Reverse Dock',
    difficulty: 'Challenging',
    description:
      'Ascend the mountain pass across the narrow viaduct, descend the winding grade to the depot apron, and reverse-dock 90° into Loading Bay B.',
    boundsRadius: 142,
    environmentTint: 'alpine',
    startPos: { x: -58, z: -38, yaw: Math.PI * 0.5 },
    target: {
      x: 42,
      z: 46,
      yaw: Math.PI, // Facing north (-Z) while backing south (+Z) into dock!
      width: 4.6,
      length: 17.5,
      requireReverse: true,
      label: 'Bay B3 · 90° Reverse Dock',
    },
    pads: [
      { x: -54, y: 0, z: -38, width: 32, length: 22, yaw: 0 },
      { x: 42, y: 1.2, z: 36, width: 36, length: 48, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -62, y: 0, z: -38, width: 11 },
        { x: -36, y: 0.6, z: -38, width: 11 },
        { x: -12, y: 5.5, z: -38, width: 10 },
        { x: 16, y: 8.6, z: -34, width: 9.8 },
        { x: 38, y: 7.4, z: -16, width: 10.5 },
        { x: 34, y: 3.6, z: 6, width: 11 },
        { x: 42, y: 1.2, z: 24, width: 12 },
      ],
    ],
    obstacles: [
      // Viaduct guardrails
      ...makeBarrierLine('av_b1', -18, -44.2, 20, -41.5, 4.4),
      ...makeBarrierLine('av_b2', -18, -31.8, 16, -27.5, 4.4),
      // Descent chicane boulders
      { id: 'av_r1', kind: 'boulder', x: 24, z: -12, width: 3.6, length: 3.6, height: 2.5, yaw: 0.3 },
      { id: 'av_r2', kind: 'boulder', x: 48, z: -2, width: 3.8, length: 3.8, height: 2.5, yaw: 1.2 },
      // Alley dock parked trailers framing Bay B (x=42, z=46)
      { id: 'av_pt1', kind: 'parked_trailer', x: 36.8, z: 46, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'av_pt2', kind: 'parked_trailer', x: 47.2, z: 46, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'av_c1', kind: 'container', x: 25, z: 24, width: 2.6, length: 10, height: 2.9, yaw: 0 },
      { id: 'av_p1', kind: 'pillar', x: 56, z: 26, width: 1.8, length: 1.8, height: 4.5, yaw: 0 },
      ...makeBarrierLine('av_s', -68, -50, -38, -50, 4.8),
      ...makeBarrierLine('av_d', 59, 34, 59, 56, 4.8),
    ],
  },
  {
    id: 'terminal_overpass',
    index: 4,
    name: 'Logistics Ramp Maze',
    subtitle: '14% Overpass Ramp · Pillar Chicane',
    difficulty: 'Expert',
    description:
      'Power up the 14% concrete logistics ramp, thread the elevated deck columns, drop down the curved exit ramp, and squeeze past parked rigs to Bay B.',
    boundsRadius: 142,
    environmentTint: 'terminal',
    startPos: { x: -54, z: 50, yaw: 0 },
    target: {
      x: -10,
      z: -48,
      yaw: -Math.PI * 0.5,
      width: 4.6,
      length: 17.5,
      requireReverse: false,
      label: 'Express Berth B4',
    },
    pads: [
      { x: -54, y: 0, z: 46, width: 22, length: 30, yaw: 0 },
      { x: 46, y: 10.5, z: 0, width: 28, length: 36, yaw: 0 },
      { x: -10, y: 1.8, z: -48, width: 42, length: 24, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -54, y: 0, z: 52, width: 11 },
        { x: -54, y: 1.2, z: 24, width: 10.5 },
        { x: -34, y: 5.8, z: 4, width: 10.5 },
        { x: 4, y: 9.8, z: 6, width: 10.5 },
        { x: 42, y: 10.5, z: 10, width: 11.5 },
        { x: 48, y: 10.5, z: -14, width: 11.5 },
        { x: 30, y: 6.4, z: -38, width: 10.5 },
        { x: 4, y: 2.2, z: -48, width: 11 },
        { x: -16, y: 1.8, z: -48, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'tm_p1', kind: 'pillar', x: -18, z: 12, width: 1.8, length: 1.8, height: 5.0, yaw: 0 },
      { id: 'tm_p2', kind: 'pillar', x: -6, z: -1, width: 1.8, length: 1.8, height: 5.0, yaw: 0 },
      { id: 'tm_p3', kind: 'pillar', x: 18, z: 13, width: 1.8, length: 1.8, height: 5.0, yaw: 0 },
      { id: 'tm_c1', kind: 'container', x: 36, z: -2, width: 2.6, length: 11, height: 2.9, yaw: 0.1 },
      { id: 'tm_c2', kind: 'container', x: 22, z: -26, width: 2.6, length: 11, height: 2.9, yaw: 0.9 },
      { id: 'tm_pt1', kind: 'parked_trailer', x: -10, z: -57, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'tm_pt2', kind: 'parked_trailer', x: -10, z: -39, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      ...makeBarrierLine('tm_b1', -40, -5, -14, -4, 4.8),
      { id: 'tm_b2', kind: 'barrier', x: 12, z: -41, width: 0.9, length: 4.2, height: 1.05, yaw: 1.5 },
      ...makeBarrierLine('tm_ramp', -65, 48, -65, 22, 4.8),
      ...makeBarrierLine('tm_east', 61, 14, 61, -18, 4.8),
    ],
  },
  {
    id: 'ridge_serpent',
    index: 5,
    name: 'Ridge Crest Serpent',
    subtitle: 'Undulating Grades · Summit Reverse Pocket',
    difficulty: 'Master',
    description:
      'Tackle consecutive uphill and downhill mountain switchbacks through narrow rock gates, then reverse-jackknife your rig into the summit pocket.',
    boundsRadius: 146,
    environmentTint: 'ridge',
    startPos: { x: -62, z: 54, yaw: Math.PI * 0.5 },
    target: {
      x: 56,
      z: -54,
      yaw: -Math.PI * 0.5, // Facing west (-X) while backing east (+X) into summit pocket
      width: 4.5,
      length: 17.5,
      requireReverse: true,
      label: 'Summit Pocket B5 · Reverse',
    },
    pads: [
      { x: -58, y: 0, z: 54, width: 32, length: 22, yaw: 0 },
      { x: 0, y: 6.5, z: 0, width: 26, length: 26, yaw: 0 },
      { x: 46, y: 11.4, z: -50, width: 48, length: 34, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -66, y: 0, z: 54, width: 11 },
        { x: -34, y: 1.5, z: 52, width: 10.5 },
        { x: -8, y: 6.8, z: 36, width: 10.2 },
        { x: -24, y: 9.4, z: 12, width: 10.2 },
        { x: -4, y: 6.5, z: -4, width: 11 },
        { x: 24, y: 4.2, z: 10, width: 10.2 },
        { x: 48, y: 8.6, z: -8, width: 10.2 },
        { x: 34, y: 11.4, z: -38, width: 11 },
        { x: 46, y: 11.4, z: -54, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'rs_r1', kind: 'boulder', x: -20, z: 44, width: 3.8, length: 3.8, height: 2.6, yaw: 0.4 },
      { id: 'rs_r2', kind: 'boulder', x: -12, z: 22, width: 4.0, length: 4.0, height: 2.8, yaw: 1.1 },
      { id: 'rs_r3', kind: 'boulder', x: 10, z: 14, width: 3.8, length: 3.8, height: 2.6, yaw: 0.7 },
      { id: 'rs_r4', kind: 'boulder', x: 34, z: -4, width: 4.2, length: 4.0, height: 2.8, yaw: 0.2 },
      { id: 'rs_c1', kind: 'container', x: 24, z: -50, width: 2.6, length: 10, height: 2.9, yaw: 0.1 },
      { id: 'rs_pt1', kind: 'parked_trailer', x: 56, z: -59.2, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'rs_pt2', kind: 'parked_trailer', x: 56, z: -48.8, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      ...makeBarrierLine('rs_b1', -32, 20, -28, 4, 4.6),
      ...makeBarrierLine('rs_b2', 54, -2, 50, -20, 4.6),
      ...makeBarrierLine('rs_sw', -64, 66, -34, 65, 4.8),
    ],
  },
  {
    id: 'dockside_weighbridge',
    index: 6,
    name: 'Dockside Weighbridge U-Turn',
    subtitle: 'Coastal Pier · Raised Ramp & Wide Loop',
    difficulty: 'Standard',
    description:
      'Drive off Depot A across the elevated pier weighbridge, swing wide around the crane yard U-turn, and line up cleanly in Bay B6.',
    boundsRadius: 138,
    environmentTint: 'coastal',
    startPos: { x: -52, z: -42, yaw: 0 },
    target: {
      x: 48,
      z: -36,
      yaw: Math.PI,
      width: 4.8,
      length: 18.0,
      requireReverse: false,
      label: 'Pier Weigh Bay B6',
    },
    pads: [
      { x: -52, y: 0, z: -46, width: 22, length: 32, yaw: 0 },
      { x: 0, y: 4.2, z: 42, width: 42, length: 24, yaw: 0 },
      { x: 48, y: 0.4, z: -36, width: 24, length: 32, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -52, y: 0, z: -56, width: 12 },
        { x: -52, y: 0.4, z: -24, width: 11.5 },
        { x: -48, y: 2.8, z: 8, width: 11.5 },
        { x: -24, y: 4.2, z: 40, width: 12 },
        { x: 22, y: 4.2, z: 40, width: 12 },
        { x: 46, y: 2.6, z: 12, width: 11.5 },
        { x: 48, y: 0.4, z: -24, width: 12 },
        { x: 48, y: 0.4, z: -48, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'dw_c1', kind: 'container', x: -34, z: -8, width: 2.6, length: 12, height: 2.9, yaw: 0.1, color: '#1d4e73' },
      { id: 'dw_c2', kind: 'container', x: 0, z: 24, width: 2.6, length: 12, height: 2.9, yaw: Math.PI * 0.5, color: '#b93829' },
      { id: 'dw_c3', kind: 'container', x: 32, z: 2, width: 2.6, length: 12, height: 2.9, yaw: -0.1, color: '#2e6b4e' },
      { id: 'dw_b1', kind: 'barrier', x: -12, z: 48, width: 0.9, length: 4.2, height: 1.05, yaw: 1.57 },
      { id: 'dw_b2', kind: 'barrier', x: 14, z: 48, width: 0.9, length: 4.2, height: 1.05, yaw: 1.57 },
      { id: 'dw_pt1', kind: 'parked_trailer', x: 41.2, z: -36, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'dw_pt2', kind: 'parked_trailer', x: 54.8, z: -36, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'dw_cn1', kind: 'cone', x: -42, z: 18, width: 0.6, length: 0.6, height: 0.85, yaw: 0 },
      { id: 'dw_cn2', kind: 'cone', x: 38, z: 18, width: 0.6, length: 0.6, height: 0.85, yaw: 0 },
      ...makeBarrierLine('dw_pier', -26, 54, 24, 54, 4.8),
      ...makeBarrierLine('dw_w', -64, -52, -64, -18, 4.8),
    ],
  },
  {
    id: 'granite_spiral',
    index: 7,
    name: 'Granite Spiral Climb',
    subtitle: '11% Helical Haul · Upper Rim Plateau',
    difficulty: 'Technical',
    description:
      'Power up the sweeping granite quarry spiral around the central rock spire, hold steady down the back chute, and berth inside Bay B7.',
    boundsRadius: 142,
    environmentTint: 'quarry',
    startPos: { x: -58, z: 18, yaw: 0 },
    target: {
      x: 54,
      z: 36,
      yaw: Math.PI,
      width: 4.8,
      length: 18.0,
      requireReverse: false,
      label: 'Quarry Rim Bay B7',
    },
    pads: [
      { x: -58, y: 0, z: 14, width: 22, length: 34, yaw: 0 },
      { x: 0, y: 8.8, z: -50, width: 34, length: 24, yaw: 0 },
      { x: 54, y: 2.2, z: 36, width: 24, length: 32, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -58, y: 0, z: 4, width: 11.5 },
        { x: -58, y: 0.6, z: 34, width: 11.5 },
        { x: -34, y: 3.8, z: 54, width: 11 },
        { x: 4, y: 6.2, z: 42, width: 11 },
        { x: 14, y: 7.8, z: 6, width: 11 },
        { x: -16, y: 8.8, z: -24, width: 11 },
        { x: -8, y: 8.8, z: -50, width: 12 },
        { x: 30, y: 7.2, z: -42, width: 11 },
        { x: 52, y: 4.2, z: -4, width: 11 },
        { x: 54, y: 2.2, z: 44, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'gs_r1', kind: 'boulder', x: -18, z: 22, width: 6.2, length: 5.8, height: 3.8, yaw: 0.5 },
      { id: 'gs_r2', kind: 'boulder', x: -4, z: -6, width: 5.0, length: 4.8, height: 3.2, yaw: 1.1 },
      { id: 'gs_r3', kind: 'boulder', x: 32, z: 14, width: 4.4, length: 4.2, height: 2.8, yaw: 0.2 },
      { id: 'gs_r4', kind: 'boulder', x: -32, z: -38, width: 4.6, length: 4.4, height: 2.9, yaw: 0.9 },
      ...makeBarrierLine('gs_b1', -46, 44, -24, 62, 5.2),
      ...makeBarrierLine('gs_b2', 36, -34, 42, -10, 5.2),
      ...makeBarrierLine('gs_rim', -26, -63, 18, -63, 4.8),
      { id: 'gs_g1', kind: 'barrier', x: 46, z: 20, width: 0.9, length: 4.0, height: 1.05, yaw: 0 },
      { id: 'gs_g2', kind: 'barrier', x: 62, z: 20, width: 0.9, length: 4.0, height: 1.05, yaw: 0 },
    ],
  },
  {
    id: 'twin_viaduct',
    index: 8,
    name: 'Twin Viaduct Crossing',
    subtitle: 'Dual Mountain Bridges · Valley Saddle Dip',
    difficulty: 'Technical',
    description:
      'Climb the west approach, cross two narrow alpine viaducts separated by a deep valley dip, and steer into the eastern timber yard berth.',
    boundsRadius: 144,
    environmentTint: 'alpine',
    startPos: { x: -64, z: 36, yaw: Math.PI * 0.5 },
    target: {
      x: 56,
      z: -38,
      yaw: Math.PI * 0.5,
      width: 4.8,
      length: 18.0,
      requireReverse: false,
      label: 'Timber Yard Bay B8',
    },
    pads: [
      { x: -60, y: 0, z: 36, width: 32, length: 22, yaw: 0 },
      { x: 0, y: 2.8, z: 0, width: 24, length: 24, yaw: 0 },
      { x: 54, y: 4.0, z: -38, width: 34, length: 24, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -72, y: 0, z: 36, width: 11 },
        { x: -42, y: 0.8, z: 36, width: 10.5 },
        { x: -16, y: 6.4, z: 28, width: 9.8 },
        { x: -4, y: 2.8, z: 4, width: 11 },
        { x: 16, y: 7.4, z: -20, width: 9.8 },
        { x: 38, y: 4.4, z: -38, width: 11 },
        { x: 64, y: 4.0, z: -38, width: 12 },
      ],
    ],
    obstacles: [
      ...makeBarrierLine('tv_b1', -26, 38, -8, 22, 4.4),
      ...makeBarrierLine('tv_b2', -10, 34, 6, 16, 4.4),
      ...makeBarrierLine('tv_b3', 4, -14, 24, -30, 4.4),
      ...makeBarrierLine('tv_b4', 18, -8, 34, -24, 4.4),
      { id: 'tv_r1', kind: 'boulder', x: -14, z: 0, width: 3.8, length: 3.6, height: 2.5, yaw: 0.4 },
      { id: 'tv_r2', kind: 'boulder', x: 14, z: 8, width: 3.8, length: 3.8, height: 2.6, yaw: 1.0 },
      { id: 'tv_pt1', kind: 'parked_trailer', x: 56, z: -44.6, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'tv_pt2', kind: 'parked_trailer', x: 56, z: -31.4, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
    ],
  },
  {
    id: 'container_canyon',
    index: 9,
    name: 'Container Canyon Alley',
    subtitle: 'Tight Warehouse Corridors · 90° Reverse Dock',
    difficulty: 'Challenging',
    description:
      'Navigate the container canyon through tight right-angle turns, climb the cross-dock ramp, and back cleanly into Bay B9.',
    boundsRadius: 138,
    environmentTint: 'terminal',
    startPos: { x: -56, z: -48, yaw: Math.PI * 0.5 },
    target: {
      x: 48,
      z: 48,
      yaw: 0, // Nose facing +Z while backing north (-Z) into dock
      width: 4.6,
      length: 17.5,
      requireReverse: true,
      label: 'Canyon Dock B9 · Reverse',
    },
    pads: [
      { x: -52, y: 0, z: -48, width: 32, length: 22, yaw: 0 },
      { x: 0, y: 2.6, z: -8, width: 30, length: 30, yaw: 0 },
      { x: 44, y: 1.2, z: 34, width: 36, length: 48, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -64, y: 0, z: -48, width: 11 },
        { x: -24, y: 0.4, z: -48, width: 11 },
        { x: -22, y: 2.2, z: -12, width: 11 },
        { x: 16, y: 2.6, z: -10, width: 11 },
        { x: 24, y: 1.6, z: 18, width: 11.5 },
        { x: 48, y: 1.2, z: 24, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'cc_c1', kind: 'container', x: -34, z: -36, width: 2.6, length: 12, height: 2.9, yaw: Math.PI * 0.5, color: '#b93829' },
      { id: 'cc_c2', kind: 'container', x: -12, z: -36, width: 2.6, length: 12, height: 2.9, yaw: 0, color: '#1d4e73' },
      { id: 'cc_c3', kind: 'container', x: -34, z: -8, width: 2.6, length: 12, height: 2.9, yaw: 0, color: '#2e6b4e' },
      { id: 'cc_c4', kind: 'container', x: 0, z: -22, width: 2.6, length: 12, height: 2.9, yaw: Math.PI * 0.5, color: '#b8761c' },
      { id: 'cc_c5', kind: 'container', x: 4, z: 4, width: 2.6, length: 12, height: 2.9, yaw: Math.PI * 0.5, color: '#1d4e73' },
      { id: 'cc_c6', kind: 'container', x: 30, z: -2, width: 2.6, length: 12, height: 2.9, yaw: 0, color: '#b93829' },
      { id: 'cc_pt1', kind: 'parked_trailer', x: 42.8, z: 48, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'cc_pt2', kind: 'parked_trailer', x: 53.2, z: 48, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'cc_p1', kind: 'pillar', x: 16, z: 24, width: 1.8, length: 1.8, height: 4.5, yaw: 0 },
      ...makeBarrierLine('cc_b1', -64, -59, -24, -59, 4.8),
      ...makeBarrierLine('cc_b2', 62, 16, 62, 54, 4.8),
    ],
  },
  {
    id: 'terraced_mine_descent',
    index: 10,
    name: 'Terraced Mine Descent',
    subtitle: '-12% Stepped Downhill · Heavy Trailer Push',
    difficulty: 'Challenging',
    description:
      'Start atop the high quarry terrace, modulate your brakes down two steep switchback shelves as the trailer pushes forward, and stop in Bay B10.',
    boundsRadius: 142,
    environmentTint: 'quarry',
    startPos: { x: -56, z: -44, yaw: Math.PI * 0.5 },
    target: {
      x: 52,
      z: 48,
      yaw: Math.PI * 0.5,
      width: 4.8,
      length: 18.0,
      requireReverse: false,
      label: 'Lower Crusher Bay B10',
    },
    pads: [
      { x: -52, y: 11.4, z: -44, width: 32, length: 22, yaw: 0 },
      { x: 0, y: 5.8, z: 0, width: 32, length: 24, yaw: 0 },
      { x: 48, y: 0, z: 48, width: 36, length: 24, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -64, y: 11.4, z: -44, width: 11.5 },
        { x: -24, y: 10.8, z: -44, width: 11 },
        { x: 24, y: 8.6, z: -32, width: 11 },
        { x: 16, y: 5.8, z: -2, width: 11.5 },
        { x: -24, y: 4.6, z: 6, width: 11 },
        { x: -30, y: 2.4, z: 36, width: 11 },
        { x: 12, y: 0.4, z: 48, width: 11.5 },
        { x: 60, y: 0, z: 48, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'tm_rk1', kind: 'boulder', x: 8, z: -22, width: 4.4, length: 4.2, height: 2.8, yaw: 0.6 },
      { id: 'tm_rk2', kind: 'boulder', x: -8, z: 20, width: 4.6, length: 4.2, height: 2.9, yaw: 1.2 },
      { id: 'tm_rk3', kind: 'boulder', x: 34, z: 28, width: 4.2, length: 4.0, height: 2.7, yaw: 0.3 },
      ...makeBarrierLine('tmd_b1', -12, -52, 22, -44, 4.8),
      ...makeBarrierLine('tmd_b2', -42, 16, -38, 42, 4.8),
      { id: 'tmd_g1', kind: 'barrier', x: 34, z: 41, width: 0.9, length: 4.0, height: 1.05, yaw: 1.57 },
      { id: 'tmd_g2', kind: 'barrier', x: 34, z: 55, width: 0.9, length: 4.0, height: 1.05, yaw: 1.57 },
      ...makeBarrierLine('tmd_top', -64, -56, -24, -56, 4.8),
    ],
  },
  {
    id: 'coastal_seawall',
    index: 11,
    name: 'Coastal Seawall S-Bend',
    subtitle: 'Elevated Breakwater · Offset Reverse Berth',
    difficulty: 'Challenging',
    description:
      'Traverse the raised coastal breakwater causeway, weave through the crane-pad chicanes, and reverse-park between parked port trailers.',
    boundsRadius: 140,
    environmentTint: 'coastal',
    startPos: { x: -58, z: 50, yaw: 0 },
    target: {
      x: 50,
      z: -48,
      yaw: -Math.PI * 0.5,
      width: 4.6,
      length: 17.5,
      requireReverse: true,
      label: 'Seawall Berth B11 · Reverse',
    },
    pads: [
      { x: -58, y: 0, z: 46, width: 22, length: 32, yaw: 0 },
      { x: -6, y: 4.8, z: -2, width: 30, length: 28, yaw: 0 },
      { x: 40, y: 1.6, z: -48, width: 48, length: 30, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -58, y: 0, z: 56, width: 11.5 },
        { x: -56, y: 0.8, z: 20, width: 11 },
        { x: -34, y: 3.4, z: 0, width: 10.8 },
        { x: -6, y: 4.8, z: -2, width: 11.5 },
        { x: 18, y: 3.8, z: -24, width: 10.8 },
        { x: 24, y: 1.6, z: -48, width: 12 },
        { x: 44, y: 1.6, z: -48, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'cs_c1', kind: 'container', x: -38, z: 16, width: 2.6, length: 11, height: 2.9, yaw: 0.7, color: '#1d4e73' },
      { id: 'cs_c2', kind: 'container', x: -12, z: -16, width: 2.6, length: 11, height: 2.9, yaw: 1.5, color: '#b93829' },
      { id: 'cs_c3', kind: 'container', x: 6, z: 10, width: 2.6, length: 11, height: 2.9, yaw: 0.3, color: '#2e6b4e' },
      { id: 'cs_b1', kind: 'barrier', x: 8, z: -34, width: 0.9, length: 4.2, height: 1.05, yaw: 0.4 },
      { id: 'cs_pt1', kind: 'parked_trailer', x: 50, z: -53.2, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'cs_pt2', kind: 'parked_trailer', x: 50, z: -42.8, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'cs_cn1', kind: 'cone', x: -24, z: -12, width: 0.6, length: 0.6, height: 0.85, yaw: 0 },
      { id: 'cs_cn2', kind: 'cone', x: 24, z: -36, width: 0.6, length: 0.6, height: 0.85, yaw: 0 },
      ...makeBarrierLine('cs_wall', -69, 52, -69, 18, 4.8),
      ...makeBarrierLine('cs_bay', 20, -64, 62, -64, 4.8),
    ],
  },
  {
    id: 'megahub_doubleback',
    index: 12,
    name: 'Mega-Hub Double-Back',
    subtitle: '13% Logistics Deck · Column Slalom & Reverse',
    difficulty: 'Expert',
    description:
      'Climb the 13% east logistics ramp, thread the elevated deck support columns, descend the tight hairpin, and reverse-slot into Bay B12.',
    boundsRadius: 144,
    environmentTint: 'terminal',
    startPos: { x: 54, z: 52, yaw: Math.PI },
    target: {
      x: -50,
      z: -48,
      yaw: 0, // Facing south (+Z) toward the apron while backing north (-Z) into dock
      width: 4.6,
      length: 17.5,
      requireReverse: true,
      label: 'Hub Express Bay B12 · Reverse',
    },
    pads: [
      { x: 54, y: 0, z: 48, width: 24, length: 32, yaw: 0 },
      { x: 0, y: 9.8, z: -26, width: 42, length: 28, yaw: 0 },
      { x: -46, y: 1.4, z: -42, width: 38, length: 48, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: 54, y: 0, z: 58, width: 11.5 },
        { x: 54, y: 1.2, z: 24, width: 11 },
        { x: 40, y: 6.8, z: -12, width: 10.5 },
        { x: 12, y: 9.8, z: -28, width: 11.5 },
        { x: -16, y: 9.8, z: -24, width: 11.5 },
        { x: -34, y: 5.4, z: 4, width: 10.5 },
        { x: -48, y: 1.4, z: -22, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'mh_p1', kind: 'pillar', x: 16, z: -16, width: 1.8, length: 1.8, height: 5.0, yaw: 0 },
      { id: 'mh_p2', kind: 'pillar', x: -2, z: -36, width: 1.8, length: 1.8, height: 5.0, yaw: 0 },
      { id: 'mh_p3', kind: 'pillar', x: -18, z: -14, width: 1.8, length: 1.8, height: 5.0, yaw: 0 },
      { id: 'mh_c1', kind: 'container', x: 34, z: 12, width: 2.6, length: 11, height: 2.9, yaw: 0.2, color: '#b8761c' },
      { id: 'mh_c2', kind: 'container', x: -20, z: 10, width: 2.6, length: 11, height: 2.9, yaw: 1.3, color: '#1d4e73' },
      { id: 'mh_pt1', kind: 'parked_trailer', x: -55.2, z: -48, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'mh_pt2', kind: 'parked_trailer', x: -44.8, z: -48, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      ...makeBarrierLine('mh_b1', 2, -16, -24, -16, 4.8),
      ...makeBarrierLine('mh_east', 66, 52, 66, 16, 4.8),
    ],
  },
  {
    id: 'glacier_hairpins',
    index: 13,
    name: 'Glacier Pass Hairpins',
    subtitle: '±13% Alpine Switchbacks · Rock Gates',
    difficulty: 'Expert',
    description:
      'Battle steep alternating uphill and downhill mountain switchbacks through narrow granite gates and park at the high lookout bay.',
    boundsRadius: 146,
    environmentTint: 'alpine',
    startPos: { x: -58, z: -50, yaw: 0 },
    target: {
      x: 56,
      z: 48,
      yaw: 0,
      width: 4.7,
      length: 17.8,
      requireReverse: false,
      label: 'Glacier Lookout Bay B13',
    },
    pads: [
      { x: -58, y: 0, z: -46, width: 24, length: 32, yaw: 0 },
      { x: 0, y: 10.6, z: 0, width: 28, length: 28, yaw: 0 },
      { x: 56, y: 7.4, z: 48, width: 26, length: 32, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -58, y: 0, z: -56, width: 11 },
        { x: -56, y: 1.0, z: -18, width: 10.5 },
        { x: -32, y: 6.4, z: 16, width: 10.2 },
        { x: -4, y: 10.6, z: 4, width: 11 },
        { x: 10, y: 7.2, z: -26, width: 10.2 },
        { x: 42, y: 3.6, z: -22, width: 10.5 },
        { x: 56, y: 6.8, z: 16, width: 11 },
        { x: 56, y: 7.4, z: 54, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'gh_r1', kind: 'boulder', x: -44, z: 4, width: 4.2, length: 4.0, height: 2.8, yaw: 0.4 },
      { id: 'gh_r2', kind: 'boulder', x: -16, z: 20, width: 4.4, length: 4.2, height: 2.9, yaw: 1.1 },
      { id: 'gh_r3', kind: 'boulder', x: 24, z: -4, width: 4.6, length: 4.4, height: 3.0, yaw: 0.7 },
      { id: 'gh_r4', kind: 'boulder', x: 38, z: -38, width: 4.2, length: 4.0, height: 2.8, yaw: 0.2 },
      ...makeBarrierLine('gh_b1', -24, -8, -14, -28, 4.6),
      ...makeBarrierLine('gh_b2', 44, 0, 44, 24, 4.8),
      { id: 'gh_g1', kind: 'barrier', x: 49, z: 34, width: 0.9, length: 4.0, height: 1.05, yaw: 0 },
      { id: 'gh_g2', kind: 'barrier', x: 63, z: 34, width: 0.9, length: 4.0, height: 1.05, yaw: 0 },
    ],
  },
  {
    id: 'redrock_rim_traverse',
    index: 14,
    name: 'Redrock Rim Traverse',
    subtitle: 'Blind Ridge Crest · Canyon Berth',
    difficulty: 'Expert',
    description:
      'Haul across the undulating redrock ridge road with blind hill crests and tight boulder chicanes into the far canyon freight berth.',
    boundsRadius: 148,
    environmentTint: 'ridge',
    startPos: { x: -60, z: 48, yaw: Math.PI * 0.5 },
    target: {
      x: 54,
      z: -48,
      yaw: Math.PI * 0.5,
      width: 4.7,
      length: 17.8,
      requireReverse: false,
      label: 'Canyon Rim Berth B14',
    },
    pads: [
      { x: -56, y: 0, z: 48, width: 32, length: 22, yaw: 0 },
      { x: 0, y: 9.6, z: 8, width: 28, length: 26, yaw: 0 },
      { x: 52, y: 5.2, z: -48, width: 34, length: 24, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -68, y: 0, z: 48, width: 11 },
        { x: -32, y: 1.6, z: 48, width: 10.5 },
        { x: -16, y: 6.4, z: 22, width: 10.2 },
        { x: 0, y: 9.6, z: 8, width: 11 },
        { x: 26, y: 7.4, z: 16, width: 10.2 },
        { x: 46, y: 4.0, z: -8, width: 10.2 },
        { x: 24, y: 5.2, z: -38, width: 10.5 },
        { x: 42, y: 5.2, z: -48, width: 11.5 },
        { x: 64, y: 5.2, z: -48, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'rr_r1', kind: 'boulder', x: -28, z: 32, width: 4.0, length: 4.0, height: 2.8, yaw: 0.5 },
      { id: 'rr_r2', kind: 'boulder', x: 14, z: 24, width: 4.2, length: 4.0, height: 2.9, yaw: 1.0 },
      { id: 'rr_r3', kind: 'boulder', x: 28, z: -12, width: 4.4, length: 4.2, height: 3.0, yaw: 0.3 },
      { id: 'rr_r4', kind: 'boulder', x: 42, z: -28, width: 3.8, length: 3.8, height: 2.6, yaw: 0.8 },
      { id: 'rr_c1', kind: 'container', x: -8, z: -6, width: 2.6, length: 10, height: 2.9, yaw: 0.9, color: '#b93829' },
      { id: 'rr_pt1', kind: 'parked_trailer', x: 54, z: -54.6, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'rr_pt2', kind: 'parked_trailer', x: 54, z: -41.4, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      ...makeBarrierLine('rr_b1', 4, -36, 20, -52, 4.6),
    ],
  },
  {
    id: 'kingpin_gauntlet',
    index: 15,
    name: 'Kingpin Gauntlet Finale',
    subtitle: '14% Ridge & Valley · Slalom + 90° Reverse Pocket',
    difficulty: 'Master',
    description:
      'The ultimate test: climb a 14% ridge ramp, plunge into a boulder-lined valley dip, slalom depot columns, and jackknife-reverse into Bay B15.',
    boundsRadius: 150,
    environmentTint: 'ridge',
    startPos: { x: -62, z: -52, yaw: 0 },
    target: {
      x: 56,
      z: 52,
      yaw: -Math.PI * 0.5, // Facing west (-X) while backing east (+X) into Bay B15
      width: 4.5,
      length: 17.5,
      requireReverse: true,
      label: 'Master Pocket B15 · Reverse',
    },
    pads: [
      { x: -62, y: 0, z: -48, width: 24, length: 32, yaw: 0 },
      { x: 0, y: 4.2, z: 2, width: 32, length: 28, yaw: 0 },
      { x: 44, y: 10.8, z: 48, width: 48, length: 34, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -62, y: 0, z: -58, width: 11 },
        { x: -60, y: 1.2, z: -22, width: 10.5 },
        { x: -40, y: 8.6, z: 8, width: 10.2 },
        { x: -16, y: 7.4, z: 24, width: 10.2 },
        { x: 0, y: 4.2, z: 2, width: 11 },
        { x: 18, y: 6.4, z: -22, width: 10.2 },
        { x: 48, y: 9.8, z: -12, width: 10.2 },
        { x: 32, y: 10.8, z: 36, width: 11 },
        { x: 44, y: 10.8, z: 52, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'kg_r1', kind: 'boulder', x: -50, z: -4, width: 4.0, length: 3.8, height: 2.7, yaw: 0.4 },
      { id: 'kg_r2', kind: 'boulder', x: -24, z: 4, width: 4.2, length: 4.0, height: 2.8, yaw: 1.2 },
      { id: 'kg_r3', kind: 'boulder', x: 14, z: 16, width: 4.0, length: 4.0, height: 2.7, yaw: 0.7 },
      { id: 'kg_r4', kind: 'boulder', x: 34, z: -16, width: 4.2, length: 4.0, height: 2.8, yaw: 0.2 },
      { id: 'kg_p1', kind: 'pillar', x: -6, z: 10, width: 1.8, length: 1.8, height: 4.8, yaw: 0 },
      { id: 'kg_p2', kind: 'pillar', x: 8, z: -6, width: 1.8, length: 1.8, height: 4.8, yaw: 0 },
      { id: 'kg_c1', kind: 'container', x: 22, z: 42, width: 2.6, length: 10, height: 2.9, yaw: 0.1, color: '#1d4e73' },
      { id: 'kg_pt1', kind: 'parked_trailer', x: 56, z: 46.8, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'kg_pt2', kind: 'parked_trailer', x: 56, z: 57.2, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      ...makeBarrierLine('kg_b1', 54, 4, 52, 24, 4.6),
    ],
  },
  {
    id: 'midnight_container_pier',
    index: 16,
    name: 'Midnight Container Pier',
    subtitle: 'Night Port · Illuminated Crane Lanes',
    difficulty: 'Technical',
    description:
      'Navigate the floodlit midnight harbor terminal, crest the quay overpass on headlight beams, and thread the container stacks into Berth B16.',
    boundsRadius: 140,
    environmentTint: 'night_port',
    startPos: { x: -48, z: -42, yaw: 0 },
    target: {
      x: 44,
      z: -42,
      yaw: Math.PI,
      width: 4.8,
      length: 18.4,
      requireReverse: false,
      label: 'Night Pier Berth B16',
    },
    pads: [
      { x: -48, y: 0, z: -38, width: 26, length: 34, yaw: 0 },
      { x: -6, y: 4.2, z: 22, width: 28, length: 24, yaw: 0 },
      { x: 44, y: 0, z: -38, width: 32, length: 34, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -48, y: 0, z: -52, width: 11.5 },
        { x: -46, y: 0.6, z: -12, width: 11 },
        { x: -24, y: 4.2, z: 20, width: 11 },
        { x: 10, y: 4.2, z: 20, width: 11 },
        { x: 38, y: 0.8, z: -4, width: 11 },
        { x: 44, y: 0, z: -26, width: 11.5 },
        { x: 44, y: 0, z: -52, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'mcp_c1', kind: 'container', x: -34, z: -6, width: 2.6, length: 12, height: 2.9, yaw: 0.12, color: '#1d4e73' },
      { id: 'mcp_c2', kind: 'container', x: -58, z: -2, width: 2.6, length: 12, height: 2.9, yaw: 0.05, color: '#b93829' },
      { id: 'mcp_c3', kind: 'container', x: -6, z: 7, width: 11, length: 2.6, height: 2.9, yaw: 0, color: '#b8761c' },
      { id: 'mcp_c4', kind: 'container', x: 24, z: 8, width: 2.6, length: 11, height: 2.9, yaw: -0.45, color: '#2e6b4e' },
      { id: 'mcp_pt1', kind: 'parked_trailer', x: 37.5, z: -42, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI },
      { id: 'mcp_pt2', kind: 'parked_trailer', x: 50.5, z: -42, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI },
      { id: 'mcp_cn1', kind: 'cone', x: 39.2, z: -25, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
      { id: 'mcp_cn2', kind: 'cone', x: 48.8, z: -25, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
      ...makeBarrierLine('mcp_b1', 8, 32, -22, 32, 4.6),
      ...makeBarrierLine('mcp_w', -61, -50, -61, -18, 4.8),
    ],
  },
  {
    id: 'nocturnal_quarry_descent',
    index: 17,
    name: 'Nocturnal Quarry Descent',
    subtitle: 'Night Mountain · -11% Floodlit Switchbacks',
    difficulty: 'Challenging',
    description:
      'Descend from the high moonlit quarry shelf down -11% hairpin curves guided by roadside reflectors and settle smoothly into Pit Bay B17.',
    boundsRadius: 144,
    environmentTint: 'night_mountain',
    startPos: { x: -54, z: 44, yaw: Math.PI * 0.5 },
    target: {
      x: 48,
      z: -44,
      yaw: Math.PI * 0.5,
      width: 4.7,
      length: 18.0,
      requireReverse: false,
      label: 'Quarry Pit Bay B17',
    },
    pads: [
      { x: -50, y: 9.8, z: 44, width: 32, length: 24, yaw: 0 },
      { x: -2, y: 4.8, z: -2, width: 28, length: 24, yaw: 0 },
      { x: 46, y: 0, z: -44, width: 34, length: 26, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -62, y: 9.8, z: 44, width: 11 },
        { x: -24, y: 9.2, z: 44, width: 10.8 },
        { x: 16, y: 7.4, z: 26, width: 10.5 },
        { x: -4, y: 4.8, z: -2, width: 11 },
        { x: -34, y: 2.2, z: -26, width: 10.5 },
        { x: 10, y: 0.4, z: -44, width: 11 },
        { x: 56, y: 0, z: -44, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'nqd_r1', kind: 'boulder', x: -8, z: 22, width: 4.2, length: 4.0, height: 2.8, yaw: 0.4 },
      { id: 'nqd_r2', kind: 'boulder', x: 26, z: 12, width: 4.4, length: 4.2, height: 2.9, yaw: 1.0 },
      { id: 'nqd_r3', kind: 'boulder', x: -18, z: -16, width: 4.0, length: 4.0, height: 2.7, yaw: 0.7 },
      { id: 'nqd_r4', kind: 'boulder', x: 18, z: -24, width: 4.2, length: 3.8, height: 2.8, yaw: 0.2 },
      ...makeBarrierLine('nqd_b1', 28, 34, 28, 16, 4.6),
      ...makeBarrierLine('nqd_b2', -44, -14, -44, -36, 4.6),
      { id: 'nqd_pt1', kind: 'parked_trailer', x: 48, z: -50.6, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'nqd_pt2', kind: 'parked_trailer', x: 48, z: -37.4, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
    ],
  },
  {
    id: 'night_express_bdouble',
    index: 18,
    name: 'Night Express B-Double Hub',
    subtitle: 'Night Port · Sweeping Long-Rig Loop',
    difficulty: 'Expert',
    description:
      'Haul heavy nocturnal freight across wide sweeping harbor viaduct curves and reverse-check your alignment inside extra-long Bay B18.',
    boundsRadius: 146,
    environmentTint: 'night_port',
    startPos: { x: -56, z: -46, yaw: 0 },
    target: {
      x: 50,
      z: 42,
      yaw: Math.PI,
      width: 5.0,
      length: 23.5,
      requireReverse: false,
      label: 'Express Night Bay B18',
    },
    pads: [
      { x: -56, y: 0, z: -42, width: 28, length: 36, yaw: 0 },
      { x: -4, y: 4.6, z: 36, width: 32, length: 26, yaw: 0 },
      { x: 50, y: 0, z: 42, width: 32, length: 40, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -56, y: 0, z: -58, width: 12 },
        { x: -56, y: 0.6, z: -12, width: 11.8 },
        { x: -42, y: 3.6, z: 26, width: 11.5 },
        { x: -4, y: 4.6, z: 36, width: 11.5 },
        { x: 24, y: 2.4, z: 8, width: 11.5 },
        { x: 50, y: 0, z: 8, width: 11.8 },
        { x: 50, y: 0, z: 58, width: 12.5 },
      ],
    ],
    obstacles: [
      { id: 'neb_c1', kind: 'container', x: -42, z: -4, width: 2.6, length: 12, height: 2.9, yaw: 0.15, color: '#b93829' },
      { id: 'neb_c2', kind: 'container', x: -16, z: 18, width: 12, length: 2.6, height: 2.9, yaw: 0.25, color: '#1d4e73' },
      { id: 'neb_p1', kind: 'pillar', x: 10, z: 22, width: 1.8, length: 1.8, height: 4.8, yaw: 0 },
      { id: 'neb_p2', kind: 'pillar', x: 36, z: 22, width: 1.8, length: 1.8, height: 4.8, yaw: 0 },
      { id: 'neb_c3', kind: 'container', x: 64, z: 24, width: 2.6, length: 12, height: 2.9, yaw: 0, color: '#2e6b4e' },
      { id: 'neb_pt1', kind: 'parked_trailer', x: 43.2, z: 42, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI },
      { id: 'neb_pt2', kind: 'parked_trailer', x: 56.8, z: 42, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI },
      ...makeBarrierLine('neb_b1', -26, 49, 10, 49, 4.8),
      ...makeBarrierLine('neb_w', -70, -50, -70, -14, 4.8),
    ],
  },
  {
    id: 'moonlight_summit_hairpins',
    index: 19,
    name: 'Moonlight Summit Hairpins',
    subtitle: 'Night Mountain · +13% Pass & 90° Reverse Pocket',
    difficulty: 'Master',
    description:
      'Climb the steep starlit mountain pass on twin headlights, drop through the rocky saddle, and back blind under yard floodlights into Bay B19.',
    boundsRadius: 148,
    environmentTint: 'night_mountain',
    startPos: { x: -58, z: -50, yaw: 0 },
    target: {
      x: 54,
      z: 48,
      yaw: -Math.PI * 0.5,
      width: 4.6,
      length: 17.8,
      requireReverse: true,
      label: 'Summit Pocket B19 · Reverse',
    },
    pads: [
      { x: -58, y: 0, z: -46, width: 24, length: 32, yaw: 0 },
      { x: -4, y: 9.4, z: 4, width: 30, length: 28, yaw: 0 },
      { x: 44, y: 6.4, z: 46, width: 46, length: 34, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -58, y: 0, z: -58, width: 11 },
        { x: -56, y: 1.4, z: -18, width: 10.6 },
        { x: -34, y: 7.2, z: 14, width: 10.4 },
        { x: -4, y: 9.4, z: 4, width: 11 },
        { x: 18, y: 5.2, z: -22, width: 10.4 },
        { x: 46, y: 4.6, z: -8, width: 10.6 },
        { x: 32, y: 6.4, z: 36, width: 11.2 },
        { x: 44, y: 6.4, z: 48, width: 12 },
      ],
    ],
    obstacles: [
      { id: 'msh_r1', kind: 'boulder', x: -46, z: 2, width: 4.2, length: 4.0, height: 2.8, yaw: 0.4 },
      { id: 'msh_r2', kind: 'boulder', x: -18, z: 18, width: 4.2, length: 4.2, height: 2.9, yaw: 1.1 },
      { id: 'msh_r3', kind: 'boulder', x: 8, z: -10, width: 4.0, length: 4.0, height: 2.7, yaw: 0.6 },
      { id: 'msh_r4', kind: 'boulder', x: 34, z: -24, width: 4.2, length: 4.0, height: 2.8, yaw: 0.2 },
      { id: 'msh_pt1', kind: 'parked_trailer', x: 54, z: 41.8, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'msh_pt2', kind: 'parked_trailer', x: 54, z: 54.2, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      ...makeBarrierLine('msh_b1', 54, 4, 54, 24, 4.6),
      { id: 'msh_cn1', kind: 'cone', x: 42, z: 42.5, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
      { id: 'msh_cn2', kind: 'cone', x: 42, z: 53.5, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
    ],
  },
  {
    id: 'grand_proving_grounds',
    index: 20,
    name: 'Grand Freight Proving Grounds',
    subtitle: 'Expanded Play Zone · High-Speed Loop & Yards',
    difficulty: 'Standard',
    description:
      'Explore the massive multi-zone proving district: sweep down the perimeter straight, weave concrete barrier chicanes across open freight aprons, and berth at East Gate B20.',
    boundsRadius: 158,
    environmentTint: 'terminal',
    startPos: { x: -102, z: 82, yaw: 0 },
    target: {
      x: 98,
      z: -74,
      yaw: Math.PI * 0.5,
      width: 5.2,
      length: 23.5,
      requireReverse: false,
      label: 'Proving Gate B20',
    },
    pads: [
      { x: -100, y: 0, z: 78, width: 34, length: 40, yaw: 0 },
      { x: -24, y: 1.5, z: -26, width: 52, length: 42, yaw: 0 },
      { x: 42, y: 3.6, z: 48, width: 44, length: 36, yaw: 0 },
      { x: 94, y: 1.0, z: -74, width: 44, length: 36, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -102, y: 0, z: 92, width: 13 },
        { x: -102, y: 0, z: 24, width: 12.5 },
        { x: -72, y: 1.0, z: -32, width: 12.5 },
        { x: -24, y: 1.5, z: -26, width: 13 },
        { x: 18, y: 2.8, z: 16, width: 12.5 },
        { x: 42, y: 3.6, z: 48, width: 12.5 },
        { x: 86, y: 2.4, z: 10, width: 12.5 },
        { x: 76, y: 1.0, z: -74, width: 13 },
        { x: 108, y: 1.0, z: -74, width: 13 },
      ],
    ],
    obstacles: [
      ...makeBarrierLine('gpg_west', -116, 94, -116, 22, 4.6),
      ...makeBarrierLine('gpg_south', -86, 98, -10, 98, 4.8),
      ...makeBarrierLine('gpg_mid1', -50, 2, -18, 2, 4.6),
      ...makeBarrierLine('gpg_mid2', 20, 66, 62, 66, 4.6),
      ...makeBarrierLine('gpg_east', 112, -52, 112, 14, 4.8),
      { id: 'gpg_c1', kind: 'container', x: -38, z: -42, width: 2.6, length: 12, height: 2.9, yaw: Math.PI * 0.5, color: '#1d4e73' },
      { id: 'gpg_c2', kind: 'container', x: -6, z: -42, width: 2.6, length: 12, height: 2.9, yaw: Math.PI * 0.5, color: '#b93829' },
      { id: 'gpg_c3', kind: 'container', x: 56, z: 30, width: 2.6, length: 12, height: 2.9, yaw: 0.25, color: '#2e6b4e' },
      { id: 'gpg_p1', kind: 'pillar', x: 24, z: 44, width: 1.8, length: 1.8, height: 5.0, yaw: 0 },
      { id: 'gpg_pt1', kind: 'parked_trailer', x: 96, z: -83, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'gpg_pt2', kind: 'parked_trailer', x: 96, z: -65, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'gpg_cn1', kind: 'cone', x: 74, z: -80, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
      { id: 'gpg_cn2', kind: 'cone', x: 74, z: -68, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
    ],
  },
  {
    id: 'megaport_district',
    index: 21,
    name: 'Mega-Port Container District',
    subtitle: 'Expanded Play Zone · Twin Quays & Reverse Slip',
    difficulty: 'Technical',
    description:
      'Cross the sprawling coastal container district along concrete breakwater lanes, thread twin gantry yards, and reverse into Quay Slip B21.',
    boundsRadius: 152,
    environmentTint: 'coastal',
    startPos: { x: -98, z: -80, yaw: Math.PI * 0.5 },
    target: {
      x: 92,
      z: 76,
      yaw: 0,
      width: 4.8,
      length: 19.0,
      requireReverse: true,
      label: 'Quay Slip B21 · Reverse',
    },
    pads: [
      { x: -94, y: 0, z: -80, width: 38, length: 28, yaw: 0 },
      { x: 0, y: 3.2, z: -48, width: 42, length: 30, yaw: 0 },
      { x: -16, y: 2.4, z: 34, width: 44, length: 32, yaw: 0 },
      { x: 86, y: 0.5, z: 62, width: 46, length: 50, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -108, y: 0, z: -80, width: 12.5 },
        { x: -56, y: 1.0, z: -78, width: 12 },
        { x: -8, y: 3.2, z: -48, width: 12 },
        { x: 46, y: 3.0, z: -26, width: 12 },
        { x: 32, y: 2.6, z: 22, width: 12 },
        { x: -16, y: 2.4, z: 34, width: 12.5 },
        { x: 34, y: 1.0, z: 58, width: 12.5 },
        { x: 92, y: 0.5, z: 48, width: 13 },
      ],
    ],
    obstacles: [
      ...makeBarrierLine('mpd_n', -108, -94, -52, -94, 4.6),
      ...makeBarrierLine('mpd_b1', -18, -62, 22, -62, 4.6),
      ...makeBarrierLine('mpd_b2', 60, -34, 60, 12, 4.6),
      ...makeBarrierLine('mpd_b3', -38, 18, -38, 48, 4.6),
      ...makeBarrierLine('mpd_e', 108, 36, 108, 86, 4.8),
      { id: 'mpd_c1', kind: 'container', x: -58, z: -60, width: 2.6, length: 12, height: 2.9, yaw: 0.25, color: '#b93829' },
      { id: 'mpd_c2', kind: 'container', x: 16, z: -28, width: 2.6, length: 12, height: 2.9, yaw: 1.4, color: '#1d4e73' },
      { id: 'mpd_c3', kind: 'container', x: 2, z: 58, width: 12, length: 2.6, height: 2.9, yaw: 0, color: '#2e6b4e' },
      { id: 'mpd_pt1', kind: 'parked_trailer', x: 86.2, z: 76, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
      { id: 'mpd_pt2', kind: 'parked_trailer', x: 97.8, z: 76, width: 2.6, length: 12.2, height: 3.6, yaw: 0 },
    ],
  },
  {
    id: 'midnight_alpine_grand_pass',
    index: 22,
    name: 'Midnight Alpine Grand Pass',
    subtitle: 'Expanded Play Zone · Long Floodlit Hairpins',
    difficulty: 'Master',
    description:
      'Tackle the long starlit mountain valley highway across elevated guardrails, sweeping boulder switchbacks, and a floodlit 90° summit pocket.',
    boundsRadius: 158,
    environmentTint: 'night_mountain',
    startPos: { x: -102, z: -78, yaw: 0 },
    target: {
      x: 96,
      z: 82,
      yaw: -Math.PI * 0.5,
      width: 4.7,
      length: 18.2,
      requireReverse: true,
      label: 'Grand Summit B22 · Reverse',
    },
    pads: [
      { x: -102, y: 0, z: -74, width: 28, length: 36, yaw: 0 },
      { x: -18, y: 8.4, z: 48, width: 36, length: 30, yaw: 0 },
      { x: 42, y: 5.4, z: -38, width: 34, length: 28, yaw: 0 },
      { x: 86, y: 10.6, z: 80, width: 52, length: 38, yaw: 0 },
    ],
    roadSpines: [
      [
        { x: -102, y: 0, z: -90, width: 12 },
        { x: -98, y: 1.6, z: -20, width: 11.5 },
        { x: -68, y: 6.8, z: 38, width: 11.5 },
        { x: -18, y: 8.4, z: 48, width: 12 },
        { x: 18, y: 6.2, z: 2, width: 11.5 },
        { x: 42, y: 5.4, z: -38, width: 12 },
        { x: 86, y: 8.6, z: 14, width: 11.5 },
        { x: 74, y: 10.6, z: 80, width: 12.5 },
      ],
    ],
    obstacles: [
      ...makeBarrierLine('mag_w', -114, -64, -114, -16, 4.8),
      ...makeBarrierLine('mag_top', -42, 64, 8, 64, 4.8),
      ...makeBarrierLine('mag_val', 22, -54, 62, -54, 4.8),
      ...makeBarrierLine('mag_east', 102, -4, 102, 42, 4.8),
      { id: 'mag_r1', kind: 'boulder', x: -73, z: 18, width: 4.8, length: 4.5, height: 3.1, yaw: 0.4 },
      { id: 'mag_r2', kind: 'boulder', x: -4, z: 24, width: 4.6, length: 4.4, height: 3.0, yaw: 1.1 },
      { id: 'mag_r3', kind: 'boulder', x: 58, z: -12, width: 4.8, length: 4.4, height: 3.1, yaw: 0.6 },
      { id: 'mag_pt1', kind: 'parked_trailer', x: 96, z: 75.5, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'mag_pt2', kind: 'parked_trailer', x: 96, z: 88.5, width: 2.6, length: 12.2, height: 3.6, yaw: Math.PI * 0.5 },
      { id: 'mag_cn1', kind: 'cone', x: 82, z: 76, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
      { id: 'mag_cn2', kind: 'cone', x: 82, z: 88, width: 0.7, length: 0.7, height: 0.85, yaw: 0 },
    ],
  },
];
