import React from 'react';
import {
  Backpack,
  BookOpen,
  CloudRain,
  Compass,
  Droplets,
  Flame,
  Hammer,
  Heart,
  Map as MapIcon,
  MessageSquare,
  Pause,
  Save,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { BUILD_PIECE_MAP, ITEMS } from '../game/data';
import type { HudSnapshot, WeatherType } from '../game/types';
import { ItemIcon } from './ItemIcon';

interface GameHudProps {
  hud: HudSnapshot;
  muted: boolean;
  mobileActive?: boolean;
  onToggleMute: () => void;
  onSelectSlot: (idx: number) => void;
  onOpenPanel: (panel: 'inventory' | 'map' | 'build' | 'crew' | 'bosses' | 'chat') => void;
  onPause: () => void;
  onSave: () => void;
  onRequestLock: () => void;
  // Sandbox shortcuts
  onToggleFlight: () => void;
  onSpawnIsland: () => void;
  onTriggerPirate: () => void;
  onSetWeather: (w: WeatherType) => void;
  onSetTime: (t: number) => void;
  onUndo: () => void;
  onRedo: () => void;
}

function formatClock(timeOfDay: number): string {
  const hrs = Math.floor(timeOfDay * 24);
  const mins = Math.floor((timeOfDay * 24 - hrs) * 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function headingLabel(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

export function GameHud({
  hud,
  muted,
  mobileActive = false,
  onToggleMute,
  onSelectSlot,
  onOpenPanel,
  onPause,
  onSave,
  onRequestLock,
  onToggleFlight,
  onSpawnIsland,
  onTriggerPirate,
  onSetWeather,
  onSetTime,
  onUndo,
  onRedo,
}: GameHudProps) {
  const activeSlot = hud.hotbar[hud.hotbarIndex];
  const activeItem = activeSlot ? ITEMS[activeSlot.itemId] : null;
  const buildDef = BUILD_PIECE_MAP[hud.selectedBuildPiece];

  const renderSurvivalBars = (compact: boolean) => (
    <div
      className={`${
        compact ? 'w-[148px] sm:w-[175px] p-1.5 space-y-1' : 'w-[185px] sm:w-[215px] p-2.5 space-y-1.5'
      } bg-[#2a1b10]/90 border-2 border-[#7d522c] rounded-lg`}
    >
      <div className="flex items-center gap-1.5">
        <Heart className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#ef5b5b] shrink-0 fill-current" />
        <div className="flex-1 h-2 sm:h-2.5 bg-[#170e08] rounded-sm overflow-hidden border border-[#5e3a1c]">
          <div className="h-full bg-[#d94848]" style={{ width: `${(hud.hp / hud.maxHp) * 100}%` }} />
        </div>
        <span className="font-mono-num text-[10px] sm:text-[11px] w-6 sm:w-7 text-right text-[#f5e7d3]">{hud.hp}</span>
      </div>

      {hud.mode !== 'tdm' && (
        <>
          <div className="flex items-center gap-1.5">
            <Flame className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#f4a261] shrink-0" />
            <div className="flex-1 h-2 sm:h-2.5 bg-[#170e08] rounded-sm overflow-hidden border border-[#5e3a1c]">
              <div className="h-full bg-[#e0923e]" style={{ width: `${hud.hunger}%` }} />
            </div>
            <span className="font-mono-num text-[10px] sm:text-[11px] w-6 sm:w-7 text-right text-[#f5e7d3]">{hud.hunger}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <Droplets className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#4cc9f0] shrink-0" />
            <div className="flex-1 h-2 sm:h-2.5 bg-[#170e08] rounded-sm overflow-hidden border border-[#5e3a1c]">
              <div className="h-full bg-[#2fa8d6]" style={{ width: `${hud.thirst}%` }} />
            </div>
            <span className="font-mono-num text-[10px] sm:text-[11px] w-6 sm:w-7 text-right text-[#f5e7d3]">{hud.thirst}</span>
          </div>
        </>
      )}

      {(hud.underwater || hud.oxygen < 99) && (
        <div className="flex items-center gap-1.5">
          <Wind className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#90e0ef] shrink-0" />
          <div className="flex-1 h-2 bg-[#170e08] rounded-sm overflow-hidden border border-[#3a6b7c]">
            <div className="h-full bg-[#72efdd]" style={{ width: `${hud.oxygen}%` }} />
          </div>
          <span className="font-mono-num text-[10px] w-6 sm:w-7 text-right text-[#caf0f8]">{hud.oxygen}</span>
        </div>
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2 sm:p-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))]">
      {/* TOP ROW: Compass + Boss/TDM Bar + Quick Menu Buttons */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-Left: Subtle Day / Weather / Multiplayer Room info (+ Compact Mobile Vitals) */}
        <div className="flex flex-col gap-1.5 shrink-0">
          <div className="bg-[#081a29]/85 border border-[#d4a359]/35 rounded-lg px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs text-[#e8f0f6] flex items-center gap-1.5 sm:gap-2.5 font-mono-num">
            {hud.weather === 'clear' ? (
              <Sun className="w-3.5 h-3.5 text-[#f4c063]" />
            ) : (
              <CloudRain className="w-3.5 h-3.5 text-[#64c4e8]" />
            )}
            <span>Day {hud.day}</span>
            <span className="opacity-40 hidden sm:inline">·</span>
            <span className="hidden sm:inline">{formatClock(hud.timeOfDay)}</span>
            <span className="opacity-40">·</span>
            <span className="text-[#f4c063]">{hud.coins}g</span>
            {hud.mode !== 'tdm' && (
              <>
                <span className="opacity-40 hidden sm:inline">·</span>
                <span className="hidden sm:inline text-[#8ecae6]">{hud.raftSpeed} kn</span>
              </>
            )}
          </div>

          {/* On touch/mobile or small viewports, dock compact vitals top-left so joystick and hotbar never collide */}
          <div className={mobileActive ? 'block' : 'block md:hidden'}>
            {renderSurvivalBars(true)}
          </div>

          {hud.multiplayerRoom && (
            <div className="bg-[#082136]/90 border border-[#48cae4]/40 rounded-lg px-3 py-1 text-[11px] text-[#cbe9f7] flex items-center gap-2">
              <span className="font-semibold">{hud.multiplayerRoom.name}</span>
              {hud.multiplayerRoom.code && (
                <span className="font-mono-num text-[#f4c063]">Code: {hud.multiplayerRoom.code}</span>
              )}
              <span className="font-mono-num">{hud.multiplayerRoom.playerCount}/{hud.multiplayerRoom.maxPlayers}</span>
            </div>
          )}

          {hud.mode === 'sandbox' && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-1 bg-[#081a29]/90 border border-[#d4a359]/35 rounded-lg p-1 text-[11px]">
              <button onClick={onToggleFlight} className={`px-2 py-1 rounded cursor-pointer ${hud.flying ? 'bg-[#d49b42] text-[#111c26] font-bold' : 'bg-white/10 text-[#dce9f5]'}`}>
                {hud.flying ? 'Fly: ON' : 'Fly'}
              </button>
              <button onClick={onSpawnIsland} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[#dce9f5] cursor-pointer">
                +Island
              </button>
              <button onClick={onTriggerPirate} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[#dce9f5] cursor-pointer">
                +Pirates
              </button>
              <button
                onClick={() => onSetWeather(hud.weather === 'clear' ? 'storm' : hud.weather === 'storm' ? 'rain' : 'clear')}
                className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[#dce9f5] cursor-pointer capitalize"
              >
                {hud.weather}
              </button>
              <button onClick={() => onSetTime(hud.timeOfDay + 0.25)} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[#dce9f5] cursor-pointer">
                +6h
              </button>
              <button onClick={onUndo} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[#dce9f5] cursor-pointer">
                Undo
              </button>
              <button onClick={onRedo} className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[#dce9f5] cursor-pointer">
                Redo
              </button>
            </div>
          )}
        </div>

        {/* Top-Center: Compass Strip + Boss Bar / Pirate Alert / TDM Scoreboard */}
        <div className="flex flex-col items-center gap-1.5 max-w-[460px] w-full">
          {hud.mode === 'tdm' && hud.tdm ? (
            <div className="bg-[#081a29]/92 border border-[#d4a359]/40 rounded-lg px-4 py-1.5 flex items-center gap-5 font-mono-num">
              <div className="text-center">
                <div className="text-[10px] text-[#64c4e8]">AZURE FLEET</div>
                <div className="text-lg font-bold text-[#90e0ef]">{hud.tdm.blueScore}</div>
              </div>
              <div className="text-center px-3 border-x border-white/15">
                <div className="text-xs font-bold text-[#f4c063]">
                  {Math.floor(hud.tdm.timeRemaining / 60)}:{String(Math.floor(hud.tdm.timeRemaining % 60)).padStart(2, '0')}
                </div>
                <div className="text-[10px] text-[#9cb8cc]">Goal {hud.tdm.scoreLimit}</div>
              </div>
              <div className="text-center">
                <div className="text-[10px] text-[#ef7a6f]">CRIMSON</div>
                <div className="text-lg font-bold text-[#ff8fa3]">{hud.tdm.redScore}</div>
              </div>
            </div>
          ) : (
            <div className="bg-[#081a29]/82 border border-[#d4a359]/30 rounded-lg px-3.5 py-1 flex items-center gap-3 text-xs font-mono-num text-[#d8e8f3]">
              <Compass className="w-3.5 h-3.5 text-[#e6b86a]" />
              <span className="font-bold text-[#f4c063]">{headingLabel(hud.headingDeg)}</span>
              <span>{hud.headingDeg}°</span>
              <span className="opacity-35">·</span>
              <span className="hidden sm:inline">X:{hud.playerX} Z:{hud.playerZ}</span>
            </div>
          )}

          {hud.activeBoss && (
            <div className="w-full max-w-[430px] bg-[#160b14]/94 border border-[#e05252]/65 rounded-lg px-3.5 py-2 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 truncate">
                  <span className="font-display font-bold text-[#ffd6a5]">{hud.activeBoss.name}</span>
                  <span className="text-[#e8b4b8] ml-1.5 font-mono-num">
                    · {hud.activeBoss.rank} · Lv.{hud.activeBoss.level}
                  </span>
                </div>
                <span className="font-mono-num text-[#ff9b9b] shrink-0">
                  {hud.activeBoss.hp}/{hud.activeBoss.maxHp}
                </span>
              </div>
              <div className="h-2.5 w-full bg-[#36161d] rounded overflow-hidden">
                <div
                  className="h-full bg-[#e04848] transition-all duration-150"
                  style={{ width: `${Math.max(0, (hud.activeBoss.hp / hud.activeBoss.maxHp) * 100)}%` }}
                />
              </div>
              <div className="text-[10px] text-[#f1c4c4] flex items-center justify-between gap-2">
                <span className="truncate">
                  {hud.activeBoss.arenaName} ·{' '}
                  {hud.activeBoss.phase === 1
                    ? 'Phase 1: Awakening'
                    : hud.activeBoss.phase === 2
                      ? 'Phase 2: Enraged'
                      : `Phase ${hud.activeBoss.phase}: Ultimate`}
                </span>
                <span className="shrink-0">Weakness: {hud.activeBoss.weakness}</span>
              </div>
              {hud.activeBoss.telegraphText && (
                <div className="text-[11px] font-bold text-[#ffd166] text-center bg-[#3b151a] rounded py-0.5 px-2">
                  {hud.activeBoss.telegraphText}
                </div>
              )}
            </div>
          )}

          {hud.pirateAlert && (
            <div className="bg-[#4a1414]/92 border border-[#ef6351]/65 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-[#ffe0d6]">
              {hud.pirateAlert}
            </div>
          )}

          {hud.statusToast && (
            <div className="bg-[#0a2236]/92 border border-[#d4a359]/45 rounded-lg px-3.5 py-1.5 text-xs text-[#f8f0dc] text-center">
              {hud.statusToast}
            </div>
          )}
        </div>

        {/* Top-Right: Compact Functional Menu Buttons */}
        <div className="pointer-events-auto flex items-center gap-1.5 flex-wrap justify-end">
          {hud.mode !== 'tdm' && (
            <>
              <button
                onClick={() => onOpenPanel('inventory')}
                title="Inventory & Crafting (Tab)"
                className="p-2 sm:px-2.5 sm:py-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <Backpack className="w-4 h-4 text-[#e6b86a]" />
                <span className="hidden lg:inline">Bag</span>
              </button>
              <button
                onClick={() => onOpenPanel('build')}
                title="Build Pieces (B)"
                className="p-2 sm:px-2.5 sm:py-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <Hammer className="w-4 h-4 text-[#e6b86a]" />
                <span className="hidden lg:inline">Build</span>
              </button>
              <button
                onClick={() => onOpenPanel('map')}
                title="World Map (M)"
                className="p-2 sm:px-2.5 sm:py-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <MapIcon className="w-4 h-4 text-[#64c4e8]" />
                <span className="hidden lg:inline">Map</span>
              </button>
              <button
                onClick={() => onOpenPanel('crew')}
                title="Crew Roster"
                className="p-2 sm:px-2.5 sm:py-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <Users className="w-4 h-4 text-[#80ed99]" />
                <span className="hidden lg:inline font-mono-num">{hud.crew.length}</span>
              </button>
              <button
                onClick={() => onOpenPanel('bosses')}
                title="500 Boss Compendium"
                className="p-2 sm:px-2.5 sm:py-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-[#ef7a6f]" />
                <span className="hidden lg:inline font-mono-num">{hud.defeatedBossIds.length}/500</span>
              </button>
              <button
                onClick={onSave}
                title="Save Voyage"
                className="p-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] cursor-pointer"
              >
                <Save className="w-4 h-4 text-[#e6b86a]" />
              </button>
            </>
          )}
          <button
            onClick={() => onOpenPanel('chat')}
            title="Chat"
            className="p-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] cursor-pointer"
          >
            <MessageSquare className="w-4 h-4 text-[#64c4e8]" />
          </button>
          <button
            onClick={onToggleMute}
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-[#ef7a6f]" /> : <Volume2 className="w-4 h-4 text-[#dbe9f5]" />}
          </button>
          <button
            onClick={onPause}
            title="Pause (Esc)"
            className="p-2 rounded-lg bg-[#081a29]/88 hover:bg-[#12304a] border border-[#d4a359]/35 text-[#f5efe2] cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* CENTER CROSSHAIR & INTERACT PROMPT */}
      <div className="fixed inset-0 flex flex-col items-center justify-center pointer-events-none">
        {hud.mode === 'tdm' && hud.tdm && hud.tdm.respawnTimer > 0 ? (
          <div className="bg-[#1c0d14]/92 border border-[#ef6351]/60 rounded-xl px-6 py-4 text-center">
            <div className="font-display text-lg font-bold text-[#ffd6a5]">Eliminated</div>
            <div className="text-xs text-[#e2b4b4] font-mono-num mt-1">
              Respawning in {hud.tdm.respawnTimer.toFixed(1)}s...
            </div>
          </div>
        ) : (
          <div className="relative flex items-center justify-center">
            <div className="w-1.5 h-1.5 rounded-full bg-white/90 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
            <div className="absolute w-5 h-5 rounded-full border border-white/45" />
          </div>
        )}

        {hud.interactPrompt && (
          <div className="mt-8 bg-[#0b1f30]/90 border border-[#d4a359]/55 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-[#fff3d1]">
            {hud.interactPrompt}
          </div>
        )}

        {!mobileActive && !hud.pointerLocked && hud.mode !== 'tdm' && (
          <button
            onClick={onRequestLock}
            className="pointer-events-auto mt-3 px-3 py-1 rounded-md bg-[#081a29]/75 hover:bg-[#0e2d47] border border-white/15 text-[11px] text-[#cbe2f2] cursor-pointer"
          >
            Click ocean to lock mouse look (or drag to look)
          </button>
        )}
      </div>

      {/* TDM KILL FEED (Top-right below icons) */}
      {hud.mode === 'tdm' && hud.tdm && hud.tdm.killFeed.length > 0 && (
        <div className="fixed top-16 right-4 flex flex-col gap-1 items-end pointer-events-none">
          {hud.tdm.killFeed.map((entry) => (
            <div
              key={entry.id}
              className="bg-[#081a29]/85 border border-white/10 rounded px-2.5 py-1 text-[11px] flex items-center gap-1.5"
            >
              <span className={entry.killerTeam === 'blue' ? 'text-[#64c4e8] font-semibold' : 'text-[#ef7a6f] font-semibold'}>
                {entry.killer}
              </span>
              <span className="text-[#8eaabf]">[{entry.weapon}]</span>
              <span className={entry.victimTeam === 'blue' ? 'text-[#64c4e8]' : 'text-[#ef7a6f]'}>{entry.victim}</span>
            </div>
          ))}
        </div>
      )}

      {/* BOTTOM ROW: Classic Wooden-Framed Survival Bars (Desktop) + 9-Slot Hotbar */}
      <div className="flex items-end justify-between gap-2 sm:gap-3">
        {/* Bottom-Left: Survival Bars (Desktop only when mobile controls aren't occupying bottom-left) */}
        <div className={mobileActive ? 'hidden' : 'hidden md:block'}>
          {renderSurvivalBars(false)}
        </div>

        {/* Bottom-Center: Wooden-Framed 9-Slot Hotbar */}
        <div className="flex flex-col items-center gap-1 sm:gap-1.5 mx-auto max-w-full">
          <div className="text-[10px] sm:text-[11px] font-semibold text-[#f8f0dc] bg-[#081a29]/82 px-2.5 sm:px-3 py-0.5 rounded border border-[#d4a359]/30 max-w-[92vw] truncate">
            {hud.buildMode
              ? mobileActive
                ? `Build: ${buildDef.name}`
                : `Build: ${buildDef.name} (LMB Place · R Rotate · B Pieces · RMB Remove)`
              : activeItem
                ? `${activeItem.name}${activeItem.magSize ? ` · ${activeSlot?.ammo ?? 0}/${activeItem.magSize}` : ''}`
                : 'Empty Hand'}
          </div>

          <div className="pointer-events-auto flex items-center gap-0.5 sm:gap-1 bg-[#2a1b10]/92 border-2 border-[#8c5d33] rounded-lg p-1 sm:p-1.5 max-w-full overflow-x-auto">
            {hud.hotbar.map((slot, idx) => {
              const def = slot ? ITEMS[slot.itemId] : null;
              const selected = idx === hud.hotbarIndex;
              return (
                <button
                  key={idx}
                  onClick={() => onSelectSlot(idx)}
                  className={`relative w-8 h-8 sm:w-12 sm:h-12 shrink-0 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#6b4423] border-2 border-[#ffd166]'
                      : 'bg-[#422a17]/85 border border-[#7c502b] hover:bg-[#52351e]'
                  }`}
                >
                  <span className="absolute top-0.5 left-0.5 sm:left-1 text-[8px] sm:text-[9px] font-mono-num text-[#d8c1a3] opacity-75">
                    {idx + 1}
                  </span>
                  {def && <ItemIcon iconKey={def.iconKey} className="w-5 h-5 sm:w-7 sm:h-7" />}
                  {slot && slot.count > 1 && (
                    <span className="absolute bottom-0 right-0.5 sm:bottom-0.5 sm:right-1 text-[9px] sm:text-[10px] font-mono-num font-bold text-[#fff3d1]">
                      {slot.count}
                    </span>
                  )}
                  {def?.magSize && slot && (
                    <span className="absolute bottom-0 right-0.5 sm:bottom-0.5 sm:right-1 text-[8px] sm:text-[9px] font-mono-num font-bold text-[#90e0ef]">
                      {slot.ammo ?? 0}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom-Right Spacer / Active Quest Hint (desktop only) */}
        <div className="hidden xl:block w-[215px]">
          {hud.mode !== 'tdm' && (() => {
            const activeQuest = hud.quests.find((q) => !q.completed);
            if (!activeQuest) return null;
            return (
              <div className="bg-[#081a29]/85 border border-[#d4a359]/35 rounded-lg px-3 py-2 text-xs">
                <div className="text-[10px] font-semibold text-[#e6b86a]">Active Objective</div>
                <div className="font-semibold text-[#f5efe2] mt-0.5">{activeQuest.title}</div>
                <div className="text-[11px] text-[#9cb8cc] mt-0.5 leading-snug">{activeQuest.description}</div>
                <div className="font-mono-num text-[11px] text-[#72efdd] mt-1">
                  Progress: {activeQuest.progress}/{activeQuest.target}
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
