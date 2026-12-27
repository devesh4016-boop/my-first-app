import { Component, useCallback, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from 'react';
import { DayCompleteModal, GameOverModal, PauseModal } from './components/EndModals';
import { HudOverlay } from './components/HudOverlay';
import { LobbyModal } from './components/LobbyModal';
import { MultiplayerResultModal } from './components/MultiplayerResultModal';
import { ShopModal } from './components/ShopModal';
import { TitleOverlay } from './components/TitleOverlay';
import { MAX_GAME_LEVEL } from './game/config';
import { SnowPlowEngine } from './game/engine';
import { LobbyClient } from './game/lobbyClient';
import type { MpErrorPayload, MpLobbySettings, MpRoomSnapshot, MpTeamColor } from './game/mpTypes';
import { DEFAULT_NICKNAME, sanitizeDriverName } from './game/nickname';
import { isSupabaseConfigured } from './game/supabaseClient';
import { SupabaseLobbyClient } from './game/supabaseLobbyClient';
import type {
  BadgeId,
  BladeAngleMode,
  EquipmentId,
  HudSnapshot,
  PaintId,
  UpgradeId,
  VehicleId,
  WeatherId,
} from './game/types';

type AnyLobbyClient = LobbyClient | SupabaseLobbyClient;

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { error: null };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Flurry Ridge UI error:', error, info);
  }

  public render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-[#182636] p-6 text-[#f3f7fb]">
          <div className="max-w-md rounded-2xl border border-white/15 bg-[#1e3147] p-6 shadow-2xl text-center">
            <h1 className="font-display text-2xl font-bold text-white">Unable to Load Flurry Ridge</h1>
            <p className="mt-2 text-sm text-[#b9d0e6]">
              {this.state.error.message || 'An unexpected error interrupted the 3D scene.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-[#c93a2b] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#b83224]"
            >
              Reload Game
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function FlurryRidgeApp() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SnowPlowEngine | null>(null);
  const lobbyRef = useRef<AnyLobbyClient | null>(null);

  const [snap, setSnap] = useState<HudSnapshot | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [mpConnected, setMpConnected] = useState(false);
  const [mpTransport, setMpTransport] = useState<'supabase' | 'relay'>(() =>
    isSupabaseConfigured() ? 'supabase' : 'relay'
  );
  const [mpPlayerId, setMpPlayerId] = useState<string | null>(null);
  const [mpRoom, setMpRoom] = useState<MpRoomSnapshot | null>(null);
  const mpRoomRef = useRef<MpRoomSnapshot | null>(null);
  const [mpError, setMpError] = useState<MpErrorPayload | null>(null);
  const [mpNotice, setMpNotice] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' && 'onLine' in navigator ? navigator.onLine : true
  );
  const [defaultNickname] = useState(DEFAULT_NICKNAME);
  const [fallbackPlayerId] = useState(() =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `plr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      engineRef.current?.syncSaveWithCloud().catch(() => {});
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    mpRoomRef.current = mpRoom;
  }, [mpRoom]);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    let engine: SnowPlowEngine | null = null;
    try {
      engine = new SnowPlowEngine(el, (nextSnap) => {
        setSnap(nextSnap);
      });
      engineRef.current = engine;
      setEngineError(null);
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'WebGL could not be initialized in this browser view.';
      console.error('Failed to initialize SnowPlowEngine:', err);
      setEngineError(msg);
    }
    return () => {
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const events = {
      onConnect: (playerId: string) => {
        setMpConnected(true);
        setMpPlayerId(playerId);
        if (mpRoomRef.current?.status === 'playing') {
          lobbyRef.current?.requestSnowSync();
        }
      },
      onDisconnect: () => {
        setMpConnected(false);
      },
      onRoomUpdate: (room: MpRoomSnapshot | null) => {
        setMpRoom(room);
        if (!room) {
          engineRef.current?.clearRemotePlayers();
        } else {
          engineRef.current?.syncRemotePlayers(room.players, lobbyRef.current?.getPlayerId() ?? null);
        }
      },
      onHostMigrated: ({ newHostName, previousHostName }: { newHostId: string; newHostName: string; previousHostName: string }) => {
        const msg = `${previousHostName} disconnected — ${newHostName} is now the host.`;
        setMpNotice(msg);
        engineRef.current?.showNoticeToast(`New Host: ${newHostName}`, 'gold');
        window.setTimeout(() => {
          setMpNotice((cur) => (cur === msg ? null : cur));
        }, 5000);
      },
      onMatchStarted: (room: MpRoomSnapshot) => {
        setLobbyOpen(false);
        engineRef.current?.startMultiplayerMatch(room, lobbyRef.current?.getPlayerId() ?? null);
      },
      onRemotePose: (pose: Parameters<NonNullable<Parameters<typeof LobbyClient['prototype']['setEvents']>[0]['onRemotePose']>>[0]) => {
        engineRef.current?.updateRemotePose(pose);
        setMpRoom((prev) => {
          if (!prev) return prev;
          const idx = prev.players.findIndex((p) => p.id === pose.id);
          if (idx === -1) return prev;
          const nextPlayers = [...prev.players];
          nextPlayers[idx] = {
            ...nextPlayers[idx],
            x: pose.x,
            y: pose.y ?? nextPlayers[idx].y,
            z: pose.z,
            yaw: pose.yaw,
            rotationY: pose.rotationY ?? pose.yaw,
            speed: pose.speed,
            score: pose.score,
            clearedCells: pose.clearedCells,
            bladeAngle: pose.bladeAngle ?? nextPlayers[idx].bladeAngle,
            isBladeDown: pose.isBladeDown ?? nextPlayers[idx].isBladeDown,
          };
          return { ...prev, players: nextPlayers };
        });
      },
      onSnowSnapshot: (snapshot: Parameters<SnowPlowEngine['applySnowSnapshot']>[0]) => {
        engineRef.current?.applySnowSnapshot(snapshot);
      },
      onSnowDelta: (delta: Parameters<SnowPlowEngine['applySnowDelta']>[0]) => {
        engineRef.current?.applySnowDelta(delta);
      },
      onRemoteClearedIndices: (indices: number[], playerId?: string, teamColor?: MpTeamColor) => {
        engineRef.current?.applyRemoteClearedIndices(indices, playerId, teamColor);
      },
      onConvoyState: (convoy: Parameters<SnowPlowEngine['setConvoyState']>[0]) => {
        engineRef.current?.setConvoyState(convoy, lobbyRef.current?.getPlayerId() ?? null);
      },
      onError: (err: MpErrorPayload) => {
        setMpError(err);
      },
    };
    const client: AnyLobbyClient = isSupabaseConfigured()
      ? new SupabaseLobbyClient(events, fallbackPlayerId)
      : new LobbyClient(events);
    setMpTransport(client.getTransportName());
    lobbyRef.current = client;
    return () => {
      client.dispose();
      lobbyRef.current = null;
    };
  }, [fallbackPlayerId]);

  // Connect socket lazily when user opens Multiplayer lobby
  useEffect(() => {
    if (lobbyOpen) {
      lobbyRef.current?.connect();
    }
  }, [lobbyOpen]);

  // Live pose & cleared-snow delta broadcast during active multiplayer match (20 Hz)
  useEffect(() => {
    if (!mpRoom || mpRoom.status !== 'playing' || snap?.phase !== 'playing') return;
    const id = window.setInterval(() => {
      const engine = engineRef.current;
      const client = lobbyRef.current;
      if (!engine || !client || !client.isConnected()) return;
      const pose = engine.getLocalPoseSnapshot();
      client.sendPose(pose);
      const cleared = engine.consumeClearedIndices();
      if (cleared.length > 0) {
        client.sendClearedIndices(cleared, engine.getLocalTeamColor());
      }
      const meId = client.getPlayerId();
      if (meId) {
        setMpRoom((prev) => {
          if (!prev) return prev;
          const idx = prev.players.findIndex((p) => p.id === meId);
          if (idx === -1) return prev;
          if (
            prev.players[idx].score === pose.score &&
            prev.players[idx].clearedCells === pose.clearedCells &&
            prev.players[idx].bladeAngle === pose.bladeAngle
          ) {
            return prev;
          }
          const nextPlayers = [...prev.players];
          nextPlayers[idx] = {
            ...nextPlayers[idx],
            score: pose.score,
            clearedCells: pose.clearedCells,
            bladeAngle: pose.bladeAngle,
            isBladeDown: pose.isBladeDown,
          };
          return { ...prev, players: nextPlayers };
        });
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [mpRoom?.code, mpRoom?.status, snap?.phase]);

  const attachMinimap = useCallback((canvas: HTMLCanvasElement | null) => {
    engineRef.current?.attachMinimap(canvas);
  }, []);

  const handleOpenLobby = useCallback(() => {
    if (!isOnline && !mpRoomRef.current) {
      engineRef.current?.showNoticeToast('Multiplayer requires an internet connection.', 'warm');
      return;
    }
    engineRef.current?.pauseForLobby();
    setMpError(null);
    setLobbyOpen(true);
    lobbyRef.current?.connect();
  }, [isOnline]);

  const handleCloseLobby = useCallback(() => {
    setLobbyOpen(false);
    if (snap?.phase === 'paused' && mpRoom?.status === 'playing') {
      engineRef.current?.resumeGame();
    }
  }, [snap?.phase, mpRoom?.status]);

  const handleStart = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !snap) return;
    engine.clearRemotePlayers();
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

  const handleSelectVehicle = useCallback((id: VehicleId) => {
    engineRef.current?.selectVehicle(id);
  }, []);

  const handleSelectPaint = useCallback((id: PaintId) => {
    engineRef.current?.selectPaint(id);
  }, []);

  const handleRepair = useCallback(() => {
    engineRef.current?.repairTruck();
  }, []);

  const handleRefuel = useCallback(() => {
    engineRef.current?.refuelTruck();
  }, []);

  const handleClaimBadge = useCallback((id: BadgeId) => {
    engineRef.current?.claimBadge(id);
  }, []);

  const handleSelectLevel = useCallback((level: number) => {
    engineRef.current?.startNewDay(level);
  }, []);

  const handleStartContract = useCallback((contractId: string) => {
    engineRef.current?.startContract(contractId);
  }, []);

  const handleSetWeather = useCallback((weatherId: WeatherId) => {
    engineRef.current?.setWeather(weatherId);
  }, []);

  const handleSetBladeAngle = useCallback((angle: BladeAngleMode) => {
    engineRef.current?.setBladeAngle(angle);
  }, []);

  const handleToggleBladeLift = useCallback(() => {
    engineRef.current?.toggleBladeLift();
  }, []);

  const handleToggleHeadlights = useCallback(() => {
    engineRef.current?.toggleHeadlights();
  }, []);

  const handleToggleCamera = useCallback(() => {
    engineRef.current?.toggleCameraMode();
  }, []);

  const handleBuyDemoCoins = useCallback((packId: string) => {
    engineRef.current?.purchaseDemoCoins(packId);
  }, []);

  const handleSetNickname = useCallback((nickname: string) => {
    const clean = sanitizeDriverName(nickname, DEFAULT_NICKNAME);
    engineRef.current?.setPlayerNickname(clean);
    if (mpRoomRef.current) {
      lobbyRef.current?.updateProfile({ nickname: clean });
    }
  }, []);

  const handleExportSave = useCallback(() => {
    return engineRef.current?.exportSaveJSON() ?? '{}';
  }, []);

  const handleImportSave = useCallback((json: string) => {
    if (!engineRef.current) {
      return { ok: false as const, error: 'Game engine is not ready yet.' };
    }
    return engineRef.current.importSaveJSON(json);
  }, []);

  const handleSyncCloud = useCallback(async () => {
    if (!engineRef.current) {
      return {
        status: 'offline' as const,
        save: null as never,
        message: 'Game engine is not ready yet.',
        syncedAt: Date.now(),
      };
    }
    return engineRef.current.syncSaveWithCloud();
  }, []);

  const handleCreateRoom = useCallback(
    (
      nickname: string,
      vehicle: VehicleId,
      paint: PaintId,
      equipment: EquipmentId,
      preferredCode?: string
    ) => {
      lobbyRef.current?.createRoom(nickname, vehicle, paint, equipment, preferredCode);
    },
    []
  );

  const handleJoinRoom = useCallback(
    (code: string, nickname: string, vehicle: VehicleId, paint: PaintId, equipment: EquipmentId) => {
      lobbyRef.current?.joinRoom(code, nickname, vehicle, paint, equipment);
    },
    []
  );

  const handleLeaveRoom = useCallback(() => {
    lobbyRef.current?.leaveRoom();
    engineRef.current?.clearRemotePlayers();
    setMpNotice(null);
  }, []);

  const handleUpdateProfile = useCallback(
    (profile: {
      nickname?: string;
      vehicle?: VehicleId;
      paint?: PaintId;
      equipment?: EquipmentId;
      bladeAngle?: -1 | 0 | 1;
    }) => {
      engineRef.current?.syncMultiplayerLoadout(profile);
      lobbyRef.current?.updateProfile(profile);
    },
    []
  );

  const handleToggleReady = useCallback((ready: boolean) => {
    lobbyRef.current?.setReady(ready);
  }, []);

  const handleUpdateSettings = useCallback((settings: Partial<MpLobbySettings>) => {
    lobbyRef.current?.updateSettings(settings);
  }, []);

  const handleStartMatch = useCallback(() => {
    lobbyRef.current?.startMatch();
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#cde0f2] select-none">
      {/* Isolated WebGL canvas container (never re-rendered on HUD state updates) */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {engineError && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-[#182636]/92 p-6 text-[#f3f7fb]">
          <div className="max-w-md rounded-2xl border border-white/15 bg-[#1e3147] p-6 shadow-2xl text-center">
            <h1 className="font-display text-2xl font-bold text-white">3D Preview Unavailable</h1>
            <p className="mt-2 text-sm text-[#b9d0e6]">
              Flurry Ridge could not start the 3D WebGL renderer ({engineError}). Please enable hardware acceleration or reload the preview.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-xl bg-[#c93a2b] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#b83224]"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {snap?.phase === 'title' && !lobbyOpen && (
        <TitleOverlay
          bestDay={snap.save.bestDay}
          bestScore={snap.save.bestScore}
          currentDay={snap.day}
          muted={snap.save.muted}
          isOnline={isOnline}
          onStart={handleStart}
          onOpenGarage={() => engineRef.current?.openShop()}
          onOpenMultiplayer={handleOpenLobby}
          onToggleMute={() => engineRef.current?.toggleMute()}
        />
      )}

      {snap?.phase === 'playing' && (
        <HudOverlay
          snap={snap}
          isOnline={isOnline}
          mpRoom={mpRoom}
          mpPlayerId={mpPlayerId}
          onAttachMinimap={attachMinimap}
          onOpenShop={() => engineRef.current?.openShop()}
          onOpenLobby={handleOpenLobby}
          onPause={() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
          }}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onSetBladeAngle={handleSetBladeAngle}
          onToggleBladeLift={handleToggleBladeLift}
          onToggleHeadlights={handleToggleHeadlights}
          onToggleCamera={handleToggleCamera}
        />
      )}

      {snap?.phase === 'shop' && (
        <ShopModal
          snap={snap}
          isOnline={isOnline}
          onBuyUpgrade={handleBuyUpgrade}
          onSelectEquipment={handleSelectEquipment}
          onSelectVehicle={handleSelectVehicle}
          onSelectPaint={handleSelectPaint}
          onRepair={handleRepair}
          onRefuel={handleRefuel}
          onClaimBadge={handleClaimBadge}
          onSelectLevel={handleSelectLevel}
          onStartContract={handleStartContract}
          onSetWeather={handleSetWeather}
          onBuyDemoCoins={handleBuyDemoCoins}
          onSetNickname={handleSetNickname}
          onExportSave={handleExportSave}
          onImportSave={handleImportSave}
          onSyncCloud={handleSyncCloud}
          onClose={() => engineRef.current?.closeShop()}
        />
      )}

      {snap?.phase === 'paused' && !lobbyOpen && (
        <PauseModal
          snap={snap}
          onResume={() => engineRef.current?.resumeGame()}
          onOpenShop={() => engineRef.current?.openShop()}
          onRestartDay={() => engineRef.current?.startNewDay(snap.day)}
          onExitToMenu={() => {
            if (mpRoomRef.current) {
              lobbyRef.current?.leaveRoom();
              setMpNotice(null);
            }
            engineRef.current?.exitToMainMenu();
          }}
          onResetSave={() => engineRef.current?.resetProgress()}
        />
      )}

      {snap?.phase === 'dayComplete' && snap.mpMatchResult && !lobbyOpen && (
        <MultiplayerResultModal
          result={snap.mpMatchResult}
          localPlayerId={mpPlayerId ?? snap.save.playerId ?? null}
          onReturnToLobby={() => {
            lobbyRef.current?.returnToLobby();
            setLobbyOpen(true);
          }}
          onOpenShop={() => engineRef.current?.openShop()}
          onExitToTitle={() => {
            lobbyRef.current?.leaveRoom();
            engineRef.current?.exitMultiplayerToTitle();
          }}
        />
      )}

      {snap?.phase === 'dayComplete' && !snap.mpMatchResult && !lobbyOpen && (
        <DayCompleteModal
          snap={snap}
          onNextDay={handleNextDay}
          onOpenShop={() => engineRef.current?.openShop()}
          onContinue={() => engineRef.current?.continueClearing()}
        />
      )}

      {snap?.phase === 'gameOver' && !lobbyOpen && (
        <GameOverModal
          snap={snap}
          onRetry={() => engineRef.current?.startNewDay(snap.day)}
          onOpenShop={() => engineRef.current?.openShop()}
        />
      )}

      {lobbyOpen && snap && (
        <LobbyModal
          connected={mpConnected}
          transportName={mpTransport}
          playerId={mpPlayerId}
          room={mpRoom}
          error={mpError}
          notice={mpNotice}
          defaultNickname={snap.save.nickname || defaultNickname}
          defaultVehicle={snap.save.vehicle}
          defaultPaint={snap.save.paint}
          defaultEquipment={snap.save.equipment}
          unlockedVehicles={snap.save.unlockedVehicles}
          unlockedPaints={snap.save.unlockedPaints}
          unlockedEquipment={snap.save.unlockedEquipment}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onUpdateProfile={handleUpdateProfile}
          onToggleReady={handleToggleReady}
          onUpdateSettings={handleUpdateSettings}
          onStartMatch={handleStartMatch}
          onClearError={() => setMpError(null)}
          onClose={handleCloseLobby}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <FlurryRidgeApp />
    </AppErrorBoundary>
  );
}
