import * as THREE from 'three';
import { getPaintDef, getVehicleDef } from './config';
import type { BladeAngleMode, EquipmentId, PaintId, UpgradeLevels, VehicleId } from './types';

export interface PlowRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  bladeGroup: THREE.Group;
  beaconSpinner: THREE.Group;
  beaconLight: THREE.PointLight;
  wheelFL: THREE.Group;
  wheelFR: THREE.Group;
  wheelRL: THREE.Group;
  wheelRR: THREE.Group;
  exhaustStacks: THREE.Group;
  salterGlow: THREE.Mesh;
  tipJarBrass: THREE.Group;
  bladeWings: THREE.Group;
  boostFlames: THREE.Group;
  updateVisualUpgrades: (
    upgrades: UpgradeLevels,
    paint: PaintId,
    equipment: EquipmentId,
    vehicle: VehicleId
  ) => void;
  setFpvMode: (fpv: boolean) => void;
  setHeadlights: (on: boolean) => void;
  animate: (
    dt: number,
    time: number,
    speed: number,
    steerAngle: number,
    rollTarget: number,
    pitchTarget: number,
    boosting: boolean,
    bladeAngleMode: BladeAngleMode,
    bladeRaised: boolean
  ) => void;
  dispose: () => void;
}

export function createPlowRig(contactShadowMap: THREE.CanvasTexture): PlowRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Materials with crisp roughness/metalness contrast
  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#c93a2b',
      roughness: 0.28,
      metalness: 0.22,
      clearcoat: 0.78,
      clearcoatRoughness: 0.16,
    })
  );
  const accentMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e8a838',
      roughness: 0.34,
      metalness: 0.55,
    })
  );
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({
      color: '#252a32',
      roughness: 0.62,
      metalness: 0.72,
    })
  );
  const bladeSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#e5a42c',
      roughness: 0.3,
      metalness: 0.5,
    })
  );
  const shinySteelMat = track(
    new THREE.MeshStandardMaterial({
      color: '#d4dbe4',
      roughness: 0.18,
      metalness: 0.92,
    })
  );
  const rubberMat = track(
    new THREE.MeshStandardMaterial({
      color: '#1e2126',
      roughness: 0.92,
      metalness: 0.04,
    })
  );
  const woodBedMat = track(
    new THREE.MeshStandardMaterial({
      color: '#8f5e35',
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#a8d1f0',
      roughness: 0.08,
      metalness: 0.1,
      transparent: true,
      opacity: 0.78,
      clearcoat: 1.0,
    })
  );
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: '#fff6d6',
      emissive: '#ffcf6e',
      emissiveIntensity: 1.8,
      roughness: 0.2,
    })
  );
  const taillightMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ff4d4d',
      emissive: '#d62828',
      emissiveIntensity: 1.2,
      roughness: 0.3,
    })
  );
  const amberEmissiveMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffb703',
      emissive: '#ff9500',
      emissiveIntensity: 2.2,
      roughness: 0.2,
    })
  );
  const markerMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ff5d1f',
      emissive: '#ff4800',
      emissiveIntensity: 0.6,
      roughness: 0.4,
    })
  );
  const brassMat = track(
    new THREE.MeshStandardMaterial({
      color: '#f2c14e',
      roughness: 0.22,
      metalness: 0.88,
    })
  );

  // Soft contact shadow directly under truck chassis
  const shadowPlane = new THREE.Mesh(
    track(new THREE.PlaneGeometry(3.4, 5.4)),
    track(
      new THREE.MeshBasicMaterial({
        map: contactShadowMap,
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      })
    )
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.03, 0.15);
  root.add(shadowPlane);

  // Chassis base (primary silhouette — facing +Z forward)
  const chassis = new THREE.Mesh(track(new THREE.BoxGeometry(1.56, 0.28, 3.65)), darkMetalMat);
  chassis.position.set(0, 0.56, -0.05);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyGroup.add(chassis);

  // Front hood (sculpted bevel-feel via two stepped boxes)
  const hoodBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.66, 0.64, 1.32)), paintMat);
  hoodBase.position.set(0, 0.96, 1.02);
  hoodBase.castShadow = true;
  hoodBase.receiveShadow = true;
  bodyGroup.add(hoodBase);

  const hoodCrown = new THREE.Mesh(track(new THREE.BoxGeometry(1.38, 0.14, 1.2)), paintMat);
  hoodCrown.position.set(0, 1.32, 0.98);
  hoodCrown.castShadow = true;
  bodyGroup.add(hoodCrown);

  // Flared front fenders
  const fenderGeo = track(new THREE.BoxGeometry(0.32, 0.42, 1.15));
  [-0.92, 0.92].forEach((fx) => {
    const f = new THREE.Mesh(fenderGeo, paintMat);
    f.position.set(fx, 0.84, 1.02);
    f.castShadow = true;
    bodyGroup.add(f);
  });

  // Chrome front grille & bumper
  const grille = new THREE.Mesh(track(new THREE.BoxGeometry(1.16, 0.46, 0.1)), shinySteelMat);
  grille.position.set(0, 0.96, 1.68);
  bodyGroup.add(grille);

  const bumper = new THREE.Mesh(track(new THREE.BoxGeometry(1.96, 0.22, 0.24)), darkMetalMat);
  bumper.position.set(0, 0.6, 1.76);
  bumper.castShadow = true;
  bodyGroup.add(bumper);

  // Round vintage headlights with chrome bezels
  const bezelGeo = track(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 14));
  const bulbGeo = track(new THREE.SphereGeometry(0.13, 12, 10));
  [-0.64, 0.64].forEach((hx) => {
    const bezel = new THREE.Mesh(bezelGeo, shinySteelMat);
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(hx, 0.99, 1.66);
    bodyGroup.add(bezel);
    const bulb = new THREE.Mesh(bulbGeo, headlightMat);
    bulb.position.set(hx, 0.99, 1.7);
    bodyGroup.add(bulb);
  });

  // Functional forward headlight beam cone & SpotLight for dusk, blizzard, and night black ice
  const headlightSpot = new THREE.SpotLight('#fff0cc', 0, 42, Math.PI / 4.2, 0.55, 1.15);
  headlightSpot.position.set(0, 1.18, 1.75);
  headlightSpot.target.position.set(0, 0.25, 18);
  bodyGroup.add(headlightSpot);
  bodyGroup.add(headlightSpot.target);

  const beamPoolMat = track(
    new THREE.MeshBasicMaterial({
      color: '#ffe8a8',
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  const beamPool = new THREE.Mesh(track(new THREE.PlaneGeometry(6.8, 14.5)), beamPoolMat);
  beamPool.rotation.x = -Math.PI / 2;
  beamPool.position.set(0, 0.08, 9.6);
  beamPool.visible = false;
  root.add(beamPool);

  // Exterior-only cab group (hidden during first-person POV so the view is unobstructed)
  const exteriorCabGroup = new THREE.Group();
  bodyGroup.add(exteriorCabGroup);

  // Cab body
  const cab = new THREE.Mesh(track(new THREE.BoxGeometry(1.74, 1.18, 1.38)), paintMat);
  cab.position.set(0, 1.38, -0.05);
  cab.castShadow = true;
  cab.receiveShadow = true;
  exteriorCabGroup.add(cab);

  // Cab roof overhang with accent stripe
  const roof = new THREE.Mesh(track(new THREE.BoxGeometry(1.82, 0.16, 1.48)), paintMat);
  roof.position.set(0, 2.02, -0.06);
  roof.castShadow = true;
  exteriorCabGroup.add(roof);

  const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(1.78, 0.14, 1.42)), accentMat);
  stripe.position.set(0, 1.12, -0.05);
  exteriorCabGroup.add(stripe);

  // Windshield & side windows
  const windshield = new THREE.Mesh(track(new THREE.BoxGeometry(1.48, 0.56, 0.08)), glassMat);
  windshield.position.set(0, 1.62, 0.64);
  windshield.rotation.x = -0.14;
  exteriorCabGroup.add(windshield);

  const sideWinGeo = track(new THREE.BoxGeometry(0.08, 0.5, 0.96));
  [-0.86, 0.86].forEach((wx) => {
    const sw = new THREE.Mesh(sideWinGeo, glassMat);
    sw.position.set(wx, 1.62, -0.04);
    exteriorCabGroup.add(sw);
  });

  // Cozy First-Person Cab Interior (visible ONLY during FPV driving)
  const fpvCabGroup = new THREE.Group();
  fpvCabGroup.visible = false;
  bodyGroup.add(fpvCabGroup);

  const dashMat = track(
    new THREE.MeshStandardMaterial({
      color: '#232830',
      roughness: 0.82,
      metalness: 0.08,
    })
  );
  const dashTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: '#7a4b2a',
      roughness: 0.68,
      metalness: 0.08,
    })
  );
  const gaugeGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: '#ffe3a3',
      emissive: '#ffaa33',
      emissiveIntensity: 1.4,
      roughness: 0.25,
    })
  );
  const charmGreenMat = track(
    new THREE.MeshStandardMaterial({
      color: '#2d7a4f',
      roughness: 0.88,
    })
  );

  // Slim left/right A-pillars framing the wide windshield view
  const pillarGeo = track(new THREE.BoxGeometry(0.09, 1.12, 0.1));
  [-0.92, 0.92].forEach((px) => {
    const p = new THREE.Mesh(pillarGeo, paintMat);
    p.position.set(px, 1.72, 0.62);
    p.rotation.x = -0.16;
    p.rotation.z = px < 0 ? -0.1 : 0.1;
    fpvCabGroup.add(p);
  });

  // Top sun visor header bar
  const topHeader = new THREE.Mesh(track(new THREE.BoxGeometry(1.94, 0.14, 0.22)), dashMat);
  topHeader.position.set(0, 2.2, 0.56);
  fpvCabGroup.add(topHeader);

  // Sculpted cozy dashboard cowl across lower windshield
  const dashCowl = new THREE.Mesh(track(new THREE.BoxGeometry(1.92, 0.24, 0.42)), dashMat);
  dashCowl.position.set(0, 1.29, 0.62);
  fpvCabGroup.add(dashCowl);

  const dashWoodStrip = new THREE.Mesh(track(new THREE.BoxGeometry(1.78, 0.06, 0.04)), dashTrimMat);
  dashWoodStrip.position.set(0, 1.32, 0.41);
  fpvCabGroup.add(dashWoodStrip);

  // Warm amber defroster / cluster gauge dials
  [-0.22, 0, 0.22].forEach((gx, i) => {
    const dial = new THREE.Mesh(
      track(new THREE.CylinderGeometry(i === 1 ? 0.065 : 0.048, i === 1 ? 0.065 : 0.048, 0.03, 14)),
      gaugeGlowMat
    );
    dial.rotation.x = Math.PI / 2 - 0.18;
    dial.position.set(gx, 1.38, 0.46);
    fpvCabGroup.add(dial);
  });

  // Side mirrors visible outside left/right A-pillars
  const mirrorArmGeo = track(new THREE.BoxGeometry(0.24, 0.04, 0.04));
  const mirrorHeadGeo = track(new THREE.BoxGeometry(0.14, 0.24, 0.08));
  [-1.08, 1.08].forEach((mx) => {
    const arm = new THREE.Mesh(mirrorArmGeo, darkMetalMat);
    arm.position.set(mx * 0.96, 1.54, 0.66);
    fpvCabGroup.add(arm);
    const head = new THREE.Mesh(mirrorHeadGeo, darkMetalMat);
    head.position.set(mx * 1.08, 1.58, 0.66);
    fpvCabGroup.add(head);
  });

  // Rotating Steering Wheel (centered in front of driver eye line)
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 1.24, 0.36);
  steeringWheel.rotation.x = 0.32;
  const swRim = new THREE.Mesh(track(new THREE.TorusGeometry(0.23, 0.026, 8, 22)), darkMetalMat);
  steeringWheel.add(swRim);
  const swHub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 12)), accentMat);
  swHub.rotation.x = Math.PI / 2;
  steeringWheel.add(swHub);
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, 0.2, 0.022)), darkMetalMat);
    const ang = (s / 3) * Math.PI * 2 + Math.PI / 2;
    spoke.position.set(Math.cos(ang) * 0.1, Math.sin(ang) * 0.1, 0);
    spoke.rotation.z = ang - Math.PI / 2;
    steeringWheel.add(spoke);
  }
  fpvCabGroup.add(steeringWheel);

  // Twin animated windshield wipers sweeping away flurries
  const wiperLeft = new THREE.Group();
  wiperLeft.position.set(0.45, 1.4, 0.72);
  const wiperArmGeo = track(new THREE.BoxGeometry(0.022, 0.44, 0.018));
  const wlMesh = new THREE.Mesh(wiperArmGeo, darkMetalMat);
  wlMesh.position.y = 0.22;
  wiperLeft.add(wlMesh);
  fpvCabGroup.add(wiperLeft);

  const wiperRight = new THREE.Group();
  wiperRight.position.set(-0.22, 1.4, 0.72);
  const wrMesh = new THREE.Mesh(wiperArmGeo, darkMetalMat);
  wrMesh.position.y = 0.22;
  wiperRight.add(wrMesh);
  fpvCabGroup.add(wiperRight);

  // Charming swinging pine-tree air freshener hanging from top center
  const charmPivot = new THREE.Group();
  charmPivot.position.set(0, 2.13, 0.56);
  const stringMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.005, 0.005, 0.16, 4)), darkMetalMat);
  stringMesh.position.y = -0.08;
  charmPivot.add(stringMesh);
  const pineCharm = new THREE.Mesh(track(new THREE.ConeGeometry(0.055, 0.13, 5)), charmGreenMat);
  pineCharm.position.y = -0.2;
  charmPivot.add(pineCharm);
  fpvCabGroup.add(charmPivot);

  // Wooden cargo bed + side rails
  const bedBase = new THREE.Mesh(track(new THREE.BoxGeometry(1.78, 0.42, 1.45)), paintMat);
  bedBase.position.set(0, 0.92, -1.35);
  bedBase.castShadow = true;
  bedBase.receiveShadow = true;
  bodyGroup.add(bedBase);

  const bedFloor = new THREE.Mesh(track(new THREE.BoxGeometry(1.56, 0.12, 1.28)), woodBedMat);
  bedFloor.position.set(0, 1.15, -1.35);
  bodyGroup.add(bedFloor);

  // Rear rail stakes
  const railGeo = track(new THREE.BoxGeometry(0.1, 0.34, 1.38));
  [-0.82, 0.82].forEach((rx) => {
    const r = new THREE.Mesh(railGeo, woodBedMat);
    r.position.set(rx, 1.28, -1.35);
    r.castShadow = true;
    bodyGroup.add(r);
  });

  // Rear salt spreader hopper & amber disc
  const hopper = new THREE.Mesh(track(new THREE.CylinderGeometry(0.56, 0.28, 0.68, 6)), accentMat);
  hopper.position.set(0, 1.46, -1.42);
  hopper.castShadow = true;
  bodyGroup.add(hopper);

  const saltPile = new THREE.Mesh(
    track(new THREE.DodecahedronGeometry(0.42, 1)),
    track(new THREE.MeshStandardMaterial({ color: '#f3f0e6', roughness: 0.95 }))
  );
  saltPile.scale.set(1.15, 0.45, 1.1);
  saltPile.position.set(0, 1.8, -1.42);
  bodyGroup.add(saltPile);

  const spreaderDisc = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 12)), darkMetalMat);
  spreaderDisc.position.set(0, 0.62, -2.14);
  bodyGroup.add(spreaderDisc);

  // Glowing salt-melt halo under rear (scales with salter upgrade)
  const salterGlow = new THREE.Mesh(
    track(new THREE.RingGeometry(0.35, 1.25, 24)),
    track(
      new THREE.MeshBasicMaterial({
        color: '#ffb74d',
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    )
  );
  salterGlow.rotation.x = -Math.PI / 2;
  salterGlow.position.set(0, 0.05, -2.1);
  salterGlow.visible = false;
  root.add(salterGlow);

  // Taillights
  const tailGeo = track(new THREE.BoxGeometry(0.22, 0.16, 0.08));
  [-0.68, 0.68].forEach((tx) => {
    const tl = new THREE.Mesh(tailGeo, taillightMat);
    tl.position.set(tx, 0.88, -2.08);
    bodyGroup.add(tl);
  });

  // Boost flames (hidden except during drift boost release)
  const boostFlames = new THREE.Group();
  const flameGeo = track(new THREE.ConeGeometry(0.2, 0.9, 8));
  const flameMat = track(
    new THREE.MeshBasicMaterial({ color: '#ffae2b', transparent: true, opacity: 0.88 })
  );
  [-0.45, 0.45].forEach((fx) => {
    const f = new THREE.Mesh(flameGeo, flameMat);
    f.rotation.x = -Math.PI / 2;
    f.position.set(fx, 0.62, -2.42);
    boostFlames.add(f);
  });
  boostFlames.visible = false;
  bodyGroup.add(boostFlames);

  // Dual vertical exhaust stacks (visible from engine level 2+)
  const exhaustStacks = new THREE.Group();
  const stackGeo = track(new THREE.CylinderGeometry(0.085, 0.085, 1.35, 10));
  const tipGeo = track(new THREE.CylinderGeometry(0.11, 0.085, 0.18, 10));
  [-0.95, 0.95].forEach((sx) => {
    const pipe = new THREE.Mesh(stackGeo, shinySteelMat);
    pipe.position.set(sx, 1.62, -0.78);
    pipe.castShadow = true;
    exhaustStacks.add(pipe);
    const tip = new THREE.Mesh(tipGeo, darkMetalMat);
    tip.position.set(sx, 2.34, -0.82);
    tip.rotation.x = -0.3;
    exhaustStacks.add(tip);
  });
  exhaustStacks.visible = false;
  bodyGroup.add(exhaustStacks);

  // Roof lightbar & rotating amber beacon (exterior only so it never glows inside eyes)
  const lightBar = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 0.1, 0.24)), darkMetalMat);
  lightBar.position.set(0, 2.14, 0.02);
  exteriorCabGroup.add(lightBar);

  const beaconSpinner = new THREE.Group();
  beaconSpinner.position.set(0, 2.27, 0.02);
  const beaconDome = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.22, 0.24, 14)), amberEmissiveMat);
  beaconSpinner.add(beaconDome);
  const beaconFlash = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.55, 0.1, 0.1)),
    track(new THREE.MeshBasicMaterial({ color: '#ffe599' }))
  );
  beaconSpinner.add(beaconFlash);
  exteriorCabGroup.add(beaconSpinner);

  const beaconLight = new THREE.PointLight('#ffaa33', 1.8, 7.5, 1.6);
  beaconLight.position.set(0, 2.55, 0.02);
  bodyGroup.add(beaconLight);

  // Brass Tip Jar / Coin Magnet dish (visible from magnet level 2+)
  const tipJarBrass = new THREE.Group();
  const dish = new THREE.Mesh(track(new THREE.TorusGeometry(0.32, 0.06, 8, 18)), brassMat);
  dish.rotation.x = Math.PI / 2;
  dish.position.set(0, 2.18, -0.45);
  tipJarBrass.add(dish);
  const core = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.16, 0)), brassMat);
  core.position.set(0, 2.38, -0.45);
  tipJarBrass.add(core);
  tipJarBrass.visible = false;
  exteriorCabGroup.add(tipJarBrass);

  // Hydraulic A-frame & Curved Extruded Snow Plow Blade
  const bladeGroup = new THREE.Group();
  bladeGroup.position.set(0, 0, 1.85);
  bodyGroup.add(bladeGroup);

  const armGeo = track(new THREE.BoxGeometry(0.14, 0.14, 0.82));
  [-0.42, 0.42].forEach((ax) => {
    const arm = new THREE.Mesh(armGeo, darkMetalMat);
    arm.position.set(ax, 0.46, 0.3);
    arm.rotation.y = ax < 0 ? 0.34 : -0.34;
    bladeGroup.add(arm);
  });

  // Curved C-profile snow blade via ExtrudeGeometry
  const curveShape = new THREE.Shape();
  curveShape.moveTo(0, 0);
  curveShape.lineTo(0.28, 0.04);
  curveShape.quadraticCurveTo(0.02, 0.44, 0.24, 0.94);
  curveShape.lineTo(0.12, 0.98);
  curveShape.quadraticCurveTo(-0.14, 0.46, 0.1, 0.02);
  curveShape.closePath();

  const bladeGeo = track(
    new THREE.ExtrudeGeometry(curveShape, {
      depth: 2.75,
      bevelEnabled: true,
      bevelSize: 0.03,
      bevelThickness: 0.03,
      bevelSegments: 2,
    })
  );
  bladeGeo.center();
  bladeGeo.rotateY(Math.PI / 2);

  const mainBlade = new THREE.Mesh(bladeGeo, bladeSteelMat);
  mainBlade.position.set(0, 0.56, 0.68);
  mainBlade.castShadow = true;
  mainBlade.receiveShadow = true;
  bladeGroup.add(mainBlade);

  // Lower dark rubber scraping edge
  const scraperEdge = new THREE.Mesh(track(new THREE.BoxGeometry(2.8, 0.13, 0.1)), rubberMat);
  scraperEdge.position.set(0, 0.09, 0.82);
  bladeGroup.add(scraperEdge);

  // Orange fiberglass corner marker whips
  const whipGeo = track(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 6));
  const tipBallGeo = track(new THREE.SphereGeometry(0.06, 8, 8));
  [-1.36, 1.36].forEach((wx) => {
    const whip = new THREE.Mesh(whipGeo, markerMat);
    whip.position.set(wx, 1.34, 0.7);
    bladeGroup.add(whip);
    const ball = new THREE.Mesh(tipBallGeo, amberEmissiveMat);
    ball.position.set(wx, 1.76, 0.7);
    bladeGroup.add(ball);
  });

  // Side plow wings (unlocked visually at blade level 3+ OR wing equipment)
  const bladeWings = new THREE.Group();
  const wingGeo = track(new THREE.BoxGeometry(0.75, 0.78, 0.12));
  [-1.68, 1.68].forEach((wx) => {
    const wing = new THREE.Mesh(wingGeo, shinySteelMat);
    wing.position.set(wx, 0.5, 0.88);
    wing.rotation.y = wx < 0 ? 0.45 : -0.45;
    wing.castShadow = true;
    bladeWings.add(wing);
  });
  bladeWings.visible = false;
  bladeGroup.add(bladeWings);

  // V-Plow angled wedge attachment
  const vPlowGroup = new THREE.Group();
  const vHalfGeo = track(new THREE.BoxGeometry(1.72, 0.96, 0.16));
  const vLeft = new THREE.Mesh(vHalfGeo, bladeSteelMat);
  vLeft.position.set(0.76, 0.54, 0.92);
  vLeft.rotation.y = -0.42;
  vLeft.castShadow = true;
  const vRight = new THREE.Mesh(vHalfGeo, bladeSteelMat);
  vRight.position.set(-0.76, 0.54, 0.92);
  vRight.rotation.y = 0.42;
  vRight.castShadow = true;
  const vNose = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 1.02, 0.24)), darkMetalMat);
  vNose.position.set(0, 0.56, 1.24);
  vPlowGroup.add(vLeft, vRight, vNose);
  vPlowGroup.visible = false;
  bladeGroup.add(vPlowGroup);

  // Snow Blower auger housing + curved directional chute
  const blowerGroup = new THREE.Group();
  const blowerBox = new THREE.Mesh(track(new THREE.BoxGeometry(2.75, 0.82, 0.72)), paintMat);
  blowerBox.position.set(0, 0.52, 0.78);
  blowerBox.castShadow = true;
  blowerGroup.add(blowerBox);
  const augerBar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.22, 0.22, 2.55, 8)), shinySteelMat);
  augerBar.rotation.z = Math.PI / 2;
  augerBar.position.set(0, 0.45, 1.06);
  blowerGroup.add(augerBar);
  const augerToothGeo = track(new THREE.BoxGeometry(0.14, 0.54, 0.14));
  [-0.9, -0.45, 0, 0.45, 0.9].forEach((tx) => {
    const t = new THREE.Mesh(augerToothGeo, darkMetalMat);
    t.position.set(tx, 0, 0);
    t.rotation.x = tx * 1.4;
    augerBar.add(t);
  });
  const chuteBase = new THREE.Mesh(track(new THREE.CylinderGeometry(0.2, 0.24, 0.88, 10)), accentMat);
  chuteBase.position.set(-0.55, 1.22, 0.75);
  blowerGroup.add(chuteBase);
  const chuteDeflector = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.16, 0.42)), darkMetalMat);
  chuteDeflector.position.set(-0.68, 1.66, 0.75);
  chuteDeflector.rotation.z = 0.4;
  blowerGroup.add(chuteDeflector);
  blowerGroup.visible = false;
  bladeGroup.add(blowerGroup);

  // Pressurized Brine Tank nozzles bar (glows cyan-blue!)
  const brineMat = track(
    new THREE.MeshStandardMaterial({
      color: '#48cae4',
      emissive: '#0096c7',
      emissiveIntensity: 0.75,
      roughness: 0.3,
    })
  );
  const brineGroup = new THREE.Group();
  const brineBar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.12, 0.12, 2.95, 10)), shinySteelMat);
  brineBar.rotation.z = Math.PI / 2;
  brineBar.position.set(0, 0.36, 1.02);
  brineGroup.add(brineBar);
  [-1.1, -0.55, 0, 0.55, 1.1].forEach((nx) => {
    const nozzle = new THREE.Mesh(track(new THREE.ConeGeometry(0.09, 0.22, 6)), brineMat);
    nozzle.rotation.x = Math.PI / 2;
    nozzle.position.set(nx, 0.32, 1.14);
    brineGroup.add(nozzle);
  });
  brineGroup.visible = false;
  bladeGroup.add(brineGroup);

  // Heavy Alpine Loader Scoop (reinforced wide bucket)
  const loaderGroup = new THREE.Group();
  const bucketBack = new THREE.Mesh(track(new THREE.BoxGeometry(3.45, 1.1, 0.18)), darkMetalMat);
  bucketBack.position.set(0, 0.62, 0.65);
  bucketBack.castShadow = true;
  const bucketFloor = new THREE.Mesh(track(new THREE.BoxGeometry(3.45, 0.14, 0.92)), bladeSteelMat);
  bucketFloor.position.set(0, 0.14, 1.02);
  const sideGeo = track(new THREE.BoxGeometry(0.16, 0.96, 0.88));
  const sideL = new THREE.Mesh(sideGeo, darkMetalMat);
  sideL.position.set(1.66, 0.56, 1.0);
  const sideR = new THREE.Mesh(sideGeo, darkMetalMat);
  sideR.position.set(-1.66, 0.56, 1.0);
  loaderGroup.add(bucketBack, bucketFloor, sideL, sideR);
  loaderGroup.visible = false;
  bladeGroup.add(loaderGroup);

  // Composite wheels (rubber tire + metal hubcap + tread ring)
  function createWheel(isRear: boolean): THREE.Group {
    const wg = new THREE.Group();
    const radius = isRear ? 0.5 : 0.46;
    const width = isRear ? 0.44 : 0.36;
    const tire = new THREE.Mesh(
      track(new THREE.CylinderGeometry(radius, radius, width, 16)),
      rubberMat
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wg.add(tire);

    const rim = new THREE.Mesh(
      track(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width + 0.03, 12)),
      shinySteelMat
    );
    rim.rotation.z = Math.PI / 2;
    wg.add(rim);

    // Hub lugs to visually show wheel spin clearly
    const lug = new THREE.Mesh(
      track(new THREE.BoxGeometry(width + 0.05, 0.1, radius * 0.9)),
      darkMetalMat
    );
    wg.add(lug);
    return wg;
  }

  const wheelFL = createWheel(false);
  wheelFL.position.set(0.95, 0.46, 1.04);
  const wheelFR = createWheel(false);
  wheelFR.position.set(-0.95, 0.46, 1.04);
  const wheelRL = createWheel(true);
  wheelRL.position.set(0.98, 0.5, -1.24);
  const wheelRR = createWheel(true);
  wheelRR.position.set(-0.98, 0.5, -1.24);
  root.add(wheelFL, wheelFR, wheelRL, wheelRR);

  let currentSpin = 0;

  const updateVisualUpgrades = (
    upgrades: UpgradeLevels,
    paint: PaintId,
    equipment: EquipmentId,
    vehicle: VehicleId
  ) => {
    const p = getPaintDef(paint);
    const v = getVehicleDef(vehicle);
    paintMat.color.set(p.primary);
    accentMat.color.set(p.accent);

    // Distinct fleet chassis silhouette scaling (Pickup -> Tractor -> Dump Rig -> Summit Titan)
    root.scale.setScalar(v.chassisScale);

    // Blade visibly widens with level
    const bladeScaleX = 1 + (upgrades.blade - 1) * 0.18;
    bladeGroup.scale.set(bladeScaleX, 1, 1 + (upgrades.blade - 1) * 0.05);

    // Switch visible front equipment attachment
    mainBlade.visible = equipment === 'straight' || equipment === 'wing' || equipment === 'brine';
    scraperEdge.visible = equipment === 'straight' || equipment === 'wing' || equipment === 'brine';
    bladeWings.visible = equipment === 'wing' || (equipment === 'straight' && upgrades.blade >= 3);
    vPlowGroup.visible = equipment === 'vplow';
    blowerGroup.visible = equipment === 'blower';
    brineGroup.visible = equipment === 'brine';
    loaderGroup.visible = equipment === 'loader';

    // Dual chrome exhaust stacks unlock at engine 2+ or heavy fleet vehicles
    exhaustStacks.visible = upgrades.engine >= 2 || vehicle === 'dump' || vehicle === 'titan';

    // Chunkier alpine tires
    const tireScale = 1 + (upgrades.tires - 1) * 0.07;
    wheelFL.scale.set(tireScale, tireScale, tireScale);
    wheelFR.scale.set(tireScale, tireScale, tireScale);
    wheelRL.scale.set(tireScale * 1.06, tireScale, tireScale);
    wheelRR.scale.set(tireScale * 1.06, tireScale, tireScale);

    // Heated salt spreader ring
    salterGlow.visible = upgrades.salter >= 2 || equipment === 'brine';
    const saltScale = 1 + (upgrades.salter - 1) * 0.32 + (equipment === 'brine' ? 0.5 : 0);
    salterGlow.scale.set(saltScale, saltScale, 1);

    // Brass tip jar dish on roof
    tipJarBrass.visible = upgrades.magnet >= 2;
  };

  const setFpvMode = (fpv: boolean) => {
    exteriorCabGroup.visible = !fpv;
    fpvCabGroup.visible = fpv;
  };

  const setHeadlights = (on: boolean) => {
    headlightSpot.intensity = on ? 6.8 : 0;
    headlightMat.emissiveIntensity = on ? 3.2 : 1.1;
    beamPool.visible = on;
  };

  const animate = (
    dt: number,
    time: number,
    speed: number,
    steerAngle: number,
    rollTarget: number,
    pitchTarget: number,
    boosting: boolean,
    bladeAngleMode: BladeAngleMode,
    bladeRaised: boolean
  ) => {
    const damp = 1 - Math.exp(-10 * dt);
    bodyGroup.rotation.z = THREE.MathUtils.lerp(bodyGroup.rotation.z, rollTarget, damp);
    bodyGroup.rotation.x = THREE.MathUtils.lerp(bodyGroup.rotation.x, pitchTarget, damp);
    bodyGroup.position.y = Math.sin(time * 18) * Math.min(0.018, Math.abs(speed) * 0.0014);

    // Steering wheel rotates cleanly with player input (CCW = left turn from driver view)
    steeringWheel.rotation.z = THREE.MathUtils.lerp(steeringWheel.rotation.z, -steerAngle * 2.1, damp);

    // Twin windshield wipers sweep lazily back and forth
    const wipeWave = Math.sin(time * 2.85) * 0.62 - 0.1;
    wiperLeft.rotation.z = wipeWave;
    wiperRight.rotation.z = wipeWave;

    // Swinging pine-tree charm responds playfully to drift G-forces
    const charmTarget = THREE.MathUtils.clamp(-rollTarget * 2.4 + Math.sin(time * 3.1) * 0.06, -0.55, 0.55);
    charmPivot.rotation.z = THREE.MathUtils.lerp(charmPivot.rotation.z, charmTarget, 1 - Math.exp(-7 * dt));

    // Blade physically angles left/right via player command (Z/X/C) plus subtle steering lean, and lifts when raised!
    const manualAngle = -bladeAngleMode * 0.44;
    bladeGroup.rotation.y = THREE.MathUtils.lerp(
      bladeGroup.rotation.y,
      manualAngle + steerAngle * 0.1,
      damp
    );
    bladeGroup.position.y = THREE.MathUtils.lerp(
      bladeGroup.position.y,
      bladeRaised ? 0.42 : 0.0,
      damp
    );

    // Spin snow blower auger when mounted
    if (blowerGroup.visible) {
      augerBar.rotation.x += dt * (4.5 + Math.abs(speed) * 0.9);
    }

    // Rotating amber roof strobe
    beaconSpinner.rotation.y += dt * 7.5;
    beaconLight.intensity = 1.6 + Math.sin(time * 14) * 0.65;

    // Tip jar ornament gentle spin
    if (tipJarBrass.visible) {
      tipJarBrass.rotation.y += dt * 2.2;
    }

    // Steer & spin wheels
    wheelFL.rotation.y = steerAngle * 0.72;
    wheelFR.rotation.y = steerAngle * 0.72;
    currentSpin += speed * dt * 1.35;
    wheelFL.children[0].rotation.x = currentSpin;
    wheelFL.children[2].rotation.x = currentSpin;
    wheelFR.children[0].rotation.x = currentSpin;
    wheelFR.children[2].rotation.x = currentSpin;
    wheelRL.children[0].rotation.x = currentSpin;
    wheelRL.children[2].rotation.x = currentSpin;
    wheelRR.children[0].rotation.x = currentSpin;
    wheelRR.children[2].rotation.x = currentSpin;

    // Boost flame flicker
    boostFlames.visible = boosting;
    if (boosting) {
      const f = 0.85 + Math.sin(time * 48) * 0.25;
      boostFlames.scale.set(1, 1, f);
    }

    // Salter glow breathe
    if (salterGlow.visible) {
      const m = salterGlow.material as THREE.MeshBasicMaterial;
      m.opacity = 0.22 + Math.sin(time * 5.2) * 0.09;
    }
  };

  return {
    root,
    bodyGroup,
    bladeGroup,
    beaconSpinner,
    beaconLight,
    wheelFL,
    wheelFR,
    wheelRL,
    wheelRR,
    exhaustStacks,
    salterGlow,
    tipJarBrass,
    bladeWings,
    boostFlames,
    updateVisualUpgrades,
    setFpvMode,
    setHeadlights,
    animate,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
