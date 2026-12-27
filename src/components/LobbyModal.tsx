import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Crown,
  LogOut,
  Play,
  RefreshCw,
  Users,
  X,
} from 'lucide-react';
import {
  EQUIPMENT_DEFS,
  getEquipmentDef,
  getPaintDef,
  getVehicleDef,
  PAINT_DEFS,
  VEHICLE_DEFS,
  WEATHER_DEFS,
} from '../game/config';
import {
  generateRoomCode,
  MP_TEAM_COLORS,
  normalizeRoomCodeInput,
  ROOM_CODE_LENGTH,
  type MpErrorPayload,
  type MpGameMode,
  type MpLobbySettings,
  type MpRoomSnapshot,
} from '../game/mpTypes';
import {
  DEFAULT_NICKNAME,
  MAX_NICKNAME_LENGTH,
  sanitizeDriverName,
} from '../game/nickname';
import type { ContractZoneId, EquipmentId, PaintId, VehicleId, WeatherId } from '../game/types';

interface LobbyModalProps {
  connected: boolean;
  transportName: 'supabase' | 'relay';
  playerId: string | null;
  room: MpRoomSnapshot | null;
  error: MpErrorPayload | null;
  notice: string | null;
  defaultNickname: string;
  defaultVehicle: VehicleId;
  defaultPaint: PaintId;
  defaultEquipment: EquipmentId;
  unlockedVehicles: VehicleId[];
  unlockedPaints: PaintId[];
  unlockedEquipment: EquipmentId[];
  onCreateRoom: (
    nickname: string,
    vehicle: VehicleId,
    paint: PaintId,
    equipment: EquipmentId,
    preferredCode?: string
  ) => void;
  onJoinRoom: (code: string, nickname: string, vehicle: VehicleId, paint: PaintId, equipment: EquipmentId) => void;
  onLeaveRoom: () => void;
  onUpdateProfile: (profile: {
    nickname?: string;
    vehicle?: VehicleId;
    paint?: PaintId;
    equipment?: EquipmentId;
    bladeAngle?: -1 | 0 | 1;
  }) => void;
  onToggleReady: (ready: boolean) => void;
  onUpdateSettings: (settings: Partial<MpLobbySettings>) => void;
  onStartMatch: () => void;
  onClearError: () => void;
  onClose: () => void;
}

const ZONE_OPTIONS: { id: ContractZoneId; label: string }[] = [
  { id: 'all', label: 'Full Town' },
  { id: 'driveways', label: 'Driveways' },
  { id: 'square', label: 'Town Square' },
  { id: 'highway', label: 'Highway Loop' },
];

const WEATHER_OPTIONS: WeatherId[] = ['morning', 'dusk', 'blizzard', 'night_ice'];

const MODE_OPTIONS: { id: MpGameMode; label: string; desc: string }[] = [
  {
    id: 'coop',
    label: 'Co-op Storm Rush',
    desc: 'Team vs 3:00 clock · 90% goal · Convoy 1.5x cash',
  },
  {
    id: 'turf_war',
    label: 'Snow Turf War',
    desc: 'Gold vs Blue · 3:00 rush · Winner cash & XP bonus',
  },
];

const BLADE_ANGLE_OPTIONS: { value: -1 | 0 | 1; label: string; short: string }[] = [
  { value: -1, label: 'Z Left', short: 'Left' },
  { value: 0, label: 'X Center', short: 'Center' },
  { value: 1, label: 'C Right', short: 'Right' },
];

export function LobbyModal({
  connected,
  transportName,
  playerId,
  room,
  error,
  notice,
  defaultNickname,
  defaultVehicle,
  defaultPaint,
  defaultEquipment,
  unlockedVehicles,
  unlockedPaints,
  unlockedEquipment,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUpdateProfile,
  onToggleReady,
  onUpdateSettings,
  onStartMatch,
  onClearError,
  onClose,
}: LobbyModalProps) {
  const [activeTab, setActiveTab] = useState<'host' | 'join'>('host');
  const [hostCode, setHostCode] = useState(() => generateRoomCode());
  const [nickname, setNickname] = useState(() =>
    sanitizeDriverName(defaultNickname, DEFAULT_NICKNAME)
  );
  const [joinCode, setJoinCode] = useState('');

  useEffect(() => {
    setNickname(sanitizeDriverName(defaultNickname, DEFAULT_NICKNAME));
  }, [defaultNickname]);
  const [vehicle, setVehicle] = useState<VehicleId>(defaultVehicle);
  const [paint, setPaint] = useState<PaintId>(defaultPaint);
  const [equipment, setEquipment] = useState<EquipmentId>(defaultEquipment);
  const [bladeAngle, setBladeAngle] = useState<-1 | 0 | 1>(0);
  const [copied, setCopied] = useState(false);

  const me = room?.players.find((p) => p.id === playerId) ?? null;
  const isHost = Boolean(me?.isHost);
  const allReady = room
    ? room.players.every((p) => p.isHost || p.ready)
    : false;

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleCopyCode = () => {
    if (!room) return;
    copyText(room.code);
  };

  const handleCopyHostCode = () => {
    copyText(hostCode);
  };

  const handleRegenerateHostCode = () => {
    setHostCode(generateRoomCode());
    setCopied(false);
  };

  const handleVehicleChange = (next: VehicleId) => {
    setVehicle(next);
    if (room) onUpdateProfile({ vehicle: next });
  };

  const handlePaintChange = (next: PaintId) => {
    setPaint(next);
    if (room) onUpdateProfile({ paint: next });
  };

  const handleEquipmentChange = (next: EquipmentId) => {
    setEquipment(next);
    if (room) onUpdateProfile({ equipment: next });
  };

  const handleBladeAngleChange = (next: -1 | 0 | 1) => {
    setBladeAngle(next);
    if (room) onUpdateProfile({ bladeAngle: next });
  };

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0f1a26]/72 p-4">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#182636] text-[#f3f7fb] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <Users className="h-5 w-5 text-[#ffd166] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-bold leading-tight text-white">
                {room ? 'Multiplayer Lobby' : 'Room-Code Multiplayer'}
              </h2>
              <p className="text-xs font-medium text-[#9fb9d3]">
                {connected
                  ? room
                    ? `${room.players.length}/${room.maxPlayers} drivers · ${
                        transportName === 'supabase'
                          ? `Supabase Realtime · flurry_room_${room.code}`
                          : 'Built-in Live Relay'
                      }`
                    : transportName === 'supabase'
                      ? 'Supabase Realtime · Host or join a 6-character room'
                      : 'Built-in Live Relay · Host or join a 6-character room'
                  : 'Connecting to lobby server...'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {room && (
              <button
                type="button"
                onClick={handleCopyCode}
                className="flex items-center gap-1.5 rounded-lg border border-[#ffd166]/45 bg-[#2a3f56] px-3 py-1.5 text-sm font-extrabold tracking-widest text-[#ffd166] hover:bg-[#344e6b] tabular-nums"
              >
                <span>{room.code}</span>
                {copied ? <Check className="h-3.5 w-3.5 text-[#4fd1a5]" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close multiplayer lobby"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Error & Host Migration Banners */}
        {error && (
          <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#401f1b] px-5 py-2.5 text-xs font-semibold text-[#ffd2c7]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff8a75]" />
              <span>{error.message}</span>
            </div>
            <button
              type="button"
              onClick={onClearError}
              className="text-[#ffd2c7] hover:text-white underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {notice && (
          <div className="border-b border-white/10 bg-[#17332c] px-5 py-2 text-xs font-bold text-[#9cf2d5]">
            {notice}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {!room ? (
            <div className="space-y-4">
              {/* Two-tab switcher: Host Room / Join Room */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-[#152231] p-1">
                <button
                  type="button"
                  onClick={() => {
                    onClearError();
                    setActiveTab('host');
                  }}
                  className={`rounded-lg py-2.5 text-sm font-extrabold transition-colors ${
                    activeTab === 'host'
                      ? 'bg-[#c93a2b] text-white'
                      : 'text-[#a7c2dc] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  Host Room
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearError();
                    setActiveTab('join');
                  }}
                  className={`rounded-lg py-2.5 text-sm font-extrabold transition-colors ${
                    activeTab === 'join'
                      ? 'bg-[#f3b644] text-[#182636]'
                      : 'text-[#a7c2dc] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  Join Room
                </button>
              </div>

              {activeTab === 'host' ? (
                <div className="space-y-4 rounded-xl border border-white/10 bg-[#203247] p-5">
                  <div className="flex flex-col gap-3 rounded-xl border border-[#ffd166]/35 bg-[#152231] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#9fb9d3]">
                        Room Code
                      </div>
                      <div className="mt-1 font-mono text-2xl font-extrabold tracking-[0.28em] text-[#ffd166] tabular-nums">
                        {hostCode}
                      </div>
                      <div className="mt-1 text-[11px] text-[#8aa6c2]">
                        {transportName === 'supabase'
                          ? `Channel: flurry_room_${hostCode}`
                          : `Share this 6-character code (no 0, O, I, or 1)`}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleCopyHostCode}
                        className="flex items-center gap-1.5 rounded-lg border border-[#ffd166]/45 bg-[#2a3f56] px-3 py-2 text-xs font-extrabold text-[#ffd166] hover:bg-[#344e6b]"
                      >
                        {copied ? <Check className="h-3.5 w-3.5 text-[#4fd1a5]" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copied ? 'Copied' : 'Copy Code'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRegenerateHostCode}
                        aria-label="Generate a new room code"
                        title="Generate new code"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#203247] text-[#cfe0f0] hover:bg-[#2a3f56] hover:text-white"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-[#a9c4de]" htmlFor="mp-host-nickname">
                        Your Nickname
                      </label>
                      <input
                        id="mp-host-nickname"
                        type="text"
                        maxLength={MAX_NICKNAME_LENGTH}
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value)}
                        placeholder={DEFAULT_NICKNAME}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#152231] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-[#ffd166]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#a9c4de]" htmlFor="mp-host-vehicle">
                        Starting Plow Truck
                      </label>
                      <select
                        id="mp-host-vehicle"
                        value={vehicle}
                        onChange={(e) => handleVehicleChange(e.target.value as VehicleId)}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#152231] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-[#ffd166]"
                      >
                        {VEHICLE_DEFS.map((v) => {
                          const unlocked = unlockedVehicles.includes(v.id);
                          return (
                            <option key={v.id} value={v.id} disabled={!unlocked}>
                              {v.name} ({unlocked ? v.tierLabel : 'Unlock in Garage'})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-bold text-[#a9c4de]">Paint Color</span>
                    <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {PAINT_DEFS.map((p) => {
                        const unlocked = unlockedPaints.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={!unlocked}
                            title={unlocked ? p.name : 'Unlock in Garage'}
                            onClick={() => handlePaintChange(p.id)}
                            className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-bold ${
                              !unlocked
                                ? 'cursor-not-allowed border-white/5 bg-[#131e2a] text-[#6d859f]'
                                : paint === p.id
                                  ? 'border-[#ffd166] bg-[#2c445f] text-white'
                                  : 'border-white/10 bg-[#182738] text-[#cfe0f0] hover:bg-[#22354a]'
                            }`}
                          >
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-white/40 shrink-0"
                              style={{ backgroundColor: p.primary, opacity: unlocked ? 1 : 0.45 }}
                            />
                            <span className="truncate">{unlocked ? p.name : `${p.name} (Locked)`}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => {
                      onClearError();
                      onCreateRoom(
                        sanitizeDriverName(nickname, DEFAULT_NICKNAME),
                        vehicle,
                        paint,
                        equipment,
                        hostCode
                      );
                    }}
                    className="w-full rounded-xl bg-[#c93a2b] px-4 py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#b53224] disabled:opacity-50"
                  >
                    Create &amp; Enter Lobby
                  </button>
                </div>
              ) : (
                <div className="space-y-4 rounded-xl border border-white/10 bg-[#203247] p-5">
                  <div>
                    <label className="block text-xs font-bold text-[#a9c4de]" htmlFor="mp-room-code">
                      Enter 6-Character Room Code
                    </label>
                    <input
                      id="mp-room-code"
                      type="text"
                      maxLength={ROOM_CODE_LENGTH}
                      value={joinCode}
                      onChange={(e) => setJoinCode(normalizeRoomCodeInput(e.target.value))}
                      placeholder="K7M4PR"
                      className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#152231] px-3 py-3 text-center font-mono text-2xl font-extrabold tracking-[0.28em] text-[#ffd166] uppercase outline-none focus:border-[#ffd166]"
                    />
                    <p className="mt-1.5 text-[11px] text-[#9fb9d3]">
                      {transportName === 'supabase'
                        ? `Joins Supabase channel flurry_room_${joinCode || 'XXXXXX'} · Skips 0, O, I, 1.`
                        : '6 characters · Ambiguous letters/digits (0, O, I, 1) are automatically skipped.'}
                    </p>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-bold text-[#a9c4de]" htmlFor="mp-join-nickname">
                        Your Nickname
                      </label>
                      <input
                        id="mp-join-nickname"
                        type="text"
                        maxLength={MAX_NICKNAME_LENGTH}
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value)}
                        placeholder={DEFAULT_NICKNAME}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#152231] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-[#ffd166]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#a9c4de]" htmlFor="mp-vehicle">
                        Starting Plow Truck
                      </label>
                      <select
                        id="mp-vehicle"
                        value={vehicle}
                        onChange={(e) => handleVehicleChange(e.target.value as VehicleId)}
                        className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#152231] px-3 py-2 text-sm font-semibold text-white outline-none focus:border-[#ffd166]"
                      >
                        {VEHICLE_DEFS.map((v) => {
                          const unlocked = unlockedVehicles.includes(v.id);
                          return (
                            <option key={v.id} value={v.id} disabled={!unlocked}>
                              {v.name} ({unlocked ? v.tierLabel : 'Unlock in Garage'})
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!connected || joinCode.length !== ROOM_CODE_LENGTH}
                    onClick={() => {
                      onClearError();
                      onJoinRoom(
                        joinCode,
                        sanitizeDriverName(nickname, DEFAULT_NICKNAME),
                        vehicle,
                        paint,
                        equipment
                      );
                    }}
                    className="w-full rounded-xl bg-[#f3b644] px-4 py-3 text-sm font-extrabold text-[#182636] transition-colors hover:bg-[#ffca63] disabled:opacity-45"
                  >
                    Join Room
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-5">
              {/* Roster + Loadout */}
              <div className="lg:col-span-3 space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-bold tracking-wide text-[#9fb9d3]">
                    Drivers ({room.players.length}/{room.maxPlayers})
                  </div>
                  {room.players.map((p) => {
                    const pPaint = getPaintDef(p.paint);
                    const pVeh = getVehicleDef(p.vehicle);
                    const pEq = getEquipmentDef(p.equipment);
                    const angleLabel =
                      p.bladeAngle === -1 ? 'Blade Left' : p.bladeAngle === 1 ? 'Blade Right' : 'Blade Center';
                    const isSelf = p.id === playerId;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                          isSelf
                            ? 'border-[#ffd166]/65 bg-[#263d57]'
                            : 'border-white/10 bg-[#203247]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="h-5 w-5 shrink-0 rounded-full border-2 border-white/60"
                            style={{ backgroundColor: pPaint.primary }}
                            title={pPaint.name}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-white truncate">
                                {p.nickname}
                                {isSelf ? ' (You)' : ''}
                              </span>
                              {p.isHost && (
                                <Crown className="h-3.5 w-3.5 shrink-0 text-[#ffd166]" aria-label="Host" />
                              )}
                            </div>
                            <div className="text-[11px] text-[#9fb9d3] truncate">
                              {pVeh.name} · {pEq.name} · {angleLabel}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {room.settings.gameMode === 'turf_war' && p.teamColor && (
                            <span
                              className="rounded-md border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                              style={{
                                borderColor: MP_TEAM_COLORS[p.teamColor].border,
                                backgroundColor: MP_TEAM_COLORS[p.teamColor].softBg,
                                color: MP_TEAM_COLORS[p.teamColor].text,
                              }}
                            >
                              {MP_TEAM_COLORS[p.teamColor].label}
                            </span>
                          )}
                          <span
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-extrabold ${
                              p.isHost
                                ? 'bg-[#3b3420] text-[#ffd166]'
                                : p.ready
                                  ? 'bg-[#173f33] text-[#4fd1a5]'
                                  : 'bg-[#2c3f56] text-[#a7c2dc]'
                            }`}
                          >
                            {p.isHost ? 'Host' : p.ready ? 'Ready' : 'Waiting'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Local player loadout sync */}
                <div className="rounded-xl border border-white/10 bg-[#203247] p-3.5 space-y-3">
                  <div className="text-xs font-bold tracking-wide text-[#9fb9d3]">
                    Your Truck Loadout
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      aria-label="Select vehicle"
                      value={me?.vehicle ?? vehicle}
                      onChange={(e) => handleVehicleChange(e.target.value as VehicleId)}
                      className="rounded-lg border border-white/15 bg-[#152231] px-2.5 py-2 text-xs font-semibold text-white outline-none focus:border-[#ffd166]"
                    >
                      {VEHICLE_DEFS.map((v) => {
                        const unlocked = unlockedVehicles.includes(v.id);
                        return (
                          <option key={v.id} value={v.id} disabled={!unlocked}>
                            {unlocked ? v.name : `${v.name} (Locked)`}
                          </option>
                        );
                      })}
                    </select>
                    <select
                      aria-label="Select plow attachment"
                      value={me?.equipment ?? equipment}
                      onChange={(e) => handleEquipmentChange(e.target.value as EquipmentId)}
                      className="rounded-lg border border-white/15 bg-[#152231] px-2.5 py-2 text-xs font-semibold text-white outline-none focus:border-[#ffd166]"
                    >
                      {EQUIPMENT_DEFS.map((eq) => {
                        const unlocked = unlockedEquipment.includes(eq.id);
                        return (
                          <option key={eq.id} value={eq.id} disabled={!unlocked}>
                            {unlocked ? eq.name : `${eq.name} (Locked)`}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <span className="block text-[11px] font-bold text-[#9fb9d3]">Blade Angle</span>
                    <div className="mt-1 grid grid-cols-3 gap-2">
                      {BLADE_ANGLE_OPTIONS.map((opt) => {
                        const active = (me?.bladeAngle ?? bladeAngle) === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleBladeAngleChange(opt.value)}
                            className={`rounded-lg border py-1.5 text-[11px] font-bold transition-colors ${
                              active
                                ? 'border-[#ffd166] bg-[#2d4663] text-white'
                                : 'border-white/10 bg-[#152231] text-[#b9d0e6] hover:bg-[#1f3146]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {PAINT_DEFS.map((p) => {
                      const unlocked = unlockedPaints.includes(p.id);
                      const active = (me?.paint ?? paint) === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={!unlocked}
                          title={unlocked ? p.name : 'Unlock in Garage'}
                          onClick={() => handlePaintChange(p.id)}
                          className={`flex items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-bold ${
                            !unlocked
                              ? 'cursor-not-allowed border-white/5 bg-[#121c28] text-[#6d859f]'
                              : active
                                ? 'border-[#ffd166] bg-[#2d4663] text-white'
                                : 'border-white/10 bg-[#152231] text-[#b9d0e6]'
                          }`}
                        >
                          <span
                            className="h-3 w-3 rounded-full border border-white/40 shrink-0"
                            style={{ backgroundColor: p.primary, opacity: unlocked ? 1 : 0.45 }}
                          />
                          <span className="truncate hidden sm:inline">{p.name.split(' ')[0]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Host Controls */}
              <div className="lg:col-span-2 flex flex-col justify-between gap-4 rounded-xl border border-white/10 bg-[#203247] p-4">
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold tracking-wide text-[#ffd166]">
                      Match Settings
                    </span>
                    <span className="text-[11px] font-semibold text-[#9fb9d3]">
                      {isHost ? 'You control' : 'Host controls'}
                    </span>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#a9c4de]">Game Mode</label>
                    <div className="mt-1 grid gap-1.5">
                      {MODE_OPTIONS.map((m) => {
                        const active = room.settings.gameMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            disabled={!isHost}
                            onClick={() => onUpdateSettings({ gameMode: m.id })}
                            className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                              active
                                ? 'border-[#ffd166] bg-[#2c445f] text-white'
                                : 'border-white/10 bg-[#152231] text-[#a7c2dc]'
                            } ${!isHost ? 'cursor-default opacity-85' : 'hover:bg-[#273d57]'}`}
                          >
                            <span className="text-xs font-bold">{m.label}</span>
                            <span className="text-[10px] text-[#9fb9d3]">{m.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#a9c4de]" htmlFor="mp-zone">
                      Map / Zone
                    </label>
                    <select
                      id="mp-zone"
                      disabled={!isHost}
                      value={room.settings.zone}
                      onChange={(e) => onUpdateSettings({ zone: e.target.value as ContractZoneId })}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#152231] px-2.5 py-2 text-xs font-semibold text-white outline-none disabled:opacity-75"
                    >
                      {ZONE_OPTIONS.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#a9c4de]" htmlFor="mp-weather">
                      Weather Intensity
                    </label>
                    <select
                      id="mp-weather"
                      disabled={!isHost}
                      value={room.settings.weather}
                      onChange={(e) => onUpdateSettings({ weather: e.target.value as WeatherId })}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#152231] px-2.5 py-2 text-xs font-semibold text-white outline-none disabled:opacity-75"
                    >
                      {WEATHER_OPTIONS.map((wid) => (
                        <option key={wid} value={wid}>
                          {WEATHER_DEFS[wid].name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  {isHost ? (
                    <button
                      type="button"
                      disabled={!allReady}
                      onClick={onStartMatch}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#c93a2b] px-4 py-3 text-sm font-extrabold text-white hover:bg-[#b53224] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Play className="h-4 w-4" />
                      <span>{allReady ? 'Start Match' : 'Waiting for Ready...'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onToggleReady(!(me?.ready ?? false))}
                      className={`w-full rounded-xl px-4 py-3 text-sm font-extrabold transition-colors ${
                        me?.ready
                          ? 'bg-[#4fd1a5] text-[#112620] hover:bg-[#6ae2b9]'
                          : 'bg-[#f3b644] text-[#182636] hover:bg-[#ffca63]'
                      }`}
                    >
                      {me?.ready ? 'Ready! (Click to Unready)' : 'Mark Ready'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/8 px-3 py-2 text-xs font-bold text-[#c9daec] hover:bg-white/15"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Leave Lobby</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
