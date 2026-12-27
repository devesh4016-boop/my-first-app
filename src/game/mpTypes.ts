import type { ContractZoneId, EquipmentId, PaintId, VehicleId, WeatherId } from './types';

export const ROOM_CODE_LENGTH = 6;
// Excludes ambiguous characters: 0, O, I, 1
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_ROOM_PLAYERS = 4;
export const MP_MATCH_DURATION_SECONDS = 180; // 3-minute multiplayer rush
export const COOP_TARGET_PCT = 90;
export const COOP_COMPLETION_POOL = 600;
export const TURF_BASE_COINS = 100;
export const TURF_BASE_XP = 80;
export const TURF_WINNER_BONUS_COINS = 350;
export const TURF_WINNER_BONUS_XP = 250;

export type MpGameMode = 'coop' | 'turf_war';
export type MpTeamColor = 'gold' | 'blue';

export const MP_TEAM_COLORS: Record<
  MpTeamColor,
  { id: MpTeamColor; label: string; hex: string; softBg: string; border: string; text: string }
> = {
  gold: {
    id: 'gold',
    label: 'Gold',
    hex: '#facc15',
    softBg: '#3d3012',
    border: '#ffd166',
    text: '#fef08a',
  },
  blue: {
    id: 'blue',
    label: 'Blue',
    hex: '#38bdf8',
    softBg: '#0f2d45',
    border: '#38bdf8',
    text: '#bae6fd',
  },
};

export interface MpLobbySettings {
  zone: ContractZoneId;
  weather: WeatherId;
  gameMode: MpGameMode;
}

export interface MpMatchStanding {
  playerId: string;
  nickname: string;
  teamColor: MpTeamColor;
  clearedCells: number;
  score: number;
  vehicle: VehicleId;
  isWinner: boolean;
}

export interface MpMatchResult {
  mode: MpGameMode;
  roomCode: string;
  reason: 'goal_reached' | 'time_up';
  winnerTeam: MpTeamColor | 'tie' | null;
  goldPct: number;
  bluePct: number;
  clearedPct: number;
  bonusCoins: number;
  bonusXp: number;
  baseCoins: number;
  baseXp: number;
  playerCount: number;
  standings: MpMatchStanding[];
}

export interface MpPlayerState {
  id: string;
  nickname: string;
  vehicle: VehicleId;
  paint: PaintId;
  equipment: EquipmentId;
  ready: boolean;
  isHost: boolean;
  score: number;
  clearedCells: number;
  x: number;
  y?: number;
  z: number;
  yaw: number;
  rotationY?: number;
  speed: number;
  bladeAngle?: -1 | 0 | 1;
  isBladeDown?: boolean;
  teamColor?: MpTeamColor;
  connected: boolean;
}

export interface MpRoomSnapshot {
  code: string;
  hostId: string;
  status: 'lobby' | 'playing';
  settings: MpLobbySettings;
  players: MpPlayerState[];
  maxPlayers: number;
  matchStartedAt: number | null;
}

export interface MpPlayerPose {
  id: string;
  x: number;
  y?: number;
  z: number;
  yaw: number;
  rotationY?: number;
  speed: number;
  score: number;
  clearedCells: number;
  plowing: boolean;
  bladeAngle?: -1 | 0 | 1;
  isBladeDown?: boolean;
}

export interface MpConvoyState {
  active: boolean;
  playerIds: string[];
  multiplier: number;
}

export interface MpSnowSnapshot {
  res: number;
  rev: number;
  depthRleBase64: string;
  compactionRleBase64: string;
}

export interface MpSnowDelta {
  rev: number;
  /** Flat triplets: [cellIdx, depthQ (0..255), compactionQ (0..255), ...] */
  cells: number[];
}

export type MpErrorCode =
  | 'INVALID_CODE'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'MATCH_IN_PROGRESS'
  | 'NOT_HOST'
  | 'NOT_IN_ROOM'
  | 'PLAYERS_NOT_READY'
  | 'SERVER_FULL'
  | 'INVALID_MESSAGE'
  | 'RATE_LIMITED'
  | 'CONNECTION_LOST';

export interface MpErrorPayload {
  code: MpErrorCode;
  message: string;
}

export type MpClientMessage =
  | {
      type: 'lobby:create';
      nickname: string;
      vehicle: VehicleId;
      paint: PaintId;
      equipment: EquipmentId;
      preferredCode?: string;
    }
  | {
      type: 'lobby:join';
      code: string;
      nickname: string;
      vehicle: VehicleId;
      paint: PaintId;
      equipment: EquipmentId;
    }
  | { type: 'lobby:leave' }
  | {
      type: 'lobby:profile';
      nickname?: string;
      vehicle?: VehicleId;
      paint?: PaintId;
      equipment?: EquipmentId;
      bladeAngle?: -1 | 0 | 1;
    }
  | { type: 'lobby:ready'; ready: boolean }
  | { type: 'lobby:settings'; settings: Partial<MpLobbySettings> }
  | { type: 'lobby:start' }
  | { type: 'lobby:return' }
  | { type: 'snow:request_sync' }
  | { type: 'snow:cleared_indices'; indices: number[]; teamColor?: MpTeamColor }
  | {
      type: 'match:pose';
      x: number;
      y?: number;
      z: number;
      yaw: number;
      rotationY?: number;
      speed: number;
      score: number;
      clearedCells: number;
      plowing: boolean;
      bladeAngle: -1 | 0 | 1;
      isBladeDown?: boolean;
      bladeHalfWidth: number;
      saltRadius: number;
      hasHeavyBlade: boolean;
    };

export type MpServerMessage =
  | { type: 'connected'; playerId: string }
  | { type: 'lobby:state'; room: MpRoomSnapshot }
  | { type: 'lobby:left' }
  | { type: 'lobby:host_migrated'; newHostId: string; newHostName: string; previousHostName: string }
  | { type: 'match:started'; room: MpRoomSnapshot }
  | { type: 'match:pose'; pose: MpPlayerPose }
  | { type: 'snow:snapshot'; snapshot: MpSnowSnapshot }
  | { type: 'snow:delta'; delta: MpSnowDelta }
  | { type: 'snow:cleared_indices'; playerId: string; indices: number[]; teamColor?: MpTeamColor }
  | { type: 'convoy:state'; convoy: MpConvoyState }
  | { type: 'error'; error: MpErrorPayload };

export function normalizeRoomCodeInput(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z2-9]/g, '')
    .replace(/[OI]/g, '')
    .slice(0, ROOM_CODE_LENGTH);
}

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}
