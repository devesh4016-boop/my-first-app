import { useCallback, useEffect, useRef, useState } from 'react';
import { DayCompleteModal, GameOverModal, PauseModal } from './components/EndModals';
import { HudOverlay } from './components/HudOverlay';
import { ShopModal } from './components/ShopModal';
import { TitleOverlay } from './components/TitleOverlay';
import { MAX_GAME_LEVEL } from './game/config';
import { SnowPlowEngine } from './game/engine';
import type { BadgeId, EquipmentId, HudSnapshot, PaintId, UpgradeId } from './game/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SnowPlowEngine | null>(null);
  const [snap, setSnap] = useState<HudSnapshot | null>(null);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new SnowPlowEngine(el, (nextSnap) => {
      setSnap(nextSnap);
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const attachMinimap = useCallback((canvas: HTMLCanvasElement | null) => {
    engineRef.current?.attachMinimap(canvas);
  }, []);

  const handleStart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !snap) return;
    engine.startNewDay(snap.day);
  }, [snap]);

  const handleNextDay = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !snap) return;
    engine.startNewDay(Math.min(MAX_GAME_LEVEL, snap.day + 1));
  }, [snap]);

  const handleBuyUpgrade = useCallback((id: UpgradeId) => {
    engineRef.current?.buyUpgrade(id);
  }, []);

  const handleSelectEquipment = useCallback((id: EquipmentId) => {
    engineRef.current?.selectEquipment(id);
  }, []);

  const handleSelectPaint = useCallback((id: PaintId) => {
    engineRef.current?.selectPaint(id);
  }, []);

  const handleRepair = useCallback(() => {
    engineRef.current?.repairTruck();
  }, []);

  const handleClaimBadge = useCallback((id: BadgeId) => {
    engineRef.current?.claimBadge(id);
  }, []);

  const handleSelectLevel = useCallback((level: number) => {
    engineRef.current?.startNewDay(level);
  }, []);

  const handleBuyDemoCoins = useCallback((packId: string) => {
    engineRef.current?.purchaseDemoCoins(packId);
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#cde0f2] select-none">
      {/* Isolated WebGL canvas container (never re-rendered on HUD state updates) */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {snap?.phase === 'title' && (
        <TitleOverlay
          bestDay={snap.save.bestDay}
          bestScore={snap.save.bestScore}
          currentDay={snap.day}
          muted={snap.save.muted}
          onStart={handleStart}
          onToggleMute={() => engineRef.current?.toggleMute()}
        />
      )}

      {snap?.phase === 'playing' && (
        <HudOverlay
          snap={snap}
          onAttachMinimap={attachMinimap}
          onOpenShop={() => engineRef.current?.openShop()}
          onPause={() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
          }}
          onToggleMute={() => engineRef.current?.toggleMute()}
        />
      )}

      {snap?.phase === 'shop' && (
        <ShopModal
          snap={snap}
          onBuyUpgrade={handleBuyUpgrade}
          onSelectEquipment={handleSelectEquipment}
          onSelectPaint={handleSelectPaint}
          onRepair={handleRepair}
          onClaimBadge={handleClaimBadge}
          onSelectLevel={handleSelectLevel}
          onBuyDemoCoins={handleBuyDemoCoins}
          onClose={() => engineRef.current?.closeShop()}
        />
      )}

      {snap?.phase === 'paused' && (
        <PauseModal
          snap={snap}
          onResume={() => engineRef.current?.resumeGame()}
          onOpenShop={() => engineRef.current?.openShop()}
          onRestartDay={() => engineRef.current?.startNewDay(snap.day)}
          onResetSave={() => engineRef.current?.resetProgress()}
        />
      )}

      {snap?.phase === 'dayComplete' && (
        <DayCompleteModal
          snap={snap}
          onNextDay={handleNextDay}
          onOpenShop={() => engineRef.current?.openShop()}
          onContinue={() => engineRef.current?.continueClearing()}
        />
      )}

      {snap?.phase === 'gameOver' && (
        <GameOverModal
          snap={snap}
          onRetry={() => engineRef.current?.startNewDay(snap.day)}
          onOpenShop={() => engineRef.current?.openShop()}
        />
      )}
    </div>
  );
}
