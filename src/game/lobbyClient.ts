import type {
  MpClientMessage,
  MpConvoyState,
  MpErrorPayload,
  MpLobbySettings,
  MpPlayerPose,
  MpRoomSnapshot,
  MpServerMessage,
  MpSnowDelta,
  MpSnowSnapshot,
  MpTeamColor,
} from './mpTypes';
import type { EquipmentId, PaintId, VehicleId } from './types';

export interface LobbyClientEvents {
  onConnect?: (playerId: string) => void;
  onDisconnect?: () => void;
  onRoomUpdate?: (room: MpRoomSnapshot | null) => void;
  onHostMigrated?: (info: { newHostId: string; newHostName: string; previousHostName: string }) => void;
  onMatchStarted?: (room: MpRoomSnapshot) => void;
  onRemotePose?: (pose: MpPlayerPose) => void;
  onSnowSnapshot?: (snapshot: MpSnowSnapshot) => void;
  onSnowDelta?: (delta: MpSnowDelta) => void;
  onRemoteClearedIndices?: (indices: number[], playerId?: string, teamColor?: MpTeamColor) => void;
  onConvoyState?: (convoy: MpConvoyState) => void;
  onError?: (err: MpErrorPayload) => void;
}

export class LobbyClient {
  private ws: WebSocket | null = null;
  private events: LobbyClientEvents;
  private playerId: string | null = null;
  private room: MpRoomSnapshot | null = null;
  private reconnectTimer: number | null = null;
  private manuallyClosed = false;
  private reconnectAttempt = 0;
  private pendingMessages: MpClientMessage[] = [];

  constructor(events: LobbyClientEvents) {
    this.events = events;
  }

  public setEvents(events: LobbyClientEvents): void {
    this.events = events;
  }

  public getPlayerId(): string | null {
    return this.playerId;
  }

  public getTransportName(): 'relay' {
    return 'relay';
  }

  public getRoom(): MpRoomSnapshot | null {
    return this.room;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manuallyClosed = false;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws/lobby`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempt = 0;
        const queued = this.pendingMessages.splice(0, this.pendingMessages.length);
        for (const msg of queued) {
          this.send(msg);
        }
      };

      ws.onmessage = (evt) => {
        if (typeof evt.data !== 'string') return;
        let msg: MpServerMessage;
        try {
          msg = JSON.parse(evt.data) as MpServerMessage;
        } catch {
          return;
        }
        this.handleMessage(msg);
      };

      ws.onclose = () => {
        this.ws = null;
        this.events.onDisconnect?.();
        if (!this.manuallyClosed && this.room !== null) {
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        this.events.onError?.({
          code: 'CONNECTION_LOST',
          message: 'Unable to reach the multiplayer lobby server.',
        });
      };
    } catch {
      this.events.onError?.({
        code: 'CONNECTION_LOST',
        message: 'WebSocket connection failed.',
      });
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 5);
    const delay = Math.min(6000, 800 * Math.pow(1.6, this.reconnectAttempt - 1));
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manuallyClosed) {
        this.connect();
      }
    }, delay);
  }

  private handleMessage(msg: MpServerMessage): void {
    switch (msg.type) {
      case 'connected':
        this.playerId = msg.playerId;
        this.events.onConnect?.(msg.playerId);
        break;
      case 'lobby:state':
        this.room = msg.room;
        this.events.onRoomUpdate?.(msg.room);
        break;
      case 'lobby:left':
        this.room = null;
        this.events.onRoomUpdate?.(null);
        break;
      case 'lobby:host_migrated':
        this.events.onHostMigrated?.({
          newHostId: msg.newHostId,
          newHostName: msg.newHostName,
          previousHostName: msg.previousHostName,
        });
        break;
      case 'match:started':
        this.room = msg.room;
        this.events.onRoomUpdate?.(msg.room);
        this.events.onMatchStarted?.(msg.room);
        break;
      case 'match:pose':
        if (this.room) {
          const target = this.room.players.find((p) => p.id === msg.pose.id);
          if (target) {
            target.x = msg.pose.x;
            target.z = msg.pose.z;
            target.yaw = msg.pose.yaw;
            target.speed = msg.pose.speed;
            target.score = msg.pose.score;
            target.clearedCells = msg.pose.clearedCells;
          }
        }
        this.events.onRemotePose?.(msg.pose);
        break;
      case 'snow:snapshot':
        this.events.onSnowSnapshot?.(msg.snapshot);
        break;
      case 'snow:delta':
        this.events.onSnowDelta?.(msg.delta);
        break;
      case 'snow:cleared_indices':
        this.events.onRemoteClearedIndices?.(msg.indices, msg.playerId, msg.teamColor);
        break;
      case 'convoy:state':
        this.events.onConvoyState?.(msg.convoy);
        break;
      case 'error':
        this.events.onError?.(msg.error);
        break;
    }
  }

  private send(msg: MpClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (!this.manuallyClosed) {
      this.pendingMessages.push(msg);
      this.connect();
    }
  }

  public createRoom(
    nickname: string,
    vehicle: VehicleId,
    paint: PaintId,
    equipment: EquipmentId,
    preferredCode?: string
  ): void {
    this.send({ type: 'lobby:create', nickname, vehicle, paint, equipment, preferredCode });
  }

  public joinRoom(
    code: string,
    nickname: string,
    vehicle: VehicleId,
    paint: PaintId,
    equipment: EquipmentId
  ): void {
    this.send({ type: 'lobby:join', code, nickname, vehicle, paint, equipment });
  }

  public leaveRoom(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'lobby:leave' });
    } else {
      this.room = null;
      this.events.onRoomUpdate?.(null);
    }
  }

  public updateProfile(profile: {
    nickname?: string;
    vehicle?: VehicleId;
    paint?: PaintId;
    equipment?: EquipmentId;
    bladeAngle?: -1 | 0 | 1;
  }): void {
    this.send({ type: 'lobby:profile', ...profile });
  }

  public setReady(ready: boolean): void {
    this.send({ type: 'lobby:ready', ready });
  }

  public updateSettings(settings: Partial<MpLobbySettings>): void {
    this.send({ type: 'lobby:settings', settings });
  }

  public startMatch(): void {
    this.send({ type: 'lobby:start' });
  }

  public returnToLobby(): void {
    this.send({ type: 'lobby:return' });
  }

  public requestSnowSync(): void {
    this.send({ type: 'snow:request_sync' });
  }

  public sendClearedIndices(indices: number[], teamColor?: MpTeamColor): void {
    if (indices.length === 0) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({ type: 'snow:cleared_indices', indices: indices.slice(0, 200), teamColor })
      );
    }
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
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: 'match:pose', ...pose }));
    }
  }

  public dispose(): void {
    this.manuallyClosed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.pendingMessages = [];
  }
}
