import { Coins, Fuel, LogOut, RotateCcw, ShoppingBag, Wrench } from 'lucide-react';
import { CONTRACT_DEFS, getDayConfig, MAX_GAME_LEVEL } from '../game/config';
import type { HudSnapshot } from '../game/types';

interface PauseModalProps {
  snap: HudSnapshot;
  onResume: () => void;
  onOpenShop: () => void;
  onRestartDay: () => void;
  onExitToMenu: () => void;
  onResetSave: () => void;
}

export function PauseModal({
  snap,
  onResume,
  onOpenShop,
  onRestartDay,
  onExitToMenu,
  onResetSave,
}: PauseModalProps) {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#121d2b]/45 p-4">
      <div className="w-full max-w-sm rounded-2xl border border-white/20 bg-[#182636]/96 p-6 text-white shadow-2xl">
        <h2 className="font-display text-3xl font-bold text-white">Paused</h2>
        <p className="mt-1 text-sm text-[#9fb9d3]">
          Level {snap.day}/{MAX_GAME_LEVEL} · {snap.dayTitle}
        </p>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full rounded-xl bg-[#c93a2b] py-3 text-sm font-bold text-white transition-colors hover:bg-[#b53224]"
          >
            Resume
          </button>
          <button
            type="button"
            onClick={onOpenShop}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#24384f] py-3 text-sm font-bold text-[#ffd166] transition-colors hover:bg-[#2d4662]"
          >
            <ShoppingBag className="h-4 w-4" />
            <span>Open Town Garage</span>
          </button>
          <button
            type="button"
            onClick={onRestartDay}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#203247] py-2.5 text-sm font-semibold text-[#dce8f5] transition-colors hover:bg-[#2a405a]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Restart Level {snap.day}</span>
          </button>
          <button
            type="button"
            onClick={onExitToMenu}
            className="flex w-full flex-col items-center justify-center rounded-xl border border-[#ff7b6b]/30 bg-[#3a2228] py-2.5 text-sm font-bold text-[#ffd2cc] transition-colors hover:bg-[#4c2b33]"
          >
            <span className="flex items-center gap-2">
              <LogOut className="h-4 w-4" />
              <span>Exit to Main Menu</span>
            </span>
            <span className="mt-0.5 text-[11px] font-medium text-[#f2a89f]">
              Removes current level progress
            </span>
          </button>
          <button
            type="button"
            onClick={onResetSave}
            className="mt-1 w-full rounded-xl py-2 text-xs font-semibold text-[#89a3be] hover:text-white transition-colors"
          >
            Reset All Progress
          </button>
        </div>
      </div>
    </div>
  );
}

interface DayCompleteModalProps {
  snap: HudSnapshot;
  onNextDay: () => void;
  onOpenShop: () => void;
  onContinue: () => void;
}

export function DayCompleteModal({
  snap,
  onNextDay,
  onOpenShop,
  onContinue,
}: DayCompleteModalProps) {
  const cfg = getDayConfig(snap.day);
  const activeContract = snap.activeContractId
    ? CONTRACT_DEFS.find((c) => c.id === snap.activeContractId)
    : null;
  const bonusAmount = activeContract ? activeContract.payoutCoins : cfg.dayBonus;
  const isFinal = snap.day >= MAX_GAME_LEVEL;

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#121d2b]/45 p-4">
      <div className="w-full max-w-md rounded-2xl border border-[#ffd166]/35 bg-[#182636]/96 p-6 text-white shadow-2xl">
        <p className="text-xs font-bold tracking-wide text-[#4fd1a5]">
          {snap.activeContractId
            ? 'Contract Fulfilled'
            : isFinal
              ? 'Champion Plow Driver'
              : 'Roads Clear'}
        </p>
        <h2 className="mt-1 font-display text-3xl font-extrabold text-white">
          {snap.activeContractId
            ? `${snap.dayTitle} Cleared!`
            : isFinal
              ? 'All 20 Levels Cleared!'
              : `Level ${snap.day} Complete!`}
        </h2>

        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[#203247] p-4 text-sm">
          <div>
            <div className="text-xs text-[#9fb9d3]">Snow Cleared</div>
            <div className="text-lg font-extrabold text-white tabular-nums">{snap.clearedPct}%</div>
          </div>
          <div>
            <div className="text-xs text-[#9fb9d3]">Best Combo</div>
            <div className="text-lg font-extrabold text-[#ffd166] tabular-nums">×{snap.bestComboRun}</div>
          </div>
          <div>
            <div className="text-xs text-[#9fb9d3]">Coins Earned</div>
            <div className="flex items-center gap-1 text-lg font-extrabold text-[#ffd166] tabular-nums">
              <Coins className="h-4 w-4" />
              <span>+{snap.runCoins.toLocaleString()}</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-[#9fb9d3]">Clear Bonus</div>
            <div className="text-lg font-extrabold text-[#4fd1a5] tabular-nums">+{bonusAmount}</div>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          {!isFinal ? (
            <button
              type="button"
              onClick={onNextDay}
              className="w-full rounded-xl bg-[#c93a2b] py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#b53224]"
            >
              Start Level {snap.day + 1}
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenShop}
              className="w-full rounded-xl bg-[#c93a2b] py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#b53224]"
            >
              Open Badges &amp; Garage
            </button>
          )}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenShop}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#f3b644] py-2.5 text-sm font-bold text-[#182636] transition-colors hover:bg-[#ffca63]"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Garage</span>
            </button>
            <button
              type="button"
              onClick={onContinue}
              className="rounded-xl bg-[#24384f] py-2.5 text-sm font-bold text-[#e6f0fa] transition-colors hover:bg-[#2d4662]"
            >
              Keep Clearing
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface GameOverModalProps {
  snap: HudSnapshot;
  onRetry: () => void;
  onOpenShop: () => void;
}

export function GameOverModal({ snap, onRetry, onOpenShop }: GameOverModalProps) {
  const damagedOut = snap.gameOverReason === 'damage';
  const outOfFuel = snap.gameOverReason === 'fuel';

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-[#121d2b]/50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/20 bg-[#182636]/96 p-6 text-white shadow-2xl">
        <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#ff9f43]">
          {damagedOut && <Wrench className="h-3.5 w-3.5" />}
          {outOfFuel && <Fuel className="h-3.5 w-3.5" />}
          <span>
            {damagedOut ? 'Truck Disabled' : outOfFuel ? 'Tank Empty' : 'Shift Ended'}
          </span>
        </p>
        <h2 className="mt-1 font-display text-3xl font-extrabold text-white">
          {damagedOut
            ? 'Heavy Collision!'
            : outOfFuel
              ? 'Out of Diesel!'
              : 'Sunset Over the Ridge'}
        </h2>
        <p className="mt-1 text-sm text-[#9fb9d3]">
          {damagedOut
            ? `Your hull hit 0 HP. You kept all your coins — repair or armor up and retry Level ${snap.day}.`
            : outOfFuel
              ? `Your tank ran dry. Pull into the green Town Square Service Bay or refuel in the Garage.`
              : `You kept all your coins! Upgrade your rig and try Level ${snap.day} again.`}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl bg-[#203247] p-4 text-sm">
          <div>
            <div className="text-xs text-[#9fb9d3]">Cleared</div>
            <div className="text-lg font-extrabold text-white tabular-nums">
              {snap.clearedPct}%
            </div>
          </div>
          <div>
            <div className="text-xs text-[#9fb9d3]">Combo</div>
            <div className="text-lg font-extrabold text-[#ffd166] tabular-nums">
              ×{snap.bestComboRun}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#9fb9d3]">Coins</div>
            <div className="text-lg font-extrabold text-[#ffd166] tabular-nums">
              +{snap.runCoins}
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            className="rounded-xl bg-[#c93a2b] py-3 text-sm font-extrabold text-white transition-colors hover:bg-[#b53224]"
          >
            Retry Level {snap.day}
          </button>
          <button
            type="button"
            onClick={onOpenShop}
            className="flex items-center justify-center gap-1.5 rounded-xl bg-[#f3b644] py-3 text-sm font-bold text-[#182636] transition-colors hover:bg-[#ffca63]"
          >
            <ShoppingBag className="h-4 w-4" />
            <span>Garage</span>
          </button>
        </div>
      </div>
    </div>
  );
}
