import * as THREE from 'three';
import { getRoadSurfaceAt, getTerrainHeightAt } from './config';
import type { ProceduralTexturePack } from './textures';
import type { BoxCollider, CircleCollider, GoldenDrift, KnockableProp } from './types';

export interface VillageBuildResult {
  group: THREE.Group;
  boxColliders: BoxCollider[];
  circleColliders: CircleCollider[];
  chimneyPositions: THREE.Vector3[];
  twinkleMaterials: THREE.MeshStandardMaterial[];
  knockableMeshes: Map<number, THREE.Group>;
  knockableProps: KnockableProp[];
  goldenDriftMeshes: Map<number, THREE.Group>;
  goldenDrifts: GoldenDrift[];
  dispose: () => void;
}

export function buildAlpineVillage(textures: ProceduralTexturePack): VillageBuildResult {
  const group = new THREE.Group();
  const boxColliders: BoxCollider[] = [];
  const circleColliders: CircleCollider[] = [];
  const chimneyPositions: THREE.Vector3[] = [];
  const twinkleMaterials: THREE.MeshStandardMaterial[] = [];
  const knockableMeshes = new Map<number, THREE.Group>();
  const knockableProps: KnockableProp[] = [];
  const goldenDriftMeshes = new Map<number, THREE.Group>();
  const goldenDrifts: GoldenDrift[] = [];
  const disposables: { dispose: () => void }[] = [];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Shared PBR materials
  const snowTerrainMat = track(
    new THREE.MeshStandardMaterial({
      color: '#eaf2fa',
      roughness: 0.88,
      metalness: 0.02,
      bumpMap: textures.snowBumpMap,
      bumpScale: 0.08,
    })
  );
  const stoneMat = track(
    new THREE.MeshStandardMaterial({
      color: '#7f848c',
      roughness: 0.92,
      metalness: 0.04,
    })
  );
  const darkWoodMat = track(
    new THREE.MeshStandardMaterial({
      color: '#5a3a24',
      roughness: 0.86,
      metalness: 0.04,
    })
  );
  const roofSnowMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f5f9ff',
      roughness: 0.84,
      metalness: 0.02,
    })
  );
  const shingleMat = track(
    new THREE.MeshStandardMaterial({
      color: '#6e5245',
      map: textures.roofShingleMap,
      roughness: 0.9,
      metalness: 0.04,
    })
  );
  const windowGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffdf9e',
      emissive: '#ffaa44',
      emissiveIntensity: 1.35,
      roughness: 0.25,
    })
  );
  const ironMat = track(
    new THREE.MeshStandardMaterial({
      color: '#2c323a',
      roughness: 0.45,
      metalness: 0.78,
    })
  );
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
  );
  const glowPoolMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.glowPoolMap,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    })
  );

  // 1. Extended natural rolling snow valley floor (no floating box edges!)
  const terrainGeo = track(new THREE.PlaneGeometry(240, 240, 72, 72));
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = getTerrainHeightAt(x, z);
    // Slightly drop terrain underneath the town road bed so zero z-fighting
    posAttr.setY(i, Math.max(Math.abs(x), Math.abs(z)) < 26.2 ? -0.06 : h - 0.02);
  }
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, snowTerrainMat);
  terrain.receiveShadow = true;
  group.add(terrain);

  // 2. Crisp Road & Cobblestone Plaza base plane (y = 0.0)
  const roadGeo = track(new THREE.PlaneGeometry(56, 56));
  roadGeo.rotateX(-Math.PI / 2);
  const roadMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.roadMap,
      roughnessMap: textures.roadRoughnessMap,
      roughness: 1.0,
      metalness: 0.08,
    })
  );
  const roadPlane = new THREE.Mesh(roadGeo, roadMat);
  roadPlane.position.y = 0.0;
  roadPlane.receiveShadow = true;
  group.add(roadPlane);

  // 3. Distant Ring of Layered Alpine Mountain Peaks (framing horizon naturally)
  const peakRockMat = track(
    new THREE.MeshStandardMaterial({
      color: '#6b7e94',
      roughness: 0.94,
      metalness: 0.05,
      flatShading: true,
    })
  );
  const peakCapMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f0f5fc',
      roughness: 0.85,
      flatShading: true,
    })
  );
  const peakCount = 24;
  for (let i = 0; i < peakCount; i++) {
    const angle = (i / peakCount) * Math.PI * 2 + (i % 2) * 0.08;
    const dist = 68 + (i % 3) * 14 + Math.sin(i * 3.1) * 6;
    const px = Math.cos(angle) * dist;
    const pz = Math.sin(angle) * dist;
    const h = 22 + (i % 4) * 7 + Math.sin(i * 5.7) * 5;
    const r = 13 + (i % 3) * 5;
    const peak = new THREE.Group();
    const rock = new THREE.Mesh(track(new THREE.ConeGeometry(r, h, 7)), peakRockMat);
    rock.position.y = h * 0.5 - 2;
    rock.rotation.y = i * 0.7;
    peak.add(rock);

    const cap = new THREE.Mesh(track(new THREE.ConeGeometry(r * 0.48, h * 0.44, 7)), peakCapMat);
    cap.position.y = h * 0.78 - 2;
    cap.rotation.y = i * 0.7;
    peak.add(cap);

    peak.position.set(px, 0, pz);
    group.add(peak);
  }

  // 4. Town Square Centerpiece: Stone Planter + Decorated Grand Spruce Tree
  const plazaIsland = new THREE.Group();
  const baseCurb = new THREE.Mesh(track(new THREE.CylinderGeometry(2.75, 2.95, 0.42, 16)), stoneMat);
  baseCurb.position.y = 0.21;
  baseCurb.castShadow = true;
  baseCurb.receiveShadow = true;
  plazaIsland.add(baseCurb);

  const islandSnow = new THREE.Mesh(track(new THREE.CylinderGeometry(2.45, 2.55, 0.18, 16)), roofSnowMat);
  islandSnow.position.y = 0.44;
  islandSnow.receiveShadow = true;
  plazaIsland.add(islandSnow);

  const bigTrunk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.32, 0.46, 2.2, 8)), darkWoodMat);
  bigTrunk.position.y = 1.4;
  bigTrunk.castShadow = true;
  plazaIsland.add(bigTrunk);

  const evergreenMat = track(
    new THREE.MeshStandardMaterial({ color: '#24523b', roughness: 0.9, metalness: 0.02 })
  );
  const tiers = [
    { y: 2.35, r: 2.35, h: 2.6 },
    { y: 3.9, r: 1.85, h: 2.3 },
    { y: 5.25, r: 1.35, h: 2.0 },
    { y: 6.4, r: 0.85, h: 1.65 },
  ];
  tiers.forEach((t) => {
    const foliage = new THREE.Mesh(track(new THREE.ConeGeometry(t.r, t.h, 9)), evergreenMat);
    foliage.position.y = t.y;
    foliage.castShadow = true;
    foliage.receiveShadow = true;
    plazaIsland.add(foliage);

    const snowCap = new THREE.Mesh(track(new THREE.ConeGeometry(t.r * 0.88, t.h * 0.38, 9)), roofSnowMat);
    snowCap.position.y = t.y + t.h * 0.32;
    plazaIsland.add(snowCap);
  });

  // Twinkling warm festive bulbs on central spruce
  const bulbColors = ['#ffd166', '#ef476f', '#ffeaa7', '#56cfe1'];
  bulbColors.forEach((c) => {
    twinkleMaterials.push(
      track(
        new THREE.MeshStandardMaterial({
          color: c,
          emissive: c,
          emissiveIntensity: 1.5,
          roughness: 0.2,
        })
      )
    );
  });
  const ornamentGeo = track(new THREE.SphereGeometry(0.14, 8, 8));
  for (let i = 0; i < 22; i++) {
    const tierIdx = i % tiers.length;
    const t = tiers[tierIdx];
    const ang = i * 1.9 + tierIdx * 0.6;
    const rad = t.r * 0.72;
    const m = new THREE.Mesh(ornamentGeo, twinkleMaterials[i % twinkleMaterials.length]);
    m.position.set(Math.cos(ang) * rad, t.y - t.h * 0.24, Math.sin(ang) * rad);
    plazaIsland.add(m);
  }

  // Golden star topper
  const starMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffe066',
      emissive: '#ffbe0b',
      emissiveIntensity: 1.9,
      metalness: 0.6,
      roughness: 0.2,
    })
  );
  const star = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.45, 0)), starMat);
  star.position.y = 7.42;
  plazaIsland.add(star);

  group.add(plazaIsland);
  circleColliders.push({ x: 0, z: 0, radius: 2.95 });

  // 5. Cozy Alpine Chalet Cottages (placed snugly in the 4 inner blocks + outer overlook!)
  const wallPalette = ['#c99664', '#a84438', '#4f7363', '#e2d7c5'];
  const buildChalet = (
    x: number,
    z: number,
    rotY: number,
    w: number,
    d: number,
    h: number,
    colorIdx: number
  ) => {
    const chalet = new THREE.Group();
    chalet.position.set(x, 0, z);
    chalet.rotation.y = rotY;

    // Contact shadow pad
    const sh = new THREE.Mesh(track(new THREE.PlaneGeometry(w + 2.4, d + 2.4)), shadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.025;
    chalet.add(sh);

    // Stone foundation
    const foundation = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.3, 0.55, d + 0.3)), stoneMat);
    foundation.position.y = 0.275;
    foundation.castShadow = true;
    foundation.receiveShadow = true;
    chalet.add(foundation);

    // Timber walls
    const wallMat = track(
      new THREE.MeshStandardMaterial({
        color: wallPalette[colorIdx % wallPalette.length],
        map: textures.woodMap,
        roughness: 0.86,
        metalness: 0.03,
      })
    );
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, d)), wallMat);
    body.position.y = 0.55 + h * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    chalet.add(body);

    // Pitched chalet roof via ExtrudeGeometry gable prism
    const roofH = 2.05;
    const overhang = 0.65;
    const gShape = new THREE.Shape();
    gShape.moveTo(-(w * 0.5 + overhang), 0);
    gShape.lineTo(0, roofH);
    gShape.lineTo(w * 0.5 + overhang, 0);
    gShape.closePath();

    const roofGeo = track(
      new THREE.ExtrudeGeometry(gShape, {
        depth: d + overhang * 1.8,
        bevelEnabled: false,
      })
    );
    roofGeo.translate(0, 0, -(d + overhang * 1.8) * 0.5);
    const roofMesh = new THREE.Mesh(roofGeo, shingleMat);
    roofMesh.position.y = 0.55 + h - 0.1;
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    chalet.add(roofMesh);

    // Thick cozy snow blanket cap sitting flush on the pitched roof
    const snowShape = new THREE.Shape();
    snowShape.moveTo(-(w * 0.5 + overhang + 0.08), 0.14);
    snowShape.lineTo(0, roofH + 0.28);
    snowShape.lineTo(w * 0.5 + overhang + 0.08, 0.14);
    snowShape.lineTo(w * 0.5 + overhang - 0.22, -0.05);
    snowShape.lineTo(0, roofH - 0.04);
    snowShape.lineTo(-(w * 0.5 + overhang - 0.22), -0.05);
    snowShape.closePath();
    const snowGeo = track(
      new THREE.ExtrudeGeometry(snowShape, {
        depth: d + overhang * 1.85,
        bevelEnabled: true,
        bevelSize: 0.06,
        bevelThickness: 0.06,
        bevelSegments: 2,
      })
    );
    snowGeo.translate(0, 0, -(d + overhang * 1.85) * 0.5);
    const snowCap = new THREE.Mesh(snowGeo, roofSnowMat);
    snowCap.position.y = 0.55 + h - 0.04;
    snowCap.castShadow = true;
    snowCap.receiveShadow = true;
    chalet.add(snowCap);

    // Stone chimney with smoke emitter position
    const chimX = w * 0.28;
    const chimZ = -d * 0.18;
    const chimney = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 1.8, 0.76)), stoneMat);
    chimney.position.set(chimX, 0.55 + h + 1.15, chimZ);
    chimney.castShadow = true;
    chalet.add(chimney);

    const chimLip = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 0.16, 0.92)), roofSnowMat);
    chimLip.position.set(chimX, 0.55 + h + 2.08, chimZ);
    chalet.add(chimLip);

    // Compute world chimney top for smoke puffs
    const worldChim = new THREE.Vector3(chimX, 0.55 + h + 2.35, chimZ);
    worldChim.applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    worldChim.add(new THREE.Vector3(x, 0, z));
    chimneyPositions.push(worldChim);

    // Wooden front door & warm glowing windows
    const door = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 1.65, 0.12)), darkWoodMat);
    door.position.set(0, 1.38, d * 0.5 + 0.04);
    chalet.add(door);

    const winGeo = track(new THREE.BoxGeometry(0.88, 0.88, 0.12));
    const frameGeo = track(new THREE.BoxGeometry(1.04, 1.04, 0.08));
    [-w * 0.3, w * 0.3].forEach((wx) => {
      // Front windows
      const fr = new THREE.Mesh(frameGeo, darkWoodMat);
      fr.position.set(wx, 1.9, d * 0.5 + 0.02);
      chalet.add(fr);
      const wn = new THREE.Mesh(winGeo, windowGlowMat);
      wn.position.set(wx, 1.9, d * 0.5 + 0.05);
      chalet.add(wn);

      // Rear windows
      const rfr = new THREE.Mesh(frameGeo, darkWoodMat);
      rfr.position.set(wx, 1.9, -d * 0.5 - 0.02);
      chalet.add(rfr);
      const rwn = new THREE.Mesh(winGeo, windowGlowMat);
      rwn.position.set(wx, 1.9, -d * 0.5 - 0.05);
      chalet.add(rwn);
    });

    // Porch awning & tiny hanging warm lantern
    const porch = new THREE.Mesh(track(new THREE.BoxGeometry(1.8, 0.18, 0.72)), darkWoodMat);
    porch.position.set(0, 2.38, d * 0.5 + 0.36);
    chalet.add(porch);

    const lantern = new THREE.Mesh(track(new THREE.SphereGeometry(0.14, 8, 8)), windowGlowMat);
    lantern.position.set(0.68, 2.18, d * 0.5 + 0.52);
    chalet.add(lantern);

    group.add(chalet);

    // Axis-aligned box collider with generous sliding margin
    const rotated = Math.abs(Math.sin(rotY)) > 0.7;
    const hw = (rotated ? d : w) * 0.5 + 0.35;
    const hd = (rotated ? w : d) * 0.5 + 0.35;
    boxColliders.push({
      minX: x - hw,
      maxX: x + hw,
      minZ: z - hd,
      maxZ: z + hd,
    });
  };

  // Four charming inner town-block chalets
  buildChalet(-10.5, -10.5, 0, 5.2, 4.4, 2.7, 0);
  buildChalet(10.5, -10.5, 0, 5.4, 4.2, 2.9, 1);
  buildChalet(-10.5, 10.5, Math.PI, 5.0, 4.3, 2.6, 2);
  buildChalet(10.5, 10.5, Math.PI, 5.3, 4.5, 2.8, 3);

  // Outer landmark chalets (Bakery on South, Alpine Lodge on North)
  buildChalet(0, -24.8, 0, 7.6, 4.2, 3.2, 1);
  buildChalet(0, 24.8, Math.PI, 7.4, 4.2, 3.0, 0);
  buildChalet(-24.8, 0, Math.PI / 2, 6.2, 4.2, 2.8, 3);
  buildChalet(24.8, 0, -Math.PI / 2, 6.2, 4.2, 2.8, 2);

  // 6. Cozy Warm Iron Streetlamps ringing the Village Square & crossroads
  const lampPositions: [number, number][] = [
    [-8.4, -3.5], [8.4, -3.5], [-8.4, 3.5], [8.4, 3.5],
    [-3.5, -8.4], [3.5, -8.4], [-3.5, 8.4], [3.5, 8.4],
    [-14.2, -14.2], [14.2, -14.2], [-14.2, 14.2], [14.2, 14.2],
  ];
  const poleGeo = track(new THREE.CylinderGeometry(0.08, 0.12, 3.4, 8));
  const lampCapGeo = track(new THREE.ConeGeometry(0.32, 0.25, 6));
  const lampGlobeGeo = track(new THREE.SphereGeometry(0.22, 10, 10));
  const lampPoolGeo = track(new THREE.PlaneGeometry(4.4, 4.4));

  lampPositions.forEach(([lx, lz]) => {
    const lamp = new THREE.Group();
    lamp.position.set(lx, 0, lz);
    const pole = new THREE.Mesh(poleGeo, ironMat);
    pole.position.y = 1.7;
    pole.castShadow = true;
    lamp.add(pole);

    const globe = new THREE.Mesh(lampGlobeGeo, windowGlowMat);
    globe.position.y = 3.5;
    lamp.add(globe);

    const cap = new THREE.Mesh(lampCapGeo, ironMat);
    cap.position.y = 3.74;
    lamp.add(cap);

    // Warm soft pool on the snow/cobblestone below
    const pool = new THREE.Mesh(lampPoolGeo, glowPoolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.04;
    lamp.add(pool);

    group.add(lamp);
    circleColliders.push({ x: lx, z: lz, radius: 0.35 });
  });

  // 7. Dense Instanced Snow-Dusted Pine Forest surrounding the town bowl
  const treeCoords: { x: number; z: number; s: number; rot: number; tint: number }[] = [];
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // A few small cozy accent pines inside the inner yards
  const yardTrees: [number, number, number][] = [
    [-6.6, -12.0, 0.72], [6.6, -12.0, 0.68], [-13.6, -7.2, 0.65], [13.6, -7.2, 0.7],
    [-6.6, 12.0, 0.72], [6.6, 12.0, 0.68], [-13.6, 7.2, 0.66], [13.6, 7.2, 0.72],
  ];
  yardTrees.forEach(([tx, tz, ts]) => {
    treeCoords.push({ x: tx, z: tz, s: ts, rot: rand() * Math.PI * 2, tint: 0.88 + rand() * 0.24 });
    circleColliders.push({ x: tx, z: tz, radius: 0.55 });
  });

  // Ring of 160 forest pines outside the town perimeter
  for (let i = 0; i < 160; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 29.0 + rand() * 32.0;
    const tx = Math.cos(ang) * dist;
    const tz = Math.sin(ang) * dist;
    if (getRoadSurfaceAt(tx, tz) !== 0) continue;
    treeCoords.push({
      x: tx,
      z: tz,
      s: 0.78 + rand() * 0.65,
      rot: rand() * Math.PI * 2,
      tint: 0.82 + rand() * 0.34,
    });
  }

  const treeCount = treeCoords.length;
  const trunkGeo = track(new THREE.CylinderGeometry(0.18, 0.26, 1.4, 6));
  const foliage1Geo = track(new THREE.ConeGeometry(1.45, 2.2, 7));
  const foliage2Geo = track(new THREE.ConeGeometry(1.08, 1.9, 7));
  const capGeo = track(new THREE.ConeGeometry(1.18, 0.78, 7));
  const pineGreenMat = track(
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, metalness: 0.02 })
  );

  const instTrunks = new THREE.InstancedMesh(trunkGeo, darkWoodMat, treeCount);
  const instF1 = new THREE.InstancedMesh(foliage1Geo, pineGreenMat, treeCount);
  const instF2 = new THREE.InstancedMesh(foliage2Geo, pineGreenMat, treeCount);
  const instCaps = new THREE.InstancedMesh(capGeo, roofSnowMat, treeCount);
  instF1.castShadow = true;
  instF2.castShadow = true;

  const dummy = new THREE.Object3D();
  const baseGreen = new THREE.Color('#27543c');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < treeCount; i++) {
    const tc = treeCoords[i];
    const groundY = getTerrainHeightAt(tc.x, tc.z);

    dummy.rotation.set(0, tc.rot, 0);
    dummy.scale.setScalar(tc.s);

    dummy.position.set(tc.x, groundY + 0.7 * tc.s, tc.z);
    dummy.updateMatrix();
    instTrunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tc.x, groundY + 2.0 * tc.s, tc.z);
    dummy.updateMatrix();
    instF1.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tc.x, groundY + 3.25 * tc.s, tc.z);
    dummy.updateMatrix();
    instF2.setMatrixAt(i, dummy.matrix);

    dummy.position.set(tc.x, groundY + 3.9 * tc.s, tc.z);
    dummy.updateMatrix();
    instCaps.setMatrixAt(i, dummy.matrix);

    tmpColor.copy(baseGreen).multiplyScalar(tc.tint);
    instF1.setColorAt(i, tmpColor);
    instF2.setColorAt(i, tmpColor);
  }
  instTrunks.instanceMatrix.needsUpdate = true;
  instF1.instanceMatrix.needsUpdate = true;
  instF2.instanceMatrix.needsUpdate = true;
  instCaps.instanceMatrix.needsUpdate = true;
  if (instF1.instanceColor) instF1.instanceColor.needsUpdate = true;
  if (instF2.instanceColor) instF2.instanceColor.needsUpdate = true;
  instTrunks.computeBoundingSphere();
  instF1.computeBoundingSphere();
  instF2.computeBoundingSphere();
  instCaps.computeBoundingSphere();
  group.add(instTrunks, instF1, instF2, instCaps);

  // 8. Playful Knockable Snowmen & Gift Crates placed at fun corners
  const carrotMat = track(new THREE.MeshStandardMaterial({ color: '#f3722c', roughness: 0.7 }));
  const scarfMat = track(new THREE.MeshStandardMaterial({ color: '#d62828', roughness: 0.9 }));
  const coalMat = track(new THREE.MeshStandardMaterial({ color: '#1b1d20', roughness: 0.9 }));
  const crateMat = track(new THREE.MeshStandardMaterial({ color: '#d48d3b', roughness: 0.78 }));
  const ribbonMat = track(new THREE.MeshStandardMaterial({ color: '#d63e34', roughness: 0.4 }));

  const createSnowmanMesh = (): THREE.Group => {
    const sm = new THREE.Group();
    const sh = new THREE.Mesh(track(new THREE.PlaneGeometry(1.6, 1.6)), shadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.03;
    sm.add(sh);

    const b1 = new THREE.Mesh(track(new THREE.SphereGeometry(0.54, 12, 10)), roofSnowMat);
    b1.position.y = 0.48;
    b1.castShadow = true;
    sm.add(b1);

    const b2 = new THREE.Mesh(track(new THREE.SphereGeometry(0.4, 12, 10)), roofSnowMat);
    b2.position.y = 1.16;
    b2.castShadow = true;
    sm.add(b2);

    const scarf = new THREE.Mesh(track(new THREE.TorusGeometry(0.32, 0.08, 6, 14)), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 1.48;
    sm.add(scarf);

    const head = new THREE.Mesh(track(new THREE.SphereGeometry(0.28, 12, 10)), roofSnowMat);
    head.position.y = 1.7;
    head.castShadow = true;
    sm.add(head);

    const nose = new THREE.Mesh(track(new THREE.ConeGeometry(0.06, 0.34, 6)), carrotMat);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.7, 0.34);
    sm.add(nose);

    const hat = new THREE.Mesh(track(new THREE.CylinderGeometry(0.2, 0.2, 0.34, 10)), coalMat);
    hat.position.y = 2.04;
    sm.add(hat);
    const brim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 12)), coalMat);
    brim.position.y = 1.9;
    sm.add(brim);

    return sm;
  };

  const createGiftCrateMesh = (): THREE.Group => {
    const cg = new THREE.Group();
    const sh = new THREE.Mesh(track(new THREE.PlaneGeometry(1.5, 1.5)), shadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.03;
    cg.add(sh);

    const box = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 0.85, 0.95)), crateMat);
    box.position.y = 0.43;
    box.castShadow = true;
    cg.add(box);

    const rib1 = new THREE.Mesh(track(new THREE.BoxGeometry(1.0, 0.9, 0.2)), ribbonMat);
    rib1.position.y = 0.43;
    cg.add(rib1);

    const rib2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 0.9, 1.0)), ribbonMat);
    rib2.position.y = 0.43;
    cg.add(rib2);

    const bow = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.2, 0)), ribbonMat);
    bow.position.y = 0.98;
    cg.add(bow);

    return cg;
  };

  const propSpots: { x: number; z: number; kind: 'snowman' | 'crate' }[] = [
    { x: -17.4, z: -6.5, kind: 'snowman' },
    { x: 17.4, z: -6.5, kind: 'crate' },
    { x: -17.4, z: 6.5, kind: 'crate' },
    { x: 17.4, z: 6.5, kind: 'snowman' },
    { x: -6.5, z: -17.4, kind: 'snowman' },
    { x: 6.5, z: -17.4, kind: 'crate' },
    { x: -6.5, z: 17.4, kind: 'crate' },
    { x: 6.5, z: 17.4, kind: 'snowman' },
    { x: 0, z: -12.6, kind: 'snowman' },
    { x: 0, z: 12.6, kind: 'snowman' },
    { x: -12.6, z: 0, kind: 'crate' },
    { x: 12.6, z: 0, kind: 'crate' },
  ];

  propSpots.forEach((p, idx) => {
    const mesh = p.kind === 'snowman' ? createSnowmanMesh() : createGiftCrateMesh();
    mesh.position.set(p.x, 0, p.z);
    mesh.rotation.y = idx * 1.1;
    group.add(mesh);
    knockableMeshes.set(idx, mesh);
    knockableProps.push({
      id: idx,
      kind: p.kind,
      x: p.x,
      z: p.z,
      radius: 0.95,
      active: true,
      respawnTimer: 0,
    });
  });

  // 9. Golden Drift Bonus Pools (glinting warm piles worth 3× coins & instant boost!)
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffd166',
      emissive: '#f4a261',
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.65,
    })
  );
  const goldRingMat = track(
    new THREE.MeshBasicMaterial({
      color: '#ffbe0b',
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const goldenSpots: [number, number][] = [
    [-17.4, -15.2], [17.4, -15.2], [-17.4, 15.2], [17.4, 15.2],
    [0, -21.2], [0, 21.2], [-5.2, -5.2],
  ];
  goldenSpots.forEach(([gx, gz], idx) => {
    const gg = new THREE.Group();
    gg.position.set(gx, 0.05, gz);

    const ring = new THREE.Mesh(track(new THREE.RingGeometry(1.1, 1.55, 24)), goldRingMat);
    ring.rotation.x = -Math.PI / 2;
    gg.add(ring);

    const gem = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.58, 0)), goldMat);
    gem.position.y = 1.15;
    gg.add(gem);

    const pile = new THREE.Mesh(track(new THREE.SphereGeometry(0.95, 10, 6)), roofSnowMat);
    pile.scale.set(1.25, 0.42, 1.25);
    pile.position.y = 0.08;
    gg.add(pile);

    gg.visible = false;
    group.add(gg);
    goldenDriftMeshes.set(idx, gg);
    goldenDrifts.push({
      id: idx,
      x: gx,
      z: gz,
      radius: 1.9,
      active: false,
      pulsePhase: idx * 0.9,
    });
  });

  return {
    group,
    boxColliders,
    circleColliders,
    chimneyPositions,
    twinkleMaterials,
    knockableMeshes,
    knockableProps,
    goldenDriftMeshes,
    goldenDrifts,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
