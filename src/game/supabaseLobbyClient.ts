import type { RealtimeChannel } from '@supabase/supabase-js';
import type { LobbyClientEvents } from './lobbyClient';
import {
  MAX_ROOM_PLAYERS,
  normalizeRoomCodeInput,
  ROOM_CODE_LENGTH,
  type MpLobbySettings,
  type MpPlayerPose,
  type MpPlayerState,
  type MpRoomSnapshot,
  type MpTeamColor,
} from './mpTypes';
import { DEFAULT_NICKNAME, sanitizeDriverName } from './nickname';
import { getSupabaseClient } from './supabaseClient';
import type { EquipmentId, PaintId, VehicleId } from './types';

interface PresencePayload {
  playerId: string;
  nickname: string;
  selectedTruckId: VehicleId;
  paint: PaintId;
  equipment: EquipmentId;
  bladeAngle: -1 | 0 | 1;
  isReady: boolean;
  joinedAt: number;
  score: number;
  clearedCells: number;
  x: number;
  y: number;
  z: number;
  rotationY: number;
  speed: number;
  isBladeDown: boolean;
  teamColor: MpTeamColor;
}

/**
 * Supabase Realtime (Broadcast & Presence) room-code lobby transport using
 * channel name `flurry_room_[CODE]`.
 */
export class SupabaseLobbyClient {
  private events: LobbyClientEvents;
  private channel: RealtimeChannel | null = null;
  private playerId: string;
  private room: MpRoomSnapshot | null = null;
  private myPresence: PresencePayload | null = null;
  private previousHostId: string | null = null;
  private connected = false;
  private disposed = false;

  constructor(events: LobbyClientEvents, playerId: string) {
    this.events = events;
    this.playerId = playerId;
  }

  public setEvents(events: LobbyClientEvents): void {
    this.events = events;
  }

  public getTransportName(): 'supabase' {
    return 'supabase';
  }

  public getPlayerId(): string | null {
    return this.playerId;
  }

  public getRoom(): MpRoomSnapshot | null {
    return this.room;
  }

  public isConnected(): boolean {
    return this.connected && this.channel !== null;
  }

  public connect(): void {
    if (this.disposed) return;
    if (getSupabaseClient()) {
      this.connected = true;
      this.events.onConnect?.(this.playerId);
    } else {
      this.connected = false;
      this.events.onError?.({
        code: 'CONNECTION_LOST',
        message: 'Supabase Realtime is not configured yet.',
      });
    }
  }

  public createRoom(
    nickname: string,
    vehicle: VehicleId,
    paint: PaintId,
    equipment: EquipmentId,
    preferredCode?: string
  ): void {
    const code = normalizeRoomCodeInput(preferredCode ?? '');
    if (code.length !== ROOM_CODE_LENGTH) {
      this.events.onError?.({
        code: 'INVALID_CODE',
        message: 'Room codes must be 6 valid characters (excluding 0, O, I, and 1).',
      });
      return;
    }
    this.joinChannel(code, nickname, vehicle, paint, equipment, true);
  }

  public joinRoom(
    code: string,
    nickname: string,
    vehicle: VehicleId,
    paint: PaintId,
    equipment: EquipmentId
  ): void {
    const cleanCode = normalizeRoomCodeInput(code);
    if (cleanCode.length !== ROOM_CODE_LENGTH) {
      this.events.onError?.({
        code: 'INVALID_CODE',
        message: 'Room codes must be 6 letters/numbers (excluding 0, O, I, and 1).',
      });
      return;
    }
    this.joinChannel(cleanCode, nickname, vehicle, paint, equipment, false);
  }

  private async joinChannel(
    code: string,
    nickname: string,
    vehicle: VehicleId,
    paint: PaintId,
    equipment: EquipmentId,
    isCreator: boolean
  ): Promise<void> {
    const supabase = getSupabaseClient();
    if (!supabase) {
      this.events.onError?.({
        code: 'CONNECTION_LOST',
        message: 'Supabase credentials are missing.',
      });
      return;
    }

    await this.teardownChannel();

    const channelName = `flurry_room_${code}`;
    const channel = supabase.channel(channelName, {
      config: {
        broadcast: { self: false },
        presence: { key: this.playerId },
      },
    });
    this.channel = channel;

    const joinedAt = isCreator ? Date.now() - 500 : Date.now();
    this.myPresence = {
      playerId: this.playerId,
      nickname: sanitizeDriverName(nickname, DEFAULT_NICKNAME),
      selectedTruckId: vehicle,
      paint,
      equipment,
      bladeAngle: 0,
      isReady: isCreator,
      joinedAt,
      score: 0,
      clearedCells: 0,
      x: 0,
      y: 0,
      z: 17.4,
      rotationY: Math.PI / 2,
      speed: 0,
      isBladeDown: true,
      teamColor: isCreator ? 'gold' : 'blue',
    };

    this.room = {
      code,
      hostId: this.playerId,
      status: 'lobby',
      settings: { zone: 'all', weather: 'morning', gameMode: 'coop' },
      players: [],
      maxPlayers: MAX_ROOM_PLAYERS,
      matchStartedAt: null,
    };
    this.previousHostId = null;

    channel
      .on('presence', { event: 'sync' }, () => {
        this.rebuildRoomFromPresence(channel, code);
      })
      .on('broadcast', { event: 'match:started' }, ({ payload }) => {
        if (!this.room) return;
        const p = payload as { settings?: MpLobbySettings; startedAt?: number };
        if (p.settings) this.room.settings = p.settings;
        this.room.status = 'playing';
        this.room.matchStartedAt = p.startedAt ?? Date.now();
        this.events.onRoomUpdate?.({ ...this.room, players: [...this.room.players] });
        this.events.onMatchStarted?.({ ...this.room, players: [...this.room.players] });
      })
      .on('broadcast', { event: 'lobby:settings' }, ({ payload }) => {
        if (!this.room) return;
        const settings = payload as Partial<MpLobbySettings>;
        this.room.settings = { ...this.room.settings, ...settings };
        this.events.onRoomUpdate?.({ ...this.room, players: [...this.room.players] });
      })
      .on('broadcast', { event: 'player:pose' }, ({ payload }) => {
        const pose = payload as MpPlayerPose;
        if (!pose || typeof pose.id !== 'string' || pose.id === this.playerId) return;
        if (!Number.isFinite(pose.x) || !Number.isFinite(pose.z)) return;
        const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
        const bladeAngle: -1 | 0 | 1 =
          pose.bladeAngle === -1 ? -1 : pose.bladeAngle === 1 ? 1 : 0;
        this.events.onRemotePose?.({
          id: pose.id.slice(0, 64),
          x: clamp(pose.x, -120, 120),
          y: Number.isFinite(pose.y) ? clamp(pose.y as number, -10, 20) : 0,
          z: clamp(pose.z, -120, 120),
          yaw: Number.isFinite(pose.yaw) ? pose.yaw : 0,
          rotationY: Number.isFinite(pose.rotationY) ? pose.rotationY : (Number.isFinite(pose.yaw) ? pose.yaw : 0),
          speed: Number.isFinite(pose.speed) ? clamp(pose.speed, -40, 40) : 0,
          score: Number.isFinite(pose.score) ? Math.max(0, Math.round(pose.score)) : 0,
          clearedCells: Number.isFinite(pose.clearedCells) ? Math.max(0, Math.round(pose.clearedCells)) : 0,
          plowing: Boolean(pose.plowing),
          bladeAngle,
          isBladeDown: typeof pose.isBladeDown === 'boolean' ? pose.isBladeDown : true,
        });
      })
      .on('broadcast', { event: 'snow:cleared_indices' }, ({ payload }) => {
        const data = payload as { playerId?: string; teamColor?: MpTeamColor; indices?: number[] };
        if (!data || data.playerId === this.playerId || !Array.isArray(data.indices)) return;
        const clean = data.indices
          .filter((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 84 * 84)
          .slice(0, 200);
        const safeTeam: MpTeamColor | undefined =
          data.teamColor === 'gold' || data.teamColor === 'blue' ? data.teamColor : undefined;
        if (clean.length > 0) {
          this.events.onRemoteClearedIndices?.(clean, data.playerId, safeTeam);
        }
      });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        this.connected = true;
        if (this.myPresence) {
          await channel.track(this.myPresence);
        }
        this.events.onConnect?.(this.playerId);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        this.connected = false;
        this.events.onError?.({
          code: 'CONNECTION_LOST',
          message: 'Could not connect to the Supabase Realtime room channel.',
        });
      }
    });
  }

  private rebuildRoomFromPresence(channel: RealtimeChannel, code: string): void {
    const state = channel.presenceState<PresencePayload>();
    const rawPlayers: PresencePayload[] = [];
    for (const entries of Object.values(state)) {
      if (Array.isArray(entries) && entries.length > 0) {
        rawPlayers.push(entries[0]);
      }
    }

    rawPlayers.sort((a, b) => a.joinedAt - b.joinedAt || a.playerId.localeCompare(b.playerId));
    const trimmed = rawPlayers.slice(0, MAX_ROOM_PLAYERS);
    const hostId = trimmed[0]?.playerId ?? this.playerId;

    const prevHost = this.previousHostId;
    if (prevHost && prevHost !== hostId) {
      const prevName = this.room?.players.find((p) => p.id === prevHost)?.nickname ?? 'Host';
      const nextName = trimmed.find((p) => p.playerId === hostId)?.nickname ?? 'Driver';
      this.events.onHostMigrated?.({
        newHostId: hostId,
        newHostName: nextName,
        previousHostName: prevName,
      });
    }
    this.previousHostId = hostId;

    const players: MpPlayerState[] = trimmed.map((p, idx) => {
      const assignedTeam: MpTeamColor = idx % 2 === 0 ? 'gold' : 'blue';
      return {
        id: p.playerId,
        nickname: sanitizeDriverName(p.nickname, DEFAULT_NICKNAME),
        vehicle: p.selectedTruckId,
        paint: p.paint,
        equipment: p.equipment,
        ready: p.playerId === hostId ? true : Boolean(p.isReady),
        isHost: p.playerId === hostId,
        score: p.score ?? 0,
        clearedCells: p.clearedCells ?? 0,
        x: p.x ?? 0,
        y: p.y ?? 0,
        z: p.z ?? 17.4,
        yaw: p.rotationY ?? Math.PI / 2,
        rotationY: p.rotationY ?? Math.PI / 2,
        speed: p.speed ?? 0,
        bladeAngle: p.bladeAngle ?? 0,
        isBladeDown: p.isBladeDown ?? true,
        teamColor: assignedTeam,
        connected: true,
      };
    });

    const myAssigned = players.find((p) => p.id === this.playerId)?.teamColor;
    if (this.myPresence && myAssigned && this.myPresence.teamColor !== myAssigned) {
      this.myPresence.teamColor = myAssigned;
      channel.track(this.myPresence).catch(() => {});
    }

    this.room = {
      code,
      hostId,
      status: this.room?.status ?? 'lobby',
      settings: this.room?.settings ?? { zone: 'all', weather: 'morning', gameMode: 'coop' },
      players,
      maxPlayers: MAX_ROOM_PLAYERS,
      matchStartedAt: this.room?.matchStartedAt ?? null,
    };

    this.events.onRoomUpdate?.({ ...this.room, players: [...players] });
  }

  public leaveRoom(): void {
    this.teardownChannel();
    this.room = null;
    this.myPresence = null;
    this.previousHostId = null;
    this.events.onRoomUpdate?.(null);
  }

  public updateProfile(profile: {
    nickname?: string;
    vehicle?: VehicleId;
    paint?: PaintId;
    equipment?: EquipmentId;
    bladeAngle?: -1 | 0 | 1;
  }): void {
    if (!this.myPresence || !this.channel) return;
    if (profile.nickname !== undefined) this.myPresence.nickname = sanitizeDriverName(profile.nickname, DEFAULT_NICKNAME);
    if (profile.vehicle !== undefined) this.myPresence.selectedTruckId = profile.vehicle;
    if (profile.paint !== undefined) this.myPresence.paint = profile.paint;
    if (profile.equipment !== undefined) this.myPresence.equipment = profile.equipment;
    if (profile.bladeAngle !== undefined) this.myPresence.bladeAngle = profile.bladeAngle;
    this.channel.track(this.myPresence).catch(() => {});
  }

  public setReady(ready: boolean): void {
    if (!this.myPresence || !this.channel) return;
    this.myPresence.isReady = ready;
    this.channel.track(this.myPresence).catch(() => {});
  }

  public updateSettings(settings: Partial<MpLobbySettings>): void {
    if (!this.room || !this.channel) return;
    if (this.room.hostId !== this.playerId) return;
    this.room.settings = { ...this.room.settings, ...settings };
    this.channel.send({
      type: 'broadcast',
      event: 'lobby:settings',
      payload: this.room.settings,
    }).catch(() => {});
    this.events.onRoomUpdate?.({ ...this.room, players: [...this.room.players] });
  }

  public startMatch(): void {
    if (!this.room || !this.channel) return;
    if (this.room.hostId !== this.playerId) return;
    const startedAt = Date.now();
    this.room.status = 'playing';
    this.room.matchStartedAt = startedAt;
    this.channel.send({
      type: 'broadcast',
      event: 'match:started',
      payload: { settings: this.room.settings, startedAt },
    }).catch(() => {});
    this.events.onRoomUpdate?.({ ...this.room, players: [...this.room.players] });
    this.events.onMatchStarted?.({ ...this.room, players: [...this.room.players] });
  }

  public returnToLobby(): void {
    if (!this.room) return;
    this.room.status = 'lobby';
    this.room.matchStartedAt = null;
    this.events.onRoomUpdate?.({ ...this.room, players: [...this.room.players] });
  }

  public requestSnowSync(): void {
    this.channel?.send({
      type: 'broadcast',
      event: 'snow:request_sync',
      payload: { playerId: this.playerId },
    }).catch(() => {});
  }

  public sendClearedIndices(indices: number[], teamColor?: MpTeamColor): void {
    if (!this.channel || indices.length === 0) return;
    this.channel.send({
      type: 'broadcast',
      event: 'snow:cleared_indices',
      payload: {
        playerId: this.playerId,
        teamColor: teamColor ?? this.myPresence?.teamColor ?? 'gold',
        indices: indices.slice(0, 200),
      },
    }).catch(() => {});
  }

  public sendPose(pose: {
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
  }): void {
    if (!this.channel) return;
    const payload: MpPlayerPose = {
      id: this.playerId,
      x: pose.x,
      y: pose.y ?? 0,
      z: pose.z,
      yaw: pose.yaw,
      rotationY: pose.rotationY ?? pose.yaw,
      speed: pose.speed,
      score: pose.score,
      clearedCells: pose.clearedCells,
      plowing: pose.plowing,
      bladeAngle: pose.bladeAngle,
      isBladeDown: pose.isBladeDown ?? true,
    };
    this.channel.send({
      type: 'broadcast',
      event: 'player:pose',
      payload,
    }).catch(() => {});
  }

  private async teardownChannel(): Promise<void> {
    if (!this.channel) return;
    const ch = this.channel;
    this.channel = null;
    try {
      await ch.untrack();
      await ch.unsubscribe();
    } catch {
      // ignore teardown errors
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.teardownChannel();
  }
}
