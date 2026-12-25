import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BADGE_DEFS,
  COIN_PACK_DEFS,
  countClaimableBadges,
  createDefaultSave,
  getBadgeValue,
  getDayConfig,
  getEquipmentDef,
  getPaintDef,
  getUpgradeCost,
  loadSaveData,
  MAX_GAME_LEVEL,
  persistSaveData,
  TOWN_BOUND,
  UPGRADE_DEFS,
} from './config';
import { createPlowRig, type PlowRig } from './plowModel';
import { SnowGrid } from './snowGrid';
import { SoundEngine } from './sound';
import { createProceduralTextures, type ProceduralTexturePack } from './textures';
import type {
  BadgeId,
  EquipmentId,
  GamePhase,
  HudSnapshot,
  PaintId,
  SaveData,
  ToastMessage,
  UpgradeId,
} from './types';
import { buildAlpineVillage, type VillageBuildResult } from './villageBuilder';

interface BurstParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  gravity: number;
  colorHex: number;
}

const MAX_BURST = 260;
const AMBIENT_SNOW_COUNT = 520;
const MAX_SMOKE = 48;

// Pre-allocated scratch math helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export class SnowPlowEngine {
  private readonly mountEl: HTMLElement;
  private readonly onSnapshot: (snap: HudSnapshot) => void;
  private minimapCanvas: HTMLCanvasElement | null = null;

  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly keyLight: THREE.DirectionalLight;
  private readonly textures: ProceduralTexturePack;
  private readonly village: VillageBuildResult;
  private readonly snowGrid: SnowGrid;
  private readonly plow: PlowRig;
  public readonly sound: SoundEngine;

  // Particle systems
  private readonly burstMesh: THREE.InstancedMesh;
  private readonly burstPool: BurstParticle[] = [];
  private readonly ambientPoints: THREE.Points;
  private readonly ambientPositions: Float32Array;
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly smokePool: { x: number; y: number; z: number; vy: number; age: number; life: number }[] = [];
  private smokeTimer = 0;

  // Game state
  private save: SaveData;
  private phase: GamePhase = 'title';
  private returnPhaseAfterShop: 'playing' | 'dayComplete' | 'paused' = 'playing';
  private day = 1;
  private dayTitle = 'Morning Flurry';
  private targetPct = 82;
  private timeLeft = 115;
  private timeMax = 115;
  private runCoins = 0;
  private score = 0;
  private health = 100;
  private maxHealth = 100;
  private bumpCooldown = 0;
  private gameOverReason: 'time' | 'damage' = 'time';
  private goalReached = false;
  private snowmenHit = 0;
  private goldenDriftsHit = 0;

  // Combo & drift state
  private comboMult = 1;
  private comboPoints = 0;
  private comboTimer = 0;
  private comboMaxTime = 4.2;
  private bestComboRun = 1;
  private driftCharge = 0;
  private boostTimer = 0;
  private isDrifting = false;
  private hitstopTimer = 0;
  private shakeStrength = 0;
  private coinAccum = 0;
  private lastComboTierPlayed = 1;

  // Truck kinematics
  private truckX = 0;
  private truckZ = 17.4;
  private truckYaw = Math.PI / 2; // facing +X down the south road
  private truckVx = 0;
  private truckVz = 0;
  private steerAngle = 0;
  private prevDriftHeld = false;

  // Camera damping
  private camPos = new THREE.Vector3(24, 24, 41);
  private camLook = new THREE.Vector3(0, 0.5, 17.4);

  // Input state
  private readonly keys = new Set<string>();
  private toast: ToastMessage | null = null;
  private toastTimer = 0;
  private toastSeq = 0;

  // Loop & timing
  private frameId = 0;
  private lastTimestamp = 0;
  private elapsed = 0;
  private snapshotTimer = 0;
  private minimapTimer = 0;
  private disposed = false;

  constructor(mountEl: HTMLElement, onSnapshot: (snap: HudSnapshot) => void) {
    this.mountEl = mountEl;
    this.onSnapshot = onSnapshot;
    this.save = loadSaveData();
    this.day = this.save.currentDay;
    this.sound = new SoundEngine(this.save.muted);

    // Detect software WebGL from GPU renderer string (only used for rendering cost)
    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(mountEl.clientWidth || window.innerWidth, mountEl.clientHeight || window.innerHeight);
    mountEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = '#cde0f2';
    this.scene.background = new THREE.Color(skyColor);
    this.scene.fog = new THREE.FogExp2('#d7e6f5', 0.0085);

    // Studio environment reflection via RoomEnvironment (every device)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // First-person cab perspective camera (wide crisp view down the hood & blade)
    const aspect = (mountEl.clientWidth || window.innerWidth) / Math.max(1, mountEl.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.12, 220);
    this.camera.position.copy(this.camPos);

    // Warm morning sun key light + cool sky/ground HemisphereLight fill + subtle rim
    const hemi = new THREE.HemisphereLight('#b8d9fa', '#c2b5a3', 0.85);
    this.scene.add(hemi);

    this.keyLight = new THREE.DirectionalLight('#fff1d6', 2.05);
    this.keyLight.position.set(28, 38, 22);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    const sd = 30;
    this.keyLight.shadow.camera.left = -sd;
    this.keyLight.shadow.camera.right = sd;
    this.keyLight.shadow.camera.top = sd;
    this.keyLight.shadow.camera.bottom = -sd;
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 110;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.03;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rimLight = new THREE.DirectionalLight('#9ec5f0', 0.55);
    rimLight.position.set(-24, 16, -24);
    this.scene.add(rimLight);

    // Procedural textures, alpine village, deformable snow grid, and hero snow plow
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.village = buildAlpineVillage(this.textures);
    this.scene.add(this.village.group);

    this.snowGrid = new SnowGrid(this.textures.snowBumpMap);
    this.scene.add(this.snowGrid.mesh);

    this.plow = createPlowRig(this.textures.contactShadowMap);
    this.plow.updateVisualUpgrades(this.save.upgrades, this.save.paint, this.save.equipment);
    this.scene.add(this.plow.root);

    // Pooled snow/confetti burst InstancedMesh
    const burstGeo = new THREE.DodecahedronGeometry(0.24, 0);
    const burstMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.05,
    });
    this.burstMesh = new THREE.InstancedMesh(burstGeo, burstMat, MAX_BURST);
    this.burstMesh.frustumCulled = false;
    this.scene.add(this.burstMesh);
    for (let i = 0; i < MAX_BURST; i++) {
      this.burstPool.push({
        active: false,
        x: 0, y: -20, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, scale: 0, gravity: 14, colorHex: 0xffffff,
      });
      _dummy.position.set(0, -20, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.burstMesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(0xffffff);
      this.burstMesh.setColorAt(i, _color);
    }

    // Chimney curling smoke puffs
    const smokeGeo = new THREE.SphereGeometry(0.32, 7, 6);
    const smokeMat = new THREE.MeshBasicMaterial({
      color: '#f2f5f9',
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, MAX_SMOKE);
    this.smokeMesh.frustumCulled = false;
    this.scene.add(this.smokeMesh);
    for (let i = 0; i < MAX_SMOKE; i++) {
      this.smokePool.push({ x: 0, y: -30, z: 0, vy: 0.9, age: 99, life: 3 });
      _dummy.position.set(0, -30, 0);
      _dummy.scale.setScalar(0);
      _dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, _dummy.matrix);
    }

    // Ambient falling alpine snowflakes
    const ambGeo = new THREE.BufferGeometry();
    this.ambientPositions = new Float32Array(AMBIENT_SNOW_COUNT * 3);
    for (let i = 0; i < AMBIENT_SNOW_COUNT; i++) {
      this.ambientPositions[i * 3] = (Math.random() - 0.5) * 68;
      this.ambientPositions[i * 3 + 1] = Math.random() * 24;
      this.ambientPositions[i * 3 + 2] = (Math.random() - 0.5) * 68;
    }
    ambGeo.setAttribute('position', new THREE.BufferAttribute(this.ambientPositions, 3));
    const ambMat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.42,
      map: this.textures.flakeMap,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.ambientPoints = new THREE.Points(ambGeo, ambMat);
    this.scene.add(this.ambientPoints);

    // Prepare Day 1 world state immediately for live animated title screen
    this.prepareDay(this.day, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Event listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);

    this.emitSnapshot();
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  public attachMinimap(canvas: HTMLCanvasElement | null): void {
    this.minimapCanvas = canvas;
    if (canvas) {
      this.snowGrid.drawMinimap(canvas, this.truckX, this.truckZ, this.truckYaw, this.village.goldenDrifts);
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.mountEl.clientWidth || window.innerWidth;
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    this.sound.unlock();

    if (this.phase === 'title') {
      if (code === 'Enter' || code === 'Space') {
        this.startNewDay(this.day);
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing') {
        this.setPhase('paused');
      } else if (this.phase === 'paused') {
        this.setPhase('playing');
      } else if (this.phase === 'shop') {
        this.closeShop();
      }
      return;
    }

    if ((code === 'KeyE' || code === 'KeyB') && !e.repeat) {
      if (this.phase === 'playing' || this.phase === 'dayComplete' || this.phase === 'paused') {
        this.openShop();
      } else if (this.phase === 'shop') {
        this.closeShop();
      }
      return;
    }

    if (code === 'KeyR' && this.phase === 'playing' && !e.repeat) {
      this.resetTruckPosition();
      return;
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public startNewDay(dayNum = this.day): void {
    this.sound.unlock();
    this.sound.playClick();
    this.day = Math.max(1, dayNum);
    this.save.currentDay = this.day;
    persistSaveData(this.save);
    this.prepareDay(this.day, false);
    this.setPhase('playing');
    this.pushToast(`Day ${this.day}: ${this.dayTitle}`, 'sky');
  }

  public continueClearing(): void {
    this.sound.unlock();
    this.sound.playClick();
    if (this.timeLeft < 18) this.timeLeft = 22;
    this.setPhase('playing');
  }

  public resumeGame(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.setPhase('playing');
  }

  public openShop(): void {
    this.sound.unlock();
    this.sound.playClick();
    if (this.phase === 'shop') return;
    this.returnPhaseAfterShop =
      this.phase === 'dayComplete' ? 'dayComplete' : this.phase === 'paused' ? 'paused' : 'playing';
    this.keys.clear();
    this.setPhase('shop');
  }

  public closeShop(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.setPhase(this.returnPhaseAfterShop);
  }

  public resetTruckPosition(): void {
    this.truckX = 0;
    this.truckZ = 17.4;
    this.truckYaw = Math.PI / 2;
    this.truckVx = 0;
    this.truckVz = 0;
    this.driftCharge = 0;
    this.boostTimer = 0;
    this.sound.playClick();
    this.pushToast('Truck back on Main St', 'sky');
  }

  public toggleMute(): void {
    this.sound.unlock();
    const next = !this.save.muted;
    this.save.muted = next;
    this.sound.setMuted(next);
    persistSaveData(this.save);
    this.emitSnapshot();
  }

  public buyUpgrade(id: UpgradeId): boolean {
    this.sound.unlock();
    const def = UPGRADE_DEFS.find((d) => d.id === id);
    if (!def) return false;
    const cur = this.save.upgrades[id];
    if (cur >= def.maxLevel) return false;
    const cost = getUpgradeCost(id, cur);
    if (this.save.coins < cost) return false;

    this.save.coins -= cost;
    this.save.upgrades[id] = cur + 1;
    this.plow.updateVisualUpgrades(this.save.upgrades, this.save.paint, this.save.equipment);
    persistSaveData(this.save);
    this.sound.playPurchase();
    this.spawnBurst(this.truckX, 1.5, this.truckZ, 18, 0xffd166, 7.5);
    this.pushToast(`${def.name} Lv.${cur + 1}!`, 'gold');
    this.emitSnapshot();
    return true;
  }

  public selectPaint(id: PaintId): boolean {
    this.sound.unlock();
    const def = getPaintDef(id);
    if (this.save.unlockedPaints.includes(id)) {
      this.save.paint = id;
      this.plow.updateVisualUpgrades(this.save.upgrades, this.save.paint, this.save.equipment);
      persistSaveData(this.save);
      this.sound.playClick();
      this.emitSnapshot();
      return true;
    }
    if (this.save.coins < def.price) return false;
    this.save.coins -= def.price;
    this.save.unlockedPaints.push(id);
    this.save.paint = id;
    this.plow.updateVisualUpgrades(this.save.upgrades, this.save.paint, this.save.equipment);
    persistSaveData(this.save);
    this.sound.playPurchase();
    this.emitSnapshot();
    return true;
  }

  public selectEquipment(id: EquipmentId): boolean {
    this.sound.unlock();
    const def = getEquipmentDef(id);
    if (this.save.unlockedEquipment.includes(id)) {
      this.save.equipment = id;
      const oldMax = this.maxHealth;
      this.maxHealth = 100 + def.armorBonus;
      this.health = Math.min(this.maxHealth, this.health + Math.max(0, this.maxHealth - oldMax));
      this.plow.updateVisualUpgrades(this.save.upgrades, this.save.paint, this.save.equipment);
      persistSaveData(this.save);
      this.sound.playClick();
      this.pushToast(`Equipped: ${def.name}`, 'sky');
      this.emitSnapshot();
      return true;
    }
    if (this.save.coins < def.price) return false;
    this.save.coins -= def.price;
    this.save.unlockedEquipment.push(id);
    this.save.equipment = id;
    this.save.badgeStats.totalEquipmentOwned = this.save.unlockedEquipment.length;
    this.maxHealth = 100 + def.armorBonus;
    this.health = this.maxHealth;
    this.plow.updateVisualUpgrades(this.save.upgrades, this.save.paint, this.save.equipment);
    persistSaveData(this.save);
    this.sound.playPurchase();
    this.spawnBurst(this.truckX, 1.5, this.truckZ, 22, 0x48cae4, 8.0);
    this.pushToast(`Unlocked: ${def.name}!`, 'gold');
    this.emitSnapshot();
    return true;
  }

  public repairTruck(): boolean {
    this.sound.unlock();
    const missing = Math.max(0, Math.ceil(this.maxHealth - this.health));
    if (missing <= 0) return false;
    const cost = Math.min(this.save.coins, Math.max(0, Math.round(missing * 0.65)));
    this.save.coins -= cost;
    this.health = this.maxHealth;
    persistSaveData(this.save);
    this.sound.playPurchase();
    this.spawnBurst(this.truckX, 1.2, this.truckZ, 16, 0x4fd1a5, 7.0);
    this.pushToast(cost > 0 ? `Repaired (-${cost} coins)` : 'Emergency Patch!', 'mint');
    this.emitSnapshot();
    return true;
  }

  public claimBadge(id: BadgeId): boolean {
    this.sound.unlock();
    const def = BADGE_DEFS.find((b) => b.id === id);
    if (!def) return false;
    const curClaimed = this.save.badgeClaimedLevels[id] ?? 0;
    if (curClaimed >= def.maxLevel) return false;
    const val = getBadgeValue(this.save, id);
    const nextLvl = curClaimed + 1;
    if (val < def.thresholdForLevel(nextLvl)) return false;

    const reward = def.rewardCoinsForLevel(nextLvl);
    this.save.badgeClaimedLevels[id] = nextLvl;
    this.save.coins += reward;
    persistSaveData(this.save);
    this.sound.playGoldenDrift();
    this.pushToast(`${def.name} Tier ${nextLvl} (+${reward})!`, 'gold');
    this.emitSnapshot();
    return true;
  }

  public purchaseDemoCoins(packId: string): boolean {
    this.sound.unlock();
    const pack = COIN_PACK_DEFS.find((p) => p.id === packId);
    if (!pack) return false;
    // Demo / Sandbox grant — no real money or bank details are ever processed.
    this.save.coins += pack.coins;
    persistSaveData(this.save);
    this.sound.playGoldenDrift();
    this.pushToast(`Demo Pack: +${pack.coins.toLocaleString()} coins!`, 'gold');
    this.emitSnapshot();
    return true;
  }

  public resetProgress(): void {
    this.sound.unlock();
    this.sound.playClick();
    const muted = this.save.muted;
    this.save = createDefaultSave();
    this.save.muted = muted;
    this.day = 1;
    this.maxHealth = 100;
    this.health = 100;
    this.plow.updateVisualUpgrades(this.save.upgrades, this.save.paint, this.save.equipment);
    persistSaveData(this.save);
    this.prepareDay(1, false);
    this.setPhase('playing');
  }

  private setPhase(p: GamePhase): void {
    this.phase = p;
    this.plow.setFpvMode(p === 'playing' || p === 'paused');
    if (p !== 'playing') {
      this.sound.updateContinuous(false, 0, 0, 0);
    }
    this.emitSnapshot();
  }

  private prepareDay(dayNum: number, forTitle: boolean): void {
    const safeDay = Math.max(1, Math.min(MAX_GAME_LEVEL, dayNum));
    const cfg = getDayConfig(safeDay);
    const eq = getEquipmentDef(this.save.equipment);
    this.day = safeDay;
    this.dayTitle = cfg.title;
    this.targetPct = cfg.targetPct;
    this.timeMax = cfg.timeLimit;
    this.timeLeft = cfg.timeLimit;
    this.maxHealth = 100 + eq.armorBonus;
    this.health = this.maxHealth;
    this.bumpCooldown = 0;
    this.gameOverReason = 'time';
    this.runCoins = 0;
    this.score = 0;
    this.goalReached = false;
    this.snowmenHit = 0;
    this.goldenDriftsHit = 0;

    this.comboMult = 1;
    this.comboPoints = 0;
    this.comboTimer = 0;
    this.lastComboTierPlayed = 1;
    this.bestComboRun = 1;
    this.driftCharge = 0;
    this.boostTimer = 0;
    this.isDrifting = false;
    this.coinAccum = 0;

    this.snowGrid.reset(cfg.snowDepth);

    // Pre-carve a tiny welcome swath right behind the truck so player sees dark asphalt immediately
    this.truckX = 0;
    this.truckZ = 17.4;
    this.truckYaw = Math.PI / 2;
    this.truckVx = 0;
    this.truckVz = 0;
    this.steerAngle = 0;
    this.plow.root.position.set(this.truckX, 0, this.truckZ);
    this.plow.root.rotation.y = this.truckYaw;

    // Reset knockable snowmen & crates
    this.village.knockableProps.forEach((p) => {
      p.active = true;
      p.respawnTimer = 0;
      const m = this.village.knockableMeshes.get(p.id);
      if (m) {
        m.visible = true;
        m.scale.setScalar(1);
      }
    });

    // Activate golden drifts for the day
    this.village.goldenDrifts.forEach((gd, i) => {
      gd.active = i < cfg.goldenDrifts;
      const m = this.village.goldenDriftMeshes.get(gd.id);
      if (m) m.visible = gd.active;
    });

    if (forTitle) {
      // Carve a short scenic preview strip in front of the lodge so the contrast pops on title screen!
      this.snowGrid.clearBladeLine(-5, 17.4, 0, -1, 1, 0, 1.5, 0.8, 0);
      this.snowGrid.clearBladeLine(-2.5, 17.4, 0, -1, 1, 0, 1.5, 0.8, 0);
      this.snowGrid.commitUpdates();
    }
  }

  private pushToast(text: string, tone: ToastMessage['tone']): void {
    this.toastSeq++;
    this.toast = { id: this.toastSeq, text, tone };
    this.toastTimer = 2.4;
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    colorHex: number,
    speed: number
  ): void {
    let spawned = 0;
    for (let i = 0; i < MAX_BURST && spawned < count; i++) {
      const p = this.burstPool[i];
      if (p.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.45 + Math.random() * 0.85) * speed;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.8;
      p.y = y + Math.random() * 0.5;
      p.z = z + (Math.random() - 0.5) * 0.8;
      p.vx = Math.cos(ang) * spd;
      p.vy = 2.4 + Math.random() * speed * 0.85;
      p.vz = Math.sin(ang) * spd;
      p.life = 0;
      p.maxLife = 0.48 + Math.random() * 0.5;
      p.scale = 0.55 + Math.random() * 0.9;
      p.gravity = 13.5;
      p.colorHex = colorHex;
      spawned++;
    }
  }

  private spawnSnowThrow(x: number, z: number, dirX: number, dirZ: number, count: number, boostTint = false): void {
    let spawned = 0;
    for (let i = 0; i < MAX_BURST && spawned < count; i++) {
      const p = this.burstPool[i];
      if (p.active) continue;
      const spread = (Math.random() - 0.5) * 1.1;
      const spd = 2.8 + Math.random() * 4.5;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.45;
      p.y = 0.25 + Math.random() * 0.35;
      p.z = z + (Math.random() - 0.5) * 0.45;
      p.vx = (dirX + spread * 0.5) * spd;
      p.vy = 2.2 + Math.random() * 3.8;
      p.vz = (dirZ + spread * 0.5) * spd;
      p.life = 0;
      p.maxLife = 0.36 + Math.random() * 0.34;
      p.scale = 0.5 + Math.random() * 0.72;
      p.gravity = 15.0;
      p.colorHex = boostTint && Math.random() < 0.35 ? 0xffd166 : 0xf4f9ff;
      spawned++;
    }
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTimestamp) / 1000;
    this.lastTimestamp = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsed += dt;

    // Gentle living world animations run on every phase except disposed
    this.updateAmbientWorld(dt);

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toast = null;
        this.emitSnapshot();
      }
    }

    if (this.phase === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.stepGameplay(dt);
      }
    } else {
      // Gentle idle truck beacon & purring visuals on title/shop/end
      this.plow.animate(dt, this.elapsed, 0, 0, 0, 0, false);
    }

    this.updateParticles(dt);
    this.updateCamera(dt);

    this.renderer.render(this.scene, this.camera);

    // Throttled HUD & mini-map sync
    this.snapshotTimer += dt;
    if (this.snapshotTimer >= 0.08) {
      this.snapshotTimer = 0;
      if (this.phase === 'playing') this.emitSnapshot();
    }
    this.minimapTimer += dt;
    if (this.minimapTimer >= 0.12 && this.minimapCanvas && this.phase === 'playing') {
      this.minimapTimer = 0;
      this.snowGrid.drawMinimap(
        this.minimapCanvas,
        this.truckX,
        this.truckZ,
        this.truckYaw,
        this.village.goldenDrifts
      );
    }

    this.scheduleNextFrame();
  };

  private updateAmbientWorld(dt: number): void {
    // Twinkle festive spruce lights
    this.village.twinkleMaterials.forEach((m, i) => {
      m.emissiveIntensity = 1.15 + Math.sin(this.elapsed * 3.8 + i * 1.45) * 0.55;
    });

    // Spin & bob active golden drift gems
    for (const gd of this.village.goldenDrifts) {
      if (!gd.active) continue;
      const mesh = this.village.goldenDriftMeshes.get(gd.id);
      if (!mesh) continue;
      const gem = mesh.children[1];
      if (gem) {
        gem.rotation.y += dt * 2.2;
        gem.position.y = 1.15 + Math.sin(this.elapsed * 3.4 + gd.pulsePhase) * 0.22;
      }
    }

    // Falling snowflakes across the village
    const pos = this.ambientPositions;
    for (let i = 0; i < AMBIENT_SNOW_COUNT; i++) {
      const idx = i * 3;
      pos[idx] += Math.sin(this.elapsed * 0.6 + i) * 0.35 * dt + 0.55 * dt;
      pos[idx + 1] -= (2.4 + (i % 5) * 0.35) * dt;
      pos[idx + 2] += 0.35 * dt;
      if (pos[idx + 1] < 0) {
        pos[idx] = (Math.random() - 0.5) * 68;
        pos[idx + 1] = 22 + Math.random() * 4;
        pos[idx + 2] = (Math.random() - 0.5) * 68;
      }
    }
    this.ambientPoints.geometry.attributes.position.needsUpdate = true;

    // Gentle curling chimney smoke puffs
    this.smokeTimer += dt;
    if (this.smokeTimer >= 0.22 && this.village.chimneyPositions.length > 0) {
      this.smokeTimer = 0;
      const slot = this.smokePool.find((s) => s.age >= s.life);
      if (slot) {
        const ch = this.village.chimneyPositions[Math.floor(Math.random() * this.village.chimneyPositions.length)];
        slot.x = ch.x + (Math.random() - 0.5) * 0.16;
        slot.y = ch.y;
        slot.z = ch.z + (Math.random() - 0.5) * 0.16;
        slot.vy = 0.85 + Math.random() * 0.4;
        slot.age = 0;
        slot.life = 3.2 + Math.random() * 1.2;
      }
    }
    for (let i = 0; i < MAX_SMOKE; i++) {
      const s = this.smokePool[i];
      if (s.age >= s.life) {
        _dummy.position.set(0, -30, 0);
        _dummy.scale.setScalar(0);
      } else {
        s.age += dt;
        s.y += s.vy * dt;
        s.x += (0.45 + Math.sin(this.elapsed + i) * 0.18) * dt;
        const frac = s.age / s.life;
        const sc = 0.4 + frac * 1.45;
        _dummy.position.set(s.x, s.y, s.z);
        _dummy.scale.setScalar(sc * (1 - frac * 0.45));
      }
      _dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, _dummy.matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
  }

  private stepGameplay(dt: number): void {
    const up = this.save.upgrades;
    const eq = getEquipmentDef(this.save.equipment);
    const cfg = getDayConfig(this.day);

    if (this.bumpCooldown > 0) this.bumpCooldown -= dt;

    // Limp-mode speed penalty when heavily damaged (<30% hull integrity)
    const isLimpMode = this.health / Math.max(1, this.maxHealth) < 0.3;
    const limpMult = isLimpMode ? 0.58 : 1.0;

    // Upgrade + equipment driven handling stats
    const bladeHalfWidth = 1.3 + (up.blade - 1) * 0.35 + eq.bladeWidthBonus;
    const maxSpeed = (12.6 + (up.engine - 1) * 2.2) * eq.speedPenalty * limpMult;
    const accel = (21.5 + (up.engine - 1) * 4.2) * limpMult;
    const turnRate = 2.65 + (up.tires - 1) * 0.32;
    const saltRadius =
      (up.salter >= 2 ? 1.15 + (up.salter - 2) * 0.55 : 0) + eq.meltBonus;
    const coinMult = 1 + (up.magnet - 1) * 0.35;
    this.comboMaxTime = 4.2 + (up.salter - 1) * 0.7;

    // Input reading
    const throttle =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const steerIn =
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
    const driftHeld = this.keys.has('Space') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Forward & right unit vectors (truck faces +Z in local frame)
    const fwdX = Math.sin(this.truckYaw);
    const fwdZ = Math.cos(this.truckYaw);
    const rightX = Math.cos(this.truckYaw);
    const rightZ = -Math.sin(this.truckYaw);

    let forwardSpeed = this.truckVx * fwdX + this.truckVz * fwdZ;
    let lateralSpeed = this.truckVx * rightX + this.truckVz * rightZ;

    // Smooth steering angle
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, steerIn * 0.65, 1 - Math.exp(-12 * dt));

    const speedAbs = Math.hypot(this.truckVx, this.truckVz);
    this.isDrifting = driftHeld && speedAbs > 4.2;

    // Turning responsiveness scales cleanly with speed (and kicks out nicely during drift!)
    const speedTurnScale = THREE.MathUtils.clamp(speedAbs / 5.5, 0.28, 1.05);
    const reverseSign = forwardSpeed < -0.5 ? -1 : 1;
    const driftTurnBoost = this.isDrifting ? 1.38 : 1.0;
    this.truckYaw += steerIn * turnRate * speedTurnScale * driftTurnBoost * reverseSign * dt;

    // Recompute basis after yaw update
    const nfX = Math.sin(this.truckYaw);
    const nfZ = Math.cos(this.truckYaw);
    const nrX = Math.cos(this.truckYaw);
    const nrZ = -Math.sin(this.truckYaw);

    // Re-project velocity into new local basis with juicy drift slip
    forwardSpeed = this.truckVx * nfX + this.truckVz * nfZ;
    lateralSpeed = this.truckVx * nrX + this.truckVz * nrZ;

    // Boost timer on drift release
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
    }

    const boostMult = this.boostTimer > 0 ? 1.48 : 1.0;
    const curMaxSpeed = maxSpeed * boostMult;

    if (throttle !== 0) {
      forwardSpeed += throttle * accel * (this.boostTimer > 0 ? 1.4 : 1.0) * dt;
    } else {
      forwardSpeed *= Math.exp(-3.4 * dt);
    }
    forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, -curMaxSpeed * 0.52, curMaxSpeed);

    // Lateral grip (slippery playful slide while drifting, planted when driving straight)
    const latGrip = this.isDrifting ? 2.1 : 8.5 + (up.tires - 1) * 1.1;
    lateralSpeed *= Math.exp(-latGrip * dt);
    if (this.isDrifting && Math.abs(steerIn) > 0) {
      // Extra playful tail-out swing
      lateralSpeed -= steerIn * 3.8 * dt;
    }

    // Drift charge buildup & juicy release boost!
    if (this.isDrifting && Math.abs(steerIn) > 0) {
      this.driftCharge = Math.min(1, this.driftCharge + dt * 0.92);
    } else if (!driftHeld && this.prevDriftHeld && this.driftCharge >= 0.42) {
      // Release drift boost!
      this.boostTimer = 0.65 + this.driftCharge * 0.65;
      forwardSpeed = Math.min(curMaxSpeed * 1.25, Math.max(forwardSpeed, maxSpeed * 1.2));
      this.shakeStrength = Math.max(this.shakeStrength, 0.28);
      this.sound.playBoost();
      this.spawnBurst(this.truckX - nfX * 2.2, 0.6, this.truckZ - nfZ * 2.2, 16, 0xffbe0b, 7.0);
      this.pushToast('Drift Boost!', 'gold');
      this.driftCharge = 0;
    } else if (!driftHeld) {
      this.driftCharge = Math.max(0, this.driftCharge - dt * 2.2);
    }
    this.prevDriftHeld = driftHeld;

    this.truckVx = nfX * forwardSpeed + nrX * lateralSpeed;
    this.truckVz = nfZ * forwardSpeed + nrZ * lateralSpeed;

    // Integrate position
    this.truckX += this.truckVx * dt;
    this.truckZ += this.truckVz * dt;

    // Smooth sliding collision resolution
    this.resolveCollisions();

    // Update truck visual transform + suspension roll/pitch
    this.plow.root.position.set(this.truckX, 0, this.truckZ);
    this.plow.root.rotation.y = this.truckYaw;
    const rollTarget = THREE.MathUtils.clamp(-lateralSpeed * 0.025 + steerIn * 0.05, -0.18, 0.18);
    const pitchTarget = THREE.MathUtils.clamp(-throttle * 0.045 - (this.boostTimer > 0 ? 0.04 : 0), -0.09, 0.08);
    this.plow.animate(dt, this.elapsed, forwardSpeed, this.steerAngle, rollTarget, pitchTarget, this.boostTimer > 0);

    // Clear snow right in front of the truck's angled blade / attachment!
    const bladeX = this.truckX + nfX * 2.3;
    const bladeZ = this.truckZ + nfZ * 2.3;
    const driftThrowBoost = (this.isDrifting ? 1.55 : 1.0) * eq.throwForce;
    const res = this.snowGrid.clearBladeLine(
      bladeX,
      bladeZ,
      nrX,
      nrZ,
      nfX,
      nfZ,
      bladeHalfWidth * (this.isDrifting ? 1.18 : 1.0),
      driftThrowBoost,
      saltRadius
    );

    // Accumulate live Badge progression stats
    if (res.cellsCleared > 0) {
      this.save.badgeStats.totalSnowCells += res.cellsCleared;
    }
    if (this.isDrifting) {
      this.save.badgeStats.totalDriftsSeconds += dt;
    }

    // Live gentle snowfall on day 2+
    if (cfg.flurryRate > 0) {
      this.snowGrid.applyFlurry(cfg.flurryRate * dt * 8);
    }

    this.snowGrid.commitUpdates();

    // Spawn curling rooster-tail snow spray!
    if (res.clearedAmount > 0.06 && speedAbs > 1.2) {
      const sprayCount = Math.min(8, Math.ceil(res.clearedAmount * (this.isDrifting ? 2.4 : 1.4)));
      const sideBias = steerIn !== 0 ? -steerIn : 1;
      const sx = bladeX + nrX * sideBias * bladeHalfWidth * 0.72;
      const sz = bladeZ + nrZ * sideBias * bladeHalfWidth * 0.72;
      this.spawnSnowThrow(sx, sz, nrX * sideBias + nfX * 0.25, nrZ * sideBias + nfZ * 0.25, sprayCount, this.boostTimer > 0);
    }
    if (this.isDrifting && speedAbs > 4.0 && Math.random() < 0.75) {
      this.spawnSnowThrow(this.truckX - nfX * 1.6, this.truckZ - nfZ * 1.6, -nfX + nrX * (Math.random() - 0.5), -nfZ + nrZ * (Math.random() - 0.5), 2, this.driftCharge > 0.42);
    }

    // Score, coins & drift combo math
    if (res.clearedAmount > 0.04) {
      this.comboTimer = this.comboMaxTime;
      const multStep = this.isDrifting ? 0.55 : 0.16;
      const gainedPts = res.clearedAmount * (this.isDrifting ? 16 : 9);
      this.comboPoints += gainedPts;
      this.score += Math.round(gainedPts * this.comboMult);

      // Build combo multiplier faster when drifting!
      const rawMult = Math.min(8, 1 + Math.floor(this.comboPoints / (this.isDrifting ? 45 : 75) + multStep));
      if (rawMult > this.comboMult) {
        this.comboMult = rawMult;
        if (this.comboMult > this.bestComboRun) this.bestComboRun = this.comboMult;
        if (this.comboMult > this.lastComboTierPlayed) {
          this.lastComboTierPlayed = this.comboMult;
          this.sound.playComboUp(this.comboMult);
        }
      }

      // Accumulate coins smoothly
      this.coinAccum += res.clearedAmount * 0.85 * this.comboMult * coinMult;
      if (this.coinAccum >= 1) {
        const pay = Math.floor(this.coinAccum);
        this.coinAccum -= pay;
        this.addCoins(pay);
        if (pay >= 1) this.sound.playCoinChime(this.comboMult);
      }
    } else if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboMult = 1;
        this.comboPoints = 0;
        this.lastComboTierPlayed = 1;
      }
    }

    // Knockable snowmen & gift crates
    for (const p of this.village.knockableProps) {
      if (!p.active) continue;
      const dist = Math.hypot(this.truckX + nfX * 1.4 - p.x, this.truckZ + nfZ * 1.4 - p.z);
      if (dist < p.radius + 1.25) {
        p.active = false;
        const m = this.village.knockableMeshes.get(p.id);
        if (m) m.visible = false;
        this.hitstopTimer = 0.04;
        this.shakeStrength = Math.max(this.shakeStrength, 0.36);
        this.sound.playSnowmanBonk();
        this.comboTimer = this.comboMaxTime;
        this.comboPoints += 42;
        const bonus = Math.round((p.kind === 'snowman' ? 25 : 35) * this.comboMult * coinMult);
        this.addCoins(bonus);
        this.score += bonus * 4;
        if (p.kind === 'snowman') {
          this.snowmenHit++;
          this.save.badgeStats.totalSnowmen += 1;
          this.spawnBurst(p.x, 1.0, p.z, 22, 0xf2f7fd, 8.5);
          this.spawnBurst(p.x, 1.3, p.z, 6, 0xf3722c, 7.0);
          this.pushToast(`Snowman +${bonus}!`, 'sky');
        } else {
          this.save.badgeStats.totalSnowmen += 1;
          this.spawnBurst(p.x, 0.8, p.z, 20, 0xffd166, 8.5);
          this.spawnBurst(p.x, 0.9, p.z, 10, 0xd63e34, 7.5);
          this.pushToast(`Gift Crate +${bonus}!`, 'warm');
        }
      }
    }

    // Golden drift bonus zones (with gentle coin magnet pull radius from Tip Jar upgrade!)
    const magnetPull = 1.9 + (up.magnet - 1) * 0.75;
    for (const gd of this.village.goldenDrifts) {
      if (!gd.active) continue;
      const dist = Math.hypot(this.truckX - gd.x, this.truckZ - gd.z);
      if (dist < magnetPull + 0.8) {
        gd.active = false;
        const m = this.village.goldenDriftMeshes.get(gd.id);
        if (m) m.visible = false;
        this.goldenDriftsHit++;
        this.save.badgeStats.totalGoldenDrifts += 1;
        this.sound.playGoldenDrift();
        this.shakeStrength = Math.max(this.shakeStrength, 0.3);
        this.boostTimer = Math.max(this.boostTimer, 0.95);
        this.comboTimer = this.comboMaxTime;
        this.comboPoints += 68;
        const reward = Math.round(65 * this.comboMult * coinMult);
        this.addCoins(reward);
        this.score += reward * 5;
        this.spawnBurst(gd.x, 1.0, gd.z, 28, 0xffd166, 9.5);
        this.pushToast(`Golden Drift +${reward}!`, 'gold');
      }
    }

    // Continuous playful Web Audio modulation
    this.sound.updateContinuous(
      true,
      speedAbs / maxSpeed,
      Math.min(1, res.clearedAmount * 0.4),
      this.isDrifting ? 0.55 + this.driftCharge * 0.45 : 0
    );

    // Cleared percentage & Shift timer
    const clearedPct = this.snowGrid.getClearedPercentage();
    if (!this.goalReached && clearedPct >= this.targetPct) {
      this.goalReached = true;
      const bonus = cfg.dayBonus;
      this.addCoins(bonus);
      this.score += bonus * 3;
      this.save.bestDay = Math.min(MAX_GAME_LEVEL, Math.max(this.save.bestDay, this.day + 1));
      this.save.badgeStats.highestLevelCleared = Math.max(
        this.save.badgeStats.highestLevelCleared,
        this.day
      );
      this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
      this.save.bestScore = Math.max(this.save.bestScore, this.score);
      persistSaveData(this.save);
      this.sound.playDayComplete();
      this.spawnBurst(this.truckX, 2.2, this.truckZ, 34, 0xffd166, 10.5);
      this.spawnBurst(this.truckX, 2.0, this.truckZ, 22, 0x56cfe1, 9.0);
      this.pushToast(`Level ${this.day} Clear +${bonus}!`, 'mint');
      this.setPhase('dayComplete');
      return;
    }

    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0) {
      this.gameOverReason = 'time';
      this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
      this.save.bestScore = Math.max(this.save.bestScore, this.score);
      persistSaveData(this.save);
      this.setPhase('gameOver');
    }
  }

  private addCoins(amount: number): void {
    this.save.coins += amount;
    this.runCoins += amount;
  }

  private resolveCollisions(): void {
    const truckR = 1.48;

    // Outer natural perimeter containment (forest edge & snowbanks)
    if (this.truckX > TOWN_BOUND - truckR) {
      this.truckX = TOWN_BOUND - truckR;
      this.truckVx *= -0.3;
    } else if (this.truckX < -(TOWN_BOUND - truckR)) {
      this.truckX = -(TOWN_BOUND - truckR);
      this.truckVx *= -0.3;
    }
    if (this.truckZ > TOWN_BOUND - truckR) {
      this.truckZ = TOWN_BOUND - truckR;
      this.truckVz *= -0.3;
    } else if (this.truckZ < -(TOWN_BOUND - truckR)) {
      this.truckZ = -(TOWN_BOUND - truckR);
      this.truckVz *= -0.3;
    }

    let bumped = false;
    let maxImpact = 0;

    // Circle colliders (central tree island, streetlamps, yard trees)
    for (const c of this.village.circleColliders) {
      const dx = this.truckX - c.x;
      const dz = this.truckZ - c.z;
      const minD = truckR + c.radius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        this.truckX = c.x + nx * minD;
        this.truckZ = c.z + nz * minD;
        const vn = this.truckVx * nx + this.truckVz * nz;
        if (vn < 0) {
          this.truckVx -= 1.3 * vn * nx;
          this.truckVz -= 1.3 * vn * nz;
          if (-vn > 3.5) {
            bumped = true;
            maxImpact = Math.max(maxImpact, -vn);
          }
        }
      }
    }

    // Box colliders (alpine chalets)
    for (const b of this.village.boxColliders) {
      const cx = THREE.MathUtils.clamp(this.truckX, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(this.truckZ, b.minZ, b.maxZ);
      const dx = this.truckX - cx;
      const dz = this.truckZ - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < truckR * truckR) {
        const d = Math.sqrt(dSq);
        if (d > 0.0001) {
          const nx = dx / d;
          const nz = dz / d;
          this.truckX = cx + nx * truckR;
          this.truckZ = cz + nz * truckR;
          const vn = this.truckVx * nx + this.truckVz * nz;
          if (vn < 0) {
            this.truckVx -= 1.25 * vn * nx;
            this.truckVz -= 1.25 * vn * nz;
            if (-vn > 3.5) {
              bumped = true;
              maxImpact = Math.max(maxImpact, -vn);
            }
          }
        }
      }
    }

    if (bumped && this.bumpCooldown <= 0) {
      this.bumpCooldown = 0.28;
      const dmg = Math.max(4, Math.min(24, Math.round(maxImpact * 1.45)));
      this.health = Math.max(0, this.health - dmg);
      this.shakeStrength = Math.max(this.shakeStrength, 0.28 + dmg * 0.012);
      this.sound.playBump(Math.min(1, dmg / 18));
      this.spawnBurst(this.truckX, 1.0, this.truckZ, 12, 0xff9f43, 6.8);
      if (this.health <= 0) {
        this.gameOverReason = 'damage';
        this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
        this.save.bestScore = Math.max(this.save.bestScore, this.score);
        persistSaveData(this.save);
        this.pushToast('Truck Disabled — Needs Repair!', 'warm');
        this.setPhase('gameOver');
      } else if (dmg >= 10) {
        this.pushToast(`Impact -${dmg} HP`, 'warm');
      }
    }
  }

  private updateParticles(dt: number): void {
    let anyActive = false;
    for (let i = 0; i < MAX_BURST; i++) {
      const p = this.burstPool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _dummy.position.set(0, -20, 0);
        _dummy.scale.setScalar(0);
        _dummy.updateMatrix();
        this.burstMesh.setMatrixAt(i, _dummy.matrix);
        continue;
      }
      anyActive = true;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.08) {
        p.y = 0.08;
        p.vy *= -0.25;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }
      const s = p.scale * (1 - p.life / p.maxLife);
      _dummy.position.set(p.x, p.y, p.z);
      _dummy.rotation.set(p.life * 5, p.life * 3.5, 0);
      _dummy.scale.setScalar(s);
      _dummy.updateMatrix();
      this.burstMesh.setMatrixAt(i, _dummy.matrix);
      _color.setHex(p.colorHex);
      this.burstMesh.setColorAt(i, _color);
    }
    if (anyActive || this.phase === 'playing') {
      this.burstMesh.instanceMatrix.needsUpdate = true;
      if (this.burstMesh.instanceColor) this.burstMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateCamera(dt: number): void {
    const isFpv = this.phase === 'playing' || this.phase === 'paused';

    // Subtle decaying impact / drift-boost screen shake
    let sx = 0;
    let sy = 0;
    if (this.shakeStrength > 0.005) {
      sx = (Math.random() - 0.5) * this.shakeStrength * 0.45;
      sy = (Math.random() - 0.5) * this.shakeStrength * 0.45;
      this.shakeStrength *= Math.exp(-10 * dt);
    } else {
      this.shakeStrength = 0;
    }

    if (isFpv) {
      // Driver eye position locked inside the cab looking smoothly out over the hood & plow blade!
      const fwdX = Math.sin(this.truckYaw);
      const fwdZ = Math.cos(this.truckYaw);
      const rightX = Math.cos(this.truckYaw);
      const rightZ = -Math.sin(this.truckYaw);

      // Gentle look-into-turn yaw during sharp steering & drifts
      const lookSide = this.steerAngle * 2.15;
      const bounceY = this.plow.bodyGroup.position.y * 0.85;

      this.camPos.set(
        this.truckX + fwdX * -0.06,
        1.78 + bounceY,
        this.truckZ + fwdZ * -0.06
      );
      this.camLook.set(
        this.truckX + fwdX * 14.0 + rightX * lookSide,
        1.22 + bounceY * 0.5,
        this.truckZ + fwdZ * 14.0 + rightZ * lookSide
      );

      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);

      // Subtle horizon tilt into turns/drifts
      this.camera.rotation.z += this.plow.bodyGroup.rotation.z * 0.35;
    } else {
      if (this.phase === 'title') {
        // Sweeping scenic aerial orbit framing the sunlit cozy village
        const ang = this.elapsed * 0.14 + 0.55;
        _vec3A.set(Math.cos(ang) * 34, 24.5, Math.sin(ang) * 34);
        _vec3B.set(0, 1.5, 2.0);
      } else {
        // Warm close-up turntable inspection around the player's upgraded plow rig!
        const ang = this.elapsed * 0.55 + this.truckYaw - 0.6;
        _vec3A.set(this.truckX + Math.cos(ang) * 9.5, 5.2, this.truckZ + Math.sin(ang) * 9.5);
        _vec3B.set(this.truckX, 1.1, this.truckZ);
      }

      const damp = 1 - Math.exp(-5.2 * dt);
      this.camPos.lerp(_vec3A, damp);
      this.camLook.lerp(_vec3B, damp);
      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);
    }

    // Dynamic FOV: wide exhilarating view in cab, tight crisp showcase on title/shop
    const targetFov = isFpv ? (this.boostTimer > 0 ? 75 : 68) : this.phase === 'shop' ? 36 : 34;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-7 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Keep shadow frustum tightly centered on the village / truck
    this.keyLight.position.set(this.truckX * 0.3 + 28, 38, this.truckZ * 0.3 + 22);
    this.keyLight.target.position.set(this.truckX * 0.3, 0, this.truckZ * 0.3);
  }

  private emitSnapshot(): void {
    const snap: HudSnapshot = {
      phase: this.phase,
      day: this.day,
      dayTitle: this.dayTitle,
      clearedPct: Math.floor(this.snowGrid.getClearedPercentage()),
      targetPct: this.targetPct,
      timeLeft: this.timeLeft,
      timeMax: this.timeMax,
      coins: this.save.coins,
      runCoins: this.runCoins,
      score: Math.floor(this.score),
      health: Math.ceil(this.health),
      maxHealth: this.maxHealth,
      isLimpMode: this.health / Math.max(1, this.maxHealth) < 0.3,
      comboMult: this.comboMult,
      comboPoints: Math.floor(this.comboPoints),
      comboTimerFrac: this.comboMaxTime > 0 ? Math.max(0, this.comboTimer / this.comboMaxTime) : 0,
      driftCharge: this.driftCharge,
      isDrifting: this.isDrifting,
      speedKmh: Math.round(Math.hypot(this.truckVx, this.truckVz) * 3.1),
      bestComboRun: this.bestComboRun,
      snowmenHit: this.snowmenHit,
      goldenDriftsHit: this.goldenDriftsHit,
      goalReached: this.goalReached,
      toast: this.toast,
      save: {
        ...this.save,
        upgrades: { ...this.save.upgrades },
        unlockedPaints: [...this.save.unlockedPaints],
        unlockedEquipment: [...this.save.unlockedEquipment],
        badgeClaimedLevels: { ...this.save.badgeClaimedLevels },
        badgeStats: { ...this.save.badgeStats },
      },
      returnPhaseAfterShop: this.returnPhaseAfterShop,
      activeBadgeAlerts: countClaimableBadges(this.save),
      gameOverReason: this.gameOverReason,
    };
    this.onSnapshot(snap);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);

    this.sound.dispose();
    this.plow.dispose();
    this.village.dispose();
    this.snowGrid.dispose();
    this.textures.dispose();
    this.burstMesh.geometry.dispose();
    (this.burstMesh.material as THREE.Material).dispose();
    this.smokeMesh.geometry.dispose();
    (this.smokeMesh.material as THREE.Material).dispose();
    this.ambientPoints.geometry.dispose();
    (this.ambientPoints.material as THREE.Material).dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.mountEl) {
      this.mountEl.removeChild(this.renderer.domElement);
    }
  }
}
