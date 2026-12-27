import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BADGE_DEFS,
  COIN_PACK_DEFS,
  CONTRACT_DEFS,
  countClaimableBadges,
  getBadgeValue,
  getDayConfig,
  getEquipmentDef,
  getPaintDef,
  getUpgradeCost,
  getVehicleDef,
  getWeatherDef,
  getZoneLabel,
  MAX_GAME_LEVEL,
  SERVICE_BAY_POS,
  TOWN_BOUND,
  UPGRADE_DEFS,
} from './config';
import { formatClearTime, submitLeaderboardTime } from './leaderboardService';
import { DEFAULT_NICKNAME, sanitizeDriverName } from './nickname';
import { createPlowRig, type PlowRig } from './plowModel';
import {
  saveManager,
  type CloudSyncResult,
  type ImportSaveResult,
  type SnowPlowSaveV1,
} from './saveManager';
import { SnowGrid } from './snowGrid';
import { SoundManager } from './SoundManager';
import { getSupabaseClient } from './supabaseClient';
import { createProceduralTextures, type ProceduralTexturePack } from './textures';
import type {
  BadgeId,
  BladeAngleMode,
  ContractZoneId,
  EquipmentId,
  GamePhase,
  HudSnapshot,
  PaintId,
  SaveData,
  ToastMessage,
  UpgradeId,
  VehicleId,
  WeatherId,
} from './types';
import {
  COOP_COMPLETION_POOL,
  COOP_TARGET_PCT,
  MP_MATCH_DURATION_SECONDS,
  TURF_BASE_COINS,
  TURF_BASE_XP,
  TURF_WINNER_BONUS_COINS,
  TURF_WINNER_BONUS_XP,
  type MpConvoyState,
  type MpGameMode,
  type MpMatchResult,
  type MpMatchStanding,
  type MpPlayerPose,
  type MpPlayerState,
  type MpRoomSnapshot,
  type MpSnowDelta,
  type MpSnowSnapshot,
  type MpTeamColor,
} from './mpTypes';
import { buildAlpineVillage, type VillageBuildResult } from './villageBuilder';

interface RemoteRigEntry {
  rig: PlowRig;
  nameplate: THREE.Sprite;
  nickname: string;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  lastSpeed: number;
  bladeAngle: BladeAngleMode;
  isBladeDown: boolean;
  paint: MpPlayerState['paint'];
  vehicle: MpPlayerState['vehicle'];
  equipment: MpPlayerState['equipment'];
}

function createNameplateSprite(nickname: string, accentColor: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const label = sanitizeDriverName(nickname, DEFAULT_NICKNAME);
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    const textW = Math.min(220, ctx.measureText(label).width);
    const boxW = textW + 28;
    const boxX = (canvas.width - boxW) / 2;
    ctx.fillStyle = 'rgba(20, 32, 46, 0.86)';
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(boxX, 10, boxW, 44, 12);
    } else {
      const r = 12;
      const x = boxX;
      const y = 10;
      const w = boxW;
      const h = 44;
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, canvas.width / 2, 33, 212);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.8, 1);
  sprite.position.set(0, 3.15, 0);
  sprite.renderOrder = 20;
  return sprite;
}

function disposeNameplateSprite(sprite: THREE.Sprite): void {
  const mat = sprite.material as THREE.SpriteMaterial;
  mat.map?.dispose();
  mat.dispose();
}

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
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fogRef: THREE.FogExp2;
  private readonly ambientMat: THREE.PointsMaterial;
  private readonly serviceBayRing: THREE.Mesh;
  private readonly refuelBeacon: THREE.Group;
  private readonly refuelBeaconOuterMat: THREE.MeshBasicMaterial;
  private readonly refuelBeaconCoreMat: THREE.MeshBasicMaterial;
  private readonly textures: ProceduralTexturePack;
  private readonly village: VillageBuildResult;
  private readonly snowGrid: SnowGrid;
  private readonly plow: PlowRig;
  private readonly remoteRigs = new Map<string, RemoteRigEntry>();
  private clearedCellsThisMatch = 0;
  private pendingClearedIndices: number[] = [];
  private mpMode: MpGameMode | null = null;
  private mpRoomCode: string | null = null;
  private mpLocalPlayerId: string | null = null;
  private mpTeamColor: MpTeamColor = 'gold';
  private mpPlayersRoster: MpPlayerState[] = [];
  private mpMatchResult: MpMatchResult | null = null;
  private mpGoldPct = 0;
  private mpBluePct = 0;
  public readonly sound: SoundManager;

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
  private returnPhaseAfterShop: 'title' | 'playing' | 'dayComplete' | 'paused' = 'playing';
  private lastLiveSaveAt = 0;
  private day = 1;
  private dayTitle = 'Morning Flurry';
  private activeContractId: string | null = null;
  private activeContractZone: ContractZoneId = 'all';
  private activeContractPayout = 110;
  private activeWeather: WeatherId = 'morning';
  private headlightsOn = false;
  private bladeAngle: BladeAngleMode = 0;
  private bladeRaised = false;
  private cameraMode: 'fpv' | 'chase' = 'fpv';
  private onBlackIce = false;
  private onCompactedCrust = false;
  private convoyActive = false;
  private convoyCount = 0;
  private nearServiceBay = false;
  private serviceActive = false;
  private serviceElapsed = 0;
  private readonly serviceDuration = 2.0;
  private serviceStartFuel = 0;
  private serviceStartHealth = 0;
  private serviceTotalCost = 0;
  private servicePaidSoFar = 0;
  private cleanCurbCheckTimer = 0;
  private snowDragPct = 0;
  private targetPct = 82;
  private timeLeft = 115;
  private timeMax = 115;
  private levelElapsedSeconds = 0;
  private levelStartCanonicalSave: SnowPlowSaveV1 | null = null;
  private runCoins = 0;
  private score = 0;
  private health = 100;
  private maxHealth = 100;
  private fuel = 100;
  private maxFuel = 100;
  private bumpCooldown = 0;
  private gameOverReason: 'time' | 'damage' | 'fuel' = 'time';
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
  private contextLost = false;

  constructor(mountEl: HTMLElement, onSnapshot: (snap: HudSnapshot) => void) {
    this.mountEl = mountEl;
    this.onSnapshot = onSnapshot;
    this.save = saveManager.toGameSave();
    this.day = this.save.currentDay;
    this.sound = new SoundManager(this.save.muted);
    this.save.muted = this.sound.isMuted();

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
    const initW = Math.max(1, mountEl.clientWidth || window.innerWidth || 1280);
    const initH = Math.max(1, mountEl.clientHeight || window.innerHeight || 720);
    this.renderer.setSize(initW, initH);
    mountEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const skyColor = '#cde0f2';
    this.scene.background = new THREE.Color(skyColor);
    this.fogRef = new THREE.FogExp2('#d7e6f5', 0.0085);
    this.scene.fog = this.fogRef;

    // Studio environment reflection via RoomEnvironment (gracefully skipped if unsupported)
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch {
      // Fallback gracefully to direct hemisphere, key, and rim lights
    }

    // First-person cab perspective camera (wide crisp view down the hood & blade)
    const aspect = initW / initH;
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.12, 220);
    this.camera.position.copy(this.camPos);

    // Warm morning sun key light + cool sky/ground HemisphereLight fill + subtle rim
    this.hemiLight = new THREE.HemisphereLight('#b8d9fa', '#c2b5a3', 0.85);
    this.scene.add(this.hemiLight);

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

    // Glowing town-square Service Bay ring (pull up to refuel & patch hull!)
    this.serviceBayRing = new THREE.Mesh(
      new THREE.RingGeometry(1.75, 2.35, 32),
      new THREE.MeshBasicMaterial({
        color: '#4fd1a5',
        transparent: true,
        opacity: 0.48,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.serviceBayRing.rotation.x = -Math.PI / 2;
    this.serviceBayRing.position.set(SERVICE_BAY_POS.x, 0.24, SERVICE_BAY_POS.z);
    this.scene.add(this.serviceBayRing);

    // Tall vertical glowing emerald Refuel Beacon (pulses gently when fuel < 30%)
    this.refuelBeacon = new THREE.Group();
    this.refuelBeacon.position.set(SERVICE_BAY_POS.x, 0.24, SERVICE_BAY_POS.z);
    this.refuelBeaconOuterMat = new THREE.MeshBasicMaterial({
      color: '#4fd1a5',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beaconOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 2.05, 16, 24, 1, true),
      this.refuelBeaconOuterMat
    );
    beaconOuter.position.y = 8;
    this.refuelBeacon.add(beaconOuter);

    this.refuelBeaconCoreMat = new THREE.MeshBasicMaterial({
      color: '#a7f3d0',
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beaconCore = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.65, 16, 16, 1, true),
      this.refuelBeaconCoreMat
    );
    beaconCore.position.y = 8;
    this.refuelBeacon.add(beaconCore);
    this.refuelBeacon.visible = false;
    this.scene.add(this.refuelBeacon);

    this.plow = createPlowRig(this.textures.contactShadowMap);
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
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
    this.ambientMat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.42,
      map: this.textures.flakeMap,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.ambientPoints = new THREE.Points(ambGeo, this.ambientMat);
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
    window.addEventListener('pointerdown', this.handleFirstInteract, { passive: true });
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.emitSnapshot();
    this.lastTimestamp = performance.now();
    this.scheduleNextFrame();
  }

  public attachMinimap(canvas: HTMLCanvasElement | null): void {
    this.minimapCanvas = canvas;
    if (canvas) {
      this.snowGrid.drawMinimap(
        canvas,
        this.truckX,
        this.truckZ,
        this.truckYaw,
        this.village.goldenDrifts,
        [],
        this.village.knockableProps
      );
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.lastTimestamp = performance.now();
    if (!this.disposed) {
      this.scheduleNextFrame();
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(1, this.mountEl.clientWidth || window.innerWidth || 1280);
    const h = Math.max(1, this.mountEl.clientHeight || window.innerHeight || 720);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };

  private handleFirstInteract = (): void => {
    this.sound.unlock();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(code)) {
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

    if ((this.phase === 'playing' || this.phase === 'paused') && code === 'Tab' && !e.repeat) {
      this.toggleCameraMode();
      return;
    }

    if (this.phase === 'playing' && !e.repeat) {
      if (code === 'KeyZ') {
        this.setBladeAngle(-1);
        return;
      }
      if (code === 'KeyX') {
        this.setBladeAngle(0);
        return;
      }
      if (code === 'KeyC') {
        this.setBladeAngle(1);
        return;
      }
      if (code === 'KeyV') {
        this.toggleBladeLift();
        return;
      }
      if (code === 'KeyL') {
        this.toggleHeadlights();
        return;
      }
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public startNewDay(dayNum = this.day): void {
    this.sound.unlock();
    this.sound.playClick();
    this.activeContractId = null;
    this.day = Math.max(1, dayNum);
    this.save.currentDay = this.day;
    this.persistGameSave();
    this.prepareDay(this.day, false);
    this.setPhase('playing');
    const wDef = getWeatherDef(this.activeWeather);
    this.pushToast(`Lv.${this.day}: ${this.dayTitle} · ${wDef.name}`, 'sky');
  }

  public startContract(contractId: string): void {
    const c = CONTRACT_DEFS.find((ct) => ct.id === contractId);
    if (!c) return;
    this.sound.unlock();
    this.sound.playClick();
    this.activeContractId = c.id;
    this.prepareSession({
      title: c.title,
      zone: c.zone,
      weather: c.weather,
      targetPct: c.targetPct,
      timeLimit: c.timeLimit,
      snowDepth: c.snowDepth,
      payoutCoins: c.payoutCoins,
      icePatchCount: c.icePatchCount,
      goldenDrifts: 4,
      forTitle: false,
    });
    this.setPhase('playing');
    this.pushToast(`Contract: ${c.title} (+${c.payoutCoins})`, 'gold');
  }

  public setBladeAngle(angle: BladeAngleMode): void {
    if (this.bladeAngle === angle) return;
    this.bladeAngle = angle;
    this.sound.playClick();
    this.pushToast(
      angle === -1 ? 'Blade Angled Left' : angle === 1 ? 'Blade Angled Right' : 'Blade Centered',
      'sky'
    );
    this.emitSnapshot();
  }

  public toggleBladeLift(): void {
    this.bladeRaised = !this.bladeRaised;
    this.sound.playClick();
    this.pushToast(this.bladeRaised ? 'Blade Raised (Travel)' : 'Blade Lowered (Plowing)', 'sky');
    this.emitSnapshot();
  }

  public toggleHeadlights(): void {
    this.headlightsOn = !this.headlightsOn;
    this.plow.setHeadlights(this.headlightsOn);
    this.sound.playClick();
    this.emitSnapshot();
  }

  public setWeather(weatherId: WeatherId): void {
    this.sound.unlock();
    this.sound.playClick();
    this.applyWeatherPreset(weatherId);
    this.pushToast(`Weather: ${getWeatherDef(weatherId).name}`, 'sky');
    this.emitSnapshot();
  }

  private applyWeatherPreset(weatherId: WeatherId): void {
    this.activeWeather = weatherId;
    const w = getWeatherDef(weatherId);
    this.scene.background = new THREE.Color(w.skyColor);
    this.fogRef.color.set(w.fogColor);
    this.fogRef.density = w.fogDensity;
    this.keyLight.color.set(w.sunColor);
    this.keyLight.intensity = w.sunIntensity;
    this.hemiLight.color.set(w.hemiSky);
    this.hemiLight.groundColor.set(w.hemiGround);
    this.hemiLight.intensity = w.hemiIntensity;
    this.ambientMat.opacity = w.snowOpacity;
    this.headlightsOn = w.autoHeadlights;
    this.plow.setHeadlights(this.headlightsOn);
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
      this.phase === 'title'
        ? 'title'
        : this.phase === 'dayComplete'
          ? 'dayComplete'
          : this.phase === 'paused'
            ? 'paused'
            : 'playing';
    this.keys.clear();
    this.persistGameSave();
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
    this.persistGameSave();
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
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
    if (id === 'fuel') {
      this.recomputeMaxStats(true);
    }
    this.persistGameSave(25);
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
      this.plow.updateVisualUpgrades(
        this.save.upgrades,
        this.save.paint,
        this.save.equipment,
        this.save.vehicle
      );
      this.persistGameSave();
      this.sound.playClick();
      this.emitSnapshot();
      return true;
    }
    if (this.save.coins < def.price) return false;
    this.save.coins -= def.price;
    this.save.unlockedPaints.push(id);
    this.save.paint = id;
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
    this.persistGameSave(15);
    this.sound.playPurchase();
    this.emitSnapshot();
    return true;
  }

  public selectEquipment(id: EquipmentId): boolean {
    this.sound.unlock();
    const def = getEquipmentDef(id);
    if (this.save.unlockedEquipment.includes(id)) {
      this.save.equipment = id;
      this.recomputeMaxStats(false);
      this.plow.updateVisualUpgrades(
        this.save.upgrades,
        this.save.paint,
        this.save.equipment,
        this.save.vehicle
      );
      this.persistGameSave();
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
    this.recomputeMaxStats(true);
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
    this.persistGameSave(40);
    this.sound.playPurchase();
    this.spawnBurst(this.truckX, 1.5, this.truckZ, 22, 0x48cae4, 8.0);
    this.pushToast(`Unlocked: ${def.name}!`, 'gold');
    this.emitSnapshot();
    return true;
  }

  public selectVehicle(id: VehicleId): boolean {
    this.sound.unlock();
    const def = getVehicleDef(id);
    if (this.save.unlockedVehicles.includes(id)) {
      if (this.save.vehicle !== id) {
        // Save current truck's upgrades before loading the selected truck's upgrades
        this.persistGameSave();
        const truckUps = saveManager.getSnapshot().upgrades[id];
        this.save.vehicle = id;
        this.save.upgrades.blade = truckUps.bladeLevel;
        this.save.upgrades.engine = truckUps.engineLevel;
        this.save.upgrades.salter = truckUps.saltCapacity;
      }
      this.recomputeMaxStats(false);
      this.plow.updateVisualUpgrades(
        this.save.upgrades,
        this.save.paint,
        this.save.equipment,
        this.save.vehicle
      );
      this.persistGameSave();
      this.sound.playClick();
      this.pushToast(`Driving: ${def.name}`, 'sky');
      this.emitSnapshot();
      return true;
    }
    if (this.save.coins < def.price) return false;
    this.persistGameSave();
    this.save.coins -= def.price;
    this.save.unlockedVehicles.push(id);
    const truckUps = saveManager.getSnapshot().upgrades[id];
    this.save.vehicle = id;
    this.save.upgrades.blade = truckUps.bladeLevel;
    this.save.upgrades.engine = truckUps.engineLevel;
    this.save.upgrades.salter = truckUps.saltCapacity;
    this.recomputeMaxStats(true);
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
    this.persistGameSave(80);
    this.sound.playPurchase();
    this.spawnBurst(this.truckX, 1.8, this.truckZ, 26, 0xffd166, 9.0);
    this.pushToast(`Fleet Added: ${def.name}!`, 'gold');
    this.emitSnapshot();
    return true;
  }

  private recomputeMaxStats(refill: boolean): void {
    const eq = getEquipmentDef(this.save.equipment);
    const veh = getVehicleDef(this.save.vehicle);
    const oldMaxHp = this.maxHealth;
    const oldMaxFuel = this.maxFuel;
    this.maxHealth = 100 + eq.armorBonus + veh.armorBonus;
    this.maxFuel = veh.fuelCapacity + (this.save.upgrades.fuel - 1) * 35;
    if (refill) {
      this.health = this.maxHealth;
      this.fuel = this.maxFuel;
    } else {
      this.health = Math.min(this.maxHealth, this.health + Math.max(0, this.maxHealth - oldMaxHp));
      this.fuel = Math.min(this.maxFuel, this.fuel + Math.max(0, this.maxFuel - oldMaxFuel));
    }
  }

  public repairTruck(): boolean {
    this.sound.unlock();
    const missing = Math.max(0, Math.ceil(this.maxHealth - this.health));
    if (missing <= 0) return false;
    const cost = Math.min(this.save.coins, Math.max(0, Math.round(missing * 0.65)));
    this.save.coins -= cost;
    this.health = this.maxHealth;
    this.persistGameSave();
    this.sound.playPurchase();
    this.spawnBurst(this.truckX, 1.2, this.truckZ, 16, 0x4fd1a5, 7.0);
    this.pushToast(cost > 0 ? `Repaired (-${cost} coins)` : 'Emergency Patch!', 'mint');
    this.emitSnapshot();
    return true;
  }

  public refuelTruck(): boolean {
    this.sound.unlock();
    const missing = Math.max(0, Math.ceil(this.maxFuel - this.fuel));
    if (missing <= 0) return false;
    const cost = Math.min(this.save.coins, Math.max(0, Math.round(missing * 0.45)));
    this.save.coins -= cost;
    this.fuel = this.maxFuel;
    this.persistGameSave();
    this.sound.playPurchase();
    this.spawnBurst(this.truckX, 1.2, this.truckZ, 14, 0xffd166, 6.5);
    this.pushToast(cost > 0 ? `Refueled (-${cost} coins)` : 'Emergency Diesel!', 'mint');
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
    this.persistGameSave(35);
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
    this.persistGameSave();
    this.sound.playGoldenDrift();
    this.pushToast(`Demo Pack: +${pack.coins.toLocaleString()} coins!`, 'gold');
    this.emitSnapshot();
    return true;
  }

  private persistGameSave(xpDelta = 0): void {
    const synced = saveManager.syncFromGameSave(this.save, xpDelta);
    this.save.playerId = synced.playerId;
    this.save.nickname = synced.nickname;
    this.save.xp = synced.xp;
    this.save.lastUpdated = synced.lastUpdated;
  }

  public setPlayerNickname(nickname: string): void {
    const next = saveManager.setNickname(nickname);
    this.save.nickname = next.nickname;
    this.save.lastUpdated = next.lastUpdated;
    this.emitSnapshot();
  }

  public exportSaveJSON(): string {
    this.persistGameSave();
    return saveManager.exportSaveJSON();
  }

  public importSaveJSON(rawJson: string): ImportSaveResult {
    const res = saveManager.importSaveJSON(rawJson);
    if (!res.ok) return res;
    this.save = saveManager.toGameSave();
    this.day = this.save.currentDay;
    this.recomputeMaxStats(false);
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
    this.sound.setMuted(this.save.muted);
    this.sound.playPurchase();
    this.pushToast('Save backup restored!', 'mint');
    this.emitSnapshot();
    return res;
  }

  public async syncSaveWithCloud(): Promise<CloudSyncResult> {
    this.persistGameSave();
    const res = await saveManager.syncWithCloud(getSupabaseClient());
    if (res.status === 'pulled' || res.status === 'merged') {
      this.save = saveManager.toGameSave();
      this.day = this.save.currentDay;
      this.recomputeMaxStats(false);
      this.plow.updateVisualUpgrades(
        this.save.upgrades,
        this.save.paint,
        this.save.equipment,
        this.save.vehicle
      );
      this.sound.setMuted(this.save.muted);
      this.pushToast('Cloud save downloaded!', 'mint');
      this.emitSnapshot();
    }
    return res;
  }

  public resetProgress(): void {
    this.sound.unlock();
    this.sound.playClick();
    saveManager.reset(true);
    this.save = saveManager.toGameSave();
    this.day = 1;
    this.activeContractId = null;
    this.recomputeMaxStats(true);
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
    this.prepareDay(1, false);
    this.setPhase('playing');
  }

  public exitToMainMenu(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.keys.clear();
    this.clearRemotePlayers();

    if (this.levelStartCanonicalSave) {
      const restored: SnowPlowSaveV1 = {
        ...this.levelStartCanonicalSave,
        muted: this.save.muted,
        nickname: this.save.nickname ?? this.levelStartCanonicalSave.nickname,
      };
      saveManager.save(restored);
      this.save = saveManager.toGameSave();
      this.levelStartCanonicalSave = null;
    }

    this.activeContractId = null;
    this.runCoins = 0;
    this.score = 0;
    this.clearedCellsThisMatch = 0;
    this.goalReached = false;
    this.day = this.save.currentDay;
    this.recomputeMaxStats(true);
    this.plow.updateVisualUpgrades(
      this.save.upgrades,
      this.save.paint,
      this.save.equipment,
      this.save.vehicle
    );
    this.sound.setMuted(this.save.muted);
    this.prepareDay(this.day, true);
    this.setPhase('title');
  }

  public toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'fpv' ? 'chase' : 'fpv';
    const showFpv =
      (this.phase === 'playing' || this.phase === 'paused') && this.cameraMode === 'fpv';
    this.plow.setFpvMode(showFpv);
    this.sound.playClick();
    this.pushToast(
      this.cameraMode === 'chase' ? 'Camera: Third-Person Chase' : 'Camera: First-Person Cab',
      'sky'
    );
    this.emitSnapshot();
  }

  private setPhase(p: GamePhase): void {
    this.phase = p;
    this.plow.setFpvMode((p === 'playing' || p === 'paused') && this.cameraMode === 'fpv');
    if (p !== 'playing') {
      this.sound.updateContinuous(false, 0, 0, 0);
    }
    this.emitSnapshot();
  }

  public startMultiplayerMatch(room: MpRoomSnapshot, localPlayerId: string | null): void {
    this.sound.unlock();
    this.sound.playClick();
    this.activeContractId = `mp_${room.code}`;
    this.mpMode = room.settings.gameMode;
    this.mpRoomCode = room.code;
    this.mpLocalPlayerId = localPlayerId;
    this.mpPlayersRoster = room.players.map((p) => ({ ...p }));
    this.mpMatchResult = null;
    this.mpGoldPct = 0;
    this.mpBluePct = 0;
    this.clearedCellsThisMatch = 0;
    const myIdx = Math.max(
      0,
      room.players.findIndex((p) => p.id === localPlayerId)
    );
    const myPlayer = room.players[myIdx];
    this.mpTeamColor = myPlayer?.teamColor ?? (myIdx % 2 === 0 ? 'gold' : 'blue');

    const isTurf = this.mpMode === 'turf_war';
    const splitPoolBonus = Math.max(
      150,
      Math.round(COOP_COMPLETION_POOL / Math.max(1, room.players.length))
    );
    this.prepareSession({
      title: isTurf ? `Snow Turf War · ${room.code}` : `Co-op Storm Rush · ${room.code}`,
      zone: room.settings.zone,
      weather: room.settings.weather,
      targetPct: isTurf ? 100 : COOP_TARGET_PCT,
      timeLimit: MP_MATCH_DURATION_SECONDS,
      snowDepth: 1.2,
      payoutCoins: isTurf ? TURF_BASE_COINS : splitPoolBonus,
      icePatchCount: room.settings.weather === 'night_ice' ? 5 : 3,
      goldenDrifts: 5,
      forTitle: false,
    });
    this.truckX = -myIdx * 3.8;
    this.plow.root.position.set(this.truckX, 0, this.truckZ);
    this.syncRemotePlayers(room.players, localPlayerId);
    this.setPhase('playing');
    this.pushToast(
      isTurf
        ? `Snow Turf War (${this.mpTeamColor.toUpperCase()} Team) · 3:00!`
        : `Co-op Storm Rush · Clear ${COOP_TARGET_PCT}% in 3:00!`,
      'gold'
    );
  }

  public getLocalTeamColor(): MpTeamColor {
    return this.mpTeamColor;
  }

  public exitMultiplayerToTitle(): void {
    this.clearRemotePlayers();
    this.activeContractId = null;
    this.mpMode = null;
    this.mpRoomCode = null;
    this.mpMatchResult = null;
    this.mpGoldPct = 0;
    this.mpBluePct = 0;
    this.prepareDay(this.day, true);
    this.setPhase('title');
  }

  public pauseForLobby(): void {
    this.persistGameSave();
    if (this.phase === 'playing') {
      this.keys.clear();
      this.setPhase('paused');
    }
  }

  public syncMultiplayerLoadout(profile: {
    vehicle?: VehicleId;
    paint?: PaintId;
    equipment?: EquipmentId;
  }): void {
    let changed = false;
    if (profile.vehicle && this.save.unlockedVehicles.includes(profile.vehicle) && this.save.vehicle !== profile.vehicle) {
      this.persistGameSave();
      const truckUps = saveManager.getSnapshot().upgrades[profile.vehicle];
      this.save.vehicle = profile.vehicle;
      this.save.upgrades.blade = truckUps.bladeLevel;
      this.save.upgrades.engine = truckUps.engineLevel;
      this.save.upgrades.salter = truckUps.saltCapacity;
      changed = true;
    }
    if (profile.paint && this.save.unlockedPaints.includes(profile.paint) && this.save.paint !== profile.paint) {
      this.save.paint = profile.paint;
      changed = true;
    }
    if (profile.equipment && this.save.unlockedEquipment.includes(profile.equipment) && this.save.equipment !== profile.equipment) {
      this.save.equipment = profile.equipment;
      changed = true;
    }
    if (changed) {
      this.recomputeMaxStats(false);
      this.plow.updateVisualUpgrades(
        this.save.upgrades,
        this.save.paint,
        this.save.equipment,
        this.save.vehicle
      );
      this.persistGameSave();
      this.emitSnapshot();
    }
  }

  public syncRemotePlayers(players: MpPlayerState[], localPlayerId: string | null): void {
    this.mpPlayersRoster = players.map((p) => ({ ...p }));
    if (localPlayerId) {
      this.mpLocalPlayerId = localPlayerId;
      const myEntry = players.find((p) => p.id === localPlayerId);
      if (myEntry?.teamColor) {
        this.mpTeamColor = myEntry.teamColor;
      }
    }
    const activeIds = new Set<string>();
    for (const p of players) {
      if (p.id === localPlayerId) continue;
      activeIds.add(p.id);
      const existing = this.remoteRigs.get(p.id);
      const accent = getPaintDef(p.paint).primary;
      if (!existing) {
        const rig = createPlowRig(this.textures.contactShadowMap);
        rig.setFpvMode(false);
        rig.updateVisualUpgrades(
          { blade: 1, engine: 1, tires: 1, salter: 1, magnet: 1, fuel: 1 },
          p.paint,
          p.equipment,
          p.vehicle
        );
        const nameplate = createNameplateSprite(p.nickname, accent);
        rig.root.add(nameplate);
        rig.root.position.set(p.x, p.y ?? 0, p.z);
        rig.root.rotation.y = p.rotationY ?? p.yaw;
        this.scene.add(rig.root);
        this.remoteRigs.set(p.id, {
          rig,
          nameplate,
          nickname: p.nickname,
          targetX: p.x,
          targetY: p.y ?? 0,
          targetZ: p.z,
          targetYaw: p.rotationY ?? p.yaw,
          lastSpeed: p.speed,
          bladeAngle: (p.bladeAngle ?? 0) as BladeAngleMode,
          isBladeDown: p.isBladeDown ?? true,
          paint: p.paint,
          vehicle: p.vehicle,
          equipment: p.equipment,
        });
      } else {
        if (
          existing.paint !== p.paint ||
          existing.vehicle !== p.vehicle ||
          existing.equipment !== p.equipment
        ) {
          existing.paint = p.paint;
          existing.vehicle = p.vehicle;
          existing.equipment = p.equipment;
          existing.rig.updateVisualUpgrades(
            { blade: 1, engine: 1, tires: 1, salter: 1, magnet: 1, fuel: 1 },
            p.paint,
            p.equipment,
            p.vehicle
          );
        }
        if (existing.nickname !== p.nickname) {
          existing.nickname = p.nickname;
          existing.rig.root.remove(existing.nameplate);
          disposeNameplateSprite(existing.nameplate);
          existing.nameplate = createNameplateSprite(p.nickname, accent);
          existing.rig.root.add(existing.nameplate);
        }
        existing.targetX = p.x;
        existing.targetY = p.y ?? 0;
        existing.targetZ = p.z;
        existing.targetYaw = p.rotationY ?? p.yaw;
        existing.lastSpeed = p.speed;
        if (p.bladeAngle !== undefined) existing.bladeAngle = p.bladeAngle as BladeAngleMode;
        if (p.isBladeDown !== undefined) existing.isBladeDown = p.isBladeDown;
      }
    }

    for (const [id, entry] of this.remoteRigs.entries()) {
      if (!activeIds.has(id)) {
        disposeNameplateSprite(entry.nameplate);
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remoteRigs.delete(id);
      }
    }
  }

  public updateRemotePose(pose: MpPlayerPose): void {
    const entry = this.remoteRigs.get(pose.id);
    if (!entry) return;
    entry.targetX = pose.x;
    entry.targetY = pose.y ?? 0;
    entry.targetZ = pose.z;
    entry.targetYaw = pose.rotationY ?? pose.yaw;
    entry.lastSpeed = pose.speed;
    if (pose.bladeAngle !== undefined) entry.bladeAngle = pose.bladeAngle as BladeAngleMode;
    if (pose.isBladeDown !== undefined) entry.isBladeDown = pose.isBladeDown;
  }

  public clearRemotePlayers(): void {
    for (const entry of this.remoteRigs.values()) {
      disposeNameplateSprite(entry.nameplate);
      this.scene.remove(entry.rig.root);
      entry.rig.dispose();
    }
    this.remoteRigs.clear();
    this.pendingClearedIndices = [];
    this.convoyActive = false;
    this.convoyCount = 0;
    this.mpMode = null;
    this.mpRoomCode = null;
    this.mpPlayersRoster = [];
    this.mpMatchResult = null;
    this.mpGoldPct = 0;
    this.mpBluePct = 0;
  }

  public consumeClearedIndices(): number[] {
    if (this.pendingClearedIndices.length === 0) return [];
    return this.pendingClearedIndices.splice(0, 180);
  }

  public applyRemoteClearedIndices(
    indices: number[],
    playerId?: string,
    teamColor?: MpTeamColor
  ): void {
    if (this.mpMode === 'turf_war') {
      const resolvedTeam: MpTeamColor =
        teamColor ??
        this.mpPlayersRoster.find((p) => p.id === playerId)?.teamColor ??
        (this.mpTeamColor === 'gold' ? 'blue' : 'gold');
      this.snowGrid.tagClearedIndices(indices, resolvedTeam);
      const turf = this.snowGrid.getTurfStats();
      this.mpGoldPct = turf.goldPct;
      this.mpBluePct = turf.bluePct;
    }
    this.snowGrid.applyClearedIndices(indices);
    this.snowGrid.commitUpdates();
  }

  public applySnowSnapshot(snapshot: MpSnowSnapshot): void {
    this.snowGrid.applyServerSnapshot(snapshot);
  }

  public applySnowDelta(delta: MpSnowDelta): void {
    this.snowGrid.applyServerDelta(delta);
    this.snowGrid.commitUpdates();
  }

  public setConvoyState(convoy: MpConvoyState, localPlayerId: string | null): void {
    const wasActive = this.convoyActive;
    const isMember =
      convoy.active && localPlayerId !== null && convoy.playerIds.includes(localPlayerId);
    const nextCount = isMember ? convoy.playerIds.length : 0;
    if (isMember === wasActive && nextCount === this.convoyCount) return;

    this.convoyActive = isMember;
    this.convoyCount = nextCount;
    if (isMember && !wasActive) {
      this.sound.playComboUp(4);
      this.pushToast(`Convoy ×1.5 Cash Active (${nextCount} trucks)!`, 'gold');
    }
    this.emitSnapshot();
  }

  private computeBladeParams(): {
    bladeHalfWidth: number;
    saltRadius: number;
    hasHeavyBlade: boolean;
  } {
    const up = this.save.upgrades;
    const eq = getEquipmentDef(this.save.equipment);
    const veh = getVehicleDef(this.save.vehicle);
    const bladeHalfWidth =
      (1.3 + (up.blade - 1) * 0.35 + eq.bladeWidthBonus) * (0.95 + (veh.chassisScale - 1) * 0.65);
    const saltRadius = (up.salter >= 2 ? 1.15 + (up.salter - 2) * 0.55 : 0) + eq.meltBonus;
    const hasHeavyBlade =
      this.save.equipment === 'vplow' ||
      this.save.equipment === 'wing' ||
      this.save.equipment === 'loader' ||
      up.blade >= 3;
    return { bladeHalfWidth, saltRadius, hasHeavyBlade };
  }

  public getLocalPoseSnapshot(): {
    x: number;
    y: number;
    z: number;
    yaw: number;
    rotationY: number;
    speed: number;
    score: number;
    clearedCells: number;
    plowing: boolean;
    bladeAngle: BladeAngleMode;
    isBladeDown: boolean;
    bladeHalfWidth: number;
    saltRadius: number;
    hasHeavyBlade: boolean;
  } {
    const { bladeHalfWidth, saltRadius, hasHeavyBlade } = this.computeBladeParams();
    const speed = Math.hypot(this.truckVx, this.truckVz);
    return {
      x: this.truckX,
      y: 0,
      z: this.truckZ,
      yaw: this.truckYaw,
      rotationY: this.truckYaw,
      speed,
      score: Math.floor(this.score),
      clearedCells: Math.floor(this.clearedCellsThisMatch),
      plowing: !this.bladeRaised && speed > 1.2 && this.phase === 'playing',
      bladeAngle: this.bladeAngle,
      isBladeDown: !this.bladeRaised,
      bladeHalfWidth,
      saltRadius,
      hasHeavyBlade,
    };
  }

  public showNoticeToast(text: string, tone: ToastMessage['tone'] = 'sky'): void {
    this.pushToast(text, tone);
    this.emitSnapshot();
  }

  private prepareDay(dayNum: number, forTitle: boolean): void {
    const safeDay = Math.max(1, Math.min(MAX_GAME_LEVEL, dayNum));
    const cfg = getDayConfig(safeDay);
    this.day = safeDay;
    this.prepareSession({
      title: cfg.title,
      zone: cfg.zone,
      weather: cfg.weather,
      targetPct: cfg.targetPct,
      timeLimit: cfg.timeLimit,
      snowDepth: cfg.snowDepth,
      payoutCoins: cfg.dayBonus,
      icePatchCount: cfg.icePatchCount,
      goldenDrifts: cfg.goldenDrifts,
      forTitle,
    });
  }

  private prepareSession(opts: {
    title: string;
    zone: ContractZoneId;
    weather: WeatherId;
    targetPct: number;
    timeLimit: number;
    snowDepth: number;
    payoutCoins: number;
    icePatchCount: number;
    goldenDrifts: number;
    forTitle: boolean;
  }): void {
    this.levelStartCanonicalSave = opts.forTitle ? null : saveManager.getSnapshot();
    this.dayTitle = opts.title;
    this.activeContractZone = opts.zone;
    this.activeContractPayout = opts.payoutCoins;
    this.targetPct = opts.targetPct;
    this.timeMax = opts.timeLimit;
    this.timeLeft = opts.timeLimit;
    this.levelElapsedSeconds = 0;
    this.recomputeMaxStats(true);
    this.applyWeatherPreset(opts.weather);
    this.bladeAngle = 0;
    this.bladeRaised = false;
    this.onBlackIce = false;
    this.onCompactedCrust = false;
    this.convoyActive = false;
    this.convoyCount = 0;
    this.nearServiceBay = false;
    this.serviceActive = false;
    this.serviceElapsed = 0;
    this.serviceStartFuel = 0;
    this.serviceStartHealth = 0;
    this.serviceTotalCost = 0;
    this.servicePaidSoFar = 0;
    this.cleanCurbCheckTimer = 0;
    this.snowDragPct = 0;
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

    this.snowGrid.reset(opts.snowDepth, opts.zone, opts.icePatchCount);

    // Start at south apron for Driveways/All, or outer loop for Highway
    this.truckX = 0;
    this.truckZ = opts.zone === 'square' ? 10.2 : 17.4;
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
      p.cleanCurbAwarded = false;
      const m = this.village.knockableMeshes.get(p.id);
      if (m) {
        m.visible = true;
        m.scale.setScalar(1);
      }
    });

    // Activate golden drifts for the shift
    this.village.goldenDrifts.forEach((gd, i) => {
      gd.active = i < opts.goldenDrifts;
      const m = this.village.goldenDriftMeshes.get(gd.id);
      if (m) m.visible = gd.active;
    });

    if (opts.forTitle) {
      this.snowGrid.clearBladeLine(-5, 17.4, 0, -1, 1, 0, 1.5, 0.8, 0, 0, false, 0.5);
      this.snowGrid.clearBladeLine(-2.5, 17.4, 0, -1, 1, 0, 1.5, 0.8, 0, 0, false, 0.5);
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
      const spread = (Math.random() - 0.5) * 0.85;
      const spd = 3.4 + Math.random() * 5.2;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.35;
      p.y = 0.28 + Math.random() * 0.38;
      p.z = z + (Math.random() - 0.5) * 0.35;
      p.vx = (dirX + spread * 0.42) * spd;
      p.vy = 2.6 + Math.random() * 4.1;
      p.vz = (dirZ + spread * 0.42) * spd;
      p.life = 0;
      p.maxLife = 0.42 + Math.random() * 0.34;
      p.scale = 0.52 + Math.random() * 0.78;
      p.gravity = 14.5;
      p.colorHex = boostTint && Math.random() < 0.22 ? 0xffdf80 : 0xffffff;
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
    const gl = this.renderer.getContext() as WebGL2RenderingContext | null;
    if (!gl || typeof gl.fenceSync !== 'function' || gl.isContextLost?.()) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (this.disposed || this.contextLost || gl.isContextLost?.()) {
        try {
          if (!gl.isContextLost?.()) gl.deleteSync(sync);
        } catch {
          // ignore cleanup failure on lost context
        }
        return;
      }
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
      this.plow.animate(
        dt,
        this.elapsed,
        0,
        0,
        0,
        0,
        false,
        this.bladeAngle,
        this.bladeRaised
      );
    }

    this.updateParticles(dt);
    this.updateCamera(dt);

    if (this.contextLost) {
      this.scheduleNextFrame();
      return;
    }
    this.renderer.render(this.scene, this.camera);

    // Throttled HUD & mini-map sync
    this.snapshotTimer += dt;
    if (this.snapshotTimer >= 0.08) {
      this.snapshotTimer = 0;
      if (this.phase === 'playing') this.emitSnapshot();
    }
    this.minimapTimer += dt;
    if (this.minimapTimer >= 0.1 && this.minimapCanvas && this.phase === 'playing') {
      this.minimapTimer = 0;
      const remoteMarkers: { x: number; z: number }[] = [];
      for (const entry of this.remoteRigs.values()) {
        remoteMarkers.push({
          x: entry.rig.root.position.x,
          z: entry.rig.root.position.z,
        });
      }
      this.snowGrid.drawMinimap(
        this.minimapCanvas,
        this.truckX,
        this.truckZ,
        this.truckYaw,
        this.village.goldenDrifts,
        remoteMarkers,
        this.village.knockableProps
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

    // Falling snowflakes react dynamically to active weather (calm morning vs roaring blizzard!)
    const wDef = getWeatherDef(this.activeWeather);
    const pos = this.ambientPositions;
    for (let i = 0; i < AMBIENT_SNOW_COUNT; i++) {
      const idx = i * 3;
      pos[idx] += (Math.sin(this.elapsed * 0.6 + i) * 0.45 + wDef.snowWindX) * dt;
      pos[idx + 1] -= (wDef.snowSpeed + (i % 5) * 0.45) * dt;
      pos[idx + 2] += (0.35 + wDef.snowWindX * 0.28) * dt;
      if (pos[idx + 1] < 0) {
        pos[idx] = (Math.random() - 0.5) * 68;
        pos[idx + 1] = 22 + Math.random() * 4;
        pos[idx + 2] = (Math.random() - 0.5) * 68;
      } else if (pos[idx] > 34) {
        pos[idx] -= 68;
      } else if (pos[idx + 2] > 34) {
        pos[idx + 2] -= 68;
      }
    }
    this.ambientPoints.geometry.attributes.position.needsUpdate = true;

    // Gentle pulse on the emerald Service Bay fuel ring
    const sbMat = this.serviceBayRing.material as THREE.MeshBasicMaterial;
    const isLowFuel = this.fuel / Math.max(1, this.maxFuel) < 0.3;
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4.2);
    sbMat.opacity = isLowFuel ? 0.5 + pulse * 0.38 : 0.34 + Math.sin(this.elapsed * 3.6) * 0.14;

    // Vertical glowing emerald Refuel Beacon appears & pulses gently below 30% fuel
    this.refuelBeacon.visible = isLowFuel;
    if (isLowFuel) {
      this.refuelBeaconOuterMat.opacity = 0.14 + pulse * 0.16;
      this.refuelBeaconCoreMat.opacity = 0.26 + pulse * 0.24;
      const radialScale = 0.94 + pulse * 0.14;
      this.refuelBeacon.scale.set(radialScale, 1, radialScale);
    }

    // Smoothly interpolate connected multiplayer rival/co-op snow plows & blades!
    if (this.remoteRigs.size > 0) {
      const interp = 1 - Math.exp(-14 * dt);
      for (const entry of this.remoteRigs.values()) {
        entry.rig.root.position.x = THREE.MathUtils.lerp(entry.rig.root.position.x, entry.targetX, interp);
        entry.rig.root.position.y = THREE.MathUtils.lerp(entry.rig.root.position.y, entry.targetY, interp);
        entry.rig.root.position.z = THREE.MathUtils.lerp(entry.rig.root.position.z, entry.targetZ, interp);
        // Shortest-angle yaw lerp
        let diff = entry.targetYaw - entry.rig.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.rig.root.rotation.y += diff * interp;
        entry.rig.animate(
          dt,
          this.elapsed,
          entry.lastSpeed,
          0,
          0,
          0,
          false,
          entry.bladeAngle,
          !entry.isBladeDown
        );
      }
    }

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
    const veh = getVehicleDef(this.save.vehicle);
    const cfg = getDayConfig(this.day);
    const wDef = getWeatherDef(this.activeWeather);

    this.levelElapsedSeconds += dt;
    if (this.bumpCooldown > 0) this.bumpCooldown -= dt;
    if (this.cleanCurbCheckTimer > 0) this.cleanCurbCheckTimer -= dt;

    // Limp-mode speed penalty when heavily damaged (<30% hull integrity)
    const isLimpMode = this.health / Math.max(1, this.maxHealth) < 0.3;
    const limpMult = isLimpMode ? 0.58 : 1.0;

    // Upgrade + equipment + fleet vehicle stats
    const { bladeHalfWidth, saltRadius, hasHeavyBlade } = this.computeBladeParams();
    const torquePower = (1 + (up.engine - 1) * 0.18) * veh.torqueMult;
    const maxSpeed = (12.6 + (up.engine - 1) * 2.2) * eq.speedPenalty * veh.speedMult * limpMult;
    const accel = (21.5 + (up.engine - 1) * 4.2) * limpMult * (0.92 + veh.torqueMult * 0.1);
    const turnRate = 2.65 + (up.tires - 1) * 0.32;
    const coinMult = 1 + (up.magnet - 1) * 0.35;
    this.comboMaxTime = 4.2 + (up.salter - 1) * 0.7;

    // Surface checks: Black ice & Service Bay
    this.onBlackIce = this.snowGrid.isBlackIceAt(this.truckX, this.truckZ);
    const distBay = Math.hypot(this.truckX - SERVICE_BAY_POS.x, this.truckZ - SERVICE_BAY_POS.z);
    this.nearServiceBay = distBay <= SERVICE_BAY_POS.radius;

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
    this.isDrifting = (driftHeld || this.onBlackIce) && speedAbs > 3.8;

    // Smooth 2-second Service Bay auto-refuel & HP repair with proportional cash deduction
    const needsService = this.fuel < this.maxFuel - 0.05 || this.health < this.maxHealth - 0.05;
    if (this.nearServiceBay && speedAbs < 6.5) {
      if (!this.serviceActive && needsService) {
        this.serviceActive = true;
        this.serviceElapsed = 0;
        this.serviceStartFuel = this.fuel;
        this.serviceStartHealth = this.health;
        this.servicePaidSoFar = 0;
        const missingFuel = Math.max(0, this.maxFuel - this.fuel);
        const missingHp = Math.max(0, this.maxHealth - this.health);
        const rawCost = Math.round(missingFuel * 0.45 + missingHp * 0.65);
        this.serviceTotalCost = Math.min(this.save.coins, Math.max(0, rawCost));
      }
      if (this.serviceActive) {
        this.serviceElapsed = Math.min(this.serviceDuration, this.serviceElapsed + dt);
        const frac = this.serviceElapsed / this.serviceDuration;
        this.fuel = THREE.MathUtils.lerp(this.serviceStartFuel, this.maxFuel, frac);
        this.health = THREE.MathUtils.lerp(this.serviceStartHealth, this.maxHealth, frac);

        const targetPaid = Math.round(this.serviceTotalCost * frac);
        const payNow = Math.min(this.save.coins, Math.max(0, targetPaid - this.servicePaidSoFar));
        if (payNow > 0) {
          this.save.coins -= payNow;
          this.servicePaidSoFar += payNow;
        }

        if (this.serviceElapsed >= this.serviceDuration) {
          this.fuel = this.maxFuel;
          this.health = this.maxHealth;
          const rem = Math.min(this.save.coins, Math.max(0, this.serviceTotalCost - this.servicePaidSoFar));
          if (rem > 0) {
            this.save.coins -= rem;
            this.servicePaidSoFar += rem;
          }
          const totalSpent = this.servicePaidSoFar;
          this.serviceActive = false;
          this.serviceElapsed = 0;
          this.serviceTotalCost = 0;
          this.servicePaidSoFar = 0;
          this.persistGameSave();
          this.sound.playPurchase();
          this.spawnBurst(this.truckX, 1.2, this.truckZ, 16, 0x4fd1a5, 7.0);
          this.pushToast(
            totalSpent > 0 ? `Serviced & Refueled (-$${totalSpent})` : 'Emergency Top-Up Complete!',
            'mint'
          );
          this.emitSnapshot();
        }
      }
    } else if (this.serviceActive) {
      this.serviceActive = false;
      this.serviceElapsed = 0;
      this.serviceTotalCost = 0;
      this.servicePaidSoFar = 0;
      this.persistGameSave();
    }

    // Physical snow weight resistance in front of the lowered blade
    const frontSnow = this.bladeRaised
      ? 0
      : this.snowGrid.getSnowDepthAt(this.truckX + fwdX * 2.3, this.truckZ + fwdZ * 2.3);
    const rawDrag = frontSnow > 0.25 ? Math.min(0.45, (frontSnow * 0.26 * (bladeHalfWidth / 1.5)) / torquePower) : 0;
    this.snowDragPct = Math.round(Math.min(100, (rawDrag / 0.45) * 100));

    // Fuel consumption: base idle (0.32 -> 0.208) and cruising (1.45 -> 0.9425) reduced 35%
    // while keeping higher fuel burn when pushing deep snow with the blade down.
    if (!this.serviceActive) {
      const efficiency = 1 / (1 + (up.fuel - 1) * 0.14);
      const burnRate =
        (0.208 + Math.abs(throttle) * 0.9425 + (!this.bladeRaised ? rawDrag * 2.6 : 0)) *
        veh.fuelBurnMult *
        efficiency;
      this.fuel = Math.max(0, this.fuel - burnRate * dt);
    }
    if (this.fuel <= 0) {
      this.gameOverReason = 'fuel';
      this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
      this.save.bestScore = Math.max(this.save.bestScore, this.score);
      this.persistGameSave(Math.round(this.score * 0.05));
      this.pushToast('Out of Diesel — Refuel in Garage!', 'warm');
      this.setPhase('gameOver');
      return;
    }

    // Turning responsiveness scales cleanly with speed (and kicks out more on black ice!)
    const speedTurnScale = THREE.MathUtils.clamp(speedAbs / 5.5, 0.28, 1.05);
    const reverseSign = forwardSpeed < -0.5 ? -1 : 1;
    const driftTurnBoost = this.isDrifting ? 1.38 : 1.0;
    this.truckYaw += steerIn * turnRate * speedTurnScale * driftTurnBoost * reverseSign * dt;

    // Recompute basis after yaw update
    const nfX = Math.sin(this.truckYaw);
    const nfZ = Math.cos(this.truckYaw);
    const nrX = Math.cos(this.truckYaw);
    const nrZ = -Math.sin(this.truckYaw);

    forwardSpeed = this.truckVx * nfX + this.truckVz * nfZ;
    lateralSpeed = this.truckVx * nrX + this.truckVz * nrZ;

    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
    }

    const boostMult = this.boostTimer > 0 ? 1.48 : 1.0;
    const curMaxSpeed = maxSpeed * boostMult * (1 - rawDrag * 0.52);

    if (throttle !== 0) {
      forwardSpeed += throttle * accel * (1 - rawDrag * 0.42) * (this.boostTimer > 0 ? 1.4 : 1.0) * dt;
    } else {
      // Braking/coasting takes longer on slick black ice!
      const coastDrag = this.onBlackIce ? 1.15 : 3.4 + rawDrag * 2.5;
      forwardSpeed *= Math.exp(-coastDrag * dt);
    }
    forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, -curMaxSpeed * 0.52, curMaxSpeed);

    // Lateral grip (slippery playful slide while drifting, ultra slick on black ice unless tires upgraded!)
    const iceGripPenalty = this.onBlackIce ? Math.max(0.24, 0.34 - (up.tires - 1) * 0.04) : 1.0;
    const latGrip = (this.isDrifting ? 2.1 : 8.5 + (up.tires - 1) * 1.1) * iceGripPenalty;
    lateralSpeed *= Math.exp(-latGrip * dt);
    if (this.isDrifting && Math.abs(steerIn) > 0) {
      lateralSpeed -= steerIn * (this.onBlackIce ? 5.2 : 3.8) * dt;
    }

    // Drift charge buildup & juicy release boost!
    if (this.isDrifting && Math.abs(steerIn) > 0) {
      this.driftCharge = Math.min(1, this.driftCharge + dt * 0.92);
    } else if (!driftHeld && this.prevDriftHeld && this.driftCharge >= 0.42) {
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

    this.truckX += this.truckVx * dt;
    this.truckZ += this.truckVz * dt;

    this.resolveCollisions();
    if (this.phase !== 'playing') return;

    // Update truck visual transform + suspension roll/pitch + blade angle & lift!
    this.plow.root.position.set(this.truckX, 0, this.truckZ);
    this.plow.root.rotation.y = this.truckYaw;
    const rollTarget = THREE.MathUtils.clamp(-lateralSpeed * 0.025 + steerIn * 0.05, -0.18, 0.18);
    const pitchTarget = THREE.MathUtils.clamp(-throttle * 0.045 - (this.boostTimer > 0 ? 0.04 : 0), -0.09, 0.08);
    this.plow.animate(
      dt,
      this.elapsed,
      forwardSpeed,
      this.steerAngle,
      rollTarget,
      pitchTarget,
      this.boostTimer > 0,
      this.bladeAngle,
      this.bladeRaised
    );

    // Rolling tires pack unplowed snow into hardened crust
    if (speedAbs > 0.4) {
      this.snowGrid.compactUnderWheels(this.truckX, this.truckZ, nrX, nrZ, nfX, nfZ, dt);
    }

    // Clear snow right in front of the angled blade / attachment!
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
      saltRadius,
      this.bladeAngle,
      this.bladeRaised,
      speedAbs / Math.max(1, maxSpeed),
      hasHeavyBlade
    );
    this.onCompactedCrust = res.crustBlocked;

    if (res.cellsCleared > 0) {
      this.save.badgeStats.totalSnowCells += res.cellsCleared;
      this.clearedCellsThisMatch += res.cellsCleared;
      if (this.mpMode === 'turf_war') {
        this.snowGrid.tagClearedIndices(res.clearedIndices, this.mpTeamColor);
        const turf = this.snowGrid.getTurfStats();
        this.mpGoldPct = turf.goldPct;
        this.mpBluePct = turf.bluePct;
      }
      if (this.remoteRigs.size > 0 || (this.activeContractId && this.activeContractId.startsWith('mp_'))) {
        this.pendingClearedIndices.push(...res.clearedIndices);
      }
    }

    // Live peer-to-peer Convoy Bonus detection for Co-op Storm Rush:
    // 2+ trucks within 15m moving in same direction with blades down -> 1.5x Cash!
    if (this.mpMode === 'coop' && this.remoteRigs.size > 0) {
      let convoyMatches = 0;
      const localMovingWithBlade = !this.bladeRaised && speedAbs > 0.8;
      if (localMovingWithBlade) {
        for (const entry of this.remoteRigs.values()) {
          const dist = Math.hypot(entry.targetX - this.truckX, entry.targetZ - this.truckZ);
          if (dist > 15.0) continue;
          if (!entry.isBladeDown || Math.abs(entry.lastSpeed) < 0.8) continue;
          const rFwdX = Math.sin(entry.targetYaw);
          const rFwdZ = Math.cos(entry.targetYaw);
          const dot = nfX * rFwdX + nfZ * rFwdZ;
          if (dot >= 0.45) {
            convoyMatches += 1;
          }
        }
      }
      const nextActive = convoyMatches >= 1;
      const nextCount = nextActive ? convoyMatches + 1 : 0;
      if (nextActive && !this.convoyActive) {
        this.sound.playComboUp(4);
        this.pushToast('CONVOY 1.5x CASH!', 'gold');
      }
      this.convoyActive = nextActive;
      this.convoyCount = nextCount;
    }
    if (this.isDrifting) {
      this.save.badgeStats.totalDriftsSeconds += dt;
    }

    // Live snowfall re-accumulation scaled by active weather preset
    const activeFlurry = Math.max(cfg.flurryRate, 0.004 * wDef.flurryMult);
    if (activeFlurry > 0) {
      this.snowGrid.applyFlurry(activeFlurry * dt * 8);
    }

    this.snowGrid.commitUpdates();

    // Directional white snow spray shooting cleanly off the angled blade side (Z left / C right)
    if (!this.bladeRaised && res.clearedAmount > 0.02 && speedAbs > 0.8) {
      if (this.bladeAngle !== 0) {
        const sprayCount = Math.min(
          12,
          Math.max(2, Math.ceil(res.clearedAmount * (this.isDrifting ? 3.2 : 2.2)))
        );
        // Local +nr points to driver's LEFT; -bladeAngle maps Z (-1) -> +1 (left), C (+1) -> -1 (right)
        const sideBias = -this.bladeAngle;
        const sx = bladeX + nrX * sideBias * bladeHalfWidth * 0.82;
        const sz = bladeZ + nrZ * sideBias * bladeHalfWidth * 0.82;
        this.spawnSnowThrow(
          sx,
          sz,
          nrX * sideBias * 1.15 + nfX * 0.35,
          nrZ * sideBias * 1.15 + nfZ * 0.35,
          sprayCount,
          this.boostTimer > 0
        );
      } else {
        // Centered blade fans crisp white curls off both blade ends
        const halfSpray = Math.min(
          6,
          Math.max(1, Math.ceil(res.clearedAmount * (this.isDrifting ? 1.5 : 1.0)))
        );
        for (const side of [-1, 1] as const) {
          const sx = bladeX + nrX * side * bladeHalfWidth * 0.84;
          const sz = bladeZ + nrZ * side * bladeHalfWidth * 0.84;
          this.spawnSnowThrow(
            sx,
            sz,
            nrX * side * 0.95 + nfX * 0.42,
            nrZ * side * 0.95 + nfZ * 0.42,
            halfSpray,
            this.boostTimer > 0
          );
        }
      }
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

      // Accumulate coins smoothly (with synchronized 1.5x Convoy bonus!)
      const convoyMult = this.convoyActive ? 1.5 : 1.0;
      this.coinAccum += res.clearedAmount * 0.85 * this.comboMult * coinMult * convoyMult;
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

    // Distinct risk-vs-reward for Gift Crates (+250 pure collectible) vs Snowmen (-10 HP obstacle / +150 Clean Curb Bonus)
    for (const p of this.village.knockableProps) {
      if (!p.active) continue;
      const hitX = this.truckX + nfX * 1.4;
      const hitZ = this.truckZ + nfZ * 1.4;
      const dist = Math.hypot(hitX - p.x, hitZ - p.z);
      if (dist < p.radius + 1.25) {
        p.active = false;
        const m = this.village.knockableMeshes.get(p.id);
        if (m) m.visible = false;
        if (p.kind === 'crate') {
          // Gift Crates: pure collectibles awarding +250 cash with zero truck damage
          this.shakeStrength = Math.max(this.shakeStrength, 0.2);
          this.sound.playGiftCrateChime();
          this.comboTimer = this.comboMaxTime;
          this.comboPoints += 42;
          this.addCoins(250);
          this.score += 1000;
          this.save.badgeStats.totalSnowmen += 1;
          this.spawnBurst(p.x, 0.85, p.z, 22, 0xffd166, 8.8);
          this.spawnBurst(p.x, 0.95, p.z, 10, 0xd63e34, 7.5);
          this.pushToast('Gift Crate +$250!', 'gold');
        } else {
          // Snowmen: pure obstacles dealing -10 HP impact damage & knockback, zero cash
          this.snowmenHit++;
          this.hitstopTimer = 0.045;
          this.shakeStrength = Math.max(this.shakeStrength, 0.42);
          this.sound.playHeavyThud(0.88);
          this.health = Math.max(0, this.health - 10);

          const dx = this.truckX - p.x;
          const dz = this.truckZ - p.z;
          const len = Math.max(0.001, Math.hypot(dx, dz));
          const nx = dx / len;
          const nz = dz / len;
          this.truckX += nx * 0.65;
          this.truckZ += nz * 0.65;
          this.truckVx = nx * 5.2 - this.truckVx * 0.3;
          this.truckVz = nz * 5.2 - this.truckVz * 0.3;

          this.spawnBurst(p.x, 1.0, p.z, 22, 0xf2f7fd, 8.5);
          this.spawnBurst(p.x, 1.3, p.z, 6, 0xf3722c, 7.0);
          if (this.health <= 0) {
            this.gameOverReason = 'damage';
            this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
            this.save.bestScore = Math.max(this.save.bestScore, this.score);
            this.persistGameSave(Math.round(this.score * 0.05));
            this.pushToast('Truck Disabled — Needs Repair!', 'warm');
            this.setPhase('gameOver');
            return;
          } else {
            this.pushToast('Snowman Hit! -10 HP', 'warm');
          }
        }
      }
    }

    // Check intact Snowmen for the +150 Clean Curb Bonus (all road snow within 3m cleared!)
    if (res.cellsCleared > 0 || this.cleanCurbCheckTimer <= 0) {
      this.cleanCurbCheckTimer = 0.22;
      for (const p of this.village.knockableProps) {
        if (!p.active || p.kind !== 'snowman' || p.cleanCurbAwarded) continue;
        if (this.snowGrid.isAreaCleared(p.x, p.z, 3.0, 0.5)) {
          p.cleanCurbAwarded = true;
          this.addCoins(150);
          this.score += 450;
          this.save.badgeStats.totalSnowmen += 1;
          this.sound.playGoldenDrift();
          this.spawnBurst(p.x, 1.4, p.z, 22, 0x4fd1a5, 8.0);
          this.spawnBurst(p.x, 1.5, p.z, 12, 0xffd166, 7.2);
          this.pushToast('Clean Curb Bonus +$150!', 'mint');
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

    // Continuous procedural Web Audio synthesis (engine rumble, snow crunch, asphalt scrape, drift, wind)
    const speedNorm = speedAbs / Math.max(1, maxSpeed);
    const snowClearIntensity =
      !this.bladeRaised && speedAbs > 0.5 && res.clearedAmount > 0.01
        ? Math.min(1, res.clearedAmount * 0.45)
        : 0;
    const onBareAsphalt =
      !this.bladeRaised &&
      speedNorm > 0.3 &&
      res.clearedAmount < 0.035 &&
      this.snowGrid.isRoadAt(bladeX, bladeZ) &&
      this.snowGrid.getSnowDepthAt(bladeX, bladeZ) < 0.045;
    const asphaltScrapeIntensity = onBareAsphalt
      ? Math.min(1, Math.max(0, (speedNorm - 0.28) / 0.65))
      : 0;
    const heavySnowLoad = !this.bladeRaised
      ? Math.min(1, Math.max(this.snowDragPct / 100, res.clearedAmount * 0.32))
      : 0;
    this.sound.updateState({
      active: true,
      speedNorm,
      snowClearIntensity,
      asphaltScrapeIntensity,
      heavySnowLoad,
      driftIntensity: this.isDrifting ? 0.55 + this.driftCharge * 0.45 : 0,
      windIntensity: Math.min(1, 0.38 + wDef.flurryMult * 0.25),
    });

    // Cleared percentage & Shift timer
    const clearedPct = this.snowGrid.getClearedPercentage();
    if (this.mpMode === 'coop' && !this.goalReached && clearedPct >= this.targetPct) {
      this.finalizeMultiplayerMatch('goal_reached');
      return;
    }

    if (!this.mpMode && !this.goalReached && clearedPct >= this.targetPct) {
      this.goalReached = true;
      const bonus = this.activeContractPayout;
      this.addCoins(bonus);
      this.score += bonus * 3;
      const completedLevel = this.day;
      const isContract = Boolean(this.activeContractId);
      const clearTime = Math.max(0.5, Math.round(this.levelElapsedSeconds * 100) / 100);
      let isLocalPb = false;

      if (isContract) {
        this.save.contractsCompleted += 1;
      } else {
        this.save.bestDay = Math.min(MAX_GAME_LEVEL, Math.max(this.save.bestDay, completedLevel + 1));
        this.save.badgeStats.highestLevelCleared = Math.max(
          this.save.badgeStats.highestLevelCleared,
          completedLevel
        );
        const levelKey = String(completedLevel);
        const bestMap = this.save.localBestTimes ? { ...this.save.localBestTimes } : {};
        const prevBest = bestMap[levelKey];
        if (prevBest === undefined || clearTime < prevBest) {
          bestMap[levelKey] = clearTime;
          this.save.localBestTimes = bestMap;
          isLocalPb = true;
        }
      }
      this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
      this.save.bestScore = Math.max(this.save.bestScore, this.score);
      const xpEarned = Math.max(50, Math.round(bonus * 0.6 + this.score * 0.08));
      this.persistGameSave(xpEarned);
      this.sound.playLevelComplete();
      this.spawnBurst(this.truckX, 2.2, this.truckZ, 34, 0xffd166, 10.5);
      this.spawnBurst(this.truckX, 2.0, this.truckZ, 22, 0x56cfe1, 9.0);
      this.pushToast(
        isContract
          ? `Contract Complete +${bonus}!`
          : `Level ${completedLevel} Clear +${bonus} · ${formatClearTime(clearTime)}${isLocalPb ? ' PB!' : ''}`,
        'mint'
      );

      if (!isContract && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        const truckUsed = getVehicleDef(this.save.vehicle).name;
        const nickname = sanitizeDriverName(this.save.nickname, DEFAULT_NICKNAME);
        submitLeaderboardTime({
          levelId: completedLevel,
          clearTimeSeconds: clearTime,
          truckUsed,
          nickname,
        })
          .then((res) => {
            if (!this.disposed && res.submitted && res.isNewBest) {
              this.pushToast(
                `New Global PB on Lv.${completedLevel}: ${formatClearTime(clearTime)}`,
                'gold'
              );
            }
          })
          .catch(() => {});
      }

      this.levelStartCanonicalSave = null;
      this.setPhase('dayComplete');
      return;
    }

    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0) {
      if (this.mpMode) {
        this.finalizeMultiplayerMatch('time_up');
        return;
      }
      this.gameOverReason = 'time';
      this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
      this.save.bestScore = Math.max(this.save.bestScore, this.score);
      this.persistGameSave(Math.round(this.score * 0.05));
      this.setPhase('gameOver');
    }
  }

  private finalizeMultiplayerMatch(reason: 'goal_reached' | 'time_up'): void {
    if (this.goalReached) return;
    this.goalReached = true;
    const mode: MpGameMode = this.mpMode ?? 'coop';
    const roomCode = this.mpRoomCode ?? 'ROOM';
    const clearedPct = Math.round(this.snowGrid.getClearedPercentage());
    const turf = this.snowGrid.getTurfStats();
    this.mpGoldPct = turf.goldPct;
    this.mpBluePct = turf.bluePct;

    // Build synchronized standings ranked by total snow tiles cleared
    const myId = this.mpLocalPlayerId ?? this.save.playerId ?? 'local';
    const roster = this.mpPlayersRoster.length > 0 ? this.mpPlayersRoster : [];
    const standingsMap = new Map<string, MpMatchStanding>();

    for (const p of roster) {
      const isMe = p.id === myId;
      standingsMap.set(p.id, {
        playerId: p.id,
        nickname: isMe ? sanitizeDriverName(this.save.nickname, p.nickname) : p.nickname,
        teamColor: p.teamColor ?? 'gold',
        clearedCells: isMe ? Math.floor(this.clearedCellsThisMatch) : Math.floor(p.clearedCells ?? 0),
        score: isMe ? Math.floor(this.score) : Math.floor(p.score ?? 0),
        vehicle: isMe ? this.save.vehicle : p.vehicle,
        isWinner: false,
      });
    }
    if (!standingsMap.has(myId)) {
      standingsMap.set(myId, {
        playerId: myId,
        nickname: sanitizeDriverName(this.save.nickname, DEFAULT_NICKNAME),
        teamColor: this.mpTeamColor,
        clearedCells: Math.floor(this.clearedCellsThisMatch),
        score: Math.floor(this.score),
        vehicle: this.save.vehicle,
        isWinner: false,
      });
    }

    const standings = Array.from(standingsMap.values()).sort(
      (a, b) => b.clearedCells - a.clearedCells || b.score - a.score
    );

    const playerCount = Math.max(1, standings.length);
    let winnerTeam: MpTeamColor | 'tie' | null = null;
    let baseCoins = 0;
    let baseXp = 0;
    let bonusCoins = 0;
    let bonusXp = 0;

    if (mode === 'turf_war') {
      if (turf.goldCells > turf.blueCells) winnerTeam = 'gold';
      else if (turf.blueCells > turf.goldCells) winnerTeam = 'blue';
      else winnerTeam = 'tie';

      const topCleared = standings[0]?.clearedCells ?? 0;
      for (const s of standings) {
        if (winnerTeam === 'tie') {
          s.isWinner = s.clearedCells === topCleared && topCleared > 0;
        } else {
          s.isWinner = s.teamColor === winnerTeam || s.clearedCells === topCleared;
        }
      }
      baseCoins = TURF_BASE_COINS;
      baseXp = TURF_BASE_XP;
      const meStanding = standings.find((s) => s.playerId === myId);
      if (meStanding?.isWinner) {
        bonusCoins = TURF_WINNER_BONUS_COINS;
        bonusXp = TURF_WINNER_BONUS_XP;
      }
    } else {
      // Co-op Storm Rush: split completion bonus across all players when goal reached
      if (reason === 'goal_reached') {
        baseCoins = Math.max(150, Math.round(COOP_COMPLETION_POOL / playerCount));
        baseXp = Math.max(120, Math.round(320 / playerCount));
        for (const s of standings) s.isWinner = true;
      } else {
        baseCoins = Math.max(40, Math.round((clearedPct / 100) * 120));
        baseXp = 40;
      }
    }

    const totalCoins = baseCoins + bonusCoins;
    const totalXp = baseXp + bonusXp;
    this.addCoins(totalCoins);
    this.save.contractsCompleted += reason === 'goal_reached' ? 1 : 0;
    this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
    this.save.bestScore = Math.max(this.save.bestScore, this.score);
    this.persistGameSave(totalXp);

    this.mpMatchResult = {
      mode,
      roomCode,
      reason,
      winnerTeam,
      goldPct: turf.goldPct,
      bluePct: turf.bluePct,
      clearedPct,
      bonusCoins,
      bonusXp,
      baseCoins,
      baseXp,
      playerCount,
      standings,
    };

    this.sound.playLevelComplete();
    this.spawnBurst(this.truckX, 2.2, this.truckZ, 34, 0xffd166, 10.5);
    this.levelStartCanonicalSave = null;
    this.setPhase('dayComplete');
  }

  private addCoins(amount: number): void {
    if (amount <= 0) return;
    this.save.coins += amount;
    this.runCoins += amount;
    this.save.xp = (this.save.xp ?? 0) + Math.max(1, Math.round(amount * 0.5));
    const now = performance.now();
    if (amount >= 15 || now - this.lastLiveSaveAt >= 1200) {
      this.lastLiveSaveAt = now;
      this.persistGameSave();
    }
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
      this.sound.playHeavyThud(Math.min(1.1, dmg / 16));
      this.spawnBurst(this.truckX, 1.0, this.truckZ, 12, 0xff9f43, 6.8);
      if (this.health <= 0) {
        this.gameOverReason = 'damage';
        this.save.bestCombo = Math.max(this.save.bestCombo, this.bestComboRun);
        this.save.bestScore = Math.max(this.save.bestScore, this.score);
        this.persistGameSave(Math.round(this.score * 0.05));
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
    const isDriving = this.phase === 'playing' || this.phase === 'paused';
    const isFpv = isDriving && this.cameraMode === 'fpv';
    const isChase = isDriving && this.cameraMode === 'chase';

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

      // Scale driver eye height slightly with fleet vehicle chassis size!
      const vScale = getVehicleDef(this.save.vehicle).chassisScale;
      const lookSide = this.steerAngle * 2.15;
      const bounceY = this.plow.bodyGroup.position.y * 0.85;

      this.camPos.set(
        this.truckX + fwdX * -0.06 * vScale,
        1.78 * vScale + bounceY,
        this.truckZ + fwdZ * -0.06 * vScale
      );
      this.camLook.set(
        this.truckX + fwdX * 14.0 + rightX * lookSide,
        1.22 * vScale + bounceY * 0.5,
        this.truckZ + fwdZ * 14.0 + rightZ * lookSide
      );

      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);

      // Subtle horizon tilt into turns/drifts
      this.camera.rotation.z += this.plow.bodyGroup.rotation.z * 0.35;
    } else if (isChase) {
      // Smooth Third-Person Chase Camera behind and slightly above the truck (Town Garage style)
      const fwdX = Math.sin(this.truckYaw);
      const fwdZ = Math.cos(this.truckYaw);
      const rightX = Math.cos(this.truckYaw);
      const rightZ = -Math.sin(this.truckYaw);
      const vScale = getVehicleDef(this.save.vehicle).chassisScale;

      const dist = 8.4 * vScale + (this.boostTimer > 0 ? 1.1 : 0);
      const height = 4.35 * vScale;
      const sway = this.steerAngle * 1.15;

      _vec3A.set(
        this.truckX - fwdX * dist + rightX * sway,
        height,
        this.truckZ - fwdZ * dist + rightZ * sway
      );
      _vec3B.set(
        this.truckX + fwdX * (3.2 * vScale),
        1.15 * vScale,
        this.truckZ + fwdZ * (3.2 * vScale)
      );

      const damp = 1 - Math.exp(-7.5 * dt);
      this.camPos.lerp(_vec3A, damp);
      this.camLook.lerp(_vec3B, damp);
      this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
      this.camera.lookAt(this.camLook);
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

    // Dynamic FOV: wide exhilarating view in cab, clean balanced view in chase, showcase on title/shop
    const targetFov = isFpv
      ? this.boostTimer > 0 ? 75 : 68
      : isChase
        ? this.boostTimer > 0 ? 64 : 58
        : this.phase === 'shop' ? 36 : 34;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-7 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Keep shadow frustum tightly centered on the village / truck with dynamic sun elevation per weather
    const wDef = getWeatherDef(this.activeWeather);
    this.keyLight.position.set(this.truckX * 0.3 + 28, wDef.sunElev, this.truckZ * 0.3 + 22);
    this.keyLight.target.position.set(this.truckX * 0.3, 0, this.truckZ * 0.3);
  }

  private emitSnapshot(): void {
    const snap: HudSnapshot = {
      phase: this.phase,
      day: this.day,
      dayTitle: this.dayTitle,
      activeContractId: this.activeContractId,
      activeContractZone: this.activeContractZone,
      activeZoneLabel: getZoneLabel(this.activeContractZone),
      weatherId: this.activeWeather,
      weatherName: getWeatherDef(this.activeWeather).name,
      headlightsOn: this.headlightsOn,
      onBlackIce: this.onBlackIce,
      onCompactedCrust: this.onCompactedCrust,
      convoyActive: this.convoyActive,
      convoyCount: this.convoyCount,
      nearServiceBay: this.nearServiceBay,
      serviceActive: this.serviceActive,
      serviceProgress: this.serviceActive
        ? Math.min(1, Math.max(0, this.serviceElapsed / this.serviceDuration))
        : 0,
      serviceCostEstimate: this.serviceTotalCost,
      snowDragPct: this.snowDragPct,
      bladeAngle: this.bladeAngle,
      bladeRaised: this.bladeRaised,
      cameraMode: this.cameraMode,
      clearedPct: Math.floor(this.snowGrid.getClearedPercentage()),
      targetPct: this.targetPct,
      timeLeft: this.timeLeft,
      timeMax: this.timeMax,
      coins: this.save.coins,
      runCoins: this.runCoins,
      score: Math.floor(this.score),
      health: Math.ceil(this.health),
      maxHealth: this.maxHealth,
      fuel: Math.ceil(this.fuel),
      maxFuel: this.maxFuel,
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
        unlockedVehicles: [...this.save.unlockedVehicles],
        badgeClaimedLevels: { ...this.save.badgeClaimedLevels },
        badgeStats: { ...this.save.badgeStats },
        localBestTimes: this.save.localBestTimes ? { ...this.save.localBestTimes } : {},
      },
      returnPhaseAfterShop: this.returnPhaseAfterShop,
      activeBadgeAlerts: countClaimableBadges(this.save),
      gameOverReason: this.gameOverReason,
      mpMode: this.mpMode,
      mpTeamColor: this.mpMode ? this.mpTeamColor : null,
      mpGoldPct: this.mpGoldPct,
      mpBluePct: this.mpBluePct,
      mpMatchResult: this.mpMatchResult,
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
    window.removeEventListener('pointerdown', this.handleFirstInteract);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.sound.dispose();
    this.clearRemotePlayers();
    this.plow.dispose();
    this.village.dispose();
    this.snowGrid.dispose();
    this.textures.dispose();
    this.serviceBayRing.geometry.dispose();
    (this.serviceBayRing.material as THREE.Material).dispose();
    this.refuelBeacon.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.refuelBeaconOuterMat.dispose();
    this.refuelBeaconCoreMat.dispose();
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
