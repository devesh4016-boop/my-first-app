import { useState } from 'react';
import { Award, Check, Coins, Lock, Wrench, X } from 'lucide-react';
import {
  BADGE_DEFS,
  COIN_PACK_DEFS,
  EQUIPMENT_DEFS,
  getBadgeValue,
  getDayConfig,
  getUpgradeCost,
  MAX_GAME_LEVEL,
  PAINT_DEFS,
  UPGRADE_DEFS,
} from '../game/config';
import type { BadgeId, EquipmentId, HudSnapshot, PaintId, UpgradeId } from '../game/types';

type ShopTab = 'upgrades' | 'equipment' | 'badges' | 'levels' | 'coins';

interface ShopModalProps {
  snap: HudSnapshot;
  onBuyUpgrade: (id: UpgradeId) => void;
  onSelectEquipment: (id: EquipmentId) => void;
  onSelectPaint: (id: PaintId) => void;
  onRepair: () => void;
  onClaimBadge: (id: BadgeId) => void;
  onSelectLevel: (level: number) => void;
  onBuyDemoCoins: (packId: string) => void;
  onClose: () => void;
}

export function ShopModal({
  snap,
  onBuyUpgrade,
  onSelectEquipment,
  onSelectPaint,
  onRepair,
  onClaimBadge,
  onSelectLevel,
  onBuyDemoCoins,
  onClose,
}: ShopModalProps) {
  const { save } = snap;
  const [tab, setTab] = useState<ShopTab>('upgrades');
  const [pendingPack, setPendingPack] = useState<string | null>(null);

  const missingHp = Math.max(0, Math.ceil(snap.maxHealth - snap.health));
  const repairCost = Math.min(save.coins, Math.max(0, Math.round(missingHp * 0.65)));

  const tabs: { id: ShopTab; label: string }[] = [
    { id: 'upgrades', label: 'Upgrades' },
    { id: 'equipment', label: 'Equipment' },
    { id: 'badges', label: snap.activeBadgeAlerts > 0 ? `Badges (${snap.activeBadgeAlerts})` : 'Badges' },
    { id: 'levels', label: 'Levels' },
    { id: 'coins', label: 'Coins' },
  ];

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-end p-4 sm:p-6 pointer-events-none">
      {/* Right-docked so the live 3D plow rig turntable remains visible on the left */}
      <div className="pointer-events-auto flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#ffffff]/20 bg-[#182636]/96 text-[#f4f8fc] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2 className="font-display text-2xl font-bold leading-tight text-white">
              Town Garage
            </h2>
            <p className="text-xs font-medium text-[#9fb9d3]">
              Level {snap.day} of {MAX_GAME_LEVEL} · Hull {snap.health}/{snap.maxHealth}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-lg bg-[#24384f] px-3 py-1.5 text-sm font-extrabold text-[#ffd166] tabular-nums">
              <Coins className="h-4 w-4" />
              <span>{save.coins.toLocaleString()}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close garage"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Repair banner when truck has collision damage */}
        {missingHp > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-[#3a201b] px-5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-[#ffd2c7]">
              <Wrench className="h-4 w-4 shrink-0 text-[#ff8f73]" />
              <span>Hull damaged ({missingHp} HP missing)</span>
            </div>
            <button
              type="button"
              onClick={onRepair}
              className="rounded-lg bg-[#4fd1a5] px-3 py-1.5 text-xs font-extrabold text-[#122620] hover:bg-[#6ae2b9] whitespace-nowrap tabular-nums"
            >
              {repairCost > 0 ? `Repair · ${repairCost}` : 'Emergency Patch'}
            </button>
          </div>
        )}

        {/* Segmented tabs */}
        <div className="flex items-center gap-1 border-b border-white/10 bg-[#14202e] px-4 py-2 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-[#c93a2b] text-white'
                  : 'text-[#a6bfd8] hover:bg-white/10 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {tab === 'upgrades' && (
            <>
              <div className="space-y-2.5">
                {UPGRADE_DEFS.map((def) => {
                  const lvl = save.upgrades[def.id];
                  const isMax = lvl >= def.maxLevel;
                  const cost = getUpgradeCost(def.id, lvl);
                  const canAfford = save.coins >= cost;
                  return (
                    <div
                      key={def.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#203247] px-3.5 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-bold text-white truncate">
                            {def.name}
                          </span>
                          <span className="text-[11px] font-semibold text-[#ffd166] tabular-nums whitespace-nowrap">
                            {def.statLabel(lvl)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#a4bed6]">{def.shortDesc}</p>
                        <div className="mt-2 flex items-center gap-1">
                          {Array.from({ length: def.maxLevel }).map((_, i) => (
                            <span
                              key={i}
                              className={`h-1.5 flex-1 rounded-full ${
                                i < lvl ? 'bg-[#f3b644]' : 'bg-[#334963]'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isMax || !canAfford}
                        onClick={() => onBuyUpgrade(def.id)}
                        className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-extrabold tabular-nums transition-colors whitespace-nowrap ${
                          isMax
                            ? 'bg-[#2b425b] text-[#7ea1c4] cursor-default'
                            : canAfford
                              ? 'bg-[#c93a2b] text-white hover:bg-[#b53224]'
                              : 'bg-[#2b3f57] text-[#839ab3] cursor-not-allowed'
                        }`}
                      >
                        {isMax ? 'Maxed' : `${cost}`}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div>
                <h3 className="mb-2 text-xs font-bold tracking-wide text-[#9fb9d3]">
                  Cab Paint
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {PAINT_DEFS.map((paint) => {
                    const owned = save.unlockedPaints.includes(paint.id);
                    const selected = save.paint === paint.id;
                    const canAfford = save.coins >= paint.price;
                    return (
                      <button
                        key={paint.id}
                        type="button"
                        onClick={() => onSelectPaint(paint.id)}
                        disabled={!owned && !canAfford}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-bold transition-colors ${
                          selected
                            ? 'border-[#ffd166] bg-[#2a425e] text-white'
                            : owned
                              ? 'border-white/10 bg-[#203247] text-[#dce8f5] hover:bg-[#273d57]'
                              : canAfford
                                ? 'border-white/10 bg-[#203247] text-[#dce8f5] hover:bg-[#273d57]'
                                : 'border-white/5 bg-[#1b2b3d] text-[#6d859f] cursor-not-allowed'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="h-4 w-4 shrink-0 rounded-full border border-white/40"
                            style={{ backgroundColor: paint.primary }}
                          />
                          <span className="truncate">{paint.name}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">
                          {selected ? (
                            <Check className="h-3.5 w-3.5 text-[#ffd166]" />
                          ) : owned ? (
                            'Owned'
                          ) : (
                            paint.price
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === 'equipment' && (
            <div className="space-y-2.5">
              {EQUIPMENT_DEFS.map((eq) => {
                const owned = save.unlockedEquipment.includes(eq.id);
                const equipped = save.equipment === eq.id;
                const canAfford = save.coins >= eq.price;
                return (
                  <div
                    key={eq.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                      equipped
                        ? 'border-[#ffd166]/70 bg-[#29405a]'
                        : 'border-white/10 bg-[#203247]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-white">{eq.name}</div>
                      <p className="mt-0.5 text-xs text-[#a4bed6]">{eq.shortDesc}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-semibold text-[#cbe0f5] tabular-nums">
                        {eq.bladeWidthBonus > 0 && <span>+{eq.bladeWidthBonus.toFixed(1)}m width</span>}
                        {eq.meltBonus > 0 && <span>+{eq.meltBonus.toFixed(1)}m melt</span>}
                        {eq.armorBonus > 0 && <span>+{eq.armorBonus} armor</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!owned && !canAfford}
                      onClick={() => onSelectEquipment(eq.id)}
                      className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-extrabold tabular-nums whitespace-nowrap ${
                        equipped
                          ? 'bg-[#4fd1a5] text-[#112620]'
                          : owned
                            ? 'bg-[#314b69] text-white hover:bg-[#3d5d82]'
                            : canAfford
                              ? 'bg-[#c93a2b] text-white hover:bg-[#b53224]'
                              : 'bg-[#2b3f57] text-[#839ab3] cursor-not-allowed'
                      }`}
                    >
                      {equipped ? 'Active' : owned ? 'Equip' : eq.price.toLocaleString()}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'badges' && (
            <div className="space-y-2.5">
              {BADGE_DEFS.map((b) => {
                const val = getBadgeValue(save, b.id);
                const claimed = save.badgeClaimedLevels[b.id] ?? 0;
                const nextLvl = Math.min(b.maxLevel, claimed + 1);
                const isMax = claimed >= b.maxLevel;
                const target = b.thresholdForLevel(nextLvl);
                const canClaim = !isMax && val >= target;
                const reward = b.rewardCoinsForLevel(nextLvl);
                const pct = isMax ? 100 : Math.min(100, (val / Math.max(1, target)) * 100);

                return (
                  <div
                    key={b.id}
                    className={`rounded-xl border px-3.5 py-3 ${
                      canClaim
                        ? 'border-[#ffd166]/80 bg-[#2e3a42]'
                        : 'border-white/10 bg-[#203247]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <Award
                          className={`h-4 w-4 shrink-0 ${
                            canClaim ? 'text-[#ffd166]' : 'text-[#8fb2d4]'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-white truncate">
                            {b.name}
                          </div>
                          <div className="text-[11px] font-semibold text-[#9fb9d3] tabular-nums">
                            Tier {claimed} / {b.maxLevel} · {b.description}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canClaim}
                        onClick={() => onClaimBadge(b.id)}
                        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-extrabold tabular-nums whitespace-nowrap ${
                          isMax
                            ? 'bg-[#2b425b] text-[#7ea1c4]'
                            : canClaim
                              ? 'bg-[#f3b644] text-[#182636] hover:bg-[#ffca63]'
                              : 'bg-[#2b3f57] text-[#839ab3] cursor-default'
                        }`}
                      >
                        {isMax ? 'Complete' : canClaim ? `Claim +${reward}` : `${val}/${target}`}
                      </button>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#334963]">
                      <div
                        className="h-full rounded-full origin-left transition-transform duration-150"
                        style={{
                          transform: `scaleX(${pct / 100})`,
                          backgroundColor: isMax ? '#4fd1a5' : canClaim ? '#ffd166' : '#65a8e6',
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'levels' && (
            <div className="grid grid-cols-2 gap-2">
              {Array.from({ length: MAX_GAME_LEVEL }).map((_, idx) => {
                const lvl = idx + 1;
                const unlocked = lvl <= save.bestDay;
                const cleared = lvl <= save.badgeStats.highestLevelCleared;
                const active = lvl === snap.day;
                const cfg = getDayConfig(lvl);
                return (
                  <button
                    key={lvl}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onSelectLevel(lvl)}
                    className={`flex flex-col items-start rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-[#ffd166] bg-[#2a425e] text-white'
                        : unlocked
                          ? 'border-white/10 bg-[#203247] text-[#dce8f5] hover:bg-[#273d57]'
                          : 'border-white/5 bg-[#172434] text-[#60768f] cursor-not-allowed'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-extrabold tabular-nums">
                        Level {lvl}
                      </span>
                      {!unlocked ? (
                        <Lock className="h-3.5 w-3.5" />
                      ) : cleared ? (
                        <Check className="h-3.5 w-3.5 text-[#4fd1a5]" />
                      ) : null}
                    </div>
                    <span className="mt-0.5 text-xs font-semibold truncate w-full">
                      {cfg.title}
                    </span>
                    <span className="text-[11px] text-[#92aec9] tabular-nums">
                      {cfg.targetPct}% · {Math.round(cfg.timeLimit)}s
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'coins' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-[#ffd166]/30 bg-[#2a2719] px-3.5 py-2.5 text-xs text-[#ffe8ad]">
                <span className="font-bold text-[#ffd166]">Demo Checkout Bridge:</span> No real money or bank details are collected here. Packs grant test coins instantly until you connect a payment processor like Stripe on a backend server.
              </div>

              <div className="space-y-2.5">
                {COIN_PACK_DEFS.map((pack) => {
                  const isConfirming = pendingPack === pack.id;
                  return (
                    <div
                      key={pack.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#203247] px-3.5 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white">{pack.name}</span>
                          <span className="text-[11px] font-semibold text-[#ffd166]">
                            {pack.bonusLabel}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-xs font-bold text-[#cbe0f5] tabular-nums">
                          <Coins className="h-3.5 w-3.5 text-[#ffd166]" />
                          <span>{pack.coins.toLocaleString()} coins</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (isConfirming) {
                            onBuyDemoCoins(pack.id);
                            setPendingPack(null);
                          } else {
                            setPendingPack(pack.id);
                          }
                        }}
                        className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-extrabold tabular-nums whitespace-nowrap ${
                          isConfirming
                            ? 'bg-[#4fd1a5] text-[#112620] hover:bg-[#6ae2b9]'
                            : 'bg-[#c93a2b] text-white hover:bg-[#b53224]'
                        }`}
                      >
                        {isConfirming ? 'Confirm Demo' : `${pack.priceUsd} (Demo)`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-[#f3b644] px-4 py-2.5 text-sm font-extrabold text-[#182636] transition-colors hover:bg-[#ffca63]"
          >
            Back to Town
          </button>
        </div>
      </div>
    </div>
  );
}
