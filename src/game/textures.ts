import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export interface ProceduralTextures {
  roadAsphalt: THREE.CanvasTexture;
  concretePad: THREE.CanvasTexture;
  terrainNoise: THREE.CanvasTexture;
  cabLongNose: THREE.CanvasTexture;
  cabEuroAero: THREE.CanvasTexture;
  cabHeavyOffroad: THREE.CanvasTexture;
  trailerSide: THREE.CanvasTexture;
  trailerRear: THREE.CanvasTexture;
  trailerFlatbedWood: THREE.CanvasTexture;
  trailerTanker: THREE.CanvasTexture;
  cargoCrate: THREE.CanvasTexture;
  boulderRock: THREE.CanvasTexture;
  tireTread: THREE.CanvasTexture;
  containerWall: THREE.CanvasTexture;
  hazardStripe: THREE.CanvasTexture;
  wetNoise: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // 1. Textured Road Ribbon (U = across width 0..1, V = along road length)
  const [roadC, roadCtx] = makeCanvas(512, 512);
  roadCtx.fillStyle = '#2c313a';
  roadCtx.fillRect(0, 0, 512, 512);
  // Subtle wheel wear tracks
  roadCtx.fillStyle = 'rgba(20, 24, 30, 0.32)';
  roadCtx.fillRect(120, 0, 74, 512);
  roadCtx.fillRect(318, 0, 74, 512);
  // Coarse tarmac aggregate speckles
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 30 + Math.floor(Math.random() * 44);
    roadCtx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    roadCtx.fillRect(x, y, 2, 2);
  }
  // White shoulder edge lines
  roadCtx.fillStyle = '#d8dee9';
  roadCtx.fillRect(22, 0, 12, 512);
  roadCtx.fillRect(478, 0, 12, 512);
  // Dashed yellow centerline
  roadCtx.fillStyle = '#eab308';
  roadCtx.fillRect(249, 28, 14, 200);
  roadCtx.fillRect(249, 284, 14, 200);

  const roadAsphalt = new THREE.CanvasTexture(roadC);
  roadAsphalt.wrapS = THREE.ClampToEdgeWrapping;
  roadAsphalt.wrapT = THREE.RepeatWrapping;
  roadAsphalt.colorSpace = THREE.SRGBColorSpace;
  roadAsphalt.anisotropy = aniso;

  // 2. Concrete Yard Pad Slab Texture
  const [padC, padCtx] = makeCanvas(512, 512);
  padCtx.fillStyle = '#404652';
  padCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const shade = 52 + Math.floor(Math.random() * 28);
    padCtx.fillStyle = `rgb(${shade},${shade + 3},${shade + 8})`;
    padCtx.fillRect(x, y, 2, 2);
  }
  // Expansion joint grid
  padCtx.strokeStyle = 'rgba(18, 22, 28, 0.55)';
  padCtx.lineWidth = 4;
  for (let p = 0; p <= 512; p += 128) {
    padCtx.beginPath();
    padCtx.moveTo(p, 0);
    padCtx.lineTo(p, 512);
    padCtx.stroke();
    padCtx.beginPath();
    padCtx.moveTo(0, p);
    padCtx.lineTo(512, p);
    padCtx.stroke();
  }
  const concretePad = new THREE.CanvasTexture(padC);
  concretePad.wrapS = concretePad.wrapT = THREE.RepeatWrapping;
  concretePad.colorSpace = THREE.SRGBColorSpace;
  concretePad.anisotropy = aniso;

  // 3. Terrain Detail Noise
  const [terC, terCtx] = makeCanvas(512, 512);
  terCtx.fillStyle = '#e5e7eb';
  terCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 190 + Math.floor(Math.random() * 58);
    terCtx.fillStyle = `rgb(${v},${v},${v})`;
    terCtx.fillRect(x, y, 2, 2);
  }
  const terrainNoise = new THREE.CanvasTexture(terC);
  terrainNoise.wrapS = terrainNoise.wrapT = THREE.RepeatWrapping;
  terrainNoise.repeat.set(32, 32);
  terrainNoise.colorSpace = THREE.SRGBColorSpace;
  terrainNoise.anisotropy = aniso;

  // 4. Tractor Livery Textures
  // 4a. Long-Nose Copper Orange + Charcoal/Gold Pinstripe
  const [lnC, lnCtx] = makeCanvas(512, 512);
  lnCtx.fillStyle = '#d9581e';
  lnCtx.fillRect(0, 0, 512, 512);
  lnCtx.fillStyle = '#1e293b';
  lnCtx.fillRect(0, 290, 512, 46);
  lnCtx.fillStyle = '#f59e0b';
  lnCtx.fillRect(0, 276, 512, 10);
  lnCtx.fillRect(0, 340, 512, 6);
  const cabLongNose = new THREE.CanvasTexture(lnC);
  cabLongNose.colorSpace = THREE.SRGBColorSpace;
  cabLongNose.anisotropy = aniso;

  // 4b. EuroCab Cobalt Blue + Silver Aero Stripes
  const [euC, euCtx] = makeCanvas(512, 512);
  euCtx.fillStyle = '#1d4ed8';
  euCtx.fillRect(0, 0, 512, 512);
  euCtx.fillStyle = '#e2e8f0';
  euCtx.beginPath();
  euCtx.moveTo(0, 280);
  euCtx.lineTo(512, 195);
  euCtx.lineTo(512, 240);
  euCtx.lineTo(0, 325);
  euCtx.closePath();
  euCtx.fill();
  euCtx.fillStyle = '#38bdf8';
  euCtx.beginPath();
  euCtx.moveTo(0, 330);
  euCtx.lineTo(512, 245);
  euCtx.lineTo(512, 265);
  euCtx.lineTo(0, 350);
  euCtx.closePath();
  euCtx.fill();
  const cabEuroAero = new THREE.CanvasTexture(euC);
  cabEuroAero.colorSpace = THREE.SRGBColorSpace;
  cabEuroAero.anisotropy = aniso;

  // 4c. Heavy Offroad Industrial Ochre + Hazard Armor
  const [hvC, hvCtx] = makeCanvas(512, 512);
  hvCtx.fillStyle = '#b45309';
  hvCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4500; i++) {
    hvCtx.fillStyle = 'rgba(41, 37, 36, 0.16)';
    hvCtx.fillRect(Math.random() * 512, 340 + Math.random() * 172, 3, 3);
  }
  hvCtx.fillStyle = '#18181b';
  for (let x = -256; x < 768; x += 48) {
    hvCtx.beginPath();
    hvCtx.moveTo(x, 380);
    hvCtx.lineTo(x + 22, 380);
    hvCtx.lineTo(x - 10, 440);
    hvCtx.lineTo(x - 32, 440);
    hvCtx.closePath();
    hvCtx.fill();
  }
  const cabHeavyOffroad = new THREE.CanvasTexture(hvC);
  cabHeavyOffroad.colorSpace = THREE.SRGBColorSpace;
  cabHeavyOffroad.anisotropy = aniso;

  // 5. Dry Van Box Trailer Side & Rear
  const [trCanvas, trCtx] = makeCanvas(1024, 512);
  trCtx.fillStyle = '#e7ebf0';
  trCtx.fillRect(0, 0, 1024, 512);
  for (let x = 0; x < 1024; x += 16) {
    trCtx.fillStyle = 'rgba(148, 163, 184, 0.24)';
    trCtx.fillRect(x, 0, 4, 512);
    trCtx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    trCtx.fillRect(x + 4, 0, 3, 512);
  }
  trCtx.fillStyle = '#1b3556';
  trCtx.fillRect(0, 185, 1024, 72);
  trCtx.fillStyle = '#e06d1a';
  trCtx.fillRect(0, 257, 1024, 18);
  trCtx.fillStyle = '#f8fafc';
  trCtx.beginPath();
  trCtx.moveTo(140, 204);
  trCtx.lineTo(240, 204);
  trCtx.lineTo(222, 240);
  trCtx.lineTo(122, 240);
  trCtx.closePath();
  trCtx.fill();
  trCtx.fillStyle = '#e06d1a';
  trCtx.beginPath();
  trCtx.moveTo(255, 204);
  trCtx.lineTo(295, 204);
  trCtx.lineTo(277, 240);
  trCtx.lineTo(237, 240);
  trCtx.closePath();
  trCtx.fill();
  for (let x = 0; x < 1024; x += 64) {
    trCtx.fillStyle = (x / 64) % 2 === 0 ? '#dc2626' : '#f8fafc';
    trCtx.fillRect(x, 466, 64, 22);
  }
  const trailerSide = new THREE.CanvasTexture(trCanvas);
  trailerSide.colorSpace = THREE.SRGBColorSpace;
  trailerSide.anisotropy = aniso;

  const [trRearCanvas, trRearCtx] = makeCanvas(512, 512);
  trRearCtx.fillStyle = '#dce2ea';
  trRearCtx.fillRect(0, 0, 512, 512);
  trRearCtx.strokeStyle = '#64748b';
  trRearCtx.lineWidth = 6;
  trRearCtx.strokeRect(12, 12, 488, 488);
  trRearCtx.beginPath();
  trRearCtx.moveTo(256, 12);
  trRearCtx.lineTo(256, 500);
  trRearCtx.stroke();
  for (let x = 0; x < 512; x += 32) {
    trRearCtx.fillStyle = (x / 32) % 2 === 0 ? '#dc2626' : '#f8fafc';
    trRearCtx.fillRect(x, 470, 32, 20);
  }
  const trailerRear = new THREE.CanvasTexture(trRearCanvas);
  trailerRear.colorSpace = THREE.SRGBColorSpace;
  trailerRear.anisotropy = aniso;

  // 6. Flatbed Timber Plank Deck Texture
  const [woodC, woodCtx] = makeCanvas(512, 512);
  woodCtx.fillStyle = '#6b4c30';
  woodCtx.fillRect(0, 0, 512, 512);
  for (let x = 0; x < 512; x += 64) {
    woodCtx.fillStyle = x % 128 === 0 ? '#785638' : '#5e4228';
    woodCtx.fillRect(x + 2, 0, 60, 512);
    woodCtx.fillStyle = 'rgba(20, 12, 6, 0.25)';
    for (let g = 0; g < 18; g++) {
      woodCtx.fillRect(x + 6 + Math.random() * 50, Math.random() * 512, 2, 42);
    }
  }
  const trailerFlatbedWood = new THREE.CanvasTexture(woodC);
  trailerFlatbedWood.wrapS = trailerFlatbedWood.wrapT = THREE.RepeatWrapping;
  trailerFlatbedWood.repeat.set(1, 3);
  trailerFlatbedWood.colorSpace = THREE.SRGBColorSpace;
  trailerFlatbedWood.anisotropy = aniso;

  // 7. Stainless Steel Tanker Shell Texture
  const [tkC, tkCtx] = makeCanvas(512, 512);
  tkCtx.fillStyle = '#d6dde6';
  tkCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 96) {
    tkCtx.fillStyle = 'rgba(100, 116, 139, 0.35)';
    tkCtx.fillRect(0, y, 512, 4);
  }
  // Brushed horizontal grain
  for (let i = 0; i < 600; i++) {
    tkCtx.fillStyle = 'rgba(255,255,255,0.18)';
    tkCtx.fillRect(Math.random() * 512, Math.random() * 512, 40, 1);
  }
  // Red chemical/fuel stripe + hazard diamond
  tkCtx.fillStyle = '#b91c1c';
  tkCtx.fillRect(105, 0, 14, 512);
  tkCtx.fillRect(393, 0, 14, 512);
  const trailerTanker = new THREE.CanvasTexture(tkC);
  trailerTanker.colorSpace = THREE.SRGBColorSpace;
  trailerTanker.anisotropy = aniso;

  // 8. Cargo Crate Texture
  const [crC, crCtx] = makeCanvas(256, 256);
  crCtx.fillStyle = '#a47e53';
  crCtx.fillRect(0, 0, 256, 256);
  crCtx.strokeStyle = '#6f5232';
  crCtx.lineWidth = 14;
  crCtx.strokeRect(7, 7, 242, 242);
  crCtx.beginPath();
  crCtx.moveTo(14, 14);
  crCtx.lineTo(242, 242);
  crCtx.moveTo(242, 14);
  crCtx.lineTo(14, 242);
  crCtx.stroke();
  const cargoCrate = new THREE.CanvasTexture(crC);
  cargoCrate.colorSpace = THREE.SRGBColorSpace;
  cargoCrate.anisotropy = aniso;

  // 9. Boulder Granite Texture
  const [rkC, rkCtx] = makeCanvas(256, 256);
  rkCtx.fillStyle = '#716c66';
  rkCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const shade = 72 + Math.floor(Math.random() * 68);
    rkCtx.fillStyle = `rgb(${shade},${shade - 3},${shade - 7})`;
    rkCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  const boulderRock = new THREE.CanvasTexture(rkC);
  boulderRock.colorSpace = THREE.SRGBColorSpace;

  // 10. Heavy Truck Tire Tread & Sidewalls (v: 0..0.24 & 0.76..1.0 = sidewalls, middle = tread)
  const [tireCanvas, tireCtx] = makeCanvas(512, 256);
  tireCtx.fillStyle = '#1d2025';
  tireCtx.fillRect(0, 0, 512, 256);

  // Dark matte sidewalls with subtle molded sidewall rib bands
  tireCtx.fillStyle = '#17191e';
  tireCtx.fillRect(0, 0, 512, 62);
  tireCtx.fillRect(0, 194, 512, 62);
  tireCtx.fillStyle = '#252930';
  tireCtx.fillRect(0, 40, 512, 4);
  tireCtx.fillRect(0, 212, 512, 4);

  // Circumferential tread channels
  tireCtx.fillStyle = '#0e1014';
  for (const gy of [74, 110, 142, 178]) {
    tireCtx.fillRect(0, gy, 512, 5);
  }

  // Heavy directional lug blocks across tread ribs
  for (let x = 0; x < 512; x += 32) {
    // Outer shoulder lugs
    tireCtx.fillStyle = '#262a31';
    tireCtx.fillRect(x + 2, 58, 22, 15);
    tireCtx.fillRect(x + 12, 184, 22, 15);

    // Center staggered blocks
    tireCtx.fillStyle = '#24282f';
    tireCtx.fillRect(x + 4, 80, 20, 28);
    tireCtx.fillRect(x + 18, 116, 20, 24);
    tireCtx.fillRect(x + 4, 148, 20, 28);

    // Deep sipes between lugs
    tireCtx.fillStyle = '#0c0d11';
    tireCtx.fillRect(x + 25, 58, 7, 140);
  }

  const tireTread = new THREE.CanvasTexture(tireCanvas);
  tireTread.wrapS = THREE.RepeatWrapping;
  tireTread.wrapT = THREE.ClampToEdgeWrapping;
  tireTread.repeat.set(5, 1);
  tireTread.colorSpace = THREE.SRGBColorSpace;
  tireTread.anisotropy = aniso;

  // 11. Corrugated Shipping Container Wall
  const [contCanvas, contCtx] = makeCanvas(512, 256);
  contCtx.fillStyle = '#ffffff';
  contCtx.fillRect(0, 0, 512, 256);
  for (let x = 0; x < 512; x += 24) {
    contCtx.fillStyle = 'rgba(0,0,0,0.16)';
    contCtx.fillRect(x, 0, 10, 256);
    contCtx.fillStyle = 'rgba(255,255,255,0.22)';
    contCtx.fillRect(x + 10, 0, 6, 256);
  }
  const containerWall = new THREE.CanvasTexture(contCanvas);
  containerWall.wrapS = containerWall.wrapT = THREE.RepeatWrapping;
  containerWall.repeat.set(3, 1);
  containerWall.colorSpace = THREE.SRGBColorSpace;
  containerWall.anisotropy = aniso;

  // 12. Yellow/Black Hazard Stripe
  const [hazCanvas, hazCtx] = makeCanvas(256, 256);
  hazCtx.fillStyle = '#eab308';
  hazCtx.fillRect(0, 0, 256, 256);
  hazCtx.fillStyle = '#18181b';
  for (let i = -256; i < 512; i += 48) {
    hazCtx.beginPath();
    hazCtx.moveTo(i, 0);
    hazCtx.lineTo(i + 24, 0);
    hazCtx.lineTo(i + 24 - 256, 256);
    hazCtx.lineTo(i - 256, 256);
    hazCtx.closePath();
    hazCtx.fill();
  }
  const hazardStripe = new THREE.CanvasTexture(hazCanvas);
  hazardStripe.wrapS = hazardStripe.wrapT = THREE.RepeatWrapping;
  hazardStripe.colorSpace = THREE.SRGBColorSpace;
  hazardStripe.anisotropy = aniso;

  // 13. Seamless Wetness Puddle Mask Noise (linear data)
  const [wetC, wetCtx] = makeCanvas(256, 256);
  wetCtx.fillStyle = '#404040';
  wetCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 42; i++) {
    const cx = Math.random() * 256;
    const cy = Math.random() * 256;
    const rad = 18 + Math.random() * 44;
    for (const ox of [-256, 0, 256]) {
      for (const oy of [-256, 0, 256]) {
        const g = wetCtx.createRadialGradient(cx + ox, cy + oy, 2, cx + ox, cy + oy, rad);
        g.addColorStop(0, 'rgba(245, 245, 245, 0.36)');
        g.addColorStop(1, 'rgba(245, 245, 245, 0)');
        wetCtx.fillStyle = g;
        wetCtx.fillRect(cx + ox - rad, cy + oy - rad, rad * 2, rad * 2);
      }
    }
  }
  const wetNoise = new THREE.CanvasTexture(wetC);
  wetNoise.wrapS = wetNoise.wrapT = THREE.RepeatWrapping;
  wetNoise.repeat.set(6, 6);
  wetNoise.colorSpace = THREE.NoColorSpace;
  wetNoise.anisotropy = aniso;

  return {
    roadAsphalt,
    concretePad,
    terrainNoise,
    cabLongNose,
    cabEuroAero,
    cabHeavyOffroad,
    trailerSide,
    trailerRear,
    trailerFlatbedWood,
    trailerTanker,
    cargoCrate,
    boulderRock,
    tireTread,
    containerWall,
    hazardStripe,
    wetNoise,
    dispose: () => {
      roadAsphalt.dispose();
      concretePad.dispose();
      terrainNoise.dispose();
      cabLongNose.dispose();
      cabEuroAero.dispose();
      cabHeavyOffroad.dispose();
      trailerSide.dispose();
      trailerRear.dispose();
      trailerFlatbedWood.dispose();
      trailerTanker.dispose();
      cargoCrate.dispose();
      boulderRock.dispose();
      tireTread.dispose();
      containerWall.dispose();
      hazardStripe.dispose();
      wetNoise.dispose();
    },
  };
}
