import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TractorModelRefs, TrailerModelRefs } from './models';
import { LiveryDef } from './types';
import { assetUrl } from './assetUrl';

const gltfLoader = new GLTFLoader();

function configureGlbScene(
  root: THREE.Group,
  maxAnisotropy: number,
  livery?: LiveryDef,
): {
  wheels: THREE.Object3D[];
  brakeLights: THREE.MeshStandardMaterial;
  reverseLights: THREE.MeshStandardMaterial;
  paintMaterials: THREE.MeshStandardMaterial[];
  lowerBuildupMaterials: THREE.MeshStandardMaterial[];
  roofBuildupMaterials: THREE.MeshStandardMaterial[];
} {
  const wheels: THREE.Object3D[] = [];
  const paintMaterials: THREE.MeshStandardMaterial[] = [];
  const lowerBuildupMaterials: THREE.MeshStandardMaterial[] = [];
  const roofBuildupMaterials: THREE.MeshStandardMaterial[] = [];
  const seenLower = new Set<THREE.Material>();
  const seenRoof = new Set<THREE.Material>();
  const clonedPaintMap = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  let brakeMat: THREE.MeshStandardMaterial | null = null;
  let reverseMat: THREE.MeshStandardMaterial | null = null;

  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  root.traverse((obj) => {
    if (obj.name && /^wheel_/i.test(obj.name)) {
      wheels.push(obj);
    }

    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      const isMulti = Array.isArray(mesh.material);
      const mats: THREE.Material[] = Array.isArray(mesh.material)
        ? [...mesh.material]
        : [mesh.material];

      for (let i = 0; i < mats.length; i++) {
        const mat = mats[i];
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;

        if (std.map) std.map.anisotropy = aniso;
        if (std.normalMap) std.normalMap.anisotropy = aniso;
        if (std.roughnessMap) std.roughnessMap.anisotropy = aniso;
        if (std.metalnessMap) std.metalnessMap.anisotropy = aniso;
        if (std.aoMap) std.aoMap.anisotropy = aniso;
        if (std.emissiveMap) std.emissiveMap.anisotropy = aniso;

        const nameHint = `${mat.name ?? ''} ${obj.name ?? ''}`;
        if ((mat.name === 'brake_lights' || obj.name === 'brake_lights') && !brakeMat) {
          brakeMat = std;
          if (brakeMat.emissive && brakeMat.emissive.getHex() === 0) {
            brakeMat.emissive.setHex(0xef4444);
          }
          continue;
        }
        if (
          (mat.name === 'reverse_lights' || obj.name === 'reverse_lights') &&
          !reverseMat
        ) {
          reverseMat = std;
          if (reverseMat.emissive && reverseMat.emissive.getHex() === 0) {
            reverseMat.emissive.setHex(0xffffff);
          }
          continue;
        }

        if (/body|cab|paint|trailer_box/i.test(nameHint)) {
          let painted = clonedPaintMap.get(mat);
          if (!painted) {
            painted = std.clone();
            clonedPaintMap.set(mat, painted);
            paintMaterials.push(painted);
          }
          if (livery) {
            painted.color.setHex(livery.baseColor);
            painted.metalness = livery.metallic;
            painted.roughness = livery.roughness;
          }
          if (isMulti) {
            mats[i] = painted;
          } else {
            mesh.material = painted;
          }
        } else if (/tire|wheel|chassis|frame|mud|skirt/i.test(nameHint)) {
          if (!seenLower.has(mat)) {
            seenLower.add(mat);
            lowerBuildupMaterials.push(std);
          }
        } else if (/roof|top/i.test(nameHint)) {
          if (!seenRoof.has(mat)) {
            seenRoof.add(mat);
            roofBuildupMaterials.push(std);
          }
        }
      }

      if (isMulti) {
        mesh.material = mats;
      }
    }
  });

  const brakeLights =
    brakeMat ??
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.25,
    });
  const reverseLights =
    reverseMat ??
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      emissive: 0xffffff,
      emissiveIntensity: 0.05,
    });

  return {
    wheels,
    brakeLights,
    reverseLights,
    paintMaterials,
    lowerBuildupMaterials,
    roofBuildupMaterials,
  };
}

export async function loadGlbTractorModel(
  url: string,
  maxAnisotropy: number,
  livery?: LiveryDef,
): Promise<TractorModelRefs> {
  const gltf = await gltfLoader.loadAsync(assetUrl(url));
  const root = gltf.scene;
  root.rotation.order = 'YXZ';
  root.updateMatrixWorld(true);

  const {
    wheels,
    brakeLights,
    reverseLights,
    paintMaterials,
    lowerBuildupMaterials,
    roofBuildupMaterials,
  } = configureGlbScene(root, maxAnisotropy, livery);

  const steerLeft =
    (root.getObjectByName('steer_left') as THREE.Group | undefined) ?? new THREE.Group();
  const steerRight =
    (root.getObjectByName('steer_right') as THREE.Group | undefined) ?? new THREE.Group();

  const exhaustTips: THREE.Vector3[] = [];
  for (const name of ['exhaust_left', 'exhaust_right']) {
    const node = root.getObjectByName(name);
    if (node) {
      const worldPos = node.getWorldPosition(new THREE.Vector3());
      exhaustTips.push(root.worldToLocal(worldPos));
    }
  }
  if (exhaustTips.length === 0) {
    exhaustTips.push(
      new THREE.Vector3(-1.14, 3.55, 3.3),
      new THREE.Vector3(1.14, 3.55, 3.3),
    );
  }

  return {
    root,
    steerLeft,
    steerRight,
    wheels,
    brakeLights,
    reverseLights,
    exhaustTips,
    paintMaterials,
    lowerBuildupMaterials,
    roofBuildupMaterials,
    decalTextures: [],
  };
}

export async function loadGlbTrailerModel(
  url: string,
  maxAnisotropy: number,
  livery?: LiveryDef,
): Promise<TrailerModelRefs> {
  const gltf = await gltfLoader.loadAsync(assetUrl(url));
  const root = gltf.scene;
  root.rotation.order = 'YXZ';
  const {
    wheels,
    brakeLights,
    reverseLights,
    paintMaterials,
    lowerBuildupMaterials,
    roofBuildupMaterials,
  } = configureGlbScene(root, maxAnisotropy, livery);

  return {
    root,
    wheels,
    brakeLights,
    reverseLights,
    paintMaterials,
    decalMaterials: [],
    lowerBuildupMaterials,
    roofBuildupMaterials,
    decalTextures: [],
  };
}

export async function loadGlbDoubleTrailerModel(
  leadUrl: string,
  pupUrl: string,
  maxAnisotropy: number,
  livery?: LiveryDef,
  secondLivery?: LiveryDef,
): Promise<TrailerModelRefs> {
  const [leadGltf, pupGltf] = await Promise.all([
    gltfLoader.loadAsync(assetUrl(leadUrl)),
    gltfLoader.loadAsync(assetUrl(pupUrl)),
  ]);

  const root = leadGltf.scene;
  root.rotation.order = 'YXZ';
  const lead = configureGlbScene(root, maxAnisotropy, livery);

  const secondRoot = pupGltf.scene;
  secondRoot.rotation.order = 'YXZ';
  const pup = configureGlbScene(secondRoot, maxAnisotropy, secondLivery ?? livery);

  return {
    root,
    wheels: lead.wheels,
    brakeLights: lead.brakeLights,
    reverseLights: lead.reverseLights,
    paintMaterials: lead.paintMaterials,
    decalMaterials: [],
    lowerBuildupMaterials: [
      ...lead.lowerBuildupMaterials,
      ...pup.lowerBuildupMaterials,
    ],
    roofBuildupMaterials: [
      ...lead.roofBuildupMaterials,
      ...pup.roofBuildupMaterials,
    ],
    decalTextures: [],
    secondRoot,
    secondWheels: pup.wheels,
    secondBrakeLights: pup.brakeLights,
    secondReverseLights: pup.reverseLights,
    secondPaintMaterials: pup.paintMaterials,
    secondDecalMaterials: [],
    secondDecalTextures: [],
  };
}
