import type {
  BadgeDef,
  BadgeId,
  CoinPackDef,
  EquipmentDef,
  EquipmentId,
  PaintDef,
  PaintId,
  SaveData,
  UpgradeDef,
  UpgradeId,
} from './types';

export const WORLD_PLAY_HALF = 28;
export const TOWN_BOUND = 26.8;
export const GRID_RES = 84;
export const MAX_GAME_LEVEL = 20;

export const STORAGE_KEY = 'flurry_ridge_save_v1';

export const UPGRADE_DEFS: UpgradeDef[] = [
  {
    id: 'blade',
    name: 'Wider Plow Blade',
    shortDesc: 'Carves broader snow lanes & taller berms',
    maxLevel: 4,
    baseCost: 85,
    costMult: 1.75,
    statLabel: (lvl) => `${(2.6 + (lvl - 1) * 0.7).toFixed(1)}m wide`,
  },
  {
    id: 'engine',
    name: 'Turbo Diesel',
    shortDesc: 'Higher top speed & punchier drift boost',
    maxLevel: 4,
    baseCost: 110,
    costMult: 1.8,
    statLabel: (lvl) => `${100 + (lvl - 1) * 20}% power`,
  },
  {
    id: 'tires',
    name: 'Alpine Drift Treads',
    shortDesc: 'Snappier turning & silky long drift arcs',
    maxLevel: 4,
    baseCost: 95,
    costMult: 1.75,
    statLabel: (lvl) => `Grip tier ${lvl}`,
  },
  {
    id: 'salter',
    name: 'Heated Salt Spreader',
    shortDesc: 'Melts trailing snow & extends combo time',
    maxLevel: 4,
    baseCost: 130,
    costMult: 1.85,
    statLabel: (lvl) => (lvl === 1 ? 'Warm bed' : `${(1.1 + (lvl - 1) * 0.55).toFixed(1)}m melt`),
  },
  {
    id: 'magnet',
    name: 'Brass Tip Jar',
    shortDesc: 'Bigger coin payouts & golden drift magnet',
    maxLevel: 4,
    baseCost: 120,
    costMult: 1.8,
    statLabel: (lvl) => `${(1 + (lvl - 1) * 0.35).toFixed(2)}× coins`,
  },
];

export const PAINT_DEFS: PaintDef[] = [
  { id: 'crimson', name: 'Chalet Red', primary: '#c93a2b', accent: '#e8a838', price: 0 },
  { id: 'mint', name: 'Glacier Mint', primary: '#2c8d87', accent: '#f0b84e', price: 160 },
  { id: 'marigold', name: 'Amber Cab', primary: '#d98a1c', accent: '#2c3e50', price: 260 },
  { id: 'pine', name: 'Spruce Green', primary: '#2d6245', accent: '#e86f38', price: 380 },
];

export const EQUIPMENT_DEFS: EquipmentDef[] = [
  {
    id: 'straight',
    name: 'Straight Steel Blade',
    shortDesc: 'Balanced everyday municipal plow',
    price: 0,
    bladeWidthBonus: 0,
    meltBonus: 0,
    throwForce: 1.0,
    speedPenalty: 1.0,
    armorBonus: 0,
  },
  {
    id: 'vplow',
    name: 'V-Plow Wedge',
    shortDesc: 'Splits deep drifts cleanly with extra armor',
    price: 220,
    bladeWidthBonus: 0.4,
    meltBonus: 0,
    throwForce: 1.45,
    speedPenalty: 0.98,
    armorBonus: 25,
  },
  {
    id: 'wing',
    name: 'Dual Wing Plow',
    shortDesc: 'Highway wings clear massive swaths at once',
    price: 460,
    bladeWidthBonus: 0.95,
    meltBonus: 0,
    throwForce: 1.35,
    speedPenalty: 0.94,
    armorBonus: 15,
  },
  {
    id: 'blower',
    name: 'Snow Blower Chute',
    shortDesc: 'No heavy berms — launches powder far aside',
    price: 680,
    bladeWidthBonus: 0.65,
    meltBonus: 0.5,
    throwForce: 0.4,
    speedPenalty: 0.96,
    armorBonus: 20,
  },
  {
    id: 'brine',
    name: 'Pressurized Brine Rig',
    shortDesc: 'Wide liquid melt zone eats packed lanes fast',
    price: 920,
    bladeWidthBonus: 0.5,
    meltBonus: 1.85,
    throwForce: 0.8,
    speedPenalty: 1.0,
    armorBonus: 30,
  },
  {
    id: 'loader',
    name: 'Heavy Loader Scoop',
    shortDesc: 'Reinforced bumper + huge clearing capacity',
    price: 1350,
    bladeWidthBonus: 1.15,
    meltBonus: 0.65,
    throwForce: 1.1,
    speedPenalty: 0.92,
    armorBonus: 65,
  },
];

export const BADGE_DEFS: BadgeDef[] = [
  {
    id: 'snow_cleared',
    name: 'Powder Sweeper',
    description: 'Clear road snow cells across town',
    unit: 'cells',
    maxLevel: 20,
    thresholdForLevel: (lvl) => Math.round(250 * Math.pow(lvl, 1.48)),
    rewardCoinsForLevel: (lvl) => 45 + lvl * 25,
  },
  {
    id: 'drift_combo',
    name: 'Sideways Stylist',
    description: 'Hold drifts while plowing corners',
    unit: 'sec',
    maxLevel: 20,
    thresholdForLevel: (lvl) => Math.round(8 * lvl + lvl * lvl * 1.1),
    rewardCoinsForLevel: (lvl) => 50 + lvl * 28,
  },
  {
    id: 'snowmen',
    name: 'Snowman Bonker',
    description: 'Knock over snowmen & holiday crates',
    unit: 'hits',
    maxLevel: 20,
    thresholdForLevel: (lvl) => lvl * 3 + Math.floor(lvl * lvl * 0.25),
    rewardCoinsForLevel: (lvl) => 40 + lvl * 20,
  },
  {
    id: 'golden',
    name: 'Drift Prospector',
    description: 'Collect sparkling golden drift piles',
    unit: 'drifts',
    maxLevel: 20,
    thresholdForLevel: (lvl) => lvl * 2 + Math.floor(lvl * lvl * 0.15),
    rewardCoinsForLevel: (lvl) => 60 + lvl * 32,
  },
  {
    id: 'levels_won',
    name: 'Summit Veteran',
    description: 'Complete alpine shifts (Levels 1–20)',
    unit: 'lvls',
    maxLevel: 20,
    thresholdForLevel: (lvl) => lvl,
    rewardCoinsForLevel: (lvl) => 80 + lvl * 45,
  },
  {
    id: 'collector',
    name: 'Depot Quartermaster',
    description: 'Unlock equipment, paints & upgrades',
    unit: 'items',
    maxLevel: 20,
    thresholdForLevel: (lvl) => lvl,
    rewardCoinsForLevel: (lvl) => 65 + lvl * 30,
  },
];

// Sandbox / Demo coin packs — no real money or bank details are collected.
export const COIN_PACK_DEFS: CoinPackDef[] = [
  { id: 'starter', name: 'Hot Cocoa Pouch', coins: 400, bonusLabel: 'Starter', priceUsd: '$0.99' },
  { id: 'flurry', name: 'Ridge Crew Crate', coins: 1200, bonusLabel: '+20% bonus', priceUsd: '$2.49' },
  { id: 'blizzard', name: 'Summit Fleet Chest', coins: 3200, bonusLabel: '+45% bonus', priceUsd: '$4.99' },
  { id: 'alpine', name: 'Mayor’s Reserve', coins: 7500, bonusLabel: 'Best value', priceUsd: '$9.99' },
];

export const LEVEL_TITLES: string[] = [
  'Morning Flurry',
  'Crisp Squall',
  'Bakery Run',
  'Powder Rush',
  'Pinewood Gust',
  'Icicle Turn',
  'Sleigh Bell Shift',
  'Timberline Drift',
  'Frosty Hollow',
  'Alpine Blitz',
  'Lantern Lane',
  'Glacier Sweep',
  'Avalanche Alert',
  'Stormfront Loop',
  'Midnight Thaw',
  'Ridge Line Push',
  'Polar Express',
  'Whiteout Derby',
  'Summit Assault',
  'Grand Blizzard Finale',
];

export function getUpgradeCost(id: UpgradeId, currentLevel: number): number {
  const def = UPGRADE_DEFS.find((d) => d.id === id);
  if (!def || currentLevel >= def.maxLevel) return Infinity;
  return Math.round((def.baseCost * Math.pow(def.costMult, currentLevel - 1)) / 5) * 5;
}

export function getPaintDef(id: PaintId): PaintDef {
  return PAINT_DEFS.find((p) => p.id === id) ?? PAINT_DEFS[0];
}

export function getEquipmentDef(id: EquipmentId): EquipmentDef {
  return EQUIPMENT_DEFS.find((e) => e.id === id) ?? EQUIPMENT_DEFS[0];
}

export function getBadgeValue(save: SaveData, id: BadgeId): number {
  switch (id) {
    case 'snow_cleared':
      return Math.floor(save.badgeStats.totalSnowCells);
    case 'drift_combo':
      return Math.floor(save.badgeStats.totalDriftsSeconds);
    case 'snowmen':
      return save.badgeStats.totalSnowmen;
    case 'golden':
      return save.badgeStats.totalGoldenDrifts;
    case 'levels_won':
      return save.badgeStats.highestLevelCleared;
    case 'collector': {
      const upgradeLevels =
        save.upgrades.blade +
        save.upgrades.engine +
        save.upgrades.tires +
        save.upgrades.salter +
        save.upgrades.magnet -
        5; // exclude base level 1s
      return save.unlockedEquipment.length + save.unlockedPaints.length - 2 + upgradeLevels;
    }
  }
}

export function countClaimableBadges(save: SaveData): number {
  let count = 0;
  for (const b of BADGE_DEFS) {
    const val = getBadgeValue(save, b.id);
    const claimed = save.badgeClaimedLevels[b.id] ?? 0;
    let achievable = claimed;
    for (let lvl = claimed + 1; lvl <= b.maxLevel; lvl++) {
      if (val >= b.thresholdForLevel(lvl)) {
        achievable = lvl;
      } else {
        break;
      }
    }
    count += achievable - claimed;
  }
  return count;
}

export function getDayConfig(level: number): {
  title: string;
  targetPct: number;
  timeLimit: number;
  snowDepth: number;
  flurryRate: number;
  goldenDrifts: number;
  dayBonus: number;
} {
  const clamped = Math.max(1, Math.min(MAX_GAME_LEVEL, Math.floor(level)));
  const title = LEVEL_TITLES[clamped - 1] ?? `Storm ${clamped}`;
  const targetPct = Math.min(95, 80 + Math.floor((clamped - 1) * 0.8));
  const timeLimit = Math.max(78, 120 - Math.min(clamped - 1, 14) * 2.8);
  const snowDepth = Math.min(1.55, 0.9 + (clamped - 1) * 0.034);
  const flurryRate = clamped <= 1 ? 0 : Math.min(0.028, (clamped - 1) * 0.0016);
  const goldenDrifts = Math.min(7, 3 + Math.floor((clamped + 2) / 4));
  const dayBonus = 110 + (clamped - 1) * 55;
  return { title, targetPct, timeLimit, snowDepth, flurryRate, goldenDrifts, dayBonus };
}

export function createDefaultSave(): SaveData {
  return {
    coins: 0,
    bestDay: 1,
    bestCombo: 1,
    bestScore: 0,
    currentDay: 1,
    upgrades: { blade: 1, engine: 1, tires: 1, salter: 1, magnet: 1 },
    paint: 'crimson',
    unlockedPaints: ['crimson'],
    equipment: 'straight',
    unlockedEquipment: ['straight'],
    badgeClaimedLevels: {
      snow_cleared: 0,
      drift_combo: 0,
      snowmen: 0,
      golden: 0,
      levels_won: 0,
      collector: 0,
    },
    badgeStats: {
      totalSnowCells: 0,
      totalDriftsSeconds: 0,
      totalSnowmen: 0,
      totalGoldenDrifts: 0,
      highestLevelCleared: 0,
      totalEquipmentOwned: 1,
    },
    muted: false,
  };
}

export function loadSaveData(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    const defaults = createDefaultSave();
    const eqList = Array.isArray(parsed.unlockedEquipment)
      ? Array.from(
          new Set([
            'straight' as EquipmentId,
            ...parsed.unlockedEquipment.filter((e): e is EquipmentId =>
              EQUIPMENT_DEFS.some((d) => d.id === e)
            ),
          ])
        )
      : defaults.unlockedEquipment;

    return {
      coins: typeof parsed.coins === 'number' && Number.isFinite(parsed.coins) ? Math.max(0, Math.floor(parsed.coins)) : defaults.coins,
      bestDay: typeof parsed.bestDay === 'number' ? Math.max(1, Math.min(MAX_GAME_LEVEL, Math.floor(parsed.bestDay))) : defaults.bestDay,
      bestCombo: typeof parsed.bestCombo === 'number' ? Math.max(1, Math.floor(parsed.bestCombo)) : defaults.bestCombo,
      bestScore: typeof parsed.bestScore === 'number' ? Math.max(0, Math.floor(parsed.bestScore)) : defaults.bestScore,
      currentDay: typeof parsed.currentDay === 'number' ? Math.max(1, Math.min(MAX_GAME_LEVEL, Math.floor(parsed.currentDay))) : defaults.currentDay,
      upgrades: {
        blade: clampLvl(parsed.upgrades?.blade),
        engine: clampLvl(parsed.upgrades?.engine),
        tires: clampLvl(parsed.upgrades?.tires),
        salter: clampLvl(parsed.upgrades?.salter),
        magnet: clampLvl(parsed.upgrades?.magnet),
      },
      paint: PAINT_DEFS.some((p) => p.id === parsed.paint) ? (parsed.paint as PaintId) : 'crimson',
      unlockedPaints: Array.isArray(parsed.unlockedPaints) && parsed.unlockedPaints.length > 0
        ? Array.from(new Set(['crimson' as PaintId, ...parsed.unlockedPaints.filter((p): p is PaintId => PAINT_DEFS.some((d) => d.id === p))]))
        : ['crimson'],
      equipment: EQUIPMENT_DEFS.some((e) => e.id === parsed.equipment) ? (parsed.equipment as EquipmentId) : 'straight',
      unlockedEquipment: eqList,
      badgeClaimedLevels: {
        snow_cleared: Math.max(0, Math.min(20, Math.floor(parsed.badgeClaimedLevels?.snow_cleared ?? 0))),
        drift_combo: Math.max(0, Math.min(20, Math.floor(parsed.badgeClaimedLevels?.drift_combo ?? 0))),
        snowmen: Math.max(0, Math.min(20, Math.floor(parsed.badgeClaimedLevels?.snowmen ?? 0))),
        golden: Math.max(0, Math.min(20, Math.floor(parsed.badgeClaimedLevels?.golden ?? 0))),
        levels_won: Math.max(0, Math.min(20, Math.floor(parsed.badgeClaimedLevels?.levels_won ?? 0))),
        collector: Math.max(0, Math.min(20, Math.floor(parsed.badgeClaimedLevels?.collector ?? 0))),
      },
      badgeStats: {
        totalSnowCells: Math.max(0, Number(parsed.badgeStats?.totalSnowCells ?? 0)),
        totalDriftsSeconds: Math.max(0, Number(parsed.badgeStats?.totalDriftsSeconds ?? 0)),
        totalSnowmen: Math.max(0, Math.floor(Number(parsed.badgeStats?.totalSnowmen ?? 0))),
        totalGoldenDrifts: Math.max(0, Math.floor(Number(parsed.badgeStats?.totalGoldenDrifts ?? 0))),
        highestLevelCleared: Math.max(0, Math.min(20, Math.floor(Number(parsed.badgeStats?.highestLevelCleared ?? 0)))),
        totalEquipmentOwned: eqList.length,
      },
      muted: Boolean(parsed.muted),
    };
  } catch {
    return createDefaultSave();
  }
}

function clampLvl(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 1;
  return Math.max(1, Math.min(4, Math.floor(v)));
}

export function persistSaveData(save: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // ignore quota/privacy errors
  }
}

export function getRoadSurfaceAt(x: number, z: number): 0 | 1 | 2 {
  const ax = Math.abs(x);
  const az = Math.abs(z);

  if (ax > 25.2 || az > 25.2) return 0;

  const r = Math.hypot(x, z);
  if (r >= 2.85 && r <= 7.8) return 2;

  if (ax <= 2.95 && az <= 20.5) {
    if (r < 2.85) return 0;
    return 1;
  }
  if (az <= 2.95 && ax <= 20.5) {
    if (r < 2.85) return 0;
    return 1;
  }

  const rx = 17.4;
  const rz = 17.4;
  const corner = 4.6;
  const bx = ax - (rx - corner);
  const bz = az - (rz - corner);
  const sdBox =
    Math.hypot(Math.max(bx, 0), Math.max(bz, 0)) +
    Math.min(Math.max(bx, bz), 0) -
    corner;
  if (Math.abs(sdBox) <= 2.75) {
    return 1;
  }

  if (Math.abs(x - -10.5) < 2.1 && z > 10.2 && z < 15.6) return 1;
  if (Math.abs(x - 10.5) < 2.1 && z > 10.2 && z < 15.6) return 1;
  if (Math.abs(x - -10.5) < 2.1 && z < -10.2 && z > -15.6) return 1;
  if (Math.abs(x - 10.5) < 2.1 && z < -10.2 && z > -15.6) return 1;

  if (ax < 5.6 && z > 19.6 && z < 23.6) return 2;
  if (ax < 5.6 && z < -19.6 && z > -23.6) return 2;

  return 0;
}

export function getTerrainHeightAt(x: number, z: number): number {
  const maxCoord = Math.max(Math.abs(x), Math.abs(z));
  if (maxCoord <= 26.8) return 0;
  const edge = (maxCoord - 26.8) / 28.0;
  const smooth = Math.min(1, edge * edge * (3 - 2 * edge));
  const hills =
    Math.sin(x * 0.08 + 0.5) * Math.cos(z * 0.075 - 0.3) * 7.5 +
    Math.sin(x * 0.17 - z * 0.13) * 2.6 +
    Math.max(0, (maxCoord - 38) * 0.38);
  return smooth * (3.2 + Math.max(0, hills));
}
