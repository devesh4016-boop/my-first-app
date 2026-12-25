export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'shop'
  | 'dayComplete'
  | 'gameOver';

export type UpgradeId = 'blade' | 'engine' | 'tires' | 'salter' | 'magnet';

export type PaintId = 'crimson' | 'mint' | 'marigold' | 'pine';

export type EquipmentId =
  | 'straight'
  | 'vplow'
  | 'wing'
  | 'blower'
  | 'brine'
  | 'loader';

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
  badgeClaimedLevels: Record<BadgeId, number>;
  badgeStats: BadgeStats;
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
  clearedPct: number;
  targetPct: number;
  timeLeft: number;
  timeMax: number;
  coins: number;
  runCoins: number;
  score: number;
  health: number; // 0..100 vehicle hull integrity
  maxHealth: number;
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
  returnPhaseAfterShop: 'playing' | 'dayComplete' | 'paused';
  activeBadgeAlerts: number;
  gameOverReason: 'time' | 'damage';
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
}

export interface GoldenDrift {
  id: number;
  x: number;
  z: number;
  radius: number;
  active: boolean;
  pulsePhase: number;
}
