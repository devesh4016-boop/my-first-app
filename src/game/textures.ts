import * as THREE from 'three';
import { getRoadSurfaceAt, WORLD_PLAY_HALF } from './config';

export interface ProceduralTexturePack {
  roadMap: THREE.CanvasTexture;
  roadRoughnessMap: THREE.CanvasTexture;
  snowBumpMap: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  roofShingleMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  glowPoolMap: THREE.CanvasTexture;
  flakeMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function configColorTex(tex: THREE.CanvasTexture, anisotropy: number): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configDataTex(tex: THREE.CanvasTexture, anisotropy: number): THREE.CanvasTexture {
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.max(1, Math.min(8, maxAnisotropy));

  // 1. Town Road & Cobblestone Plaza Map (1024x1024 mapped over 56x56 world units)
  const size = 1024;
  const [rc, rctx] = makeCanvas(size, size);
  const [rrc, rrctx] = makeCanvas(size, size);

  // Base crisp lawn-edge snow tint beneath any non-road cells
  rctx.fillStyle = '#dfe9f3';
  rctx.fillRect(0, 0, size, size);
  rrctx.fillStyle = '#e6e6e6';
  rrctx.fillRect(0, 0, size, size);

  const img = rctx.getImageData(0, 0, size, size);
  const rimg = rrctx.getImageData(0, 0, size, size);
  const d = img.data;
  const rd = rimg.data;

  // World mapping helpers
  const worldSpan = WORLD_PLAY_HALF * 2;
  for (let py = 0; py < size; py++) {
    // Flip Z alignment to match PlaneGeometry rotated -PI/2 around X
    const wz = (py / (size - 1) - 0.5) * worldSpan;
    for (let px = 0; px < size; px++) {
      const wx = (px / (size - 1) - 0.5) * worldSpan;
      const surf = getRoadSurfaceAt(wx, wz);
      const idx = (py * size + px) * 4;

      if (surf === 0) {
        // Subtle snowy ground grain
        const n = (Math.sin(px * 0.45) * Math.cos(py * 0.45) + Math.sin((px + py) * 0.13)) * 3;
        d[idx] = Math.min(255, Math.max(0, 224 + n));
        d[idx + 1] = Math.min(255, Math.max(0, 234 + n));
        d[idx + 2] = Math.min(255, Math.max(0, 244 + n));
        d[idx + 3] = 255;
        rd[idx] = rd[idx + 1] = rd[idx + 2] = 230;
        rd[idx + 3] = 255;
      } else if (surf === 1) {
        // Dark alpine slate asphalt with warm wet aggregate speckle
        const hash = Math.sin(px * 12.9898 + py * 78.233) * 43758.5453;
        const grain = (hash - Math.floor(hash) - 0.5) * 14;
        let r = 68 + grain;
        let g = 75 + grain;
        let b = 88 + grain;

        // Subtle warm painted dashed centerline on cross roads & ring road
        const ax = Math.abs(wx);
        const az = Math.abs(wz);
        const nearCrossX = ax < 0.18 && az > 8.2 && az < 14.5 && Math.floor(az * 0.9) % 2 === 0;
        const nearCrossZ = az < 0.18 && ax > 8.2 && ax < 14.5 && Math.floor(ax * 0.9) % 2 === 0;
        const bx = ax - (17.4 - 4.6);
        const bz = az - (17.4 - 4.6);
        const sdBox = Math.hypot(Math.max(bx, 0), Math.max(bz, 0)) + Math.min(Math.max(bx, bz), 0) - 4.6;
        const onRingDash = Math.abs(sdBox) < 0.16 && (Math.floor((wx + wz) * 0.65) & 1) === 0 && ax > 3.2 && az > 3.2;

        if (nearCrossX || nearCrossZ || onRingDash) {
          r = 228;
          g = 194;
          b = 112;
        }

        // Light curb border highlight near road edges
        const isEdge =
          getRoadSurfaceAt(wx + 0.35, wz) === 0 ||
          getRoadSurfaceAt(wx - 0.35, wz) === 0 ||
          getRoadSurfaceAt(wx, wz + 0.35) === 0 ||
          getRoadSurfaceAt(wx, wz - 0.35) === 0;
        if (isEdge) {
          r = 118 + grain * 0.4;
          g = 123 + grain * 0.4;
          b = 132 + grain * 0.4;
        }

        d[idx] = Math.min(255, Math.max(0, r));
        d[idx + 1] = Math.min(255, Math.max(0, g));
        d[idx + 2] = Math.min(255, Math.max(0, b));
        d[idx + 3] = 255;

        // Slightly glossy wet asphalt patches
        const rough = isEdge ? 205 : 138 + Math.sin(wx * 0.7) * Math.cos(wz * 0.7) * 28;
        rd[idx] = rd[idx + 1] = rd[idx + 2] = Math.max(85, Math.min(230, rough));
        rd[idx + 3] = 255;
      } else {
        // Warm cozy cobblestone plaza
        const row = Math.floor(wz * 2.2);
        const col = Math.floor(wx * 2.2 + (row & 1) * 0.5);
        const fu = (wx * 2.2 + (row & 1) * 0.5) - col;
        const fv = wz * 2.2 - row;
        const mortar = fu < 0.08 || fv < 0.08 || fu > 0.92 || fv > 0.92;
        const stoneHash = Math.sin(col * 37.1 + row * 91.7) * 43758.5453;
        const v = (stoneHash - Math.floor(stoneHash) - 0.5) * 24;
        if (mortar) {
          d[idx] = 88;
          d[idx + 1] = 84;
          d[idx + 2] = 80;
          rd[idx] = rd[idx + 1] = rd[idx + 2] = 235;
        } else {
          d[idx] = Math.min(255, Math.max(0, 146 + v));
          d[idx + 1] = Math.min(255, Math.max(0, 134 + v * 0.9));
          d[idx + 2] = Math.min(255, Math.max(0, 122 + v * 0.8));
          rd[idx] = rd[idx + 1] = rd[idx + 2] = 165;
        }
        d[idx + 3] = 255;
        rd[idx + 3] = 255;
      }
    }
  }
  rctx.putImageData(img, 0, 0);
  rrctx.putImageData(rimg, 0, 0);

  const roadMap = configColorTex(new THREE.CanvasTexture(rc), aniso);
  const roadRoughnessMap = configDataTex(new THREE.CanvasTexture(rrc), aniso);

  // 2. Crisp Snow Sparkle Bump Map
  const [sc, sctx] = makeCanvas(256, 256);
  sctx.fillStyle = '#808080';
  sctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4200; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = Math.random() * 2.2 + 0.5;
    const v = Math.floor(110 + Math.random() * 145);
    sctx.fillStyle = `rgb(${v},${v},${v})`;
    sctx.beginPath();
    sctx.arc(x, y, r, 0, Math.PI * 2);
    sctx.fill();
  }
  const snowBumpMap = configDataTex(new THREE.CanvasTexture(sc), aniso);
  snowBumpMap.wrapS = snowBumpMap.wrapT = THREE.RepeatWrapping;
  snowBumpMap.repeat.set(8, 8);

  // 3. Chalet Warm Timber Plank Map
  const [wc, wctx] = makeCanvas(256, 256);
  wctx.fillStyle = '#c4925e';
  wctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const shade = (Math.random() - 0.5) * 20;
    wctx.fillStyle = `rgb(${Math.round(188 + shade)}, ${Math.round(140 + shade * 0.8)}, ${Math.round(96 + shade * 0.6)})`;
    wctx.fillRect(0, y, 256, 30);
    wctx.fillStyle = 'rgba(72,44,24,0.38)';
    wctx.fillRect(0, y + 30, 256, 2);
    for (let g = 0; g < 18; g++) {
      wctx.fillStyle = 'rgba(95,60,30,0.08)';
      wctx.fillRect(Math.random() * 256, y + Math.random() * 28, 30 + Math.random() * 50, 1.5);
    }
  }
  const woodMap = configColorTex(new THREE.CanvasTexture(wc), aniso);
  woodMap.wrapS = woodMap.wrapT = THREE.RepeatWrapping;

  // 4. Roof Shingle Texture
  const [shc, shctx] = makeCanvas(256, 256);
  shctx.fillStyle = '#5a4339';
  shctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 12; row++) {
    const y = row * 22;
    const offset = (row % 2) * 16;
    for (let col = -1; col < 9; col++) {
      const x = col * 32 + offset;
      const v = (Math.random() - 0.5) * 22;
      shctx.fillStyle = `rgb(${Math.round(92 + v)}, ${Math.round(70 + v * 0.8)}, ${Math.round(62 + v * 0.8)})`;
      shctx.fillRect(x + 1, y + 1, 30, 20);
      shctx.fillStyle = 'rgba(30,22,18,0.35)';
      shctx.fillRect(x, y + 20, 32, 2);
    }
  }
  const roofShingleMap = configColorTex(new THREE.CanvasTexture(shc), aniso);
  roofShingleMap.wrapS = roofShingleMap.wrapT = THREE.RepeatWrapping;

  // 5. Soft Radial Contact Shadow
  const [csc, csctx] = makeCanvas(128, 128);
  const cgrad = csctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  cgrad.addColorStop(0, 'rgba(32, 46, 68, 0.58)');
  cgrad.addColorStop(0.55, 'rgba(38, 55, 82, 0.24)');
  cgrad.addColorStop(1, 'rgba(38, 55, 82, 0)');
  csctx.fillStyle = cgrad;
  csctx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(csc);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  // 6. Warm Lamp Ground Glow Pool
  const [gpc, gpctx] = makeCanvas(128, 128);
  const ggrad = gpctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  ggrad.addColorStop(0, 'rgba(255, 210, 125, 0.5)');
  ggrad.addColorStop(0.45, 'rgba(255, 190, 95, 0.22)');
  ggrad.addColorStop(1, 'rgba(255, 180, 80, 0)');
  gpctx.fillStyle = ggrad;
  gpctx.fillRect(0, 0, 128, 128);
  const glowPoolMap = new THREE.CanvasTexture(gpc);
  glowPoolMap.colorSpace = THREE.SRGBColorSpace;

  // 7. Soft Snow Flake / Puff Sprite
  const [fc, fctx] = makeCanvas(64, 64);
  const fgrad = fctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  fgrad.addColorStop(0, 'rgba(255,255,255,1)');
  fgrad.addColorStop(0.6, 'rgba(244,250,255,0.85)');
  fgrad.addColorStop(1, 'rgba(230,242,255,0)');
  fctx.fillStyle = fgrad;
  fctx.fillRect(0, 0, 64, 64);
  const flakeMap = new THREE.CanvasTexture(fc);
  flakeMap.colorSpace = THREE.SRGBColorSpace;

  return {
    roadMap,
    roadRoughnessMap,
    snowBumpMap,
    woodMap,
    roofShingleMap,
    contactShadowMap,
    glowPoolMap,
    flakeMap,
    dispose: () => {
      roadMap.dispose();
      roadRoughnessMap.dispose();
      snowBumpMap.dispose();
      woodMap.dispose();
      roofShingleMap.dispose();
      contactShadowMap.dispose();
      glowPoolMap.dispose();
      flakeMap.dispose();
    },
  };
}
