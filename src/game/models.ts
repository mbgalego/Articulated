import * as THREE from 'three';
import { createCabLiveryTexture, createTrailerDecalTexture } from './liveries';
import {
  DOUBLE_TRAILER_SPECS,
  TRACTOR_CATALOG,
  TRAILER_CATALOG,
  TRAILER_SPECS,
  TRUCK_SPECS,
} from './rigSpecs';
import { ProceduralTextures } from './textures';
import { LiveryDef, ObstacleDef, TractorId, TrailerId } from './types';

export { TRACTOR_CATALOG, TRAILER_CATALOG };

export interface TractorModelRefs {
  root: THREE.Group;
  steerLeft: THREE.Group;
  steerRight: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLights: THREE.MeshStandardMaterial;
  reverseLights: THREE.MeshStandardMaterial;
  exhaustTips: THREE.Vector3[];
  paintMaterials: THREE.MeshStandardMaterial[];
  lowerBuildupMaterials: THREE.MeshStandardMaterial[];
  roofBuildupMaterials: THREE.MeshStandardMaterial[];
  decalTextures: THREE.Texture[];
}

export interface LiquidVisualRefs {
  uniforms: {
    uSloshX: { value: number };
    uSloshZ: { value: number };
    uFillHeight: { value: number };
    uVatDepth: { value: number };
    uTime: { value: number };
    uAgitation: { value: number };
    uViscosity: { value: number };
  };
  gaugeFillMesh: THREE.Mesh;
  gaugeMat: THREE.MeshStandardMaterial;
  vatDepthM: number;
  initialFillRatio: number;
  splashColorHex: number;
  vatHalfWidthM: number;
  vatHalfLengthM: number;
  vatFloorY: number;
  tubCenterZ: number;
}

export interface TrailerModelRefs {
  root: THREE.Group;
  wheels: THREE.Object3D[];
  brakeLights: THREE.MeshStandardMaterial;
  reverseLights: THREE.MeshStandardMaterial;
  paintMaterials: THREE.MeshStandardMaterial[];
  decalMaterials: THREE.MeshStandardMaterial[];
  lowerBuildupMaterials: THREE.MeshStandardMaterial[];
  roofBuildupMaterials: THREE.MeshStandardMaterial[];
  decalTextures: THREE.Texture[];
  liquidRefs?: LiquidVisualRefs;
  secondRoot?: THREE.Group;
  secondWheels?: THREE.Object3D[];
  secondBrakeLights?: THREE.MeshStandardMaterial;
  secondReverseLights?: THREE.MeshStandardMaterial;
  secondPaintMaterials?: THREE.MeshStandardMaterial[];
  secondDecalMaterials?: THREE.MeshStandardMaterial[];
  secondDecalTextures?: THREE.Texture[];
}

function normalizeExtrudeCabUVs(geo: THREE.BufferGeometry): void {
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const spanZ = Math.max(0.01, box.max.z - box.min.z);
  const spanY = Math.max(0.01, box.max.y - box.min.y);
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const y = pos.getY(i);
    const u = (z - box.min.z) / spanZ;
    // Flip V for canvas top-to-bottom alignment
    const v = (y - box.min.y) / spanY;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
}

interface WheelKit {
  tireSingleGeo: THREE.BufferGeometry;
  tireDualGeo: THREE.BufferGeometry;
  steerRimGeo: THREE.BufferGeometry;
  dualRimGeo: THREE.BufferGeometry;
  brakeDrumGeo: THREE.BufferGeometry;
  lugRingGeo: THREE.BufferGeometry;
  steerHubGeo: THREE.BufferGeometry;
  driveHubGeo: THREE.BufferGeometry;
  tireMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  drumMat: THREE.MeshStandardMaterial;
  hubMat: THREE.MeshStandardMaterial;
  lugMat: THREE.MeshStandardMaterial;
}

function buildTireLatheGeometry(halfW: number, radius = 0.52): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.285, -halfW * 0.86),
    new THREE.Vector2(0.345, -halfW * 0.97),
    new THREE.Vector2(0.425, -halfW),
    new THREE.Vector2(0.495, -halfW * 0.93),
    new THREE.Vector2(radius, -halfW * 0.76),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius, halfW * 0.76),
    new THREE.Vector2(0.495, halfW * 0.93),
    new THREE.Vector2(0.425, halfW),
    new THREE.Vector2(0.345, halfW * 0.97),
    new THREE.Vector2(0.285, halfW * 0.86),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

function buildSteerRimGeometry(halfW: number): THREE.BufferGeometry {
  // Trace outer lip -> inner lug face -> center cap so normals face +X
  const pts = [
    new THREE.Vector2(0.294, halfW * 0.82),
    new THREE.Vector2(0.294, halfW * 0.92),
    new THREE.Vector2(0.262, halfW * 0.92),
    new THREE.Vector2(0.242, halfW * 0.44),
    new THREE.Vector2(0.145, halfW * 0.44),
    new THREE.Vector2(0.125, halfW * 0.66),
    new THREE.Vector2(0.01, halfW * 0.66),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

function buildDualRimGeometry(halfW: number): THREE.BufferGeometry {
  // Deep concave outer dual rim dish facing +X
  const pts = [
    new THREE.Vector2(0.294, halfW * 0.78),
    new THREE.Vector2(0.294, halfW * 0.91),
    new THREE.Vector2(0.262, halfW * 0.91),
    new THREE.Vector2(0.236, halfW * 0.25),
    new THREE.Vector2(0.195, -halfW * 0.22),
    new THREE.Vector2(0.13, -halfW * 0.26),
    new THREE.Vector2(0.01, -halfW * 0.26),
  ];
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateZ(-Math.PI / 2);
  return geo;
}

function buildLugRingGeometry(lugRadius: number, xOffset: number): THREE.BufferGeometry {
  // Single tiny cylinder template used per lug nut or baked ring — we use a compact CylinderGeometry per lug
  // Actually let's bake 10 hexagonal lug studs into one merged BufferGeometry for zero draw-call bloat!
  const count = 10;
  const stud = new THREE.CylinderGeometry(0.017, 0.019, 0.042, 6);
  stud.rotateZ(-Math.PI / 2);

  const posArr: number[] = [];
  const normArr: number[] = [];
  const uvArr: number[] = [];
  const idxArr: number[] = [];

  const sPos = stud.attributes.position;
  const sNorm = stud.attributes.normal;
  const sUv = stud.attributes.uv;
  const sIdx = stud.index!;

  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const cy = Math.cos(a) * lugRadius;
    const cz = Math.sin(a) * lugRadius;
    const baseVertex = posArr.length / 3;

    for (let v = 0; v < sPos.count; v++) {
      posArr.push(sPos.getX(v) + xOffset, sPos.getY(v) + cy, sPos.getZ(v) + cz);
      normArr.push(sNorm.getX(v), sNorm.getY(v), sNorm.getZ(v));
      uvArr.push(sUv.getX(v), sUv.getY(v));
    }
    for (let k = 0; k < sIdx.count; k++) {
      idxArr.push(baseVertex + sIdx.getX(k));
    }
  }
  stud.dispose();

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
  merged.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  merged.setIndex(idxArr);
  return merged;
}

function createWheelKit(
  textures: ProceduralTextures,
  darkRims: boolean,
): WheelKit {
  const halfSingle = 0.185;
  const halfDual = 0.145;

  const steerHubGeo = new THREE.CylinderGeometry(0.095, 0.115, 0.09, 16);
  steerHubGeo.rotateZ(-Math.PI / 2);

  const driveHubGeo = new THREE.CylinderGeometry(0.088, 0.118, 0.16, 16);
  driveHubGeo.rotateZ(-Math.PI / 2);

  const brakeDrumGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.14, 18);
  brakeDrumGeo.rotateZ(-Math.PI / 2);

  return {
    tireSingleGeo: buildTireLatheGeometry(halfSingle, 0.52),
    tireDualGeo: buildTireLatheGeometry(halfDual, 0.52),
    steerRimGeo: buildSteerRimGeometry(halfSingle),
    dualRimGeo: buildDualRimGeometry(halfDual),
    brakeDrumGeo,
    lugRingGeo: buildLugRingGeometry(0.18, 0.082),
    steerHubGeo,
    driveHubGeo,
    tireMat: new THREE.MeshStandardMaterial({
      map: textures.tireTread,
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.06,
    }),
    rimMat: new THREE.MeshStandardMaterial({
      color: darkRims ? 0x475569 : 0xd8dfe8,
      roughness: darkRims ? 0.42 : 0.18,
      metalness: darkRims ? 0.72 : 0.92,
    }),
    drumMat: new THREE.MeshStandardMaterial({
      color: 0x1e242c,
      roughness: 0.78,
      metalness: 0.55,
    }),
    hubMat: new THREE.MeshStandardMaterial({
      color: darkRims ? 0x1e293b : 0x334155,
      roughness: 0.36,
      metalness: 0.78,
    }),
    lugMat: new THREE.MeshStandardMaterial({
      color: darkRims ? 0x94a3b8 : 0xe2e8f0,
      roughness: 0.22,
      metalness: 0.94,
    }),
  };
}

function createWheelAssembly(
  kit: WheelKit,
  isDual: boolean,
  side: -1 | 1,
  wheelCollector: THREE.Mesh[],
): THREE.Group {
  const group = new THREE.Group();

  if (isDual) {
    const innerOff = -side * 0.165;
    const outerOff = side * 0.165;

    const innerTire = new THREE.Mesh(kit.tireDualGeo, kit.tireMat);
    innerTire.position.x = innerOff;
    innerTire.castShadow = true;
    innerTire.receiveShadow = true;
    group.add(innerTire);
    wheelCollector.push(innerTire);

    const innerDrum = new THREE.Mesh(kit.brakeDrumGeo, kit.drumMat);
    innerDrum.position.x = -side * 0.06;
    innerTire.add(innerDrum);

    const outerTire = new THREE.Mesh(kit.tireDualGeo, kit.tireMat);
    outerTire.position.x = outerOff;
    outerTire.castShadow = true;
    outerTire.receiveShadow = true;
    group.add(outerTire);
    wheelCollector.push(outerTire);

    const rim = new THREE.Mesh(kit.dualRimGeo, kit.rimMat);
    if (side < 0) rim.rotation.y = Math.PI;
    outerTire.add(rim);

    const drum = new THREE.Mesh(kit.brakeDrumGeo, kit.drumMat);
    drum.position.x = -side * 0.12;
    outerTire.add(drum);

    const hub = new THREE.Mesh(kit.driveHubGeo, kit.hubMat);
    if (side < 0) hub.rotation.y = Math.PI;
    hub.position.x = side * 0.025;
    outerTire.add(hub);

    const lugs = new THREE.Mesh(kit.lugRingGeo, kit.lugMat);
    if (side < 0) {
      lugs.rotation.y = Math.PI;
      lugs.position.x = 0.115;
    } else {
      lugs.position.x = -0.115;
    }
    outerTire.add(lugs);
  } else {
    const tire = new THREE.Mesh(kit.tireSingleGeo, kit.tireMat);
    tire.castShadow = true;
    tire.receiveShadow = true;
    group.add(tire);
    wheelCollector.push(tire);

    const rim = new THREE.Mesh(kit.steerRimGeo, kit.rimMat);
    if (side < 0) rim.rotation.y = Math.PI;
    tire.add(rim);

    const drum = new THREE.Mesh(kit.brakeDrumGeo, kit.drumMat);
    drum.position.x = -side * 0.09;
    tire.add(drum);

    const hub = new THREE.Mesh(kit.steerHubGeo, kit.hubMat);
    if (side < 0) hub.rotation.y = Math.PI;
    hub.position.x = side * 0.135;
    tire.add(hub);

    const lugs = new THREE.Mesh(kit.lugRingGeo, kit.lugMat);
    if (side < 0) lugs.rotation.y = Math.PI;
    tire.add(lugs);
  }

  return group;
}

function addSharedTractorChassis(
  root: THREE.Group,
  textures: ProceduralTextures,
  wheels: THREE.Mesh[],
  darkRims: boolean,
): {
  chassisMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  brakeLights: THREE.MeshStandardMaterial;
  reverseLights: THREE.MeshStandardMaterial;
  steerLeft: THREE.Group;
  steerRight: THREE.Group;
  wheelKit: WheelKit;
  lowerBuildupMaterials: THREE.MeshStandardMaterial[];
} {
  const wheelKit = createWheelKit(textures, darkRims);

  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x1b2028,
    roughness: 0.72,
    metalness: 0.48,
  });
  const darkRubberMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.9,
    metalness: 0.05,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.12,
    metalness: 0.95,
  });
  const amberTailMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: 0xb45309,
    emissiveIntensity: 0.35,
    roughness: 0.25,
  });
  const brakeLights = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 0.25,
    roughness: 0.25,
  });
  const reverseLights = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: 0xffffff,
    emissiveIntensity: 0.05,
    roughness: 0.2,
  });

  // Twin steel C-channel chassis frame rails
  const railGeo = new THREE.BoxGeometry(0.18, 0.28, 7.15);
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, chassisMat);
    rail.position.set(side * 0.46, 0.82, 2.38);
    rail.castShadow = true;
    root.add(rail);
  }

  // Transverse frame crossmembers
  const crossGeo = new THREE.BoxGeometry(0.76, 0.16, 0.16);
  for (const cz of [-1.1, 0.0, 1.35, 2.9, 4.6]) {
    const cross = new THREE.Mesh(crossGeo, chassisMat);
    cross.position.set(0, 0.8, cz);
    root.add(cross);
  }

  // Driveshaft + dual differential housings
  const driveshaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.065, 4.1, 10),
    chassisMat,
  );
  driveshaft.rotation.x = Math.PI / 2;
  driveshaft.position.set(0, 0.64, 1.4);
  root.add(driveshaft);

  for (const zOff of [-0.68, 0.68]) {
    const axleTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.095, 0.095, 1.92, 10),
      chassisMat,
    );
    axleTube.rotation.z = Math.PI / 2;
    axleTube.position.set(0, 0.52, zOff);
    root.add(axleTube);

    const diffHousing = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 10),
      chassisMat,
    );
    diffHousing.position.set(0, 0.52, zOff);
    root.add(diffHousing);

    // Air-suspension springs
    for (const side of [-1, 1]) {
      const airBag = new THREE.Mesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.26, 10),
        darkRubberMat,
      );
      airBag.position.set(side * 0.46, 0.68, zOff);
      root.add(airBag);
    }
  }

  // Front steer axle beam
  const frontAxle = new THREE.Mesh(
    new THREE.BoxGeometry(1.94, 0.1, 0.12),
    chassisMat,
  );
  frontAxle.position.set(0, 0.5, TRUCK_SPECS.wheelbase);
  root.add(frontAxle);

  // Dual compressed-air brake tanks tucked along inner chassis
  const airTankGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.92, 12);
  airTankGeo.rotateX(Math.PI / 2);
  for (const side of [-1, 1]) {
    const airTank = new THREE.Mesh(airTankGeo, chassisMat);
    airTank.position.set(side * 0.64, 0.72, 1.55);
    root.add(airTank);
  }

  // Catwalk deck with serrated tread look & pogo-stick coiled air/electric hoses
  const rearDeck = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.07, 2.5),
    chromeMat,
  );
  rearDeck.position.set(0, 0.97, 0.35);
  root.add(rearDeck);

  // Pogo stick + coiled red/blue air & electrical Suzi lines
  const pogo = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.03, 1.1, 8),
    chromeMat,
  );
  pogo.position.set(0, 1.52, 1.48);
  root.add(pogo);

  const hoseColors = [0xdc2626, 0x2563eb, 0x18181b];
  hoseColors.forEach((hex, idx) => {
    const hoseMat = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.45,
      metalness: 0.15,
    });
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3((idx - 1) * 0.1, 2.04, 1.52),
      new THREE.Vector3((idx - 1) * 0.16, 1.45, 1.15),
      new THREE.Vector3((idx - 1) * 0.12, 1.24, 0.78),
    ]);
    const hoseGeo = new THREE.TubeGeometry(curve, 12, 0.024, 6, false);
    root.add(new THREE.Mesh(hoseGeo, hoseMat));
  });

  // Quarter fenders ahead of rear drive wheels + rear mudflaps behind tandem
  for (const side of [-1, 1]) {
    const qFender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 0.56, 12, 1, true, Math.PI * 0.1, Math.PI * 0.42),
      chromeMat,
    );
    qFender.rotation.z = Math.PI / 2;
    qFender.position.set(side * 0.98, 0.62, 0.92);
    root.add(qFender);

    const flapBracket = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.07, 0.08),
      chromeMat,
    );
    flapBracket.position.set(side * 0.98, 0.88, -1.24);
    root.add(flapBracket);

    const mudFlap = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.58, 0.04),
      darkRubberMat,
    );
    mudFlap.position.set(side * 0.98, 0.57, -1.24);
    root.add(mudFlap);
  }

  // Visible 5th-Wheel Saddle, Tapered Ramps & Kingpin Lock Plate at z = kingpinOffset (+0.45m)
  const fifthWheelGroup = new THREE.Group();
  fifthWheelGroup.position.set(0, 1.06, TRUCK_SPECS.kingpinOffset);
  const saddleBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.98, 0.14, 0.92),
    chassisMat,
  );
  fifthWheelGroup.add(saddleBase);

  const releaseHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.02, 0.46, 8),
    chromeMat,
  );
  releaseHandle.rotation.z = Math.PI / 2;
  releaseHandle.position.set(0.62, 0.04, 0.05);
  fifthWheelGroup.add(releaseHandle);

  const plateShape = new THREE.Shape();
  plateShape.absarc(0, 0, 0.56, 0.38, Math.PI * 2 - 0.38, false);
  plateShape.lineTo(0.14, 0);
  plateShape.lineTo(0.56 * Math.cos(0.38), 0.56 * Math.sin(0.38));
  const plateGeo = new THREE.ExtrudeGeometry(plateShape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  plateGeo.rotateX(Math.PI / 2);
  plateGeo.rotateY(-Math.PI / 2);
  const plateMesh = new THREE.Mesh(plateGeo, chromeMat);
  plateMesh.position.y = 0.15;
  fifthWheelGroup.add(plateMesh);
  root.add(fifthWheelGroup);

  // Rear Multi-Chamber Taillight Clusters + DOT Reflective Strip
  const tailBar = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.2, 0.14),
    chassisMat,
  );
  tailBar.position.set(0, 0.8, -1.2);
  root.add(tailBar);

  for (const side of [-1, 1]) {
    const turn = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.12, 0.06),
      amberTailMat,
    );
    turn.position.set(side * 0.96, 0.8, -1.27);
    root.add(turn);

    const bl = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.12, 0.06),
      brakeLights,
    );
    bl.position.set(side * 0.72, 0.8, -1.27);
    root.add(bl);

    const rl = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.12, 0.06),
      reverseLights,
    );
    rl.position.set(side * 0.45, 0.8, -1.27);
    root.add(rl);
  }

  // Steerable Front Wheels + Rear Dual Drive Wheels
  const steerLeft = new THREE.Group();
  steerLeft.position.set(1.06, 0.52, TRUCK_SPECS.wheelbase);
  steerLeft.add(createWheelAssembly(wheelKit, false, 1, wheels));
  root.add(steerLeft);

  const steerRight = new THREE.Group();
  steerRight.position.set(-1.06, 0.52, TRUCK_SPECS.wheelbase);
  steerRight.add(createWheelAssembly(wheelKit, false, -1, wheels));
  root.add(steerRight);

  for (const zOff of [-0.68, 0.68]) {
    for (const side of [-1, 1] as const) {
      const rearWheel = createWheelAssembly(wheelKit, true, side, wheels);
      rearWheel.position.set(side * 0.98, 0.52, zOff);
      root.add(rearWheel);
    }
  }

  return {
    chassisMat,
    chromeMat,
    brakeLights,
    reverseLights,
    steerLeft,
    steerRight,
    wheelKit,
    lowerBuildupMaterials: [chassisMat, darkRubberMat, wheelKit.tireMat, wheelKit.drumMat, wheelKit.hubMat],
  };
}

export function createTractorModel(
  id: TractorId,
  textures: ProceduralTextures,
  livery?: LiveryDef,
  maxAnisotropy = 4,
): TractorModelRefs {
  const root = new THREE.Group();
  const wheels: THREE.Mesh[] = [];
  const darkRims = id === 'heavy_offroad';
  const decalTextures: THREE.Texture[] = [];

  const {
    chassisMat,
    chromeMat,
    brakeLights,
    reverseLights,
    steerLeft,
    steerRight,
    lowerBuildupMaterials,
  } = addSharedTractorChassis(root, textures, wheels, darkRims);

  const liveryTex = livery ? createCabLiveryTexture(livery, maxAnisotropy) : null;
  if (liveryTex) decalTextures.push(liveryTex);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.06,
    metalness: 0.18,
    clearcoat: 1.0,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.95,
    roughness: 0.22,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    emissive: 0xfef08a,
    emissiveIntensity: 1.5,
    roughness: 0.12,
  });

  if (id === 'cabover') {
    // 2. EuroCab Aero (Flat-nose COE)
    const cabPaintMat = new THREE.MeshPhysicalMaterial({
      map: liveryTex ?? textures.cabEuroAero,
      roughness: livery?.roughness ?? 0.22,
      metalness: livery?.metallic ?? 0.38,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
    });
    const skirtColor = livery
      ? new THREE.Color(livery.baseColor).multiplyScalar(0.62)
      : new THREE.Color(0x1e3a8a);
    const skirtMat = new THREE.MeshStandardMaterial({
      color: skirtColor,
      roughness: 0.45,
      metalness: 0.3,
    });
    lowerBuildupMaterials.push(skirtMat);

    const profile = new THREE.Shape();
    profile.moveTo(2.45, 0.95);
    profile.lineTo(2.45, 3.55);
    profile.lineTo(3.55, 3.74);
    profile.lineTo(5.15, 3.52);
    profile.lineTo(5.52, 2.25);
    profile.lineTo(5.58, 1.05);
    profile.lineTo(2.45, 0.95);

    const cabGeo = new THREE.ExtrudeGeometry(profile, {
      depth: 2.26,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.07,
      bevelSegments: 3,
    });
    cabGeo.translate(0, 0, -1.13);
    cabGeo.rotateY(-Math.PI / 2);
    normalizeExtrudeCabUVs(cabGeo);

    const cabMesh = new THREE.Mesh(cabGeo, cabPaintMat);
    cabMesh.castShadow = true;
    cabMesh.receiveShadow = true;
    root.add(cabMesh);

    // Sculpted Roof Aero Deflector & Side Cab Extenders
    const aeroRoof = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.34, 1.35),
      cabPaintMat,
    );
    aeroRoof.position.set(0, 3.76, 3.22);
    aeroRoof.rotation.x = 0.22;
    aeroRoof.castShadow = true;
    root.add(aeroRoof);

    // Panoramic Windshield + Sun Visor + Dual Wipers
    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(2.14, 0.98, 0.14),
      glassMat,
    );
    windshield.position.set(0, 2.78, 5.42);
    windshield.rotation.x = -0.26;
    root.add(windshield);

    const sunVisor = new THREE.Mesh(
      new THREE.BoxGeometry(2.26, 0.18, 0.28),
      chassisMat,
    );
    sunVisor.position.set(0, 3.36, 5.42);
    sunVisor.rotation.x = 0.34;
    root.add(sunVisor);

    for (const wx of [-0.46, 0.46]) {
      const wiper = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.54, 0.04),
        chassisMat,
      );
      wiper.position.set(wx, 2.52, 5.51);
      wiper.rotation.set(-0.26, 0, -0.35);
      root.add(wiper);
    }

    const sideWin = new THREE.Mesh(
      new THREE.BoxGeometry(2.44, 0.72, 1.15),
      glassMat,
    );
    sideWin.position.set(0, 2.86, 4.45);
    root.add(sideWin);

    // Multi-slat European Aero Grille + Chrome Badge Trim + Bumper
    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(1.82, 0.78, 0.12),
      chassisMat,
    );
    grille.position.set(0, 1.66, 5.6);
    root.add(grille);

    for (let s = 0; s < 4; s++) {
      const slat = new THREE.Mesh(
        new THREE.BoxGeometry(1.66, 0.055, 0.15),
        chromeMat,
      );
      slat.position.set(0, 1.38 + s * 0.18, 5.62);
      root.add(slat);
    }

    const bumper = new THREE.Mesh(
      new THREE.BoxGeometry(2.48, 0.36, 0.3),
      skirtMat,
    );
    bumper.position.set(0, 0.88, 5.63);
    bumper.castShadow = true;
    root.add(bumper);

    // Kerb Mirror above passenger door
    const kerbMirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.16, 0.14),
      chassisMat,
    );
    kerbMirror.position.set(-1.32, 3.34, 5.18);
    root.add(kerbMirror);

    // Headlight Bezels, DRLs, Boarding Steps, Side Skirts & Mirrors
    for (const side of [-1, 1]) {
      const hlBezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.22, 0.1),
        chassisMat,
      );
      hlBezel.position.set(side * 0.92, 1.24, 5.62);
      root.add(hlBezel);

      const hl = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.15, 0.08),
        headlightMat,
      );
      hl.position.set(side * 0.92, 1.24, 5.66);
      root.add(hl);

      const cornerAmber = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.15, 0.08),
        amberMat,
      );
      cornerAmber.position.set(side * 1.15, 1.24, 5.63);
      root.add(cornerAmber);

      // Fog lamp in bumper
      const fog = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.1, 0.06),
        headlightMat,
      );
      fog.position.set(side * 0.9, 0.86, 5.77);
      root.add(fog);

      // Cab side fairing extender behind cab
      const sideExtender = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 2.38, 0.42),
        cabPaintMat,
      );
      sideExtender.position.set(side * 1.16, 2.32, 2.26);
      root.add(sideExtender);

      // Boarding step recess & grab bar
      for (const stepY of [0.95, 1.25]) {
        const step = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.04, 0.56),
          chromeMat,
        );
        step.position.set(side * 1.19, stepY, 4.92);
        root.add(step);
      }

      const skirt = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.56, 2.55),
        skirtMat,
      );
      skirt.position.set(side * 1.12, 0.82, 2.7);
      skirt.castShadow = true;
      root.add(skirt);

      const mirrorArm = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.05, 0.06),
        chassisMat,
      );
      mirrorArm.position.set(side * 1.32, 2.95, 5.05);
      root.add(mirrorArm);

      const mirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.54, 0.2),
        chassisMat,
      );
      mirror.position.set(side * 1.46, 2.75, 5.05);
      mirror.castShadow = true;
      root.add(mirror);
    }

    // Roof Spotter Lamps & Amber Markers
    for (const x of [-0.72, -0.26, 0.26, 0.72]) {
      const cl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.1), amberMat);
      cl.position.set(x, 3.62, 5.1);
      root.add(cl);
    }

    // Dual Exhaust Stacks with Heat Shields
    const exhaustGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.2, 10);
    const shieldGeo = new THREE.CylinderGeometry(0.11, 0.11, 1.35, 10, 1, true, -Math.PI * 0.4, Math.PI * 0.8);
    for (const side of [-1, 1]) {
      const ex = new THREE.Mesh(exhaustGeo, chromeMat);
      ex.position.set(side * 0.96, 2.2, 2.34);
      root.add(ex);

      const shield = new THREE.Mesh(shieldGeo, chromeMat);
      shield.position.set(side * 0.96, 2.1, 2.34);
      root.add(shield);
    }

    return {
      root,
      steerLeft,
      steerRight,
      wheels,
      brakeLights,
      reverseLights,
      exhaustTips: [
        new THREE.Vector3(0.96, 3.35, 2.34),
        new THREE.Vector3(-0.96, 3.35, 2.34),
      ],
      paintMaterials: [cabPaintMat],
      lowerBuildupMaterials,
      roofBuildupMaterials: [cabPaintMat],
      decalTextures,
    };
  }

  if (id === 'heavy_offroad') {
    // 3. Outback Heavy Hauler (Armored Quarry / Mining Tractor)
    const cabPaintMat = new THREE.MeshStandardMaterial({
      map: liveryTex ?? textures.cabHeavyOffroad,
      roughness: livery?.roughness ?? 0.52,
      metalness: livery?.metallic ?? 0.25,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x27272a,
      roughness: 0.62,
      metalness: 0.72,
    });
    lowerBuildupMaterials.push(steelMat);

    const profile = new THREE.Shape();
    profile.moveTo(1.9, 0.95);
    profile.lineTo(1.9, 3.22);
    profile.lineTo(3.35, 3.22);
    profile.lineTo(3.72, 2.32);
    profile.lineTo(5.85, 2.22);
    profile.lineTo(5.96, 1.1);
    profile.lineTo(1.9, 0.95);

    const cabGeo = new THREE.ExtrudeGeometry(profile, {
      depth: 2.22,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    cabGeo.translate(0, 0, -1.11);
    cabGeo.rotateY(-Math.PI / 2);
    normalizeExtrudeCabUVs(cabGeo);

    const cabMesh = new THREE.Mesh(cabGeo, cabPaintMat);
    cabMesh.castShadow = true;
    cabMesh.receiveShadow = true;
    root.add(cabMesh);

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 0.68, 0.14),
      glassMat,
    );
    windshield.position.set(0, 2.75, 3.6);
    windshield.rotation.x = -0.32;
    root.add(windshield);

    const sunVisor = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.16, 0.3),
      steelMat,
    );
    sunVisor.position.set(0, 3.16, 3.55);
    sunVisor.rotation.x = 0.26;
    root.add(sunVisor);

    const sideWin = new THREE.Mesh(
      new THREE.BoxGeometry(2.36, 0.58, 0.88),
      glassMat,
    );
    sideWin.position.set(0, 2.76, 2.7);
    root.add(sideWin);

    // Heavy Bull-Bar Front Bumper + Under-Skid Plate + Tow Shackles
    const bullBumper = new THREE.Mesh(
      new THREE.BoxGeometry(2.58, 0.44, 0.44),
      steelMat,
    );
    bullBumper.position.set(0, 0.92, 6.12);
    bullBumper.castShadow = true;
    root.add(bullBumper);

    const skidPlate = new THREE.Mesh(
      new THREE.BoxGeometry(1.72, 0.08, 0.68),
      steelMat,
    );
    skidPlate.position.set(0, 0.64, 5.92);
    skidPlate.rotation.x = -0.45;
    root.add(skidPlate);

    for (const sx of [-0.56, 0.56]) {
      const shackle = new THREE.Mesh(
        new THREE.TorusGeometry(0.085, 0.025, 8, 14),
        amberMat,
      );
      shackle.position.set(sx, 0.84, 6.35);
      root.add(shackle);
    }

    const guardTop = new THREE.Mesh(
      new THREE.BoxGeometry(2.16, 0.1, 0.1),
      steelMat,
    );
    guardTop.position.set(0, 1.98, 6.24);
    root.add(guardTop);

    const guardMid = new THREE.Mesh(
      new THREE.BoxGeometry(2.16, 0.08, 0.08),
      steelMat,
    );
    guardMid.position.set(0, 1.54, 6.24);
    root.add(guardMid);

    for (const x of [-0.98, -0.42, 0.42, 0.98]) {
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.98, 0.08),
        steelMat,
      );
      bar.position.set(x, 1.54, 6.24);
      root.add(bar);
    }

    // 4 Auxiliary Off-Road Rally Lamps on Bull-Bar
    const auxPodGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.1, 14);
    auxPodGeo.rotateX(Math.PI / 2);
    for (const ax of [-0.62, -0.22, 0.22, 0.62]) {
      const pod = new THREE.Mesh(auxPodGeo, steelMat);
      pod.position.set(ax, 1.66, 6.24);
      root.add(pod);
      const lens = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.085, 0.02, 12),
        headlightMat,
      );
      lens.rotation.x = Math.PI / 2;
      lens.position.set(ax, 1.66, 6.29);
      root.add(lens);
    }

    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(1.66, 0.88, 0.1),
      steelMat,
    );
    grille.position.set(0, 1.62, 6.01);
    root.add(grille);

    // Roof Amber Beacon Bar + ROPS Headache Rack behind cab
    const beaconBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 0.14, 0.26),
      steelMat,
    );
    beaconBar.position.set(0, 3.31, 2.85);
    root.add(beaconBar);
    for (const bx of [-0.52, 0, 0.52]) {
      const pod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.13, 0.16, 12),
        amberMat,
      );
      pod.position.set(bx, 3.44, 2.85);
      root.add(pod);
    }

    const rackFrame = new THREE.Mesh(
      new THREE.BoxGeometry(2.14, 1.48, 0.16),
      steelMat,
    );
    rackFrame.position.set(0, 2.28, 1.72);
    rackFrame.castShadow = true;
    root.add(rackFrame);

    // Twin Snorkel Intakes + Pre-Cleaner Caps + Armored Stacks + Steps + Fuel Tanks
    const snorkelGeo = new THREE.CylinderGeometry(0.11, 0.11, 2.35, 10);
    const preCleanGeo = new THREE.CylinderGeometry(0.17, 0.12, 0.16, 12);
    for (const side of [-1, 1]) {
      const snk = new THREE.Mesh(snorkelGeo, steelMat);
      snk.position.set(side * 1.18, 2.35, 3.45);
      snk.castShadow = true;
      root.add(snk);

      const cap = new THREE.Mesh(preCleanGeo, steelMat);
      cap.position.set(side * 1.18, 3.55, 3.45);
      root.add(cap);

      const stack = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, 2.45, 10),
        steelMat,
      );
      stack.position.set(side * 1.14, 2.45, 1.78);
      stack.castShadow = true;
      root.add(stack);

      const shield = new THREE.Mesh(
        new THREE.CylinderGeometry(0.135, 0.135, 1.35, 10, 1, true, -Math.PI * 0.45, Math.PI * 0.9),
        chromeMat,
      );
      shield.position.set(side * 1.14, 2.28, 1.78);
      root.add(shield);

      const hlBezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.24, 0.1),
        steelMat,
      );
      hlBezel.position.set(side * 0.96, 1.32, 5.99);
      root.add(hlBezel);

      const hl = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.18, 0.08),
        headlightMat,
      );
      hl.position.set(side * 0.96, 1.32, 6.02);
      root.add(hl);

      const tank = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.55, 1.55),
        steelMat,
      );
      tank.position.set(side * 0.95, 0.82, 2.45);
      root.add(tank);

      // Diamond plate boarding steps
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.06, 0.72),
        chromeMat,
      );
      step.position.set(side * 1.16, 1.08, 2.75);
      root.add(step);

      const fender = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.22, 1.55),
        steelMat,
      );
      fender.position.set(side * 1.04, 1.18, TRUCK_SPECS.wheelbase);
      root.add(fender);

      const mirrorArm = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.05, 0.05),
        steelMat,
      );
      mirrorArm.position.set(side * 1.3, 2.78, 3.35);
      root.add(mirrorArm);

      const mirror = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.46, 0.16),
        steelMat,
      );
      mirror.position.set(side * 1.44, 2.66, 3.35);
      root.add(mirror);
    }

    return {
      root,
      steerLeft,
      steerRight,
      wheels,
      brakeLights,
      reverseLights,
      exhaustTips: [
        new THREE.Vector3(1.14, 3.72, 1.78),
        new THREE.Vector3(-1.14, 3.72, 1.78),
      ],
      paintMaterials: [cabPaintMat],
      lowerBuildupMaterials,
      roofBuildupMaterials: [cabPaintMat],
      decalTextures,
    };
  }

  // 1. Default: Titan Long-Nose
  const cabPaintMat = new THREE.MeshPhysicalMaterial({
    map: liveryTex ?? textures.cabLongNose,
    roughness: livery?.roughness ?? 0.24,
    metalness: livery?.metallic ?? 0.35,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
  });

  const cabProfile = new THREE.Shape();
  cabProfile.moveTo(1.55, 0.95);
  cabProfile.lineTo(1.55, 3.25);
  cabProfile.lineTo(2.45, 3.48);
  cabProfile.lineTo(3.45, 3.42);
  cabProfile.lineTo(3.85, 2.42);
  cabProfile.lineTo(5.78, 2.18);
  cabProfile.lineTo(5.96, 1.85);
  cabProfile.lineTo(5.96, 1.02);
  cabProfile.lineTo(1.55, 0.95);

  const cabGeo = new THREE.ExtrudeGeometry(cabProfile, {
    depth: 2.24,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 3,
  });
  cabGeo.translate(0, 0, -1.12);
  cabGeo.rotateY(-Math.PI / 2);
  normalizeExtrudeCabUVs(cabGeo);

  const cabMesh = new THREE.Mesh(cabGeo, cabPaintMat);
  cabMesh.castShadow = true;
  cabMesh.receiveShadow = true;
  root.add(cabMesh);

  const windshield = new THREE.Mesh(
    new THREE.BoxGeometry(2.05, 0.72, 0.14),
    glassMat,
  );
  windshield.position.set(0, 2.86, 3.68);
  windshield.rotation.x = -0.36;
  root.add(windshield);

  // Chrome Sun Visor + Dual Windshield Wipers
  const sunVisor = new THREE.Mesh(
    new THREE.BoxGeometry(2.26, 0.18, 0.34),
    chromeMat,
  );
  sunVisor.position.set(0, 3.3, 3.62);
  sunVisor.rotation.x = 0.28;
  root.add(sunVisor);

  for (const wx of [-0.46, 0.46]) {
    const wiper = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, 0.48, 0.035),
      chassisMat,
    );
    wiper.position.set(wx, 2.66, 3.79);
    wiper.rotation.set(-0.36, 0, -0.32);
    root.add(wiper);
  }

  const sideWin = new THREE.Mesh(
    new THREE.BoxGeometry(2.41, 0.62, 0.92),
    glassMat,
  );
  sideWin.position.set(0, 2.82, 3.05);
  root.add(sideWin);

  // Sleeper Bunk Side Windows
  const sleeperWin = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.42, 0.56),
    glassMat,
  );
  sleeperWin.position.set(0, 2.68, 2.02);
  root.add(sleeperWin);

  // Chrome Grille Surround + Vertical Slats + Bug Deflector
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(1.66, 0.92, 0.14),
    chromeMat,
  );
  grille.position.set(0, 1.56, 6.01);
  root.add(grille);

  const grilleInner = new THREE.Mesh(
    new THREE.BoxGeometry(1.48, 0.78, 0.15),
    chassisMat,
  );
  grilleInner.position.set(0, 1.56, 6.02);
  root.add(grilleInner);

  for (let i = -3; i <= 3; i++) {
    const slat = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.78, 0.17),
      chromeMat,
    );
    slat.position.set(i * 0.2, 1.56, 6.02);
    root.add(slat);
  }

  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 0.38, 0.34),
    chromeMat,
  );
  frontBumper.position.set(0, 0.84, 6.08);
  frontBumper.castShadow = true;
  root.add(frontBumper);

  const tankGeo = new THREE.CylinderGeometry(0.34, 0.34, 1.75, 16);
  tankGeo.rotateX(Math.PI / 2);
  const stackGeo = new THREE.CylinderGeometry(0.09, 0.09, 2.48, 12);
  const shieldGeo = new THREE.CylinderGeometry(0.125, 0.125, 1.38, 10, 1, true, -Math.PI * 0.42, Math.PI * 0.84);
  const fenderGeo = new THREE.BoxGeometry(0.46, 0.22, 1.5);

  for (const side of [-1, 1]) {
    // Headlight Bezel + Projector Lens + Corner Amber Turn Signal
    const hlBezel = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.24, 0.1),
      chromeMat,
    );
    hlBezel.position.set(side * 0.96, 1.24, 5.99);
    root.add(hlBezel);

    const hl = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.17, 0.08),
      headlightMat,
    );
    hl.position.set(side * 0.96, 1.24, 6.03);
    root.add(hl);

    const sideMarker = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.14, 0.16),
      amberMat,
    );
    sideMarker.position.set(side * 1.16, 1.24, 5.88);
    root.add(sideMarker);

    // Chrome Fuel Tank + 2 Mounting Straps + Boarding Step
    const tank = new THREE.Mesh(tankGeo, chromeMat);
    tank.position.set(side * 0.98, 0.78, 2.3);
    tank.castShadow = true;
    root.add(tank);

    for (const tz of [1.75, 2.85]) {
      const strap = new THREE.Mesh(
        new THREE.CylinderGeometry(0.355, 0.355, 0.06, 14),
        chassisMat,
      );
      strap.rotation.x = Math.PI / 2;
      strap.position.set(side * 0.98, 0.78, tz);
      root.add(strap);
    }

    const cabStep = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.05, 0.82),
      chromeMat,
    );
    cabStep.position.set(side * 1.22, 1.04, 2.95);
    root.add(cabStep);

    // Vertical Grab Bar behind door
    const grabBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1.12, 8),
      chromeMat,
    );
    grabBar.position.set(side * 1.21, 1.85, 2.55);
    root.add(grabBar);

    const bracket = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.06, 0.06),
      chromeMat,
    );
    bracket.position.set(side * 1.32, 2.75, 3.45);
    root.add(bracket);

    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.48, 0.18),
      chromeMat,
    );
    mirror.position.set(side * 1.48, 2.66, 3.45);
    mirror.castShadow = true;
    root.add(mirror);

    const stack = new THREE.Mesh(stackGeo, chromeMat);
    stack.position.set(side * 1.16, 2.46, 1.48);
    stack.castShadow = true;
    root.add(stack);

    const shield = new THREE.Mesh(shieldGeo, chromeMat);
    shield.position.set(side * 1.16, 2.25, 1.48);
    root.add(shield);

    const fender = new THREE.Mesh(fenderGeo, cabPaintMat);
    fender.position.set(side * 1.04, 1.18, TRUCK_SPECS.wheelbase);
    root.add(fender);

    // Roof Air Horns
    const horn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.025, 0.45, 10),
      chromeMat,
    );
    horn.rotation.x = Math.PI / 2;
    horn.position.set(side * 0.45, 3.55, 2.95);
    root.add(horn);
  }

  for (const x of [-0.72, -0.36, 0, 0.36, 0.72]) {
    const cl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.1), amberMat);
    cl.position.set(x, 3.52, 3.45);
    root.add(cl);
  }

  return {
    root,
    steerLeft,
    steerRight,
    wheels,
    brakeLights,
    reverseLights,
    exhaustTips: [
      new THREE.Vector3(1.16, 3.72, 1.48),
      new THREE.Vector3(-1.16, 3.72, 1.48),
    ],
    paintMaterials: [cabPaintMat],
    lowerBuildupMaterials,
    roofBuildupMaterials: [cabPaintMat],
    decalTextures,
  };
}

function addCargoBoxDetailing(
  target: THREE.Group,
  boxLen: number,
  boxCenterZ: number,
  rearZ: number,
  frontZ: number,
  steelMat: THREE.Material,
  chassisMat: THREE.Material,
  amberMat: THREE.Material,
  redMarkerMat: THREE.Material,
): void {
  // Top & bottom extruded aluminum rails + front corner caps
  const railGeo = new THREE.BoxGeometry(0.14, 0.14, boxLen + 0.04);
  const sillGeo = new THREE.BoxGeometry(0.1, 0.14, boxLen + 0.04);
  for (const side of [-1, 1]) {
    const topRail = new THREE.Mesh(railGeo, steelMat);
    topRail.position.set(side * 1.24, 3.92, boxCenterZ);
    target.add(topRail);

    const botSill = new THREE.Mesh(sillGeo, steelMat);
    botSill.position.set(side * 1.24, 1.24, boxCenterZ);
    target.add(botSill);

    // Front vertical aluminum corner posts
    const cornerPost = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 2.7, 10),
      steelMat,
    );
    cornerPost.position.set(side * 1.21, 2.58, frontZ - 0.04);
    target.add(cornerPost);

    // Side amber clearance markers (front, mid, rear)
    for (const mz of [frontZ - 0.45, boxCenterZ, rearZ + 0.45]) {
      const mLamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.06, 0.14),
        mz < boxCenterZ ? redMarkerMat : amberMat,
      );
      mLamp.position.set(side * 1.28, 1.28, mz);
      target.add(mLamp);
    }

    // Rear door hinges (4 per side)
    for (const hy of [1.55, 2.25, 2.95, 3.62]) {
      const hinge = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.08, 0.06),
        steelMat,
      );
      hinge.position.set(side * 1.18, hy, rearZ - 0.02);
      target.add(hinge);
    }
  }

  // Front air/electrical gladhand coupling box
  const gladBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.56, 0.28, 0.12),
    chassisMat,
  );
  gladBox.position.set(0, 1.56, frontZ + 0.04);
  target.add(gladBox);

  // Rear top header marker lights (3-light DOT cluster)
  for (const hx of [-0.22, 0, 0.22]) {
    const hLamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.06, 0.06),
      redMarkerMat,
    );
    hLamp.position.set(hx, 3.88, rearZ - 0.03);
    target.add(hLamp);
  }

  // Dual cam-lock door rods + latch handles + rubber dock bumpers
  for (const x of [-0.52, -0.18, 0.18, 0.52]) {
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 2.58, 8),
      steelMat,
    );
    rod.position.set(x, 2.58, rearZ - 0.03);
    target.add(rod);

    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.05, 0.05),
      chassisMat,
    );
    handle.position.set(x + 0.05, 1.72, rearZ - 0.05);
    target.add(handle);
  }

  for (const side of [-1, 1]) {
    const dockBumper = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.26, 0.1),
      chassisMat,
    );
    dockBumper.position.set(side * 1.12, 1.24, rearZ - 0.05);
    target.add(dockBumper);
  }
}

function addTrailerDecalPlanes(
  target: THREE.Group,
  length: number,
  height: number,
  centerY: number,
  centerZ: number,
  halfWidth: number,
  livery: LiveryDef | undefined,
  maxAnisotropy: number,
  decalMaterials: THREE.MeshStandardMaterial[],
  decalTextures: THREE.Texture[],
): void {
  if (!livery) return;
  const tex = createTrailerDecalTexture(livery, maxAnisotropy);
  decalTextures.push(tex);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.05,
    roughness: livery.roughness,
    metalness: livery.metallic,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  decalMaterials.push(mat);

  const geo = new THREE.PlaneGeometry(length * 0.92, height * 0.84);
  for (const side of [-1, 1]) {
    const plane = new THREE.Mesh(geo, mat);
    plane.position.set(side * (halfWidth + 0.015), centerY, centerZ);
    plane.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    target.add(plane);
  }
}

export function createTrailerModel(
  id: TrailerId,
  textures: ProceduralTextures,
  livery?: LiveryDef,
  secondLivery?: LiveryDef,
  maxAnisotropy = 4,
): TrailerModelRefs {
  const root = new THREE.Group();
  const wheels: THREE.Mesh[] = [];
  const wheelKit = createWheelKit(textures, false);

  const spec = TRAILER_SPECS[id] ?? TRAILER_SPECS.box_van;
  const kpZ = spec.axle.kingpinToAxleM;
  const frontOverhang = spec.axle.frontOverhangM;
  const rearOverhang = spec.axle.rearOverhangM;
  const totalLen = frontOverhang + kpZ + rearOverhang;
  const frontZ = kpZ + frontOverhang;
  const rearZ = -rearOverhang;
  const boxCenterZ = (frontZ + rearZ) * 0.5;

  const paintMaterials: THREE.MeshStandardMaterial[] = [];
  const decalMaterials: THREE.MeshStandardMaterial[] = [];
  const roofBuildupMaterials: THREE.MeshStandardMaterial[] = [];
  const decalTextures: THREE.Texture[] = [];

  const chassisMat = new THREE.MeshStandardMaterial({
    color: 0x1e242c,
    roughness: 0.72,
    metalness: 0.45,
  });
  const darkRubberMat = new THREE.MeshStandardMaterial({
    color: 0x111318,
    roughness: 0.9,
    metalness: 0.05,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.28,
    metalness: 0.85,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });
  const redMarkerMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xef4444,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });
  const brakeLights = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 0.25,
    roughness: 0.25,
  });
  const reverseLights = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    emissive: 0xffffff,
    emissiveIntensity: 0.05,
    roughness: 0.2,
  });

  const lowerBuildupMaterials: THREE.MeshStandardMaterial[] = [
    chassisMat,
    darkRubberMat,
    wheelKit.tireMat,
    wheelKit.drumMat,
    wheelKit.hubMat,
  ];

  if (id === 'double_van') {
    // B-Double Twin Articulated: Lead Semi-Trailer + Exposed 5th-Wheel Bridge + Pup Semi-Trailer
    const l1 = DOUBLE_TRAILER_SPECS.trailer1KingpinToAxle;
    const f1 = DOUBLE_TRAILER_SPECS.trailer1FrontOverhang;
    const h2 = DOUBLE_TRAILER_SPECS.hitch2OffsetBehindAxle;

    const leadBoxFrontZ = l1 + f1; // +6.75m
    const leadBoxRearZ = 0.45;
    const leadBoxLen = leadBoxFrontZ - leadBoxRearZ; // 6.30m
    const leadBoxCenterZ = (leadBoxFrontZ + leadBoxRearZ) * 0.5;

    const frameRearZ = -h2 - 0.72;
    const frameLen = leadBoxFrontZ - 0.35 - frameRearZ;
    const frameCenterZ = (leadBoxFrontZ - 0.35 + frameRearZ) * 0.5;

    const railGeo = new THREE.BoxGeometry(0.18, 0.22, frameLen);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, chassisMat);
      rail.position.set(side * 0.52, 1.05, frameCenterZ);
      rail.castShadow = true;
      root.add(rail);
    }
    for (let cz = frameRearZ + 0.5; cz < leadBoxFrontZ - 0.8; cz += 1.2) {
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(2.15, 0.12, 0.1),
        chassisMat,
      );
      cross.position.set(0, 1.12, cz);
      root.add(cross);
    }

    const apron1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.08, 1.5), steelMat);
    apron1.position.set(0, 1.21, l1);
    root.add(apron1);

    const pin1 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.28, 12), steelMat);
    pin1.position.set(0, 1.07, l1);
    root.add(pin1);

    const brace1 = new THREE.Mesh(
      new THREE.BoxGeometry(1.76, 0.07, 0.07),
      chassisMat,
    );
    brace1.position.set(0, 0.74, l1 - 1.75);
    root.add(brace1);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.64, 0.14), chassisMat);
      leg.position.set(side * 0.88, 0.82, l1 - 1.75);
      root.add(leg);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.3), steelMat);
      pad.position.set(side * 0.88, 0.5, l1 - 1.75);
      root.add(pad);

      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.54, 0.05), darkRubberMat);
      flap.position.set(side * 0.98, 0.58, -1.78);
      root.add(flap);

      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.06), brakeLights);
      bl.position.set(side * 0.86, 1.04, frameRearZ - 0.03);
      root.add(bl);
      const rl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.06), reverseLights);
      rl.position.set(side * 0.56, 1.04, frameRearZ - 0.03);
      root.add(rl);
    }

    for (const zOff of [-0.68, 0.68]) {
      const axleTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 1.9, 10),
        chassisMat,
      );
      axleTube.rotation.z = Math.PI / 2;
      axleTube.position.set(0, 0.52, zOff);
      root.add(axleTube);

      for (const side of [-1, 1] as const) {
        const wheel = createWheelAssembly(wheelKit, true, side, wheels);
        wheel.position.set(side * 0.98, 0.52, zOff);
        root.add(wheel);
      }
    }

    const bridgeDeck = new THREE.Mesh(
      new THREE.BoxGeometry(2.18, 0.08, 2.55),
      steelMat,
    );
    bridgeDeck.position.set(0, 1.13, -0.78);
    bridgeDeck.castShadow = true;
    bridgeDeck.receiveShadow = true;
    root.add(bridgeDeck);

    const fifthWheelBase2 = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.14, 1.05),
      chassisMat,
    );
    fifthWheelBase2.position.set(0, 1.16, -h2);
    root.add(fifthWheelBase2);

    const fifthWheelPlate2 = new THREE.Mesh(
      new THREE.CylinderGeometry(0.54, 0.58, 0.1, 20),
      steelMat,
    );
    fifthWheelPlate2.position.set(0, 1.22, -h2);
    root.add(fifthWheelPlate2);

    const bridgeBumper = new THREE.Mesh(
      new THREE.BoxGeometry(2.26, 0.14, 0.14),
      steelMat,
    );
    bridgeBumper.position.set(0, 0.72, frameRearZ - 0.04);
    root.add(bridgeBumper);

    const sideMat = new THREE.MeshStandardMaterial({
      map: textures.trailerSide,
      color: livery ? 0xf8fafc : 0xffffff,
      roughness: livery?.roughness ?? 0.42,
      metalness: livery?.metallic ?? 0.25,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.55,
      metalness: 0.2,
    });
    const rearMat = new THREE.MeshStandardMaterial({
      map: textures.trailerRear,
      roughness: 0.48,
      metalness: 0.25,
    });
    paintMaterials.push(sideMat);
    roofBuildupMaterials.push(roofMat);

    const leadBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.54, 2.68, leadBoxLen),
      [sideMat, sideMat, roofMat, chassisMat, roofMat, rearMat],
    );
    leadBox.position.set(0, 2.58, leadBoxCenterZ);
    leadBox.castShadow = true;
    leadBox.receiveShadow = true;
    root.add(leadBox);

    addTrailerDecalPlanes(
      root,
      leadBoxLen,
      2.68,
      2.58,
      leadBoxCenterZ,
      1.27,
      livery,
      maxAnisotropy,
      decalMaterials,
      decalTextures,
    );

    addCargoBoxDetailing(
      root,
      leadBoxLen,
      leadBoxCenterZ,
      leadBoxRearZ,
      leadBoxFrontZ,
      steelMat,
      chassisMat,
      amberMat,
      redMarkerMat,
    );

    const leadSkirtGeo = new THREE.BoxGeometry(0.06, 0.42, 3.1);
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(leadSkirtGeo, roofMat);
      skirt.position.set(side * 1.22, 0.84, 3.0);
      skirt.castShadow = true;
      root.add(skirt);
    }

    // Rear Pup Semi-Trailer (secondRoot)
    const secondRoot = new THREE.Group();
    const secondWheels: THREE.Mesh[] = [];
    const secondPaintMaterials: THREE.MeshStandardMaterial[] = [];
    const secondDecalMaterials: THREE.MeshStandardMaterial[] = [];
    const secondDecalTextures: THREE.Texture[] = [];

    const secondBrakeLights = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.25,
      roughness: 0.25,
    });
    const secondReverseLights = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      emissive: 0xffffff,
      emissiveIntensity: 0.05,
      roughness: 0.2,
    });

    const l2 = DOUBLE_TRAILER_SPECS.trailer2KingpinToAxle;
    const f2 = DOUBLE_TRAILER_SPECS.trailer2FrontOverhang;
    const r2 = DOUBLE_TRAILER_SPECS.trailer2RearOverhang;
    const pupLen = f2 + l2 + r2;
    const pupFrontZ = l2 + f2;
    const pupCenterZ = pupFrontZ - pupLen * 0.5;
    const pupRearZ = -r2;

    const pupFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 0.22, pupLen - 0.5),
      chassisMat,
    );
    pupFrame.position.set(0, 1.12, pupCenterZ);
    secondRoot.add(pupFrame);

    for (let cz = pupRearZ + 0.6; cz < pupFrontZ - 0.6; cz += 1.2) {
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(2.15, 0.12, 0.1),
        chassisMat,
      );
      cross.position.set(0, 1.18, cz);
      secondRoot.add(cross);
    }

    const apron2 = new THREE.Mesh(new THREE.BoxGeometry(2.16, 0.08, 1.45), steelMat);
    apron2.position.set(0, 1.24, l2);
    secondRoot.add(apron2);

    const pin2 = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.26, 12), steelMat);
    pin2.position.set(0, 1.1, l2);
    secondRoot.add(pin2);

    const brace2 = new THREE.Mesh(
      new THREE.BoxGeometry(1.72, 0.07, 0.07),
      chassisMat,
    );
    brace2.position.set(0, 0.74, l2 - 1.6);
    secondRoot.add(brace2);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.64, 0.14), chassisMat);
      leg.position.set(side * 0.86, 0.82, l2 - 1.6);
      secondRoot.add(leg);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.28), steelMat);
      pad.position.set(side * 0.86, 0.5, l2 - 1.6);
      secondRoot.add(pad);

      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.54, 0.05), darkRubberMat);
      flap.position.set(side * 0.98, 0.58, -1.16);
      secondRoot.add(flap);

      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.06), secondBrakeLights);
      bl.position.set(side * 0.94, 1.12, pupRearZ - 0.04);
      secondRoot.add(bl);

      const rl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.06), secondReverseLights);
      rl.position.set(side * 0.62, 1.12, pupRearZ - 0.04);
      secondRoot.add(rl);
    }

    const pupIcc = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.16, 0.16), steelMat);
    pupIcc.position.set(0, 0.62, pupRearZ - 0.05);
    pupIcc.castShadow = true;
    secondRoot.add(pupIcc);

    for (const zOff of [-0.68, 0.68]) {
      const axleTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 1.9, 10),
        chassisMat,
      );
      axleTube.rotation.z = Math.PI / 2;
      axleTube.position.set(0, 0.52, zOff);
      secondRoot.add(axleTube);

      for (const side of [-1, 1] as const) {
        const wheel = createWheelAssembly(wheelKit, true, side, secondWheels);
        wheel.position.set(side * 0.98, 0.52, zOff);
        secondRoot.add(wheel);
      }
    }

    const pupSideMat = new THREE.MeshStandardMaterial({
      map: textures.trailerSide,
      color: secondLivery || livery ? 0xf8fafc : 0xffffff,
      roughness: (secondLivery ?? livery)?.roughness ?? 0.42,
      metalness: (secondLivery ?? livery)?.metallic ?? 0.25,
    });
    secondPaintMaterials.push(pupSideMat);

    const pupBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.54, 2.7, pupLen),
      [pupSideMat, pupSideMat, roofMat, chassisMat, roofMat, rearMat],
    );
    pupBox.position.set(0, 2.59, pupCenterZ);
    pupBox.castShadow = true;
    pupBox.receiveShadow = true;
    secondRoot.add(pupBox);

    addTrailerDecalPlanes(
      secondRoot,
      pupLen,
      2.7,
      2.59,
      pupCenterZ,
      1.27,
      secondLivery ?? livery,
      maxAnisotropy,
      secondDecalMaterials,
      secondDecalTextures,
    );

    addCargoBoxDetailing(
      secondRoot,
      pupLen,
      pupCenterZ,
      pupRearZ,
      pupFrontZ,
      steelMat,
      chassisMat,
      amberMat,
      redMarkerMat,
    );

    const pupSkirtGeo = new THREE.BoxGeometry(0.06, 0.42, 3.2);
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(pupSkirtGeo, roofMat);
      skirt.position.set(side * 1.22, 0.84, 2.7);
      skirt.castShadow = true;
      secondRoot.add(skirt);
    }

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
      secondRoot,
      secondWheels,
      secondBrakeLights,
      secondReverseLights,
      secondPaintMaterials,
      secondDecalMaterials,
      secondDecalTextures,
    };
  }

  // Shared underframe (flat rails skipped for drop-deck lowboy)
  if (id !== 'lowboy') {
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.24, totalLen - 0.6),
        chassisMat,
      );
      rail.position.set(side * 0.54, 1.1, boxCenterZ);
      root.add(rail);
    }

    for (let cz = rearZ + 0.6; cz < frontZ - 0.6; cz += 1.25) {
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(2.18, 0.12, 0.1),
        chassisMat,
      );
      cross.position.set(0, 1.18, cz);
      root.add(cross);
    }
  }

  const apronPlate = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, 0.08, 1.6),
    steelMat,
  );
  apronPlate.position.set(0, 1.21, kpZ);
  root.add(apronPlate);

  const kingpinPin = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.28, 12),
    steelMat,
  );
  kingpinPin.position.set(0, 1.07, kpZ);
  root.add(kingpinPin);

  const lgBrace = new THREE.Mesh(
    new THREE.BoxGeometry(1.76, 0.07, 0.07),
    chassisMat,
  );
  lgBrace.position.set(0, 0.76, kpZ - 1.9);
  root.add(lgBrace);

  const lgCrank = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.34, 8),
    steelMat,
  );
  lgCrank.rotation.z = Math.PI / 2;
  lgCrank.position.set(1.06, 0.92, kpZ - 1.9);
  root.add(lgCrank);

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.64, 0.14),
      chassisMat,
    );
    leg.position.set(side * 0.88, 0.82, kpZ - 1.9);
    root.add(leg);

    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 0.72),
      chassisMat,
    );
    strut.position.set(side * 0.88, 0.96, kpZ - 1.56);
    strut.rotation.x = 0.55;
    root.add(strut);

    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.06, 0.3),
      steelMat,
    );
    pad.position.set(side * 0.88, 0.5, kpZ - 1.9);
    root.add(pad);

    const flap = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.54, 0.05),
      darkRubberMat,
    );
    flap.position.set(side * 0.98, 0.58, rearZ + 0.53);
    root.add(flap);

    const turn = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.12, 0.06),
      amberMat,
    );
    turn.position.set(side * 1.15, 1.12, rearZ - 0.04);
    root.add(turn);

    const bl = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.12, 0.06),
      brakeLights,
    );
    bl.position.set(side * 0.9, 1.12, rearZ - 0.04);
    root.add(bl);

    const rl = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.12, 0.06),
      reverseLights,
    );
    rl.position.set(side * 0.62, 1.12, rearZ - 0.04);
    root.add(rl);
  }

  const iccBumper = new THREE.Mesh(
    new THREE.BoxGeometry(2.38, 0.16, 0.16),
    steelMat,
  );
  iccBumper.position.set(0, 0.62, rearZ - 0.05);
  iccBumper.castShadow = true;
  root.add(iccBumper);

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.08, 0.02),
      i % 2 === 0 ? redMarkerMat : whiteMat,
    );
    seg.position.set(-0.98 + i * 0.28, 0.62, rearZ - 0.14);
    root.add(seg);
  }

  for (const zOff of [-0.72, 0.72]) {
    const axleTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 1.92, 10),
      chassisMat,
    );
    axleTube.rotation.z = Math.PI / 2;
    axleTube.position.set(0, 0.52, zOff);
    root.add(axleTube);

    for (const side of [-1, 1] as const) {
      const wheel = createWheelAssembly(wheelKit, true, side, wheels);
      wheel.position.set(side * 0.98, 0.52, zOff);
      root.add(wheel);
    }
  }

  if (id === 'flatbed') {
    const woodMat = new THREE.MeshStandardMaterial({
      map: textures.trailerFlatbedWood,
      roughness: 0.82,
      metalness: 0.04,
    });
    const crateMat = new THREE.MeshStandardMaterial({
      map: textures.cargoCrate,
      roughness: 0.78,
      metalness: 0.05,
    });
    const strapMat = new THREE.MeshStandardMaterial({
      color: livery ? livery.accentColor : 0xf59e0b,
      roughness: 0.5,
    });
    const coilMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.28,
      metalness: 0.85,
    });
    const trimPaintMat = new THREE.MeshStandardMaterial({
      color: livery ? livery.baseColor : 0x94a3b8,
      roughness: livery?.roughness ?? 0.36,
      metalness: livery?.metallic ?? 0.72,
    });
    paintMaterials.push(trimPaintMat);
    roofBuildupMaterials.push(woodMat);

    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(2.52, 0.22, totalLen),
      woodMat,
    );
    deck.position.set(0, 1.32, boxCenterZ);
    deck.castShadow = true;
    deck.receiveShadow = true;
    root.add(deck);

    const rubGeo = new THREE.BoxGeometry(0.08, 0.22, totalLen);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(rubGeo, trimPaintMat);
      rail.position.set(side * 1.26, 1.32, boxCenterZ);
      root.add(rail);

      for (let sz = rearZ + 0.8; sz <= frontZ - 0.8; sz += 1.45) {
        const pocket = new THREE.Mesh(
          new THREE.BoxGeometry(0.12, 0.24, 0.14),
          chassisMat,
        );
        pocket.position.set(side * 1.29, 1.32, sz);
        root.add(pocket);
      }

      for (const wz of [boxCenterZ + 2.5, boxCenterZ + 3.9, boxCenterZ - 0.4, boxCenterZ - 2.6, boxCenterZ - 4.0]) {
        const winch = new THREE.Mesh(
          new THREE.CylinderGeometry(0.075, 0.075, 0.18, 10),
          chassisMat,
        );
        winch.rotation.z = Math.PI / 2;
        winch.position.set(side * 1.12, 1.14, wz);
        root.add(winch);
      }

      for (const mz of [frontZ - 0.5, boxCenterZ, rearZ + 0.5]) {
        const mLamp = new THREE.Mesh(
          new THREE.BoxGeometry(0.04, 0.06, 0.14),
          mz < boxCenterZ ? redMarkerMat : amberMat,
        );
        mLamp.position.set(side * 1.31, 1.32, mz);
        root.add(mLamp);
      }
    }

    const bulkheadZ = frontZ - 0.12;
    const bulkhead = new THREE.Mesh(
      new THREE.BoxGeometry(2.48, 1.5, 0.14),
      trimPaintMat,
    );
    bulkhead.position.set(0, 2.18, bulkheadZ);
    bulkhead.castShadow = true;
    root.add(bulkhead);

    for (const bx of [-0.96, -0.48, 0, 0.48, 0.96]) {
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 1.62, 0.18),
        chassisMat,
      );
      post.position.set(bx, 2.24, bulkheadZ);
      root.add(post);
    }

    for (const side of [-1, 1]) {
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10),
        amberMat,
      );
      beacon.position.set(side * 1.04, 3.04, bulkheadZ);
      root.add(beacon);
    }

    for (const zPos of [boxCenterZ + 3.2, boxCenterZ - 3.3]) {
      for (const dz of [-0.85, 0.85]) {
        const skid = new THREE.Mesh(
          new THREE.BoxGeometry(1.9, 0.1, 0.14),
          woodMat,
        );
        skid.position.set(0, 1.48, zPos + dz);
        root.add(skid);
      }

      const crate = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.35, 2.6), crateMat);
      crate.position.set(0, 2.2, zPos);
      crate.castShadow = true;
      crate.receiveShadow = true;
      root.add(crate);

      for (const sOff of [-0.7, 0.7]) {
        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(1.94, 1.42, 0.1),
          strapMat,
        );
        strap.position.set(0, 2.18, zPos + sOff);
        root.add(strap);
      }
    }

    for (const cz of [-0.45, 0.45]) {
      const chock = new THREE.Mesh(
        new THREE.BoxGeometry(1.48, 0.16, 0.22),
        woodMat,
      );
      chock.position.set(0, 1.5, boxCenterZ + cz);
      root.add(chock);
    }

    const coilShape = new THREE.Shape();
    coilShape.absarc(0, 0, 0.76, 0, Math.PI * 2, false);
    const coilHole = new THREE.Path();
    coilHole.absarc(0, 0, 0.26, 0, Math.PI * 2, true);
    coilShape.holes.push(coilHole);

    const coilGeo = new THREE.ExtrudeGeometry(coilShape, {
      depth: 1.4,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    coilGeo.translate(0, 0, -0.7);
    coilGeo.rotateY(Math.PI / 2);

    const coil = new THREE.Mesh(coilGeo, coilMat);
    coil.position.set(0, 2.22, boxCenterZ);
    coil.castShadow = true;
    root.add(coil);

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
    };
  }

  if (id === 'tanker') {
    const tankMat = new THREE.MeshPhysicalMaterial({
      map: textures.trailerTanker,
      color: livery ? new THREE.Color(0xffffff).lerp(new THREE.Color(livery.baseColor), 0.22) : 0xffffff,
      roughness: 0.16,
      metalness: 0.9,
      clearcoat: 0.55,
    });
    const catwalkMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.65,
      metalness: 0.6,
    });
    paintMaterials.push(tankMat);
    roofBuildupMaterials.push(tankMat);

    const tankLen = totalLen - 1.1;
    const cylGeo = new THREE.CylinderGeometry(1.16, 1.16, tankLen, 32);
    cylGeo.rotateX(Math.PI / 2);
    const tankMesh = new THREE.Mesh(cylGeo, tankMat);
    tankMesh.position.set(0, 2.42, boxCenterZ);
    tankMesh.castShadow = true;
    tankMesh.receiveShadow = true;
    root.add(tankMesh);

    const ringGeo = new THREE.TorusGeometry(1.18, 0.038, 10, 32);
    for (let i = -3; i <= 3; i++) {
      const ring = new THREE.Mesh(ringGeo, steelMat);
      ring.position.set(0, 2.42, boxCenterZ + i * (tankLen * 0.135));
      root.add(ring);
    }

    const capGeo = new THREE.SphereGeometry(1.16, 24, 16);
    capGeo.scale(1, 1, 0.48);
    for (const zOff of [-tankLen * 0.5, tankLen * 0.5]) {
      const cap = new THREE.Mesh(capGeo, tankMat);
      cap.position.set(0, 2.42, boxCenterZ + zOff);
      cap.castShadow = true;
      root.add(cap);
    }

    for (const zOff of [-3.6, 0, 3.6]) {
      const saddle = new THREE.Mesh(
        new THREE.BoxGeometry(1.84, 0.55, 0.28),
        chassisMat,
      );
      saddle.position.set(0, 1.42, boxCenterZ + zOff);
      root.add(saddle);
    }

    const hoseTubeGeo = new THREE.CylinderGeometry(0.11, 0.11, 5.4, 12);
    hoseTubeGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const tube = new THREE.Mesh(hoseTubeGeo, steelMat);
      tube.position.set(side * 0.88, 1.06, boxCenterZ + 0.5);
      root.add(tube);

      const mLamp = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.06, 0.14),
        amberMat,
      );
      mLamp.position.set(side * 1.18, 2.0, boxCenterZ);
      root.add(mLamp);
    }

    const catwalkLen = tankLen - 0.8;
    const catwalk = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.08, catwalkLen),
      catwalkMat,
    );
    catwalk.position.set(0, 3.6, boxCenterZ);
    root.add(catwalk);

    for (const side of [-1, 1]) {
      const topRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, catwalkLen, 8),
        steelMat,
      );
      topRail.rotation.x = Math.PI / 2;
      topRail.position.set(side * 0.34, 4.02, boxCenterZ);
      root.add(topRail);

      for (let i = -3; i <= 3; i++) {
        const stanchion = new THREE.Mesh(
          new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6),
          steelMat,
        );
        stanchion.position.set(side * 0.34, 3.81, boxCenterZ + i * (catwalkLen * 0.15));
        root.add(stanchion);
      }
    }

    const hatchGeo = new THREE.CylinderGeometry(0.28, 0.3, 0.18, 16);
    const domeCapGeo = new THREE.CylinderGeometry(0.22, 0.24, 0.06, 14);
    for (const zOff of [-3.0, 0, 3.0]) {
      const hatch = new THREE.Mesh(hatchGeo, steelMat);
      hatch.position.set(0, 3.68, boxCenterZ + zOff);
      root.add(hatch);
      const cap = new THREE.Mesh(domeCapGeo, chassisMat);
      cap.position.set(0, 3.79, boxCenterZ + zOff);
      root.add(cap);
    }

    const ladderZ = rearZ + 0.12;
    for (const lx of [-0.22, 0.22]) {
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 2.58, 8),
        steelMat,
      );
      rail.position.set(lx, 2.48, ladderZ);
      root.add(rail);
    }
    for (let ry = 1.4; ry <= 3.65; ry += 0.36) {
      const rung = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.44, 6),
        steelMat,
      );
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, ry, ladderZ);
      root.add(rung);
    }

    const valveBox = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.42, 0.32),
      chassisMat,
    );
    valveBox.position.set(0, 0.94, rearZ + 0.35);
    root.add(valveBox);

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
    };
  }

  if (id === 'reefer') {
    // Thermo Reefer Van: Insulated Smooth Shell + Nose Refrigeration Unit + Belly Fuel Tank
    const reeferWallMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4f7fb,
      roughness: 0.32,
      metalness: 0.12,
      clearcoat: 0.42,
    });
    const reeferRoofMat = new THREE.MeshStandardMaterial({
      color: 0xeaf0f6,
      roughness: 0.45,
      metalness: 0.15,
    });
    const rearMat = new THREE.MeshStandardMaterial({
      map: textures.trailerRear,
      roughness: 0.46,
      metalness: 0.2,
    });
    const statusGreenMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    paintMaterials.push(reeferWallMat);
    roofBuildupMaterials.push(reeferRoofMat);

    const cargoBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.54, 2.72, totalLen),
      [reeferWallMat, reeferWallMat, reeferRoofMat, chassisMat, reeferRoofMat, rearMat],
    );
    cargoBox.position.set(0, 2.58, boxCenterZ);
    cargoBox.castShadow = true;
    cargoBox.receiveShadow = true;
    root.add(cargoBox);

    addTrailerDecalPlanes(
      root,
      totalLen,
      2.72,
      2.58,
      boxCenterZ,
      1.27,
      livery,
      maxAnisotropy,
      decalMaterials,
      decalTextures,
    );

    addCargoBoxDetailing(
      root,
      totalLen,
      boxCenterZ,
      rearZ,
      frontZ,
      steelMat,
      chassisMat,
      amberMat,
      redMarkerMat,
    );

    // Nose Refrigeration Unit (condenser housing, fan shroud, louver slats, green LED)
    const unitZ = frontZ + 0.23;
    const reeferHousing = new THREE.Mesh(
      new THREE.BoxGeometry(1.86, 1.48, 0.46),
      reeferWallMat,
    );
    reeferHousing.position.set(0, 2.86, unitZ);
    reeferHousing.castShadow = true;
    root.add(reeferHousing);

    const fanGrille = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.42, 0.08, 16),
      chassisMat,
    );
    fanGrille.rotation.x = Math.PI / 2;
    fanGrille.position.set(0, 2.94, unitZ + 0.22);
    root.add(fanGrille);

    const grilleFrame = new THREE.Mesh(
      new THREE.BoxGeometry(1.42, 0.44, 0.06),
      chassisMat,
    );
    grilleFrame.position.set(0, 2.34, unitZ + 0.22);
    root.add(grilleFrame);

    const statusLamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.08, 0.06),
      statusGreenMat,
    );
    statusLamp.position.set(0.84, 3.44, unitZ + 0.21);
    root.add(statusLamp);

    // Under-chassis aluminum reefer diesel tank + aerodynamic side skirts
    const reeferTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 1.35, 14),
      steelMat,
    );
    reeferTank.rotation.x = Math.PI / 2;
    reeferTank.position.set(-0.78, 0.84, boxCenterZ + 1.8);
    root.add(reeferTank);

    const skirtGeo = new THREE.BoxGeometry(0.06, 0.44, 5.2);
    for (const side of [-1, 1]) {
      const skirt = new THREE.Mesh(skirtGeo, reeferRoofMat);
      skirt.position.set(side * 1.22, 0.84, boxCenterZ - 0.15);
      skirt.castShadow = true;
      root.add(skirt);
    }

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
    };
  }

  if (id === 'curtainside') {
    // Tautliner Curtainsider: Tensioned Side Curtains + Straps & Buckles + Rigid Headboard/Doors
    const curtainColor = livery ? livery.baseColor : 0x1d4ed8;
    const curtainMat = new THREE.MeshStandardMaterial({
      color: curtainColor,
      roughness: 0.62,
      metalness: 0.08,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.55,
      metalness: 0.2,
    });
    const rearMat = new THREE.MeshStandardMaterial({
      map: textures.trailerRear,
      roughness: 0.48,
      metalness: 0.25,
    });
    const strapMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.65,
      metalness: 0.2,
    });
    paintMaterials.push(curtainMat);
    roofBuildupMaterials.push(roofMat);

    const bodyBox = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 2.66, totalLen - 0.16),
      [curtainMat, curtainMat, roofMat, chassisMat, steelMat, rearMat],
    );
    bodyBox.position.set(0, 2.58, boxCenterZ);
    bodyBox.castShadow = true;
    bodyBox.receiveShadow = true;
    root.add(bodyBox);

    addTrailerDecalPlanes(
      root,
      totalLen - 0.16,
      2.66,
      2.58,
      boxCenterZ,
      1.255,
      livery,
      maxAnisotropy,
      decalMaterials,
      decalTextures,
    );

    // Rigid steel front bulkhead headboard
    const headboard = new THREE.Mesh(
      new THREE.BoxGeometry(2.54, 2.74, 0.16),
      steelMat,
    );
    headboard.position.set(0, 2.59, frontZ - 0.08);
    headboard.castShadow = true;
    root.add(headboard);

    addCargoBoxDetailing(
      root,
      totalLen,
      boxCenterZ,
      rearZ,
      frontZ,
      steelMat,
      chassisMat,
      amberMat,
      redMarkerMat,
    );

    // Vertical curtain tension straps & stainless ratchet buckles + side underrun rails
    for (const side of [-1, 1]) {
      for (let sz = rearZ + 0.85; sz <= frontZ - 0.85; sz += 1.25) {
        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(0.03, 2.48, 0.06),
          strapMat,
        );
        strap.position.set(side * 1.26, 2.56, sz);
        root.add(strap);

        const buckle = new THREE.Mesh(
          new THREE.BoxGeometry(0.05, 0.14, 0.09),
          steelMat,
        );
        buckle.position.set(side * 1.265, 1.38, sz);
        root.add(buckle);
      }

      // Lateral aluminum cyclist underrun guard bars ahead of tandem
      for (const barY of [0.62, 0.86]) {
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.06, 0.08, 4.8),
          steelMat,
        );
        bar.position.set(side * 1.18, barY, kpZ - 3.6);
        root.add(bar);
      }
    }

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
    };
  }

  if (id === 'lowboy') {
    // Lowboy Heavy Drop-Deck: High Gooseneck + Dropped Equipment Well + Rear Ramps + Tracked Machinery
    const framePaintMat = new THREE.MeshStandardMaterial({
      color: livery ? livery.baseColor : 0xb45309,
      roughness: livery?.roughness ?? 0.45,
      metalness: livery?.metallic ?? 0.4,
    });
    const woodMat = new THREE.MeshStandardMaterial({
      map: textures.trailerFlatbedWood,
      roughness: 0.84,
      metalness: 0.04,
    });
    const machMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.42,
      metalness: 0.35,
    });
    paintMaterials.push(framePaintMat);
    roofBuildupMaterials.push(woodMat, framePaintMat);

    // 1. Upper Gooseneck Deck
    const neckStartZ = frontZ;
    const neckEndZ = kpZ - 1.45;
    const neckLen = neckStartZ - neckEndZ;
    const neckCenterZ = (neckStartZ + neckEndZ) * 0.5;
    const neckDeck = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 0.2, neckLen),
      framePaintMat,
    );
    neckDeck.position.set(0, 1.28, neckCenterZ);
    neckDeck.castShadow = true;
    neckDeck.receiveShadow = true;
    root.add(neckDeck);

    // 2. Angled Gooseneck Transition Web Beams
    for (const side of [-1, 1]) {
      const slopeBeam = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.28, 1.45),
        framePaintMat,
      );
      slopeBeam.position.set(side * 0.56, 0.94, neckEndZ - 0.45);
      slopeBeam.rotation.x = 0.52;
      root.add(slopeBeam);
    }

    // 3. Dropped Lower Machinery Well (y = 0.58m!)
    const wellStartZ = neckEndZ - 0.9;
    const wellEndZ = 1.55;
    const wellLen = wellStartZ - wellEndZ;
    const wellCenterZ = (wellStartZ + wellEndZ) * 0.5;

    const wellDeck = new THREE.Mesh(
      new THREE.BoxGeometry(2.48, 0.16, wellLen),
      woodMat,
    );
    wellDeck.position.set(0, 0.56, wellCenterZ);
    wellDeck.castShadow = true;
    wellDeck.receiveShadow = true;
    root.add(wellDeck);

    for (const side of [-1, 1]) {
      const wellRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.26, wellLen),
        framePaintMat,
      );
      wellRail.position.set(side * 1.26, 0.58, wellCenterZ);
      wellRail.castShadow = true;
      root.add(wellRail);

      // Wide-load red/white warning markers on corners
      for (const flagZ of [frontZ - 0.15, rearZ + 0.15]) {
        const flag = new THREE.Mesh(
          new THREE.BoxGeometry(0.18, 0.24, 0.04),
          redMarkerMat,
        );
        flag.position.set(side * 1.32, 1.46, flagZ);
        root.add(flag);
      }
    }

    // 4. Rear Axle Bogie Deck + Folded Loading Ramps
    const rearDeckStartZ = 1.55;
    const rearDeckLen = rearDeckStartZ - rearZ;
    const rearDeckCenterZ = (rearDeckStartZ + rearZ) * 0.5;
    const rearDeck = new THREE.Mesh(
      new THREE.BoxGeometry(2.5, 0.18, rearDeckLen),
      framePaintMat,
    );
    rearDeck.position.set(0, 1.12, rearDeckCenterZ);
    rearDeck.castShadow = true;
    root.add(rearDeck);

    for (const side of [-1, 1]) {
      const ramp = new THREE.Mesh(
        new THREE.BoxGeometry(0.76, 1.35, 0.14),
        framePaintMat,
      );
      ramp.position.set(side * 0.72, 1.72, rearZ + 0.14);
      ramp.rotation.x = -0.18;
      ramp.castShadow = true;
      root.add(ramp);
    }

    // 5. Tracked Heavy Industrial Excavator / Generator Cargo in the Low Well
    for (const side of [-1, 1]) {
      const track = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.46, 3.6),
        chassisMat,
      );
      track.position.set(side * 0.86, 0.87, wellCenterZ);
      track.castShadow = true;
      root.add(track);
    }
    const upperHouse = new THREE.Mesh(
      new THREE.BoxGeometry(2.05, 1.12, 2.65),
      machMat,
    );
    upperHouse.position.set(0, 1.58, wellCenterZ - 0.15);
    upperHouse.castShadow = true;
    root.add(upperHouse);

    const opCab = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 1.05, 1.15),
      chassisMat,
    );
    opCab.position.set(-0.46, 2.48, wellCenterZ + 0.2);
    root.add(opCab);

    const boomArm = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.36, 2.4),
      machMat,
    );
    boomArm.position.set(0.35, 2.1, wellCenterZ + 1.1);
    boomArm.rotation.x = 0.24;
    boomArm.castShadow = true;
    root.add(boomArm);

    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, 0.14, 10),
      amberMat,
    );
    beacon.position.set(0, 1.28, rearZ + 0.25);
    root.add(beacon);

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
    };
  }

  if (id === 'dump') {
    // Quarry End-Dump: Ribbed Steel Quarry Tub + Front 3-Stage Hydraulic Hoist + Aggregate Load
    const tubColor = livery ? livery.baseColor : 0x475569;
    const tubMat = new THREE.MeshStandardMaterial({
      color: tubColor,
      roughness: livery?.roughness ?? 0.48,
      metalness: livery?.metallic ?? 0.52,
    });
    const gravelMat = new THREE.MeshStandardMaterial({
      map: textures.boulderRock,
      color: 0x8c847a,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.12,
      metalness: 0.95,
    });
    paintMaterials.push(tubMat);
    roofBuildupMaterials.push(tubMat, gravelMat);

    const tubLen = totalLen - 0.65;
    const tubCenterZ = boxCenterZ - 0.2;
    const tubFrontZ = tubCenterZ + tubLen * 0.5;
    const tubRearZ = tubCenterZ - tubLen * 0.5;

    // Tub Floor + Left/Right Steel Side Walls + Top Chime Rails
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(2.44, 0.18, tubLen),
      tubMat,
    );
    floor.position.set(0, 1.32, tubCenterZ);
    floor.castShadow = true;
    floor.receiveShadow = true;
    root.add(floor);

    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 1.62, tubLen),
        tubMat,
      );
      wall.position.set(side * 1.18, 2.18, tubCenterZ);
      wall.castShadow = true;
      wall.receiveShadow = true;
      root.add(wall);

      const topRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.2, 0.14, tubLen + 0.06),
        chassisMat,
      );
      topRail.position.set(side * 1.18, 3.04, tubCenterZ);
      root.add(topRail);

      // Exterior vertical stiffener ribs
      for (let rz = tubRearZ + 0.7; rz <= tubFrontZ - 0.7; rz += 1.15) {
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 1.56, 0.14),
          tubMat,
        );
        rib.position.set(side * 1.27, 2.16, rz);
        root.add(rib);
      }
    }

    // Sloped Front Bulkhead + Telescoping 3-Stage Hydraulic Hoist Cylinder
    const frontWall = new THREE.Mesh(
      new THREE.BoxGeometry(2.44, 1.68, 0.16),
      tubMat,
    );
    frontWall.position.set(0, 2.2, tubFrontZ);
    frontWall.castShadow = true;
    root.add(frontWall);

    const hoistShield = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.14, 0.52),
      tubMat,
    );
    hoistShield.position.set(0, 3.08, tubFrontZ + 0.14);
    root.add(hoistShield);

    const hoistBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.19, 1.4, 12),
      chassisMat,
    );
    hoistBase.position.set(0, 1.82, tubFrontZ + 0.24);
    root.add(hoistBase);

    const hoistRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.85, 12),
      chromeMat,
    );
    hoistRod.position.set(0, 2.66, tubFrontZ + 0.24);
    root.add(hoistRod);

    // Rear Heavy Tailgate + Hinge Pins & Latches
    const tailgate = new THREE.Mesh(
      new THREE.BoxGeometry(2.34, 1.64, 0.14),
      tubMat,
    );
    tailgate.position.set(0, 2.18, tubRearZ + 0.08);
    tailgate.rotation.x = 0.08;
    tailgate.castShadow = true;
    root.add(tailgate);

    for (const side of [-1, 1]) {
      const latch = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.36, 0.16),
        steelMat,
      );
      latch.position.set(side * 1.1, 1.46, tubRearZ + 0.02);
      root.add(latch);
    }

    // Mounded Aggregate Rock/Gravel Load inside the tub
    const moundGeo = new THREE.DodecahedronGeometry(1.0, 2);
    moundGeo.scale(1.06, 0.42, tubLen * 0.45);
    const gravel = new THREE.Mesh(moundGeo, gravelMat);
    gravel.position.set(0, 2.75, tubCenterZ);
    gravel.castShadow = true;
    gravel.receiveShadow = true;
    root.add(gravel);

    addTrailerDecalPlanes(
      root,
      tubLen * 0.85,
      1.45,
      2.18,
      tubCenterZ,
      1.26,
      livery,
      maxAnisotropy,
      decalMaterials,
      decalTextures,
    );

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
    };
  }

  if (spec.liquid) {
    // Open-Top Liquid Vat Trailer: Reinforced Industrial Tub, Baffle Ties, Sight-Glass Gauge & Shader Wave Surface
    const liq = spec.liquid;
    const defaultTubColor =
      id === 'open_water'
        ? 0x1e3a5f
        : id === 'open_slurry'
          ? 0x475569
          : 0x292524;
    const tubColor = livery ? livery.baseColor : defaultTubColor;
    const tubMat = new THREE.MeshStandardMaterial({
      color: tubColor,
      roughness: livery?.roughness ?? 0.44,
      metalness: livery?.metallic ?? 0.56,
    });
    const innerLinerMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.52,
      metalness: 0.45,
    });
    const hazardMat = new THREE.MeshStandardMaterial({
      color: id === 'open_water' ? 0x0284c7 : id === 'open_slurry' ? 0xd97706 : 0xea580c,
      roughness: 0.35,
      metalness: 0.2,
    });
    paintMaterials.push(tubMat);
    roofBuildupMaterials.push(tubMat);

    const innerW = liq.vatHalfWidthM * 2;
    const innerL = liq.vatHalfLengthM * 2;
    const wallThick = 0.12;
    const floorTopY = 1.42;
    const wallH = liq.vatDepthM + 0.04;
    const wallCenterY = floorTopY + wallH * 0.5;
    const tubCenterZ = boxCenterZ - 0.15;
    const tubFrontZ = tubCenterZ + innerL * 0.5 + wallThick * 0.5;
    const tubRearZ = tubCenterZ - innerL * 0.5 - wallThick * 0.5;

    // Tub Steel Floor
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(innerW + wallThick * 2, 0.18, innerL + wallThick * 2),
      tubMat,
    );
    floor.position.set(0, floorTopY - 0.09, tubCenterZ);
    floor.castShadow = true;
    floor.receiveShadow = true;
    root.add(floor);

    // Sidewalls, Top Chime Rails & Exterior Structural Ribs
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(wallThick, wallH, innerL + wallThick * 2),
        tubMat,
      );
      wall.position.set(side * (liq.vatHalfWidthM + wallThick * 0.5), wallCenterY, tubCenterZ);
      wall.castShadow = true;
      wall.receiveShadow = true;
      root.add(wall);

      const chime = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.12, innerL + wallThick * 2 + 0.08),
        chassisMat,
      );
      chime.position.set(
        side * (liq.vatHalfWidthM + wallThick * 0.5),
        floorTopY + wallH + 0.04,
        tubCenterZ,
      );
      chime.castShadow = true;
      root.add(chime);

      for (let rz = tubRearZ + 0.85; rz <= tubFrontZ - 0.85; rz += 1.25) {
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, wallH - 0.08, 0.13),
          tubMat,
        );
        rib.position.set(side * (liq.vatHalfWidthM + wallThick + 0.03), wallCenterY, rz);
        rib.castShadow = true;
        root.add(rib);
      }
    }

    // Front & Rear Bulkheads
    for (const endZ of [tubFrontZ, tubRearZ]) {
      const bulkhead = new THREE.Mesh(
        new THREE.BoxGeometry(innerW, wallH, wallThick),
        tubMat,
      );
      bulkhead.position.set(0, wallCenterY, endZ);
      bulkhead.castShadow = true;
      bulkhead.receiveShadow = true;
      root.add(bulkhead);

      const topLip = new THREE.Mesh(
        new THREE.BoxGeometry(innerW + wallThick * 2 + 0.04, 0.12, 0.18),
        chassisMat,
      );
      topLip.position.set(0, floorTopY + wallH + 0.04, endZ);
      root.add(topLip);
    }

    // Internal Anti-Slosh Top Baffle Cross-Ties + Splash Lip
    for (const bz of [-2.2, 0, 2.2]) {
      const tieBar = new THREE.Mesh(
        new THREE.BoxGeometry(innerW, 0.08, 0.16),
        innerLinerMat,
      );
      tieBar.position.set(0, floorTopY + wallH - 0.06, tubCenterZ + bz);
      tieBar.castShadow = true;
      root.add(tieBar);
    }

    // Front Inspection Ladder & Catwalk Step
    for (const side of [-0.26, 0.26]) {
      const rail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, wallH + 0.35, 8),
        steelMat,
      );
      rail.position.set(side, wallCenterY + 0.15, tubFrontZ + 0.16);
      root.add(rail);
    }
    for (let ry = floorTopY - 0.1; ry <= floorTopY + wallH + 0.15; ry += 0.32) {
      const rung = new THREE.Mesh(
        new THREE.CylinderGeometry(0.018, 0.018, 0.52, 8),
        steelMat,
      );
      rung.rotation.z = Math.PI / 2;
      rung.position.set(0, ry, tubFrontZ + 0.16);
      root.add(rung);
    }

    // Rear Sight-Glass Fluid Level Gauge
    const gaugeHeight = liq.vatDepthM * 0.82;
    const gaugeBottomY = floorTopY + 0.14;
    const gaugeFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, gaugeHeight + 0.12, 0.08),
      chassisMat,
    );
    gaugeFrame.position.set(-0.74, gaugeBottomY + gaugeHeight * 0.5, tubRearZ - wallThick * 0.5 - 0.04);
    root.add(gaugeFrame);

    const gaugeBacking = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, gaugeHeight, 0.04),
      innerLinerMat,
    );
    gaugeBacking.position.set(-0.74, gaugeBottomY + gaugeHeight * 0.5, tubRearZ - wallThick * 0.5 - 0.07);
    root.add(gaugeBacking);

    const gaugeMat = new THREE.MeshStandardMaterial({
      color: id === 'open_water' ? 0x38bdf8 : id === 'open_slurry' ? 0xd97706 : 0xf97316,
      emissive: id === 'open_water' ? 0x0284c7 : id === 'open_slurry' ? 0x92400e : 0xc2410c,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    const gaugeFillGeo = new THREE.BoxGeometry(0.08, 1.0, 0.05);
    gaugeFillGeo.translate(0, 0.5, 0);
    const gaugeFillMesh = new THREE.Mesh(gaugeFillGeo, gaugeMat);
    gaugeFillMesh.position.set(-0.74, gaugeBottomY, tubRearZ - wallThick * 0.5 - 0.08);
    gaugeFillMesh.scale.y = gaugeHeight;
    root.add(gaugeFillMesh);

    // Liquid Hazard / Fluid Type Placards (Rear & Sides)
    const rearPlacard = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.42, 0.03),
      hazardMat,
    );
    rearPlacard.rotation.z = Math.PI / 4;
    rearPlacard.position.set(0.55, wallCenterY, tubRearZ - wallThick * 0.5 - 0.02);
    root.add(rearPlacard);

    // Dynamic Liquid Body & Wave Surface Shader
    const uniforms = {
      uSloshX: { value: 0 },
      uSloshZ: { value: 0 },
      uFillHeight: { value: liq.vatDepthM * liq.initialFillRatio },
      uVatDepth: { value: liq.vatDepthM },
      uTime: { value: 0 },
      uAgitation: { value: 0 },
      uViscosity: { value: liq.viscosity },
    };

    const liquidMat = new THREE.MeshStandardMaterial({
      color: liq.colorHex,
      roughness: liq.roughness,
      metalness: liq.metalness,
      transparent: liq.opacity < 0.99,
      opacity: liq.opacity,
    });

    const baseCol = new THREE.Color(liq.colorHex);
    const deepCol = new THREE.Color(liq.deepColorHex);
    const crestCol = new THREE.Color(liq.splashColorHex);

    liquidMat.customProgramCacheKey = () => `articulated_liquid_${id}`;
    liquidMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSloshX = uniforms.uSloshX;
      shader.uniforms.uSloshZ = uniforms.uSloshZ;
      shader.uniforms.uFillHeight = uniforms.uFillHeight;
      shader.uniforms.uVatDepth = uniforms.uVatDepth;
      shader.uniforms.uTime = uniforms.uTime;
      shader.uniforms.uAgitation = uniforms.uAgitation;
      shader.uniforms.uViscosity = uniforms.uViscosity;
      shader.uniforms.uDeepColor = { value: deepCol };
      shader.uniforms.uCrestColor = { value: crestCol };
      shader.uniforms.uBaseColor = { value: baseCol };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uSloshX;
uniform float uSloshZ;
uniform float uFillHeight;
uniform float uVatDepth;
uniform float uTime;
uniform float uAgitation;
uniform float uViscosity;
varying float vLiquidTop;
varying float vWaveCrest;`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
float isTopNorm = step(0.0, position.y);
if (isTopNorm > 0.5 && objectNormal.y > 0.5) {
  float freqSpeedN = 2.6 + (1.0 - uViscosity) * 2.4;
  float waveAmpN = (0.014 + uAgitation * 0.068) * (1.0 - uViscosity * 0.48);
  float phaseAN = position.z * 2.1 + uTime * freqSpeedN;
  float phaseBN = position.x * 2.3 - uTime * 1.9;
  float dHdx = uSloshX + (-sin(phaseAN) * sin(phaseBN) * 2.3) * waveAmpN * 0.65;
  float dHdz = uSloshZ + (cos(phaseAN) * cos(phaseBN) * 2.1) * waveAmpN * 0.65;
  objectNormal = normalize(vec3(-dHdx, 1.0, -dHdz));
}`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
float isTopVert = step(0.0, position.y);
vLiquidTop = isTopVert;
float freqSpeed = 2.6 + (1.0 - uViscosity) * 2.4;
float waveA = sin(transformed.z * 2.1 + uTime * freqSpeed) * cos(transformed.x * 2.3 - uTime * 1.9);
float waveB = cos(transformed.z * 4.3 - uTime * (3.8 - uViscosity * 1.4)) * sin(transformed.x * 3.6 + uTime * 2.7);
float waveMix = waveA * 0.65 + waveB * 0.35;
float waveAmp = (0.014 + uAgitation * 0.068) * (1.0 - uViscosity * 0.48);
float sloshSlope = transformed.x * uSloshX + transformed.z * uSloshZ;
float topHeight = clamp(uFillHeight + sloshSlope + waveMix * waveAmp, 0.05, uVatDepth + 0.05);
vWaveCrest = clamp((sloshSlope * 2.2 + waveMix * (0.25 + uAgitation * 0.85)) * isTopVert, 0.0, 1.0);
transformed.y = mix(0.0, topHeight, isTopVert);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform vec3 uDeepColor;
uniform vec3 uCrestColor;
uniform vec3 uBaseColor;
uniform float uAgitation;
varying float vLiquidTop;
varying float vWaveCrest;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
vec3 gradCol = mix(uDeepColor, uBaseColor, clamp(0.45 + 0.55 * vLiquidTop, 0.0, 1.0));
diffuseColor.rgb = mix(gradCol, uCrestColor, clamp(vWaveCrest * (0.18 + uAgitation * 0.38), 0.0, 0.52));`,
        );
    };
    liquidMat.needsUpdate = true;

    const liquidGeo = new THREE.BoxGeometry(innerW - 0.03, 1.0, innerL - 0.03, 12, 1, 24);
    const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
    liquidMesh.position.set(0, floorTopY + 0.01, tubCenterZ);
    liquidMesh.receiveShadow = true;
    root.add(liquidMesh);

    addTrailerDecalPlanes(
      root,
      innerL * 0.82,
      1.28,
      wallCenterY,
      tubCenterZ,
      liq.vatHalfWidthM + wallThick + 0.015,
      livery,
      maxAnisotropy,
      decalMaterials,
      decalTextures,
    );

    return {
      root,
      wheels,
      brakeLights,
      reverseLights,
      paintMaterials,
      decalMaterials,
      lowerBuildupMaterials,
      roofBuildupMaterials,
      decalTextures,
      liquidRefs: {
        uniforms,
        gaugeFillMesh,
        gaugeMat,
        vatDepthM: liq.vatDepthM,
        initialFillRatio: liq.initialFillRatio,
        splashColorHex: liq.splashColorHex,
        vatHalfWidthM: liq.vatHalfWidthM,
        vatHalfLengthM: liq.vatHalfLengthM,
        vatFloorY: floorTopY + 0.01,
        tubCenterZ,
      },
    };
  }

  // Default: Dry Van Cargo Box
  const sideMat = new THREE.MeshStandardMaterial({
    map: textures.trailerSide,
    color: livery ? 0xf8fafc : 0xffffff,
    roughness: livery?.roughness ?? 0.42,
    metalness: livery?.metallic ?? 0.25,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.55,
    metalness: 0.2,
  });
  const rearMat = new THREE.MeshStandardMaterial({
    map: textures.trailerRear,
    roughness: 0.48,
    metalness: 0.25,
  });
  paintMaterials.push(sideMat);
  roofBuildupMaterials.push(roofMat);

  const boxGeo = new THREE.BoxGeometry(2.54, 2.72, totalLen);
  const cargoBox = new THREE.Mesh(boxGeo, [
    sideMat,
    sideMat,
    roofMat,
    chassisMat,
    roofMat,
    rearMat,
  ]);
  cargoBox.position.set(0, 2.58, boxCenterZ);
  cargoBox.castShadow = true;
  cargoBox.receiveShadow = true;
  root.add(cargoBox);

  addTrailerDecalPlanes(
    root,
    totalLen,
    2.72,
    2.58,
    boxCenterZ,
    1.27,
    livery,
    maxAnisotropy,
    decalMaterials,
    decalTextures,
  );

  addCargoBoxDetailing(
    root,
    totalLen,
    boxCenterZ,
    rearZ,
    frontZ,
    steelMat,
    chassisMat,
    amberMat,
    redMarkerMat,
  );

  const skirtGeo = new THREE.BoxGeometry(0.06, 0.44, 5.2);
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(skirtGeo, roofMat);
    skirt.position.set(side * 1.22, 0.84, 3.6);
    skirt.castShadow = true;
    root.add(skirt);
  }

  return {
    root,
    wheels,
    brakeLights,
    reverseLights,
    paintMaterials,
    decalMaterials,
    lowerBuildupMaterials,
    roofBuildupMaterials,
    decalTextures,
  };
}

export function createObstacleMesh(
  obs: ObstacleDef,
  groundY: number,
  textures: ProceduralTextures,
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(obs.x, groundY, obs.z);
  group.rotation.y = obs.yaw;

  if (obs.kind === 'container') {
    const mat = new THREE.MeshStandardMaterial({
      map: textures.containerWall,
      color: obs.color || '#1d4e73',
      roughness: 0.56,
      metalness: 0.35,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.6,
      metalness: 0.5,
    });
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(obs.width, obs.height, obs.length),
      mat,
    );
    body.position.y = obs.height * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(obs.width + 0.06, 0.14, obs.length + 0.06),
      frameMat,
    );
    cap.position.y = obs.height - 0.06;
    group.add(cap);
  } else if (obs.kind === 'barrier') {
    const shape = new THREE.Shape();
    const hw = obs.width * 0.5;
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw * 0.58, obs.height * 0.35);
    shape.lineTo(hw * 0.36, obs.height);
    shape.lineTo(-hw * 0.36, obs.height);
    shape.lineTo(-hw * 0.58, obs.height * 0.35);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: obs.length,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -obs.length * 0.5);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: textures.concretePad,
      color: 0xb8bec6,
      roughness: 0.88,
      metalness: 0.04,
    });
    const mesh = new THREE.Mesh(geo, concreteMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    const stripMat = new THREE.MeshStandardMaterial({
      map: textures.hazardStripe,
      roughness: 0.6,
    });
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(obs.width * 0.42, 0.18, obs.length * 0.92),
      stripMat,
    );
    strip.position.y = obs.height - 0.12;
    group.add(strip);
  } else if (obs.kind === 'pillar') {
    const concreteMat = new THREE.MeshStandardMaterial({
      map: textures.concretePad,
      color: 0x86919e,
      roughness: 0.85,
      metalness: 0.05,
    });
    const hazMat = new THREE.MeshStandardMaterial({
      map: textures.hazardStripe,
      roughness: 0.5,
    });
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(obs.width + 0.12, 1.1, obs.length + 0.12),
      hazMat,
    );
    base.position.y = 0.55;
    base.castShadow = true;
    group.add(base);

    const shaft = new THREE.Mesh(
      new THREE.BoxGeometry(obs.width, obs.height - 1.1, obs.length),
      concreteMat,
    );
    shaft.position.y = 1.1 + (obs.height - 1.1) * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);
  } else if (obs.kind === 'boulder') {
    const rockMat = new THREE.MeshStandardMaterial({
      map: textures.boulderRock,
      roughness: 0.92,
      metalness: 0.02,
      flatShading: true,
    });
    const geo = new THREE.DodecahedronGeometry(0.5, 1);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const n = 0.85 + 0.25 * Math.sin(vx * 7 + vy * 5 + vz * 9);
      pos.setXYZ(i, vx * obs.width * n, vy * obs.height * n, vz * obs.length * n);
    }
    geo.computeVertexNormals();
    const rock = new THREE.Mesh(geo, rockMat);
    rock.position.y = obs.height * 0.38;
    rock.castShadow = true;
    rock.receiveShadow = true;
    group.add(rock);
  } else if (obs.kind === 'parked_trailer') {
    const boxMat = new THREE.MeshStandardMaterial({
      map: textures.trailerSide,
      color: 0xcbd5e1,
      roughness: 0.5,
      metalness: 0.2,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.8,
    });
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(obs.width, 2.65, obs.length),
      boxMat,
    );
    box.position.y = 2.45;
    box.castShadow = true;
    box.receiveShadow = true;
    group.add(box);

    for (const zOff of [-obs.length * 0.32, obs.length * 0.34]) {
      const stand = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 1.1, 0.8),
        darkMat,
      );
      stand.position.set(0, 0.55, zOff);
      stand.castShadow = true;
      group.add(stand);
    }
  } else if (obs.kind === 'cone') {
    const orangeMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.45,
    });
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.4,
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.08, 0.56), orangeMat);
    base.position.y = 0.04;
    group.add(base);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, obs.height, 12), orangeMat);
    cone.position.y = obs.height * 0.5 + 0.04;
    cone.castShadow = true;
    group.add(cone);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 0.18, 12), whiteMat);
    band.position.y = obs.height * 0.56;
    group.add(band);
  }

  return group;
}
