import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_NICKNAME,
  MAX_NICKNAME_LENGTH,
  sanitizeDriverName,
} from './nickname';
import type {
  BadgeId,
  EquipmentId,
  PaintId,
  SaveData,
  VehicleId,
} from './types';

export const SNOWPLOW_SAVE_KEY = 'snowplow_save_v1';
export const LEGACY_SAVE_KEY = 'flurry_ridge_save_v1';
export const SAVE_SCHEMA_VERSION = 1;
const MAX_IMPORT_BYTES = 262_144; // 256 KB defensive limit for JSON imports
const MAX_GAME_LEVEL = 20;
const MAX_UPGRADE_LEVEL = 4;

export const VALID_TRUCK_IDS: readonly VehicleId[] = ['pickup', 'tractor', 'dump', 'titan'];
const VALID_PAINT_IDS: readonly PaintId[] = ['crimson', 'mint', 'marigold', 'pine'];
const VALID_EQUIPMENT_IDS: readonly EquipmentId[] = [
  'straight',
  'vplow',
  'wing',
  'blower',
  'brine',
  'loader',
];

export interface TruckUpgrades {
  bladeLevel: number;
  engineLevel: number;
  saltCapacity: number;
}

/**
 * Versioned offline-first localStorage save schema stored under `snowplow_save_v1`.
 */
export interface SnowPlowSaveV1 {
  schemaVersion: number;
  playerId: string;
  nickname: string;
  cash: number;
  xp: number;
  unlockedTrucks: VehicleId[];
  selectedTruckId: VehicleId;
  upgrades: Record<VehicleId, TruckUpgrades>;
  lastUpdated: number;
  // Extended game progression fields kept in sync with the 3D engine
  bestDay: number;
  bestCombo: number;
  bestScore: number;
  currentDay: number;
  tiresLevel: number;
  magnetLevel: number;
  fuelLevel: number;
  paint: PaintId;
  unlockedPaints: PaintId[];
  equipment: EquipmentId;
  unlockedEquipment: EquipmentId[];
  badgeClaimedLevels: Record<BadgeId, number>;
  badgeStats: {
    totalSnowCells: number;
    totalDriftsSeconds: number;
    totalSnowmen: number;
    totalGoldenDrifts: number;
    highestLevelCleared: number;
    totalEquipmentOwned: number;
  };
  contractsCompleted: number;
  localBestTimes: Record<string, number>;
  muted: boolean;
}

/**
 * Minimal structural type matching Supabase JS query builders so callers can
 * pass a real `supabase` client later without forcing a runtime dependency.
 */
export interface SupabaseQueryResult<T> {
  data: T | null;
  error: { message: string } | null;
}

export interface SupabaseAuthSessionResult {
  data: { session: { user: { id: string } } | null };
  error: { message: string } | null;
}

export interface SupabaseAuthSignInResult {
  data: { user: { id: string } | null; session: { user: { id: string } } | null };
  error: { message: string } | null;
}

export interface SupabaseTableClient {
  select: (columns: string) => {
    eq: (column: string, value: string) => {
      maybeSingle: () => PromiseLike<
        SupabaseQueryResult<{
          user_id?: string;
          nickname?: string;
          save_data?: unknown;
          updated_at?: number | string;
        }>
      >;
    };
  };
  upsert: (
    row: {
      user_id: string;
      nickname: string;
      save_data: SnowPlowSaveV1;
      updated_at: string;
    },
    options?: { onConflict?: string }
  ) => PromiseLike<SupabaseQueryResult<unknown>>;
}

export interface SupabaseLikeClient {
  auth?: {
    getSession: () => PromiseLike<SupabaseAuthSessionResult>;
    signInAnonymously: () => PromiseLike<SupabaseAuthSignInResult>;
  };
  from: (table: string) => SupabaseTableClient;
}

export type CloudSyncStatus =
  | 'offline'
  | 'pushed'
  | 'pulled'
  | 'merged'
  | 'up_to_date'
  | 'error';

export interface CloudSyncResult {
  status: CloudSyncStatus;
  save: SnowPlowSaveV1;
  message: string;
  syncedAt: number;
}

export type ImportSaveResult =
  | { ok: true; save: SnowPlowSaveV1 }
  | { ok: false; error: string };

export interface SaveManagerOptions {
  storageKey?: string;
  cloudTable?: string;
  onRecovered?: (reason: 'missing' | 'corrupted' | 'migrated') => void;
}

function generateUUID(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
  } catch {
    // fall through to deterministic-free fallback below
  }
  return `sp-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function clampNonNegFloat(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(0, value);
}

function sanitizeNickname(value: unknown, fallback: string): string {
  return sanitizeDriverName(value, fallback);
}

function isValidTruckId(value: unknown): value is VehicleId {
  return typeof value === 'string' && (VALID_TRUCK_IDS as readonly string[]).includes(value);
}

function isValidPaintId(value: unknown): value is PaintId {
  return typeof value === 'string' && (VALID_PAINT_IDS as readonly string[]).includes(value);
}

function isValidEquipmentId(value: unknown): value is EquipmentId {
  return typeof value === 'string' && (VALID_EQUIPMENT_IDS as readonly string[]).includes(value);
}

function createDefaultTruckUpgrades(): Record<VehicleId, TruckUpgrades> {
  return {
    pickup: { bladeLevel: 1, engineLevel: 1, saltCapacity: 1 },
    tractor: { bladeLevel: 1, engineLevel: 1, saltCapacity: 1 },
    dump: { bladeLevel: 1, engineLevel: 1, saltCapacity: 1 },
    titan: { bladeLevel: 1, engineLevel: 1, saltCapacity: 1 },
  };
}

function sanitizeTruckUpgrades(
  raw: unknown,
  legacyBlade = 1,
  legacyEngine = 1,
  legacySalt = 1
): Record<VehicleId, TruckUpgrades> {
  const result = createDefaultTruckUpgrades();
  if (!isPlainObject(raw)) {
    result.pickup = {
      bladeLevel: clampInt(legacyBlade, 1, MAX_UPGRADE_LEVEL, 1),
      engineLevel: clampInt(legacyEngine, 1, MAX_UPGRADE_LEVEL, 1),
      saltCapacity: clampInt(legacySalt, 1, MAX_UPGRADE_LEVEL, 1),
    };
    return result;
  }

  for (const id of VALID_TRUCK_IDS) {
    const entry = Object.prototype.hasOwnProperty.call(raw, id) ? raw[id] : undefined;
    if (isPlainObject(entry)) {
      result[id] = {
        bladeLevel: clampInt(entry.bladeLevel, 1, MAX_UPGRADE_LEVEL, 1),
        engineLevel: clampInt(entry.engineLevel, 1, MAX_UPGRADE_LEVEL, 1),
        saltCapacity: clampInt(entry.saltCapacity, 1, MAX_UPGRADE_LEVEL, 1),
      };
    }
  }
  return result;
}

function parseTimestamp(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createDefaultSnowPlowSave(): SnowPlowSaveV1 {
  const now = Date.now();
  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    playerId: generateUUID(),
    nickname: DEFAULT_NICKNAME,
    cash: 0,
    xp: 0,
    unlockedTrucks: ['pickup'],
    selectedTruckId: 'pickup',
    upgrades: createDefaultTruckUpgrades(),
    lastUpdated: now,
    bestDay: 1,
    bestCombo: 1,
    bestScore: 0,
    currentDay: 1,
    tiresLevel: 1,
    magnetLevel: 1,
    fuelLevel: 1,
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
    contractsCompleted: 0,
    localBestTimes: {},
    muted: false,
  };
}

function sanitizeLocalBestTimes(raw: unknown): Record<string, number> {
  const result: Record<string, number> = {};
  if (!isPlainObject(raw)) return result;
  for (const [key, val] of Object.entries(raw)) {
    if (!/^\d+$/.test(key)) continue;
    const lvl = Number(key);
    if (!Number.isInteger(lvl) || lvl < 1 || lvl > MAX_GAME_LEVEL) continue;
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    const rounded = Math.round(val * 100) / 100;
    if (rounded >= 0.5 && rounded <= 3600) {
      result[String(lvl)] = rounded;
    }
  }
  return result;
}

/**
 * Validates and normalizes an untrusted object (from localStorage, JSON import, or cloud)
 * into a safe `SnowPlowSaveV1`. Returns `null` if the input is not an object.
 */
export function sanitizeSnowPlowSave(input: unknown): SnowPlowSaveV1 | null {
  if (!isPlainObject(input)) return null;
  const defaults = createDefaultSnowPlowSave();

  const rawUnlockedTrucks = Array.isArray(input.unlockedTrucks)
    ? input.unlockedTrucks
    : Array.isArray(input.unlockedVehicles)
      ? input.unlockedVehicles
      : [];
  const unlockedTrucks = Array.from(
    new Set<VehicleId>(['pickup', ...rawUnlockedTrucks.filter(isValidTruckId)])
  );

  const rawSelected = isValidTruckId(input.selectedTruckId)
    ? input.selectedTruckId
    : isValidTruckId(input.vehicle)
      ? input.vehicle
      : 'pickup';
  const selectedTruckId: VehicleId = unlockedTrucks.includes(rawSelected) ? rawSelected : 'pickup';

  const legacyUpgrades = isPlainObject(input.upgrades) ? input.upgrades : null;
  const hasFlatLegacyUpgrades =
    legacyUpgrades !== null &&
    ('blade' in legacyUpgrades || 'engine' in legacyUpgrades || 'salter' in legacyUpgrades);

  const upgrades = sanitizeTruckUpgrades(
    hasFlatLegacyUpgrades ? null : input.upgrades,
    legacyUpgrades?.blade as number,
    legacyUpgrades?.engine as number,
    legacyUpgrades?.salter as number
  );

  const rawPaints = Array.isArray(input.unlockedPaints) ? input.unlockedPaints : [];
  const unlockedPaints = Array.from(
    new Set<PaintId>(['crimson', ...rawPaints.filter(isValidPaintId)])
  );
  const paint: PaintId =
    isValidPaintId(input.paint) && unlockedPaints.includes(input.paint) ? input.paint : 'crimson';

  const rawEq = Array.isArray(input.unlockedEquipment) ? input.unlockedEquipment : [];
  const unlockedEquipment = Array.from(
    new Set<EquipmentId>(['straight', ...rawEq.filter(isValidEquipmentId)])
  );
  const equipment: EquipmentId =
    isValidEquipmentId(input.equipment) && unlockedEquipment.includes(input.equipment)
      ? input.equipment
      : 'straight';

  const rawBadges = isPlainObject(input.badgeClaimedLevels) ? input.badgeClaimedLevels : {};
  const rawStats = isPlainObject(input.badgeStats) ? input.badgeStats : {};

  const playerId =
    typeof input.playerId === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(input.playerId.trim())
      ? input.playerId.trim()
      : defaults.playerId;

  const cashVal =
    typeof input.cash === 'number'
      ? input.cash
      : typeof input.coins === 'number'
        ? input.coins
        : defaults.cash;

  return {
    schemaVersion: SAVE_SCHEMA_VERSION,
    playerId,
    nickname: sanitizeNickname(input.nickname, defaults.nickname),
    cash: clampInt(cashVal, 0, Number.MAX_SAFE_INTEGER, defaults.cash),
    xp: clampInt(input.xp, 0, Number.MAX_SAFE_INTEGER, defaults.xp),
    unlockedTrucks,
    selectedTruckId,
    upgrades,
    lastUpdated: parseTimestamp(input.lastUpdated, Date.now()),
    bestDay: clampInt(input.bestDay, 1, MAX_GAME_LEVEL, defaults.bestDay),
    bestCombo: clampInt(input.bestCombo, 1, 99, defaults.bestCombo),
    bestScore: clampInt(input.bestScore, 0, Number.MAX_SAFE_INTEGER, defaults.bestScore),
    currentDay: clampInt(input.currentDay, 1, MAX_GAME_LEVEL, defaults.currentDay),
    tiresLevel: clampInt(input.tiresLevel ?? legacyUpgrades?.tires, 1, MAX_UPGRADE_LEVEL, 1),
    magnetLevel: clampInt(input.magnetLevel ?? legacyUpgrades?.magnet, 1, MAX_UPGRADE_LEVEL, 1),
    fuelLevel: clampInt(input.fuelLevel ?? legacyUpgrades?.fuel, 1, MAX_UPGRADE_LEVEL, 1),
    paint,
    unlockedPaints,
    equipment,
    unlockedEquipment,
    badgeClaimedLevels: {
      snow_cleared: clampInt(rawBadges.snow_cleared, 0, 20, 0),
      drift_combo: clampInt(rawBadges.drift_combo, 0, 20, 0),
      snowmen: clampInt(rawBadges.snowmen, 0, 20, 0),
      golden: clampInt(rawBadges.golden, 0, 20, 0),
      levels_won: clampInt(rawBadges.levels_won, 0, 20, 0),
      collector: clampInt(rawBadges.collector, 0, 20, 0),
    },
    badgeStats: {
      totalSnowCells: clampNonNegFloat(rawStats.totalSnowCells, 0),
      totalDriftsSeconds: clampNonNegFloat(rawStats.totalDriftsSeconds, 0),
      totalSnowmen: clampInt(rawStats.totalSnowmen, 0, Number.MAX_SAFE_INTEGER, 0),
      totalGoldenDrifts: clampInt(rawStats.totalGoldenDrifts, 0, Number.MAX_SAFE_INTEGER, 0),
      highestLevelCleared: clampInt(rawStats.highestLevelCleared, 0, MAX_GAME_LEVEL, 0),
      totalEquipmentOwned: unlockedEquipment.length,
    },
    contractsCompleted: clampInt(input.contractsCompleted, 0, Number.MAX_SAFE_INTEGER, 0),
    localBestTimes: sanitizeLocalBestTimes(input.localBestTimes),
    muted: Boolean(input.muted),
  };
}

function cloneSave(save: SnowPlowSaveV1): SnowPlowSaveV1 {
  return {
    ...save,
    unlockedTrucks: [...save.unlockedTrucks],
    upgrades: {
      pickup: { ...save.upgrades.pickup },
      tractor: { ...save.upgrades.tractor },
      dump: { ...save.upgrades.dump },
      titan: { ...save.upgrades.titan },
    },
    unlockedPaints: [...save.unlockedPaints],
    unlockedEquipment: [...save.unlockedEquipment],
    badgeClaimedLevels: { ...save.badgeClaimedLevels },
    badgeStats: { ...save.badgeStats },
    localBestTimes: { ...save.localBestTimes },
  };
}

/**
 * Timestamp-aware merge that picks the newer record for mutable selections/cash
 * while preserving unlocked trucks, highest XP, and highest per-truck upgrades
 * across offline devices.
 */
function mergeSaves(local: SnowPlowSaveV1, remote: SnowPlowSaveV1): SnowPlowSaveV1 {
  const remoteIsNewer = remote.lastUpdated >= local.lastUpdated;
  const primary = remoteIsNewer ? remote : local;
  const secondary = remoteIsNewer ? local : remote;

  const unlockedTrucks = Array.from(
    new Set<VehicleId>(['pickup', ...local.unlockedTrucks, ...remote.unlockedTrucks])
  );
  const unlockedPaints = Array.from(
    new Set<PaintId>(['crimson', ...local.unlockedPaints, ...remote.unlockedPaints])
  );
  const unlockedEquipment = Array.from(
    new Set<EquipmentId>(['straight', ...local.unlockedEquipment, ...remote.unlockedEquipment])
  );

  const upgrades = createDefaultTruckUpgrades();
  for (const id of VALID_TRUCK_IDS) {
    upgrades[id] = {
      bladeLevel: Math.max(local.upgrades[id].bladeLevel, remote.upgrades[id].bladeLevel),
      engineLevel: Math.max(local.upgrades[id].engineLevel, remote.upgrades[id].engineLevel),
      saltCapacity: Math.max(local.upgrades[id].saltCapacity, remote.upgrades[id].saltCapacity),
    };
  }

  return {
    ...cloneSave(primary),
    playerId: local.playerId,
    xp: Math.max(local.xp, remote.xp),
    unlockedTrucks,
    selectedTruckId: unlockedTrucks.includes(primary.selectedTruckId)
      ? primary.selectedTruckId
      : 'pickup',
    upgrades,
    bestDay: Math.max(local.bestDay, remote.bestDay),
    bestCombo: Math.max(local.bestCombo, remote.bestCombo),
    bestScore: Math.max(local.bestScore, remote.bestScore),
    tiresLevel: Math.max(local.tiresLevel, remote.tiresLevel),
    magnetLevel: Math.max(local.magnetLevel, remote.magnetLevel),
    fuelLevel: Math.max(local.fuelLevel, remote.fuelLevel),
    unlockedPaints,
    unlockedEquipment,
    badgeClaimedLevels: {
      snow_cleared: Math.max(local.badgeClaimedLevels.snow_cleared, remote.badgeClaimedLevels.snow_cleared),
      drift_combo: Math.max(local.badgeClaimedLevels.drift_combo, remote.badgeClaimedLevels.drift_combo),
      snowmen: Math.max(local.badgeClaimedLevels.snowmen, remote.badgeClaimedLevels.snowmen),
      golden: Math.max(local.badgeClaimedLevels.golden, remote.badgeClaimedLevels.golden),
      levels_won: Math.max(local.badgeClaimedLevels.levels_won, remote.badgeClaimedLevels.levels_won),
      collector: Math.max(local.badgeClaimedLevels.collector, remote.badgeClaimedLevels.collector),
    },
    badgeStats: {
      totalSnowCells: Math.max(local.badgeStats.totalSnowCells, remote.badgeStats.totalSnowCells),
      totalDriftsSeconds: Math.max(local.badgeStats.totalDriftsSeconds, remote.badgeStats.totalDriftsSeconds),
      totalSnowmen: Math.max(local.badgeStats.totalSnowmen, remote.badgeStats.totalSnowmen),
      totalGoldenDrifts: Math.max(local.badgeStats.totalGoldenDrifts, remote.badgeStats.totalGoldenDrifts),
      highestLevelCleared: Math.max(
        local.badgeStats.highestLevelCleared,
        remote.badgeStats.highestLevelCleared
      ),
      totalEquipmentOwned: unlockedEquipment.length,
    },
    contractsCompleted: Math.max(local.contractsCompleted, remote.contractsCompleted),
    localBestTimes: (() => {
      const merged: Record<string, number> = { ...local.localBestTimes };
      for (const [lvl, time] of Object.entries(remote.localBestTimes)) {
        const cur = merged[lvl];
        if (cur === undefined || time < cur) {
          merged[lvl] = time;
        }
      }
      return merged;
    })(),
    lastUpdated: Math.max(local.lastUpdated, remote.lastUpdated, secondary.lastUpdated),
  };
}

/**
 * Robust, offline-first persistence controller for snowplow_save_v1.
 */
export class SaveManager {
  public readonly storageKey: string;
  private readonly cloudTable: string;
  private readonly onRecovered?: SaveManagerOptions['onRecovered'];
  private state: SnowPlowSaveV1;
  private recoveredReason: 'missing' | 'corrupted' | 'migrated' | null = null;

  constructor(options: SaveManagerOptions = {}) {
    this.storageKey = options.storageKey ?? SNOWPLOW_SAVE_KEY;
    this.cloudTable = options.cloudTable ?? 'player_saves';
    this.onRecovered = options.onRecovered;
    this.state = this.load();
  }

  public getRecoveredReason(): 'missing' | 'corrupted' | 'migrated' | null {
    return this.recoveredReason;
  }

  public load(): SnowPlowSaveV1 {
    const storage = getSafeStorage();
    if (!storage) {
      this.recoveredReason = 'missing';
      this.state = createDefaultSnowPlowSave();
      return this.getSnapshot();
    }

    try {
      const raw = storage.getItem(this.storageKey);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        const sanitized = sanitizeSnowPlowSave(parsed);
        if (sanitized) {
          this.state = sanitized;
          this.recoveredReason = null;
          return this.getSnapshot();
        }
        // Corrupted shape — fall back to a clean default profile and persist recovery
        this.recoveredReason = 'corrupted';
        this.state = createDefaultSnowPlowSave();
        this.persistInternal(this.state);
        this.onRecovered?.('corrupted');
        return this.getSnapshot();
      }

      // Migrate legacy `flurry_ridge_save_v1` save seamlessly if present
      const legacyRaw = storage.getItem(LEGACY_SAVE_KEY);
      if (legacyRaw) {
        const legacyParsed: unknown = JSON.parse(legacyRaw);
        const migrated = sanitizeSnowPlowSave(legacyParsed);
        if (migrated) {
          this.recoveredReason = 'migrated';
          this.state = migrated;
          this.persistInternal(this.state);
          this.onRecovered?.('migrated');
          return this.getSnapshot();
        }
      }
    } catch {
      this.recoveredReason = 'corrupted';
      this.state = createDefaultSnowPlowSave();
      this.persistInternal(this.state);
      this.onRecovered?.('corrupted');
      return this.getSnapshot();
    }

    this.recoveredReason = 'missing';
    this.state = createDefaultSnowPlowSave();
    this.persistInternal(this.state);
    this.onRecovered?.('missing');
    return this.getSnapshot();
  }

  public getSnapshot(): SnowPlowSaveV1 {
    return cloneSave(this.state);
  }

  public save(nextState?: SnowPlowSaveV1): SnowPlowSaveV1 {
    if (nextState) {
      const sanitized = sanitizeSnowPlowSave(nextState);
      if (sanitized) {
        this.state = sanitized;
      }
    }
    this.state.lastUpdated = Date.now();
    this.persistInternal(this.state);
    return this.getSnapshot();
  }

  public update(mutator: (draft: SnowPlowSaveV1) => void): SnowPlowSaveV1 {
    const draft = cloneSave(this.state);
    mutator(draft);
    const sanitized = sanitizeSnowPlowSave(draft);
    this.state = sanitized ?? createDefaultSnowPlowSave();
    this.state.lastUpdated = Date.now();
    this.persistInternal(this.state);
    return this.getSnapshot();
  }

  public setNickname(nickname: string): SnowPlowSaveV1 {
    return this.update((draft) => {
      draft.nickname = sanitizeNickname(nickname, draft.nickname);
    });
  }

  public setTruckUpgrade(truckId: VehicleId, patch: Partial<TruckUpgrades>): SnowPlowSaveV1 {
    return this.update((draft) => {
      const cur = draft.upgrades[truckId];
      draft.upgrades[truckId] = {
        bladeLevel: patch.bladeLevel !== undefined ? patch.bladeLevel : cur.bladeLevel,
        engineLevel: patch.engineLevel !== undefined ? patch.engineLevel : cur.engineLevel,
        saltCapacity: patch.saltCapacity !== undefined ? patch.saltCapacity : cur.saltCapacity,
      };
    });
  }

  /**
   * Auto-save helper invoked after completing a contract or alpine shift.
   */
  public recordContractCompletion(payoutCash: number, xpEarned: number): SnowPlowSaveV1 {
    return this.update((draft) => {
      draft.cash += Math.max(0, Math.floor(payoutCash));
      draft.xp += Math.max(0, Math.floor(xpEarned));
      draft.contractsCompleted += 1;
    });
  }

  /**
   * Synchronizes the engine's flat `SaveData` projection back into `snowplow_save_v1`,
   * preserving UUID, nickname, XP, and per-truck upgrade maps.
   */
  public syncFromGameSave(gameSave: SaveData, xpDelta = 0): SnowPlowSaveV1 {
    const draft = cloneSave(this.state);
    draft.cash = Math.max(0, Math.floor(gameSave.coins));
    draft.xp = Math.max(0, Math.floor((gameSave.xp ?? draft.xp) + xpDelta));
    draft.nickname = sanitizeNickname(gameSave.nickname ?? draft.nickname, draft.nickname);
    draft.unlockedTrucks = Array.from(
      new Set<VehicleId>(['pickup', ...gameSave.unlockedVehicles.filter(isValidTruckId)])
    );
    draft.selectedTruckId = draft.unlockedTrucks.includes(gameSave.vehicle)
      ? gameSave.vehicle
      : 'pickup';
    draft.upgrades[draft.selectedTruckId] = {
      bladeLevel: clampInt(gameSave.upgrades.blade, 1, MAX_UPGRADE_LEVEL, 1),
      engineLevel: clampInt(gameSave.upgrades.engine, 1, MAX_UPGRADE_LEVEL, 1),
      saltCapacity: clampInt(gameSave.upgrades.salter, 1, MAX_UPGRADE_LEVEL, 1),
    };
    draft.tiresLevel = clampInt(gameSave.upgrades.tires, 1, MAX_UPGRADE_LEVEL, 1);
    draft.magnetLevel = clampInt(gameSave.upgrades.magnet, 1, MAX_UPGRADE_LEVEL, 1);
    draft.fuelLevel = clampInt(gameSave.upgrades.fuel, 1, MAX_UPGRADE_LEVEL, 1);
    draft.bestDay = gameSave.bestDay;
    draft.bestCombo = gameSave.bestCombo;
    draft.bestScore = gameSave.bestScore;
    draft.currentDay = gameSave.currentDay;
    draft.paint = gameSave.paint;
    draft.unlockedPaints = [...gameSave.unlockedPaints];
    draft.equipment = gameSave.equipment;
    draft.unlockedEquipment = [...gameSave.unlockedEquipment];
    draft.badgeClaimedLevels = { ...gameSave.badgeClaimedLevels };
    draft.badgeStats = { ...gameSave.badgeStats };
    draft.contractsCompleted = gameSave.contractsCompleted;
    if (gameSave.localBestTimes) {
      draft.localBestTimes = sanitizeLocalBestTimes(gameSave.localBestTimes);
    }
    draft.muted = gameSave.muted;

    return this.save(draft);
  }

  /**
   * Projects the canonical `snowplow_save_v1` envelope into the `SaveData` format
   * consumed by the 3D engine and Garage UI.
   */
  public toGameSave(): SaveData {
    const s = this.state;
    const activeUp = s.upgrades[s.selectedTruckId] ?? s.upgrades.pickup;
    return {
      playerId: s.playerId,
      nickname: s.nickname,
      xp: s.xp,
      lastUpdated: s.lastUpdated,
      coins: s.cash,
      bestDay: s.bestDay,
      bestCombo: s.bestCombo,
      bestScore: s.bestScore,
      currentDay: s.currentDay,
      upgrades: {
        blade: activeUp.bladeLevel,
        engine: activeUp.engineLevel,
        tires: s.tiresLevel,
        salter: activeUp.saltCapacity,
        magnet: s.magnetLevel,
        fuel: s.fuelLevel,
      },
      paint: s.paint,
      unlockedPaints: [...s.unlockedPaints],
      equipment: s.equipment,
      unlockedEquipment: [...s.unlockedEquipment],
      vehicle: s.selectedTruckId,
      unlockedVehicles: [...s.unlockedTrucks],
      badgeClaimedLevels: { ...s.badgeClaimedLevels },
      badgeStats: { ...s.badgeStats },
      contractsCompleted: s.contractsCompleted,
      localBestTimes: { ...s.localBestTimes },
      muted: s.muted,
    };
  }

  public reset(preserveIdentity = true): SnowPlowSaveV1 {
    const fresh = createDefaultSnowPlowSave();
    if (preserveIdentity) {
      fresh.playerId = this.state.playerId;
      fresh.nickname = this.state.nickname;
      fresh.muted = this.state.muted;
    }
    this.state = fresh;
    this.persistInternal(this.state);
    return this.getSnapshot();
  }

  /**
   * Exports the current save as formatted JSON for manual backups or support.
   */
  public exportSaveJSON(): string {
    return JSON.stringify(this.getSnapshot(), null, 2);
  }

  /**
   * Safely validates, sanitizes, and restores a JSON backup into localStorage.
   */
  public importSaveJSON(jsonString: string): ImportSaveResult {
    if (typeof jsonString !== 'string' || jsonString.trim().length === 0) {
      return { ok: false, error: 'Save JSON is empty.' };
    }
    if (jsonString.length > MAX_IMPORT_BYTES) {
      return { ok: false, error: 'Save file exceeds the 256 KB safety limit.' };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonString);
    } catch {
      return { ok: false, error: 'Invalid JSON syntax. Please paste a valid save export.' };
    }
    const sanitized = sanitizeSnowPlowSave(parsed);
    if (!sanitized) {
      return { ok: false, error: 'Save data does not match the expected profile format.' };
    }
    sanitized.lastUpdated = Date.now();
    this.state = sanitized;
    this.persistInternal(this.state);
    return { ok: true, save: this.getSnapshot() };
  }

  /**
   * Syncs local save state with Supabase `player_saves`:
   * - Signs in anonymously if no session exists.
   * - Downloads the cloud save if its `updated_at` is newer than local `lastUpdated`.
   * - Otherwise upserts the local JSON save state (`user_id`, `nickname`, `save_data`, `updated_at`).
   */
  public async syncWithCloud(
    supabaseClient?: SupabaseClient | SupabaseLikeClient | null
  ): Promise<CloudSyncResult> {
    const isOffline =
      typeof navigator !== 'undefined' && 'onLine' in navigator && navigator.onLine === false;

    if (!supabaseClient || isOffline) {
      return {
        status: 'offline',
        save: this.getSnapshot(),
        message: isOffline
          ? 'Device is offline. Progress remains safely saved locally.'
          : 'No cloud client connected yet. Local save is active.',
        syncedAt: Date.now(),
      };
    }

    const client = supabaseClient as unknown as SupabaseLikeClient;

    try {
      let userId = this.state.playerId;

      if (client.auth) {
        const { data: sessionData, error: sessionError } = await client.auth.getSession();
        if (sessionError) {
          return {
            status: 'error',
            save: this.getSnapshot(),
            message: sessionError.message || 'Could not verify cloud session.',
            syncedAt: Date.now(),
          };
        }
        const existingUserId = sessionData?.session?.user?.id ?? null;
        if (existingUserId) {
          userId = existingUserId;
        } else {
          const { data: anonData, error: anonError } = await client.auth.signInAnonymously();
          const signedInId = anonData?.user?.id ?? anonData?.session?.user?.id ?? null;
          if (anonError || !signedInId) {
            return {
              status: 'error',
              save: this.getSnapshot(),
              message:
                anonError?.message ||
                'Anonymous sign-in failed. Enable Anonymous Sign-Ins in Supabase Auth settings.',
              syncedAt: Date.now(),
            };
          }
          userId = signedInId;
        }
      }

      const table = client.from(this.cloudTable);
      const { data: remoteRow, error: fetchError } = await table
        .select('user_id, nickname, save_data, updated_at')
        .eq('user_id', userId)
        .maybeSingle();

      if (fetchError) {
        return {
          status: 'error',
          save: this.getSnapshot(),
          message: fetchError.message || 'Failed to read cloud save.',
          syncedAt: Date.now(),
        };
      }

      const pushLocal = async (msg: string): Promise<CloudSyncResult> => {
        const pushPayload = this.getSnapshot();
        const { error: pushErr } = await table.upsert(
          {
            user_id: userId,
            nickname: pushPayload.nickname,
            save_data: pushPayload,
            updated_at: new Date(pushPayload.lastUpdated).toISOString(),
          },
          { onConflict: 'user_id' }
        );
        if (pushErr) {
          return {
            status: 'error',
            save: this.getSnapshot(),
            message: pushErr.message || 'Failed to upload local save.',
            syncedAt: Date.now(),
          };
        }
        return {
          status: 'pushed',
          save: pushPayload,
          message: msg,
          syncedAt: Date.now(),
        };
      };

      if (!remoteRow || !remoteRow.save_data) {
        return await pushLocal('Backed up local save to cloud.');
      }

      const remoteSave = sanitizeSnowPlowSave(remoteRow.save_data);
      if (!remoteSave) {
        return {
          status: 'error',
          save: this.getSnapshot(),
          message: 'Cloud save payload was invalid; kept local copy.',
          syncedAt: Date.now(),
        };
      }

      const remoteUpdated = parseTimestamp(remoteRow.updated_at, remoteSave.lastUpdated);
      remoteSave.lastUpdated = remoteUpdated;

      if (remoteUpdated > this.state.lastUpdated) {
        if (typeof remoteRow.nickname === 'string' && remoteRow.nickname.trim().length > 0) {
          remoteSave.nickname = sanitizeNickname(remoteRow.nickname, remoteSave.nickname);
        }
        this.state = remoteSave;
        this.persistInternal(this.state);
        return {
          status: 'pulled',
          save: this.getSnapshot(),
          message: 'Downloaded newer save from cloud.',
          syncedAt: Date.now(),
        };
      }

      if (this.state.lastUpdated > remoteUpdated) {
        return await pushLocal('Uploaded newer local progress to cloud.');
      }

      return {
        status: 'up_to_date',
        save: this.getSnapshot(),
        message: 'Local and cloud saves are already in sync.',
        syncedAt: Date.now(),
      };
    } catch (err) {
      return {
        status: 'error',
        save: this.getSnapshot(),
        message: err instanceof Error ? err.message : 'Unexpected cloud sync error.',
        syncedAt: Date.now(),
      };
    }
  }

  private persistInternal(save: SnowPlowSaveV1): void {
    const storage = getSafeStorage();
    if (!storage) return;
    try {
      storage.setItem(this.storageKey, JSON.stringify(save));
    } catch {
      // Ignore storage quota or private-browsing exceptions gracefully
    }
  }
}

export const saveManager = new SaveManager();
