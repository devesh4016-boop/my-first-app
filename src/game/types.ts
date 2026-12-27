export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'shop'
  | 'dayComplete'
  | 'gameOver';

export type UpgradeId = 'blade' | 'engine' | 'tires' | 'salter' | 'magnet' | 'fuel';

export type PaintId = 'crimson' | 'mint' | 'marigold' | 'pine';

export type EquipmentId =
  | 'straight'
  | 'vplow'
  | 'wing'
  | 'blower'
  | 'brine'
  | 'loader';

export type VehicleId = 'pickup' | 'tractor' | 'dump' | 'titan';

export type WeatherId = 'morning' | 'dusk' | 'blizzard' | 'night_ice';

export type ContractZoneId = 'all' | 'driveways' | 'square' | 'highway';

export type BladeAngleMode = -1 | 0 | 1; // -1 left, 0 center, +1 right

export type BadgeId =
  | 'snow_cleared'
  | 'drift_combo'
  | 'snowmen'
  | 'golden'
  | 'levels_won'
  | 'collector';

export interface BadgeStats {
  totalSnowCells: number;
  totalDriftsSeconds: number;
  totalSnowmen: number;
  totalGoldenDrifts: number;
  highestLevelCleared: number;
  totalEquipmentOwned: number;
}

export interface UpgradeLevels {
  blade: number;
  engine: number;
  tires: number;
  salter: number;
  magnet: number;
  fuel: number;
}

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  shortDesc: string;
  maxLevel: number;
  baseCost: number;
  costMult: number;
  statLabel: (level: number) => string;
}

export interface PaintDef {
  id: PaintId;
  name: string;
  primary: string;
  accent: string;
  price: number;
}

export interface EquipmentDef {
  id: EquipmentId;
  name: string;
  shortDesc: string;
  price: number;
  bladeWidthBonus: number;
  meltBonus: number;
  throwForce: number;
  speedPenalty: number;
  armorBonus: number;
}

export interface VehicleDef {
  id: VehicleId;
  name: string;
  tierLabel: string;
  shortDesc: string;
  price: number;
  chassisScale: number;
  torqueMult: number;
  fuelCapacity: number;
  fuelBurnMult: number;
  armorBonus: number;
  speedMult: number;
}

export interface WeatherDef {
  id: WeatherId;
  name: string;
  shortDesc: string;
  skyColor: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  snowSpeed: number;
  snowWindX: number;
  snowOpacity: number;
  iceChance: number;
  flurryMult: number;
  autoHeadlights: boolean;
  sunElev: number;
}

export interface ContractDef {
  id: string;
  title: string;
  zone: ContractZoneId;
  zoneLabel: string;
  shortDesc: string;
  weather: WeatherId;
  targetPct: number;
  timeLimit: number;
  snowDepth: number;
  payoutCoins: number;
  icePatchCount: number;
}

export interface BadgeDef {
  id: BadgeId;
  name: string;
  description: string;
  unit: string;
  maxLevel: number;
  thresholdForLevel: (level: number) => number;
  rewardCoinsForLevel: (level: number) => number;
}

export interface CoinPackDef {
  id: string;
  name: string;
  coins: number;
  bonusLabel: string;
  priceUsd: string;
}

export interface SaveData {
  playerId?: string;
  nickname?: string;
  xp?: number;
  lastUpdated?: number;
  coins: number;
  bestDay: number;
  bestCombo: number;
  bestScore: number;
  currentDay: number;
  upgrades: UpgradeLevels;
  paint: PaintId;
  unlockedPaints: PaintId[];
  equipment: EquipmentId;
  unlockedEquipment: EquipmentId[];
  vehicle: VehicleId;
  unlockedVehicles: VehicleId[];
  badgeClaimedLevels: Record<BadgeId, number>;
  badgeStats: BadgeStats;
  contractsCompleted: number;
  localBestTimes?: Record<string, number>;
  muted: boolean;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: 'gold' | 'mint' | 'sky' | 'warm';
}

export interface HudSnapshot {
  phase: GamePhase;
  day: number;
  dayTitle: string;
  activeContractId: string | null;
  activeContractZone: ContractZoneId;
  activeZoneLabel: string;
  weatherId: WeatherId;
  weatherName: string;
  headlightsOn: boolean;
  onBlackIce: boolean;
  onCompactedCrust: boolean;
  convoyActive: boolean;
  convoyCount: number;
  nearServiceBay: boolean;
  serviceActive: boolean;
  serviceProgress: number;
  serviceCostEstimate: number;
  snowDragPct: number;
  bladeAngle: BladeAngleMode;
  bladeRaised: boolean;
  cameraMode: 'fpv' | 'chase';
  clearedPct: number;
  targetPct: number;
  timeLeft: number;
  timeMax: number;
  coins: number;
  runCoins: number;
  score: number;
  health: number;
  maxHealth: number;
  fuel: number;
  maxFuel: number;
  isLimpMode: boolean;
  comboMult: number;
  comboPoints: number;
  comboTimerFrac: number;
  driftCharge: number;
  isDrifting: boolean;
  speedKmh: number;
  bestComboRun: number;
  snowmenHit: number;
  goldenDriftsHit: number;
  goalReached: boolean;
  toast: ToastMessage | null;
  save: SaveData;
  returnPhaseAfterShop: 'title' | 'playing' | 'dayComplete' | 'paused';
  activeBadgeAlerts: number;
  gameOverReason: 'time' | 'damage' | 'fuel';
  mpMode: 'coop' | 'turf_war' | null;
  mpTeamColor: 'gold' | 'blue' | null;
  mpGoldPct: number;
  mpBluePct: number;
  mpMatchResult: import('./mpTypes').MpMatchResult | null;
}

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  isSoft?: boolean;
}

export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
}

export interface KnockableProp {
  id: number;
  kind: 'snowman' | 'crate';
  x: number;
  z: number;
  radius: number;
  active: boolean;
  respawnTimer: number;
  cleanCurbAwarded?: boolean;
}

export interface GoldenDrift {
  id: number;
  x: number;
  z: number;
  radius: number;
  active: boolean;
  pulsePhase: number;
}
