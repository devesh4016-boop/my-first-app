import { useEffect, useRef } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Coins,
  Eye,
  Lightbulb,
  Pause,
  ShieldAlert,
  ShoppingBag,
  Snowflake,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { getPaintDef, MAX_GAME_LEVEL } from '../game/config';
import type { MpRoomSnapshot } from '../game/mpTypes';
import type { BladeAngleMode, HudSnapshot } from '../game/types';

interface HudOverlayProps {
  snap: HudSnapshot;
  isOnline: boolean;
  mpRoom: MpRoomSnapshot | null;
  mpPlayerId: string | null;
  onAttachMinimap: (canvas: HTMLCanvasElement | null) => void;
  onOpenShop: () => void;
  onOpenLobby: () => void;
  onPause: () => void;
  onToggleMute: () => void;
  onSetBladeAngle: (angle: BladeAngleMode) => void;
  onToggleBladeLift: () => void;
  onToggleHeadlights: () => void;
  onToggleCamera: () => void;
}

export function HudOverlay({
  snap,
  isOnline,
  mpRoom,
  mpPlayerId,
  onAttachMinimap,
  onOpenShop,
  onOpenLobby,
  onPause,
  onToggleMute,
  onSetBladeAngle,
  onToggleBladeLift,
  onToggleHeadlights,
  onToggleCamera,
}: HudOverlayProps) {
  const miniRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    onAttachMinimap(miniRef.current);
    return () => onAttachMinimap(null);
  }, [onAttachMinimap]);

  const mins = Math.floor(snap.timeLeft / 60);
  const secs = Math.floor(snap.timeLeft % 60);
  const timeStr = `${mins}:${secs.toString().padStart(2, '0')}`;
  const lowTime = snap.timeLeft <= 20;
  const pctFill = Math.min(100, Math.max(0, (snap.clearedPct / Math.max(1, snap.targetPct)) * 100));
  const hpFill = Math.min(100, Math.max(0, (snap.health / Math.max(1, snap.maxHealth)) * 100));
  const fuelFill = Math.min(100, Math.max(0, (snap.fuel / Math.max(1, snap.maxFuel)) * 100));
  const lowFuel = fuelFill <= 22;

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Objective, Hull, Fuel (left) + Coins & Controls (right) */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5 rounded-xl border border-[#ffffff]/18 bg-[#182636]/92 px-4 py-3 text-[#f3f7fb] shadow-lg min-w-[258px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-xs font-bold tracking-wide text-[#a7c2dc] truncate">
              {snap.activeContractId
                ? `${snap.activeZoneLabel} · ${snap.dayTitle}`
                : `Lv.${snap.day}/${MAX_GAME_LEVEL} · ${snap.dayTitle}`}
            </span>
            <span
              className={`text-sm font-extrabold tabular-nums shrink-0 ${
                lowTime ? 'text-[#ff7b6b]' : 'text-[#ffe08a]'
              }`}
            >
              {timeStr}
            </span>
          </div>

          <div className="text-[11px] font-semibold text-[#8bb4db]">
            {snap.weatherName} · {snap.activeZoneLabel}
          </div>

          <div className="flex items-center gap-2.5 pt-0.5">
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#2c3f56]">
              <div
                className="h-full rounded-full transition-transform duration-150 ease-out origin-left"
                style={{
                  transform: `scaleX(${pctFill / 100})`,
                  backgroundColor: snap.clearedPct >= snap.targetPct ? '#4fd1a5' : '#f3b644',
                }}
              />
            </div>
            <span className="text-xs font-extrabold tabular-nums text-white min-w-[58px] text-right">
              {snap.clearedPct}% / {snap.targetPct}%
            </span>
          </div>

          {/* Hull Integrity bar */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-[#a7c2dc] min-w-[28px]">Hull</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#2c3f56]">
              <div
                className="h-full rounded-full transition-transform duration-150 ease-out origin-left"
                style={{
                  transform: `scaleX(${hpFill / 100})`,
                  backgroundColor:
                    hpFill <= 30 ? '#ff6b57' : hpFill <= 60 ? '#f3b644' : '#58d69f',
                }}
              />
            </div>
            <span
              className={`text-[11px] font-extrabold tabular-nums min-w-[46px] text-right ${
                snap.isLimpMode ? 'text-[#ff7b6b]' : 'text-[#dbe8f5]'
              }`}
            >
              {snap.health}/{snap.maxHealth}
            </span>
          </div>

          {/* Diesel Fuel Tank bar */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold text-[#a7c2dc] min-w-[28px]">Fuel</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#2c3f56]">
              <div
                className="h-full rounded-full transition-transform duration-150 ease-out origin-left"
                style={{
                  transform: `scaleX(${fuelFill / 100})`,
                  backgroundColor: lowFuel ? '#ff6b57' : '#65a8e6',
                }}
              />
            </div>
            <span
              className={`text-[11px] font-extrabold tabular-nums min-w-[46px] text-right ${
                lowFuel ? 'text-[#ff8a7a]' : 'text-[#dbe8f5]'
              }`}
            >
              {snap.fuel}/{snap.maxFuel}
            </span>
          </div>

          {snap.isLimpMode && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#ff8f80]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>Limp Mode — Repair at Bay or Garage (E)</span>
            </div>
          )}
          {snap.onBlackIce && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#7dd3fc]">
              <Snowflake className="h-3.5 w-3.5 shrink-0" />
              <span>Black Ice — Low Traction</span>
            </div>
          )}
          {snap.onCompactedCrust && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#b8d4f0]">
              <Snowflake className="h-3.5 w-3.5 shrink-0" />
              <span>Packed Crust — Salt or Heavy Blade</span>
            </div>
          )}
          {snap.convoyActive && (
            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#ffd166]">
              <Users className="h-3.5 w-3.5 shrink-0" />
              <span>Convoy ×1.5 Cash ({snap.convoyCount} trucks)</span>
            </div>
          )}
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-[#ffffff]/18 bg-[#182636]/90 px-3.5 py-2.5 text-[#ffd166] shadow-lg">
              <Coins className="h-4 w-4 shrink-0" />
              <span className="text-base font-extrabold tabular-nums text-white">
                {snap.coins.toLocaleString()}
              </span>
            </div>

            <button
              type="button"
              disabled={!isOnline && !mpRoom}
              title={!isOnline && !mpRoom ? 'Requires Internet' : 'Open multiplayer lobby'}
              onClick={onOpenLobby}
              className={`pointer-events-auto flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-sm font-bold shadow-lg transition-colors whitespace-nowrap ${
                !isOnline && !mpRoom
                  ? 'cursor-not-allowed border-white/10 bg-[#253342]/80 text-[#8da2b8]'
                  : 'border-white/18 bg-[#182636]/90 text-[#ffd166] hover:bg-[#24384e]'
              }`}
            >
              {!isOnline && !mpRoom ? (
                <WifiOff className="h-4 w-4" />
              ) : (
                <Users className="h-4 w-4" />
              )}
              <span>{mpRoom ? mpRoom.code : 'Lobby'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={snap.save.muted ? 'Unmute audio' : 'Mute audio'}
              title={snap.save.muted ? 'Sound Off (M)' : 'Sound On (M)'}
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#ffffff]/18 bg-[#182636]/90 text-[#f3f7fb] shadow-lg transition-colors hover:bg-[#24384e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {snap.save.muted ? <VolumeX className="h-4 w-4 text-[#ff9f92]" /> : <Volume2 className="h-4 w-4 text-[#86efac]" />}
            </button>

            <button
              type="button"
              onClick={onOpenShop}
              className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-[#f3b644]/40 bg-[#c93a2b] px-3.5 py-2.5 text-sm font-bold text-white shadow-lg transition-colors hover:bg-[#b53224] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white whitespace-nowrap"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>
                Garage{snap.activeBadgeAlerts > 0 ? ` (${snap.activeBadgeAlerts})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={onPause}
              aria-label="Pause game"
              className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#ffffff]/18 bg-[#182636]/90 text-[#f3f7fb] shadow-lg transition-colors hover:bg-[#24384e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Pause className="h-4 w-4" />
            </button>
          </div>

          {mpRoom && mpRoom.status === 'playing' && (
            <div className="w-[210px] rounded-xl border border-white/15 bg-[#182636]/90 px-3 py-2 text-xs text-white shadow-lg">
              <div className="mb-1 flex items-center justify-between text-[10px] font-bold tracking-wide text-[#ffd166]">
                <span>{mpRoom.settings.gameMode === 'turf_war' ? 'Turf War' : 'Co-op Crew'}</span>
                <span>{mpRoom.code}</span>
              </div>
              <div className="space-y-1">
                {[...mpRoom.players]
                  .sort((a, b) => b.score - a.score)
                  .map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-2 tabular-nums">
                      <span className="flex items-center gap-1.5 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: getPaintDef(p.paint).primary }}
                        />
                        <span className={p.id === mpPlayerId ? 'font-extrabold text-[#ffd166]' : 'text-[#dbe8f5]'}>
                          {p.nickname}
                        </span>
                      </span>
                      <span className="font-bold text-white shrink-0">
                        {p.score.toLocaleString()}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Service Bay Auto-Top-Up Progress Bar */}
      {snap.serviceActive && (
        <div className="pointer-events-none absolute left-1/2 bottom-20 -translate-x-1/2 w-[260px] rounded-xl border border-[#22c55e]/60 bg-[#10261c]/94 px-4 py-2.5 text-white shadow-xl">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="text-[#86efac]">Service Bay · Refill &amp; Repair</span>
            <span className="tabular-nums text-[#ffd166]">
              {snap.serviceCostEstimate > 0 ? `-$${snap.serviceCostEstimate}` : 'Free'}
            </span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[#1e3d2f]">
            <div
              className="h-full rounded-full bg-[#22c55e] origin-left transition-transform duration-75"
              style={{ transform: `scaleX(${Math.max(0, Math.min(1, snap.serviceProgress))})` }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[10px] font-semibold text-[#a7f3d0] tabular-nums">
            <span>{Math.round(snap.serviceProgress * 100)}%</span>
            <span>Fuel &amp; Hull</span>
          </div>
        </div>
      )}

      {/* Live Multiplayer Mode Banner: Snow Turf War Split Bar OR Co-op Convoy 1.5x Cash */}
      {snap.mpMode === 'turf_war' && (
        <div className="pointer-events-none absolute left-1/2 top-4 -translate-x-1/2 w-[300px] sm:w-[340px] rounded-xl border border-white/20 bg-[#14202e]/94 px-4 py-2 text-white shadow-xl">
          <div className="flex items-center justify-between text-[11px] font-extrabold tabular-nums">
            <span className="text-[#facc15]">Gold: {snap.mpGoldPct}%</span>
            <span className={`font-mono ${lowTime ? 'text-[#ff7b6b]' : 'text-[#dbe8f5]'}`}>
              {timeStr}
            </span>
            <span className="text-[#38bdf8]">Blue: {snap.mpBluePct}%</span>
          </div>
          <div className="mt-1.5 flex h-2.5 w-full overflow-hidden rounded-full bg-[#243447]">
            <div
              className="h-full bg-[#facc15] transition-all duration-150"
              style={{
                width: `${
                  snap.mpGoldPct + snap.mpBluePct > 0
                    ? (snap.mpGoldPct / (snap.mpGoldPct + snap.mpBluePct)) * 100
                    : 50
                }%`,
              }}
            />
            <div
              className="h-full bg-[#38bdf8] transition-all duration-150"
              style={{
                width: `${
                  snap.mpGoldPct + snap.mpBluePct > 0
                    ? (snap.mpBluePct / (snap.mpGoldPct + snap.mpBluePct)) * 100
                    : 50
                }%`,
              }}
            />
          </div>
        </div>
      )}

      {snap.convoyActive && (
        <div className="pointer-events-none absolute left-1/2 top-16 -translate-x-1/2">
          <div className="flex items-center gap-2 rounded-xl border border-[#ffd166]/80 bg-[#3d2d0d]/95 px-4 py-1.5 text-sm font-extrabold tracking-wide text-[#ffe599] shadow-xl animate-pulse whitespace-nowrap">
            <Users className="h-4 w-4 text-[#ffd166]" />
            <span>CONVOY 1.5x CASH!</span>
          </div>
        </div>
      )}

      {/* Transient Top-Center Event Toast */}
      {snap.toast && (
        <div
          className={`pointer-events-none absolute left-1/2 -translate-x-1/2 ${
            snap.convoyActive ? 'top-28' : snap.mpMode === 'turf_war' ? 'top-20' : 'top-24'
          }`}
        >
          <div
            key={snap.toast.id}
            className={`rounded-xl border px-4 py-2 text-sm font-extrabold shadow-lg whitespace-nowrap ${
              snap.toast.tone === 'gold'
                ? 'border-[#ffd166]/60 bg-[#3d2d0d]/94 text-[#ffe599]'
                : snap.toast.tone === 'mint'
                  ? 'border-[#4fd1a5]/60 bg-[#11332a]/94 text-[#aef5dd]'
                  : snap.toast.tone === 'warm'
                    ? 'border-[#f48c6f]/60 bg-[#3d1c16]/94 text-[#ffd3c6]'
                    : 'border-[#9ed0f8]/50 bg-[#182a3e]/94 text-[#e8f4ff]'
            }`}
          >
            {snap.toast.text}
          </div>
        </div>
      )}

      {/* Bottom Row: Drift Combo (left) + Cab Plow Controls (center) + Radar Minimap (right) */}
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col items-start gap-2 min-w-[165px]">
          {(snap.comboMult > 1 || snap.comboTimerFrac > 0.02 || snap.driftCharge > 0.05) && (
            <div className="rounded-xl border border-[#ffd166]/45 bg-[#182636]/90 px-4 py-2.5 text-white shadow-lg">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-3xl font-extrabold leading-none text-[#ffd166] tabular-nums">
                  ×{snap.comboMult}
                </span>
                <span className="text-xs font-bold text-[#dbe8f5]">
                  {snap.isDrifting ? 'Drift Combo' : 'Streak'}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-32 overflow-hidden rounded-full bg-[#2c3f56]">
                <div
                  className="h-full rounded-full bg-[#ffd166] origin-left transition-transform duration-75"
                  style={{ transform: `scaleX(${Math.max(0, Math.min(1, snap.comboTimerFrac))})` }}
                />
              </div>
              {snap.driftCharge > 0.04 && (
                <div className="mt-1.5 flex items-center gap-2">
                  <span className="text-[11px] font-bold text-[#ffbe76]">Boost</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#2c3f56]">
                    <div
                      className="h-full rounded-full origin-left transition-transform duration-75"
                      style={{
                        transform: `scaleX(${snap.driftCharge})`,
                        backgroundColor: snap.driftCharge >= 0.42 ? '#4fd1a5' : '#ff9f43',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="rounded-lg bg-[#182636]/86 px-3 py-1.5 text-xs font-bold text-[#dbe8f5] tabular-nums">
            {snap.speedKmh} km/h · {snap.score.toLocaleString()} pts
            {snap.snowDragPct > 18 ? ` · Drag ${snap.snowDragPct}%` : ''}
          </div>
        </div>

        {/* Interactive In-Cab Plow Angle / Lift / Lights bar */}
        <div className="pointer-events-auto hidden md:flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#182636]/88 px-2.5 py-1.5 shadow-lg">
          <button
            type="button"
            onClick={() => onSetBladeAngle(-1)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
              snap.bladeAngle === -1
                ? 'bg-[#f3b644] text-[#182636]'
                : 'text-[#cde0f5] hover:bg-white/10'
            }`}
          >
            Z · Left
          </button>
          <button
            type="button"
            onClick={() => onSetBladeAngle(0)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
              snap.bladeAngle === 0
                ? 'bg-[#f3b644] text-[#182636]'
                : 'text-[#cde0f5] hover:bg-white/10'
            }`}
          >
            X · Center
          </button>
          <button
            type="button"
            onClick={() => onSetBladeAngle(1)}
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
              snap.bladeAngle === 1
                ? 'bg-[#f3b644] text-[#182636]'
                : 'text-[#cde0f5] hover:bg-white/10'
            }`}
          >
            C · Right
          </button>
          <span className="h-4 w-px bg-white/15 mx-0.5" />
          <button
            type="button"
            onClick={onToggleBladeLift}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
              snap.bladeRaised
                ? 'bg-[#4fd1a5] text-[#122620]'
                : 'text-[#cde0f5] hover:bg-white/10'
            }`}
          >
            {snap.bladeRaised ? (
              <ArrowUpFromLine className="h-3.5 w-3.5" />
            ) : (
              <ArrowDownToLine className="h-3.5 w-3.5" />
            )}
            <span>{snap.bladeRaised ? 'V · Raised' : 'V · Down'}</span>
          </button>
          <button
            type="button"
            onClick={onToggleHeadlights}
            aria-label="Toggle headlights"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
              snap.headlightsOn
                ? 'bg-[#ffe08a] text-[#182636]'
                : 'text-[#cde0f5] hover:bg-white/10'
            }`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            <span>L</span>
          </button>
          <button
            type="button"
            onClick={onToggleCamera}
            aria-label="Toggle camera view"
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
              snap.cameraMode === 'chase'
                ? 'bg-[#65a8e6] text-[#102030]'
                : 'text-[#cde0f5] hover:bg-white/10'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>{snap.cameraMode === 'chase' ? 'Tab · Chase' : 'Tab · Cab'}</span>
          </button>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className="overflow-hidden rounded-full border-2 border-[#ffffff]/30 bg-[#121d2a]/92 p-1 shadow-lg">
            <canvas
              ref={miniRef}
              width={122}
              height={122}
              className="block rounded-full"
              aria-label="Town snow radar map"
            />
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-[#182636]/86 px-2.5 py-1 text-[10px] font-semibold text-[#cfe0f0]">
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-xs bg-white" />
              Snow
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-[#facc15]" />
              Crate
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-xs bg-[#22c55e]" />
              Bay
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
