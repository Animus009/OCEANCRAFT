import React, { Component, useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { GameHud } from './components/GameHud';
import { GameModals, type ActivePanel } from './components/GameModals';
import { MainMenu } from './components/MainMenu';
import { MobileControls } from './components/MobileControls';
import type { CustomSoundApi } from './components/SoundManagerSection';
import { signInWithGoogle, signOutCloud, subscribeAuth } from './firebase';
import type { SoundSlotKey } from './game/audio';
import { OceanCraftEngine } from './game/engine';
import { hasSavedWorld, loadSettings, saveSettings } from './game/storage';
import type { ChatMessage, GameMode, GameSettings, HudSnapshot, ScreenState } from './game/types';

class AppErrorBoundary extends Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#061826] text-[#f5efe2] p-6">
          <div className="max-w-md w-full bg-[#0b2338] border border-[#d4a359]/45 rounded-xl p-6 space-y-3 text-center">
            <h2 className="font-display text-xl font-bold text-[#ffd166]">Voyage Interrupted</h2>
            <p className="text-xs text-[#b7cde0] break-words">
              {this.state.error.message || 'An unexpected error occurred.'}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-[#d49b42] hover:bg-[#e3ab52] text-[#111c26] font-bold text-xs cursor-pointer"
            >
              Reload OCEANCRAFT
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function OceanCraftApp() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<OceanCraftEngine | null>(null);

  const [screen, setScreen] = useState<ScreenState>('menu');
  const [paused, setPaused] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [playerName, setPlayerName] = useState('Captain Mariner');
  const [hasSave, setHasSave] = useState(false);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const [customSoundNames, setCustomSoundNames] = useState<Record<string, string>>({});
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudAuthReady, setCloudAuthReady] = useState(false);

  useEffect(() => {
    setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0);
    hasSavedWorld('survival').then(setHasSave);
    return subscribeAuth((user, ready) => {
      setCloudUser(user);
      setCloudAuthReady(ready);
      if (user?.displayName) {
        setPlayerName((prev) =>
          prev === 'Captain Mariner' ? user.displayName!.slice(0, 20) : prev,
        );
      }
    });
  }, []);

  // Mount Three.js OceanCraftEngine once inside an isolated container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new OceanCraftEngine(mount, settings, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onChatMessage: (msg) =>
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev.slice(-49), msg];
        }),
      onPauseToggle: () => {
        setPaused((prev) => {
          const next = !prev;
          engine.setPaused(next);
          return next;
        });
      },
      onOpenPanel: (panel) => {
        setActivePanel((prev) => {
          const next = prev === panel ? null : panel;
          engine.setModalOpen(next !== null);
          return next;
        });
      },
    });

    engineRef.current = engine;
    engine.loadCustomSounds().then((names) => setCustomSoundNames(names)).catch(() => {});
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.applySettings(next);
  }, []);

  const handleStartMode = useCallback(
    (mode: GameMode, opts?: { seed?: number; roomId?: string; joinToken?: string }) => {
      setChatMessages([]);
      setActivePanel(null);
      setPaused(false);
      setScreen('playing');
      engineRef.current?.startNewGame(mode, { ...opts, playerName });
    },
    [playerName],
  );

  const handleContinueSave = useCallback(async () => {
    setChatMessages([]);
    setActivePanel(null);
    setPaused(false);
    const ok = await engineRef.current?.loadSavedGame();
    if (ok) setScreen('playing');
  }, []);

  const handleReturnMenu = useCallback(() => {
    setActivePanel(null);
    setPaused(false);
    setScreen('menu');
    engineRef.current?.returnToMenu();
    hasSavedWorld('survival').then(setHasSave);
  }, []);

  const handleSave = useCallback(async () => {
    const ok = await engineRef.current?.saveCurrentGame();
    if (ok) setHasSave(true);
  }, []);

  const handleOpenPanel = useCallback((panel: ActivePanel) => {
    setActivePanel(panel);
    engineRef.current?.setModalOpen(panel !== null);
  }, []);

  const handlePause = useCallback(() => {
    setPaused(true);
    engineRef.current?.setPaused(true);
  }, []);

  const handleResume = useCallback(() => {
    setPaused(false);
    engineRef.current?.setPaused(false);
    if (!isTouchDevice) {
      engineRef.current?.requestPointerLock();
    }
  }, [isTouchDevice]);

  const soundApi: CustomSoundApi = {
    customSoundNames,
    onUploadSound: async (key: SoundSlotKey, file: File) => {
      const eng = engineRef.current;
      if (!eng) return { ok: false, error: 'Audio engine not ready.' };
      const res = await eng.uploadCustomSound(key, file);
      setCustomSoundNames(eng.getCustomSoundNames());
      return res;
    },
    onUploadSoundBatch: async (files: FileList | File[]) => {
      const eng = engineRef.current;
      if (!eng) return { matched: [], unmatched: [], failed: [] };
      const res = await eng.uploadCustomSoundBatch(files);
      setCustomSoundNames(eng.getCustomSoundNames());
      return res;
    },
    onRemoveSound: async (key: SoundSlotKey) => {
      const eng = engineRef.current;
      if (!eng) return;
      await eng.removeCustomSound(key);
      setCustomSoundNames(eng.getCustomSoundNames());
    },
    onClearSounds: async () => {
      const eng = engineRef.current;
      if (!eng) return;
      await eng.clearCustomSounds();
      setCustomSoundNames({});
    },
    onPreviewSound: (key: SoundSlotKey) => {
      engineRef.current?.previewSound(key);
    },
  };

  const showMobileControls =
    screen === 'playing' &&
    !paused &&
    !activePanel &&
    (settings.mobileControlsMode === 'on' || (settings.mobileControlsMode === 'auto' && isTouchDevice));

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#061826]">
      {/* Isolated WebGL Viewport Container */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full" />

      {/* Title Screen Game Shell */}
      {screen === 'menu' && (
        <MainMenu
          hasSave={hasSave}
          playerName={playerName}
          onPlayerNameChange={setPlayerName}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          onStartMode={handleStartMode}
          onContinueSave={handleContinueSave}
          soundApi={soundApi}
          cloudUser={cloudUser}
          cloudAuthReady={cloudAuthReady}
          onCloudSignIn={signInWithGoogle}
          onCloudSignOut={signOutCloud}
        />
      )}

      {/* Active Gameplay HUD */}
      {screen === 'playing' && hud && (
        <GameHud
          hud={hud}
          muted={settings.muted}
          mobileActive={showMobileControls || isTouchDevice}
          onToggleMute={() => handleUpdateSettings({ ...settings, muted: !settings.muted })}
          onSelectSlot={(idx) => engineRef.current?.selectHotbarSlot(idx)}
          onOpenPanel={(p) => handleOpenPanel(p)}
          onPause={handlePause}
          onSave={handleSave}
          onRequestLock={() => engineRef.current?.requestPointerLock()}
          onToggleFlight={() => engineRef.current?.toggleFlight()}
          onSpawnIsland={() => engineRef.current?.spawnSandboxIsland()}
          onTriggerPirate={() => engineRef.current?.triggerPirateRaid()}
          onSetWeather={(w) => engineRef.current?.setWeather(w)}
          onSetTime={(t) => engineRef.current?.setTimeOfDay(t)}
          onUndo={() => engineRef.current?.undoBuild()}
          onRedo={() => engineRef.current?.redoBuild()}
        />
      )}

      {/* Mobile Touch Controls */}
      {showMobileControls && (
        <MobileControls
          settings={settings}
          onMove={(x, y) => engineRef.current?.setMobileMove(x, y)}
          onLook={(dx, dy) => engineRef.current?.addTouchLook(dx, dy)}
          onPrimary={() => engineRef.current?.triggerPrimaryAction()}
          onSecondary={() => engineRef.current?.triggerSecondaryAction()}
          onInteract={() => engineRef.current?.triggerInteract()}
          onJump={() => engineRef.current?.triggerJump()}
          onSprintChange={(a) => engineRef.current?.setMobileSprint(a)}
          onReload={() => engineRef.current?.triggerReload()}
          onOpenBuild={() => handleOpenPanel('build')}
          onSelectHook={() => engineRef.current?.selectHotbarSlot(0)}
        />
      )}

      {/* Interactive Modals & Pause Overlay */}
      {screen === 'playing' && hud && (
        <GameModals
          panel={activePanel}
          paused={paused}
          hud={hud}
          chatMessages={chatMessages}
          onClosePanel={() => handleOpenPanel(null)}
          onResume={handleResume}
          onSave={handleSave}
          onReturnMenu={handleReturnMenu}
          onCraft={(id) => engineRef.current?.craftRecipe(id)}
          onEquipToHotbar={(invIdx, hIdx) => engineRef.current?.equipSlotToHotbar(invIdx, hIdx)}
          onConsume={(src, idx) => engineRef.current?.useConsumableAt(src, idx)}
          onSelectBuild={(p) => engineRef.current?.selectBuildPiece(p)}
          onRotateBuild={() => engineRef.current?.rotateBuildPiece()}
          onRecruitRescue={() => engineRef.current?.recruitRescueCrew()}
          onSetCrewJob={(id, job) => engineRef.current?.setCrewJob(id, job)}
          onSetCrewCommand={(id, cmd) => engineRef.current?.setCrewCommand(id, cmd)}
          onDismissCrew={(id) => engineRef.current?.dismissCrew(id)}
          onTrackBoss={(id) => engineRef.current?.trackBossOnCompass(id)}
          onSpawnBoss={(id) => engineRef.current?.spawnBossById(id, true)}
          onTriggerPirateRaid={() => engineRef.current?.triggerPirateRaid()}
          onSendChat={(text, ch) => engineRef.current?.sendChatMessage(text, ch)}
          onUpdateHostConfig={(cfg) => engineRef.current?.updateHostRoomConfig(cfg)}
          onApplyTDMLoadout={(l) => engineRef.current?.applyTDMLoadout(l)}
          onRematchTDM={() => engineRef.current?.rematchTDM()}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          soundApi={soundApi}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <OceanCraftApp />
    </AppErrorBoundary>
  );
}
