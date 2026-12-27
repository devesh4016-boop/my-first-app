import { useCallback, useEffect, useState } from 'react';
import { Award, Check, Cloud, CloudSnow, Coins, Download, Fuel, Lock, MapPin, RefreshCw, Trophy, Truck, Upload, WifiOff, Wrench, X } from 'lucide-react';
import {
  BADGE_DEFS,
  COIN_PACK_DEFS,
  CONTRACT_DEFS,
  EQUIPMENT_DEFS,
  getBadgeValue,
  getDayConfig,
  getUpgradeCost,
  MAX_GAME_LEVEL,
  PAINT_DEFS,
  UPGRADE_DEFS,
  VEHICLE_DEFS,
  WEATHER_DEFS,
} from '../game/config';
import {
  fetchTopLeaderboardTimes,
  formatClearTime,
  type LeaderboardEntry,
} from '../game/leaderboardService';
import {
  DEFAULT_NICKNAME,
  MAX_NICKNAME_LENGTH,
  sanitizeDriverName,
} from '../game/nickname';
import type { CloudSyncResult, ImportSaveResult } from '../game/saveManager';
import type {
  BadgeId,
  EquipmentId,
  HudSnapshot,
  PaintId,
  UpgradeId,
  VehicleId,
  WeatherId,
} from '../game/types';

type ShopTab = 'fleet' | 'upgrades' | 'equipment' | 'contracts' | 'badges' | 'levels' | 'leaderboard' | 'coins' | 'save';

interface ShopModalProps {
  snap: HudSnapshot;
  isOnline: boolean;
  onBuyUpgrade: (id: UpgradeId) => void;
  onSelectEquipment: (id: EquipmentId) => void;
  onSelectVehicle: (id: VehicleId) => void;
  onSelectPaint: (id: PaintId) => void;
  onRepair: () => void;
  onRefuel: () => void;
  onClaimBadge: (id: BadgeId) => void;
  onSelectLevel: (level: number) => void;
  onStartContract: (contractId: string) => void;
  onSetWeather: (weatherId: WeatherId) => void;
  onBuyDemoCoins: (packId: string) => void;
  onSetNickname: (nickname: string) => void;
  onExportSave: () => string;
  onImportSave: (json: string) => ImportSaveResult;
  onSyncCloud: () => Promise<CloudSyncResult>;
  onClose: () => void;
}

export function ShopModal({
  snap,
  isOnline,
  onBuyUpgrade,
  onSelectEquipment,
  onSelectVehicle,
  onSelectPaint,
  onRepair,
  onRefuel,
  onClaimBadge,
  onSelectLevel,
  onStartContract,
  onSetWeather,
  onBuyDemoCoins,
  onSetNickname,
  onExportSave,
  onImportSave,
  onSyncCloud,
  onClose,
}: ShopModalProps) {
  const { save } = snap;
  const [tab, setTab] = useState<ShopTab>('fleet');
  const [pendingPack, setPendingPack] = useState<string | null>(null);
  const [nicknameDraft, setNicknameDraft] = useState(
    save.nickname ? sanitizeDriverName(save.nickname, DEFAULT_NICKNAME) : DEFAULT_NICKNAME
  );
  const [importText, setImportText] = useState('');
  const [saveFeedback, setSaveFeedback] = useState<{ tone: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [selectedBoardLevel, setSelectedBoardLevel] = useState<number>(() =>
    Math.max(1, Math.min(MAX_GAME_LEVEL, snap.day))
  );
  const [boardEntries, setBoardEntries] = useState<LeaderboardEntry[]>([]);
  const [boardUserId, setBoardUserId] = useState<string | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async (levelId: number, activeFlag?: { cancelled: boolean }) => {
    setBoardLoading(true);
    setBoardError(null);
    const res = await fetchTopLeaderboardTimes(levelId);
    if (activeFlag?.cancelled) return;
    setBoardLoading(false);
    setBoardUserId(res.currentUserId);
    if (res.error) {
      setBoardError(res.error);
      setBoardEntries([]);
    } else {
      setBoardEntries(res.entries);
    }
  }, []);

  useEffect(() => {
    if (tab !== 'leaderboard') return;
    if (!isOnline) {
      setBoardLoading(false);
      setBoardError(null);
      return;
    }
    const flag = { cancelled: false };
    void loadLeaderboard(selectedBoardLevel, flag);
    return () => {
      flag.cancelled = true;
    };
  }, [tab, selectedBoardLevel, isOnline, loadLeaderboard]);

  useEffect(() => {
    if (save.nickname) {
      setNicknameDraft(sanitizeDriverName(save.nickname, DEFAULT_NICKNAME));
    }
  }, [save.nickname]);

  const missingHp = Math.max(0, Math.ceil(snap.maxHealth - snap.health));
  const repairCost = Math.min(save.coins, Math.max(0, Math.round(missingHp * 0.65)));
  const missingFuel = Math.max(0, Math.ceil(snap.maxFuel - snap.fuel));
  const refuelCost = Math.min(save.coins, Math.max(0, Math.round(missingFuel * 0.45)));

  const tabs: { id: ShopTab; label: string }[] = [
    { id: 'fleet', label: 'Fleet' },
    { id: 'upgrades', label: 'Upgrades' },
    { id: 'equipment', label: 'Plows' },
    { id: 'contracts', label: 'Contracts' },
    { id: 'badges', label: snap.activeBadgeAlerts > 0 ? `Badges (${snap.activeBadgeAlerts})` : 'Badges' },
    { id: 'levels', label: 'Levels' },
    { id: 'leaderboard', label: 'Leaderboard' },
    { id: 'coins', label: 'Coins' },
    { id: 'save', label: 'Save' },
  ];

  const weatherOrder: WeatherId[] = ['morning', 'dusk', 'blizzard', 'night_ice'];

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
            <p className="text-xs font-medium text-[#9fb9d3] tabular-nums">
              Hull {snap.health}/{snap.maxHealth} · Fuel {snap.fuel}/{snap.maxFuel}L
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

        {/* Service maintenance strip (Repair Hull & Refuel Diesel) */}
        {(missingHp > 0 || missingFuel > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#2e221e] px-5 py-2.5">
            <div className="flex items-center gap-3 text-xs font-bold text-[#ffd9ce] tabular-nums">
              {missingHp > 0 && (
                <span className="flex items-center gap-1">
                  <Wrench className="h-3.5 w-3.5 text-[#ff8f73]" />
                  -{missingHp} HP
                </span>
              )}
              {missingFuel > 0 && (
                <span className="flex items-center gap-1">
                  <Fuel className="h-3.5 w-3.5 text-[#7cc4fa]" />
                  -{missingFuel}L
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {missingHp > 0 && (
                <button
                  type="button"
                  onClick={onRepair}
                  className="rounded-lg bg-[#4fd1a5] px-3 py-1.5 text-xs font-extrabold text-[#122620] hover:bg-[#6ae2b9] whitespace-nowrap tabular-nums"
                >
                  {repairCost > 0 ? `Repair · ${repairCost}` : 'Free Patch'}
                </button>
              )}
              {missingFuel > 0 && (
                <button
                  type="button"
                  onClick={onRefuel}
                  className="rounded-lg bg-[#65a8e6] px-3 py-1.5 text-xs font-extrabold text-[#102030] hover:bg-[#82bdf2] whitespace-nowrap tabular-nums"
                >
                  {refuelCost > 0 ? `Refuel · ${refuelCost}` : 'Free Diesel'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Segmented tabs */}
        <div className="flex items-center gap-1 border-b border-white/10 bg-[#14202e] px-3 py-2 overflow-x-auto">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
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
          {tab === 'fleet' && (
            <div className="space-y-2.5">
              {VEHICLE_DEFS.map((v) => {
                const owned = save.unlockedVehicles.includes(v.id);
                const active = save.vehicle === v.id;
                const canAfford = save.coins >= v.price;
                return (
                  <div
                    key={v.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                      active
                        ? 'border-[#ffd166]/80 bg-[#29405a]'
                        : 'border-white/10 bg-[#203247]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Truck className="h-4 w-4 shrink-0 text-[#ffd166]" />
                        <span className="text-sm font-bold text-white truncate">{v.name}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] font-semibold text-[#8fb8e0]">
                        {v.tierLabel}
                      </p>
                      <p className="mt-0.5 text-xs text-[#a4bed6]">{v.shortDesc}</p>
                      <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] font-semibold text-[#cbe0f5] tabular-nums">
                        <span>{Math.round(v.torqueMult * 100)}% torque</span>
                        <span>{v.fuelCapacity}L tank</span>
                        {v.armorBonus > 0 && <span>+{v.armorBonus} armor</span>}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!owned && !canAfford}
                      onClick={() => onSelectVehicle(v.id)}
                      className={`shrink-0 rounded-lg px-3.5 py-2 text-xs font-extrabold tabular-nums whitespace-nowrap ${
                        active
                          ? 'bg-[#4fd1a5] text-[#112620]'
                          : owned
                            ? 'bg-[#314b69] text-white hover:bg-[#3d5d82]'
                            : canAfford
                              ? 'bg-[#c93a2b] text-white hover:bg-[#b53224]'
                              : 'bg-[#2b3f57] text-[#839ab3] cursor-not-allowed'
                      }`}
                    >
                      {active ? 'Driving' : owned ? 'Drive' : v.price.toLocaleString()}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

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

          {tab === 'contracts' && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {CONTRACT_DEFS.map((c) => {
                  const w = WEATHER_DEFS[c.weather];
                  const active = snap.activeContractId === c.id;
                  return (
                    <div
                      key={c.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 ${
                        active
                          ? 'border-[#ffd166]/80 bg-[#29405a]'
                          : 'border-white/10 bg-[#203247]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <MapPin className="h-4 w-4 shrink-0 text-[#4fd1a5]" />
                          <span className="text-sm font-bold text-white truncate">{c.title}</span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#a4bed6]">{c.shortDesc}</p>
                        <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] font-semibold text-[#cbe0f5] tabular-nums">
                          <span>{c.zoneLabel}</span>
                          <span>{w.name}</span>
                          <span>{c.targetPct}% · {c.timeLimit}s</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onStartContract(c.id)}
                        className="shrink-0 rounded-lg bg-[#f3b644] px-3.5 py-2 text-xs font-extrabold text-[#182636] hover:bg-[#ffca63] whitespace-nowrap tabular-nums"
                      >
                        +{c.payoutCoins}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#9fb9d3]">
                  <CloudSnow className="h-3.5 w-3.5" />
                  <span>Shift Weather &amp; Time of Day</span>
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  {weatherOrder.map((wid) => {
                    const w = WEATHER_DEFS[wid];
                    const selected = snap.weatherId === wid;
                    return (
                      <button
                        key={wid}
                        type="button"
                        onClick={() => onSetWeather(wid)}
                        className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-colors ${
                          selected
                            ? 'border-[#ffd166] bg-[#2a425e] text-white'
                            : 'border-white/10 bg-[#203247] text-[#dce8f5] hover:bg-[#273d57]'
                        }`}
                      >
                        <span className="text-xs font-bold">{w.name}</span>
                        <span className="text-[10px] text-[#9cb8d4]">{w.shortDesc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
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
                const active = lvl === snap.day && !snap.activeContractId;
                const cfg = getDayConfig(lvl);
                const wDef = WEATHER_DEFS[cfg.weather];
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
                      {wDef.name} · {cfg.targetPct}%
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

          {tab === 'save' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-white/10 bg-[#203247] px-3.5 py-3 text-xs text-[#cbe0f5] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-white">Driver Profile</span>
                  <span className="tabular-nums text-[#ffd166] font-extrabold">
                    {(save.xp ?? 0).toLocaleString()} XP
                  </span>
                </div>
                <label
                  htmlFor="garage-driver-name"
                  className="block text-[11px] font-bold text-[#a7c2dc]"
                >
                  Driver Name (max {MAX_NICKNAME_LENGTH} characters)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="garage-driver-name"
                    type="text"
                    value={nicknameDraft}
                    maxLength={MAX_NICKNAME_LENGTH}
                    onChange={(e) => setNicknameDraft(e.target.value)}
                    placeholder={DEFAULT_NICKNAME}
                    className="flex-1 rounded-lg border border-white/15 bg-[#14202e] px-2.5 py-1.5 text-xs font-semibold text-white focus:border-[#ffd166] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = sanitizeDriverName(nicknameDraft, DEFAULT_NICKNAME);
                      setNicknameDraft(clean);
                      onSetNickname(clean);
                      setSaveFeedback({
                        tone: 'ok',
                        text: `Saved Driver Name as "${clean}".`,
                      });
                    }}
                    className="rounded-lg bg-[#4fd1a5] px-3 py-1.5 text-xs font-extrabold text-[#112620] hover:bg-[#6ae2b9] whitespace-nowrap"
                  >
                    Save Name
                  </button>
                </div>
                <div className="text-[11px] text-[#92aec9] tabular-nums">
                  ID: <span className="text-[#dce8f5]">{save.playerId ?? '—'}</span>
                </div>
                <div className="text-[11px] text-[#92aec9] tabular-nums">
                  Last saved:{' '}
                  <span className="text-[#dce8f5]">
                    {save.lastUpdated ? new Date(save.lastUpdated).toLocaleString() : 'Just now'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const json = onExportSave();
                    setImportText(json);
                    if (navigator.clipboard?.writeText) {
                      navigator.clipboard.writeText(json).catch(() => {});
                    }
                    setSaveFeedback({ tone: 'ok', text: 'Exported JSON below (and copied if allowed).' });
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#203247] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#2a405a]"
                >
                  <Download className="h-3.5 w-3.5 text-[#ffd166]" />
                  <span>Export JSON</span>
                </button>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={async () => {
                    setSyncing(true);
                    const res = await onSyncCloud();
                    setSyncing(false);
                    if (res.status === 'pulled' || res.status === 'merged') {
                      setNicknameDraft(res.save.nickname);
                    }
                    setSaveFeedback({
                      tone: res.status === 'error' ? 'err' : res.status === 'offline' ? 'info' : 'ok',
                      text: res.message,
                    });
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#203247] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#2a405a] disabled:opacity-60"
                >
                  <Cloud className="h-3.5 w-3.5 text-[#65a8e6]" />
                  <span>{syncing ? 'Checking…' : 'Sync Cloud'}</span>
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-[#203247] p-3 space-y-2">
                <label className="block text-xs font-bold text-white" htmlFor="save-import-json">
                  Backup JSON / Restore
                </label>
                <textarea
                  id="save-import-json"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={5}
                  placeholder="Paste an exported snowplow_save_v1 JSON backup here…"
                  className="w-full rounded-lg border border-white/15 bg-[#14202e] p-2 font-mono text-[11px] text-[#dbe8f5] focus:border-[#ffd166] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const res = onImportSave(importText);
                    if (res.ok) {
                      setNicknameDraft(res.save.nickname);
                      setSaveFeedback({ tone: 'ok', text: 'Backup validated and restored!' });
                    } else {
                      setSaveFeedback({ tone: 'err', text: res.error });
                    }
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#c93a2b] px-3 py-2 text-xs font-extrabold text-white hover:bg-[#b53224]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Import &amp; Restore JSON</span>
                </button>
              </div>

              {saveFeedback && (
                <div
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    saveFeedback.tone === 'ok'
                      ? 'border-[#4fd1a5]/45 bg-[#133027] text-[#a7f3d0]'
                      : saveFeedback.tone === 'err'
                        ? 'border-[#ff7b6b]/45 bg-[#381d1a] text-[#fecaca]'
                        : 'border-[#65a8e6]/45 bg-[#18293b] text-[#bae6fd]'
                  }`}
                >
                  {saveFeedback.text}
                </div>
              )}
            </div>
          )}

          {tab === 'leaderboard' && (() => {
            const localBests = save.localBestTimes ?? {};
            const selectedLocalBest = localBests[String(selectedBoardLevel)];
            const recordedEntries = Object.entries(localBests)
              .map(([lvl, time]) => ({ level: Number(lvl), time }))
              .filter((r) => Number.isInteger(r.level) && r.level >= 1 && r.level <= MAX_GAME_LEVEL)
              .sort((a, b) => a.level - b.level);

            return (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Trophy className="h-4 w-4 text-[#ffd166]" />
                    <span className="text-sm font-extrabold text-white">Speedrun Leaderboard</span>
                  </div>
                  {!isOnline ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ffb703]/45 bg-[#3d2e11] px-2.5 py-0.5 text-[11px] font-bold text-[#ffd166]">
                      <WifiOff className="h-3 w-3" />
                      Offline Mode
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={boardLoading}
                      onClick={() => {
                        void loadLeaderboard(selectedBoardLevel);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-[#dbe8f5] transition-colors hover:bg-white/20 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3 w-3 ${boardLoading ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                {/* Level selector dropdown */}
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#203247] p-2.5">
                  <label
                    htmlFor="leaderboard-level-select"
                    className="shrink-0 text-xs font-bold text-[#a6bfd8]"
                  >
                    Level
                  </label>
                  <select
                    id="leaderboard-level-select"
                    value={selectedBoardLevel}
                    onChange={(e) => setSelectedBoardLevel(Number(e.target.value))}
                    className="w-full rounded-lg border border-white/15 bg-[#14202e] px-2.5 py-1.5 text-xs font-bold text-white focus:border-[#ffd166] focus:outline-none"
                  >
                    {Array.from({ length: MAX_GAME_LEVEL }, (_, i) => i + 1).map((lvl) => (
                      <option key={lvl} value={lvl}>
                        Lv.{lvl} — {getDayConfig(lvl).title}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Selected level local PB summary */}
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#1a2b3d] px-3.5 py-2 text-xs">
                  <span className="font-semibold text-[#9fb9d3]">
                    Your Local PB (Lv.{selectedBoardLevel})
                  </span>
                  <span className="font-mono font-extrabold text-[#ffd166] tabular-nums">
                    {selectedLocalBest !== undefined ? formatClearTime(selectedLocalBest) : '--:--.--'}
                  </span>
                </div>

                {!isOnline ? (
                  <div className="space-y-2 rounded-xl border border-white/10 bg-[#203247] p-3">
                    <div className="text-xs font-bold text-[#ffd166]">
                      Saved Local Personal Bests
                    </div>
                    {recordedEntries.length === 0 ? (
                      <p className="text-xs text-[#9fb9d3]">
                        No local clear times recorded yet. Finish any level to log your personal best.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {recordedEntries.map((row) => {
                          const isSelected = row.level === selectedBoardLevel;
                          return (
                            <button
                              key={row.level}
                              type="button"
                              onClick={() => setSelectedBoardLevel(row.level)}
                              className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                                isSelected
                                  ? 'border-[#ffd166]/65 bg-[#3d3012] text-[#ffe8a3]'
                                  : 'border-white/10 bg-[#162433] text-[#dbe8f5] hover:bg-[#1d3044]'
                              }`}
                            >
                              <span className="font-bold">
                                Lv.{row.level} · {getDayConfig(row.level).title}
                              </span>
                              <span className="font-mono font-extrabold tabular-nums">
                                {formatClearTime(row.time)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-white/10 bg-[#203247]">
                    <div className="grid grid-cols-[2.5rem_1fr_7.25rem_5.25rem] items-center gap-2 border-b border-white/10 bg-[#162433] px-3 py-2 text-[10px] font-extrabold uppercase tracking-wider text-[#9fb9d3]">
                      <span>Rank</span>
                      <span>Driver Name</span>
                      <span>Truck Used</span>
                      <span className="text-right">Time</span>
                    </div>

                    {boardLoading ? (
                      <div className="px-3 py-6 text-center text-xs font-semibold text-[#9fb9d3]">
                        Loading Top 10 for Level {selectedBoardLevel}...
                      </div>
                    ) : boardError ? (
                      <div className="space-y-1 px-3 py-5 text-center">
                        <div className="text-xs font-bold text-[#ff9f92]">
                          Could not load global times
                        </div>
                        <div className="text-[11px] text-[#9fb9d3]">{boardError}</div>
                      </div>
                    ) : boardEntries.length === 0 ? (
                      <div className="px-3 py-6 text-center text-xs text-[#9fb9d3]">
                        No times recorded yet for Level {selectedBoardLevel}. Be the first to set a record!
                      </div>
                    ) : (
                      <div className="divide-y divide-white/5">
                        {boardEntries.map((entry, idx) => {
                          const isMe = Boolean(boardUserId && entry.user_id === boardUserId);
                          const rank = idx + 1;
                          return (
                            <div
                              key={`${entry.user_id}-${entry.clear_time_seconds}-${idx}`}
                              className={`grid grid-cols-[2.5rem_1fr_7.25rem_5.25rem] items-center gap-2 px-3 py-2 text-xs ${
                                isMe
                                  ? 'border-l-2 border-[#ffd166] bg-[#3d3012] font-bold text-[#ffe8a3]'
                                  : 'text-[#e5eef7]'
                              }`}
                            >
                              <span
                                className={`font-extrabold tabular-nums ${
                                  rank === 1
                                    ? 'text-[#ffd166]'
                                    : rank === 2
                                      ? 'text-[#dbe4ee]'
                                      : rank === 3
                                        ? 'text-[#e6a16c]'
                                        : 'text-[#8ea8c3]'
                                }`}
                              >
                                #{rank}
                              </span>
                              <span className="truncate font-bold" title={entry.nickname}>
                                {entry.nickname}
                                {isMe ? ' (You)' : ''}
                              </span>
                              <span
                                className="truncate text-[11px] text-[#a6bfd8]"
                                title={entry.truck_used}
                              >
                                {entry.truck_used}
                              </span>
                              <span
                                className={`text-right font-mono font-extrabold tabular-nums ${
                                  isMe ? 'text-[#ffd166]' : 'text-white'
                                }`}
                              >
                                {formatClearTime(entry.clear_time_seconds)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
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
