import { useEffect, useRef } from 'react';
import { Coins, Pause, ShieldAlert, ShoppingBag, Volume2, VolumeX } from 'lucide-react';
import { MAX_GAME_LEVEL } from '../game/config';
import type { HudSnapshot } from '../game/types';

interface HudOverlayProps {
  snap: HudSnapshot;
  onAttachMinimap: (canvas: HTMLCanvasElement | null) => void;
  onOpenShop: () => void;
  onPause: () => void;
  onToggleMute: () => void;
}

export function HudOverlay({
  snap,
  onAttachMinimap,
  onOpenShop,
  onPause,
  onToggleMute,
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

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Progress, Timer & Hull Integrity (left) + Coins & Controls (right) */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-2 rounded-xl border border-[#ffffff]/18 bg-[#182636]/90 px-4 py-3 text-[#f3f7fb] shadow-lg min-w-[235px]">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-xs font-bold tracking-wide text-[#a7c2dc]">
              Lv.{snap.day}/{MAX_GAME_LEVEL} · {snap.dayTitle}
            </span>
            <span
              className={`text-sm font-extrabold tabular-nums ${
                lowTime ? 'text-[#ff7b6b]' : 'text-[#ffe08a]'
              }`}
            >
              {timeStr}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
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
          {/* Vehicle Hull / Collision Damage bar */}
          <div className="flex items-center gap-2 pt-0.5">
            <span className="text-[11px] font-bold text-[#a7c2dc] min-w-[28px]">Hull</span>
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#2c3f56]">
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
              className={`text-[11px] font-extrabold tabular-nums min-w-[44px] text-right ${
                snap.isLimpMode ? 'text-[#ff7b6b]' : 'text-[#dbe8f5]'
              }`}
            >
              {snap.health}/{snap.maxHealth}
            </span>
          </div>
          {snap.isLimpMode && (
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#ff8f80]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>Limp Mode — Repair in Garage (E)</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl border border-[#ffffff]/18 bg-[#182636]/90 px-3.5 py-2.5 text-[#ffd166] shadow-lg">
            <Coins className="h-4 w-4 shrink-0" />
            <span className="text-base font-extrabold tabular-nums text-white">
              {snap.coins.toLocaleString()}
            </span>
          </div>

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
            onClick={onToggleMute}
            aria-label={snap.save.muted ? 'Unmute audio' : 'Mute audio'}
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#ffffff]/18 bg-[#182636]/90 text-[#f3f7fb] shadow-lg transition-colors hover:bg-[#24384e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {snap.save.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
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
      </div>

      {/* Transient Top-Center Event Toast */}
      {snap.toast && (
        <div className="pointer-events-none absolute left-1/2 top-24 -translate-x-1/2">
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

      {/* Bottom Row: Drift Combo (left) + Subtle hint (center) + Radar Minimap (right) */}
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

          <div className="rounded-lg bg-[#182636]/84 px-3 py-1.5 text-xs font-bold text-[#dbe8f5] tabular-nums">
            {snap.speedKmh} km/h · {snap.score.toLocaleString()} pts
          </div>
        </div>

        <div className="hidden md:flex items-center rounded-lg bg-[#182636]/78 px-3 py-1.5 text-xs font-semibold text-[#d7e5f2] whitespace-nowrap">
          WASD / Arrows Drive · Space Drift · E Garage · R Reset
        </div>

        <div className="overflow-hidden rounded-xl border-2 border-[#ffffff]/28 bg-[#182636]/92 p-1 shadow-lg">
          <canvas
            ref={miniRef}
            width={108}
            height={108}
            className="block rounded-lg"
            aria-label="Town snow map"
          />
        </div>
      </div>
    </div>
  );
}
