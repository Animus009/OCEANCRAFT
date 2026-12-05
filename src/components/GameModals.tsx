import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  Compass,
  Copy,
  Crosshair,
  Crown,
  Eye,
  Hammer,
  MapPin,
  RotateCw,
  Search,
  Send,
  Shield,
  Skull,
  Swords,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import {
  BOSS_CATEGORIES,
  BOSS_RANKS,
  BOSS_REGISTRY,
  FEATURED_BOSS_IDS,
  RANK_COLORS,
  getBossById,
  type BossCategoryId,
  type BossRank,
} from '../game/bosses';
import { BUILD_PIECES, CRAFTING_RECIPES, CREW_JOB_LABELS, ITEMS } from '../game/data';
import type {
  BuildPieceType,
  ChatMessage,
  CrewCommand,
  CrewJob,
  GameSettings,
  HudSnapshot,
} from '../game/types';
import { BossPortrait } from './BossPortrait';
import { ItemIcon } from './ItemIcon';
import { SoundManagerSection, type CustomSoundApi } from './SoundManagerSection';

export type ActivePanel = 'inventory' | 'map' | 'build' | 'crew' | 'bosses' | 'chat' | null;

interface GameModalsProps {
  panel: ActivePanel;
  paused: boolean;
  hud: HudSnapshot;
  chatMessages: ChatMessage[];
  onClosePanel: () => void;
  onResume: () => void;
  onSave: () => void;
  onReturnMenu: () => void;
  onCraft: (recipeId: string) => void;
  onEquipToHotbar: (invIdx: number, hotbarIdx: number) => void;
  onConsume: (source: 'hotbar' | 'inventory', idx: number) => void;
  onSelectBuild: (piece: BuildPieceType) => void;
  onRotateBuild: () => void;
  onRecruitRescue: () => void;
  onSetCrewJob: (crewId: string, job: CrewJob) => void;
  onSetCrewCommand: (crewId: string, cmd: CrewCommand) => void;
  onDismissCrew: (crewId: string) => void;
  onTrackBoss: (bossId: number) => void;
  onSpawnBoss: (bossId: number) => void;
  onTriggerPirateRaid: () => void;
  onSendChat: (text: string, channel: 'global' | 'team') => void;
  onUpdateHostConfig: (cfg: { locked?: boolean; allowBuild?: boolean; allowPvp?: boolean }) => void;
  onApplyTDMLoadout: (l: 'corsair' | 'sharpshooter' | 'breacher') => void;
  onRematchTDM: () => void;
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  soundApi: CustomSoundApi;
}

const ALL_JOBS = Object.keys(CREW_JOB_LABELS) as CrewJob[];

export function GameModals(props: GameModalsProps) {
  const { panel, paused, hud, onClosePanel, settings, onUpdateSettings, soundApi } = props;
  const [pauseAudioOpen, setPauseAudioOpen] = useState(false);
  const [invTab, setInvTab] = useState<'bag' | 'craft' | 'quests'>('bag');
  const [craftFilter, setCraftFilter] = useState<string>('All');
  const [selectedInvIdx, setSelectedInvIdx] = useState<number | null>(null);

  // Boss encyclopedia state
  const [bossSearch, setBossSearch] = useState('');
  const [bossCategory, setBossCategory] = useState<BossCategoryId | 'all'>('all');
  const [bossRank, setBossRank] = useState<BossRank | 'all'>('all');
  const [bossStatus, setBossStatus] = useState<'all' | 'discovered' | 'undiscovered' | 'defeated'>('all');
  const [bossPage, setBossPage] = useState(0);
  const [inspectBossId, setInspectBossId] = useState<number | null>(null);

  // Chat state
  const [chatText, setChatText] = useState('');
  const [chatChannel, setChatChannel] = useState<'global' | 'team'>('global');
  const [copiedCode, setCopiedCode] = useState(false);

  const resourceCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of [...hud.hotbar, ...hud.inventory]) {
      if (s) map[s.itemId] = (map[s.itemId] || 0) + s.count;
    }
    return map;
  }, [hud.hotbar, hud.inventory]);

  const featuredBosses = useMemo(
    () => FEATURED_BOSS_IDS.map((id) => getBossById(id)).filter((b): b is NonNullable<typeof b> => Boolean(b)),
    [],
  );

  const inspectedBoss = useMemo(
    () => (inspectBossId !== null ? getBossById(inspectBossId) ?? null : null),
    [inspectBossId],
  );

  const filteredBosses = useMemo(() => {
    const q = bossSearch.trim().toLowerCase();
    return BOSS_REGISTRY.filter((b) => {
      if (bossCategory !== 'all' && b.category !== bossCategory) return false;
      if (bossRank !== 'all' && b.rank !== bossRank) return false;
      const isDefeated = hud.defeatedBossIds.includes(b.id);
      const isDiscovered = isDefeated || hud.discoveredBossIds.includes(b.id) || Boolean(b.blueprint.featured);
      if (bossStatus === 'defeated' && !isDefeated) return false;
      if (bossStatus === 'discovered' && !isDiscovered) return false;
      if (bossStatus === 'undiscovered' && isDiscovered) return false;
      if (
        q &&
        !b.name.toLowerCase().includes(q) &&
        !b.title.toLowerCase().includes(q) &&
        !b.categoryLabel.toLowerCase().includes(q) &&
        !b.blueprint.arenaName.toLowerCase().includes(q) &&
        !b.rewardWeaponName.toLowerCase().includes(q) &&
        String(b.id) !== q
      ) {
        return false;
      }
      return true;
    });
  }, [bossSearch, bossCategory, bossRank, bossStatus, hud.defeatedBossIds, hud.discoveredBossIds]);

  // TDM Match Over Modal takes priority
  if (hud.mode === 'tdm' && hud.tdm?.matchOver) {
    const winnerLabel =
      hud.tdm.winner === 'blue' ? 'Azure Fleet Victory' : hud.tdm.winner === 'red' ? 'Crimson Corsairs Victory' : 'Draw';
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#04101b]/80 p-4">
        <div className="w-full max-w-md bg-[#081c2d] border-2 border-[#d4a359]/60 rounded-xl p-6 text-center space-y-4">
          <h2 className="font-display text-2xl font-bold text-[#ffd166]">{winnerLabel}</h2>
          <div className="flex justify-center gap-8 font-mono-num text-xl font-bold">
            <span className="text-[#64c4e8]">Azure {hud.tdm.blueScore}</span>
            <span className="text-[#ef7a6f]">Crimson {hud.tdm.redScore}</span>
          </div>
          <div className="text-xs text-[#b8cee0] font-mono-num">
            Your Record: {hud.tdm.playerKills} Eliminations · {hud.tdm.playerDeaths} Deaths
          </div>
          <div className="flex gap-3 pt-2">
            <button
              onClick={props.onRematchTDM}
              className="flex-1 py-2.5 rounded-lg bg-[#d49b42] hover:bg-[#e3ab52] text-[#111c26] font-bold text-sm cursor-pointer"
            >
              Play Rematch
            </button>
            <button
              onClick={props.onReturnMenu}
              className="flex-1 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold text-sm cursor-pointer"
            >
              Main Menu
            </button>
          </div>
        </div>
      </div>
    );
  }

  // PAUSE MODAL
  if (paused) {
    if (pauseAudioOpen) {
      return (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#04101b]/80 p-4">
          <div className="w-full max-w-2xl max-h-[86vh] flex flex-col bg-[#081c2d] border border-[#d4a359]/50 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Volume2 className="w-5 h-5 text-[#f4c063]" />
                <h2 className="font-display text-lg font-bold text-[#f6efe2]">Audio & Custom Sounds (MP3)</h2>
              </div>
              <button
                onClick={() => setPauseAudioOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-[#f5efe2] cursor-pointer"
              >
                Back to Pause
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-sm">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="flex justify-between text-xs text-[#9cb8cc] mb-1">
                    <span>Master</span>
                    <span className="font-mono-num">{Math.round(settings.masterVolume * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.masterVolume}
                    onChange={(e) => onUpdateSettings({ ...settings, masterVolume: Number(e.target.value) })}
                    className="w-full accent-[#d49b42]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-xs text-[#9cb8cc] mb-1">
                    <span>SFX</span>
                    <span className="font-mono-num">{Math.round(settings.sfxVolume * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.sfxVolume}
                    onChange={(e) => onUpdateSettings({ ...settings, sfxVolume: Number(e.target.value) })}
                    className="w-full accent-[#d49b42]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-xs text-[#9cb8cc] mb-1">
                    <span>Ambience</span>
                    <span className="font-mono-num">{Math.round(settings.ambienceVolume * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.ambienceVolume}
                    onChange={(e) => onUpdateSettings({ ...settings, ambienceVolume: Number(e.target.value) })}
                    className="w-full accent-[#d49b42]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-xs text-[#9cb8cc] mb-1">
                    <span>Music</span>
                    <span className="font-mono-num">{Math.round(settings.musicVolume * 100)}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.musicVolume}
                    onChange={(e) => onUpdateSettings({ ...settings, musicVolume: Number(e.target.value) })}
                    className="w-full accent-[#d49b42]"
                  />
                </div>
              </div>
              <SoundManagerSection {...soundApi} />
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#04101b]/75 p-4">
        <div className="w-full max-w-sm bg-[#081c2d] border border-[#d4a359]/50 rounded-xl p-6 space-y-4">
          <div className="text-center">
            <h2 className="font-display text-2xl font-bold text-[#f6efe2]">Voyage Paused</h2>
            <p className="text-xs text-[#9cb8cc] mt-1">
              {hud.mode === 'tdm'
                ? '5v5 Team Deathmatch'
                : `Day ${hud.day} · ${hud.raftTileCount} Raft Structures · ${hud.loadedChunks} Streamed Chunks`}
            </p>
          </div>

          {hud.mode === 'tdm' && hud.tdm && (
            <div className="space-y-1.5 pt-2 border-t border-white/10">
              <div className="text-xs text-[#9cb8cc]">Switch Combat Loadout</div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['corsair', 'sharpshooter', 'breacher'] as const).map((l) => (
                  <button
                    key={l}
                    onClick={() => props.onApplyTDMLoadout(l)}
                    className={`py-2 rounded text-xs font-semibold capitalize cursor-pointer ${
                      hud.tdm?.loadout === l ? 'bg-[#d49b42] text-[#111c26]' : 'bg-[#0e2a42] text-[#d6e8f2]'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              onClick={() => {
                setPauseAudioOpen(false);
                props.onResume();
              }}
              className="w-full py-2.5 rounded-lg bg-[#d49b42] hover:bg-[#e3ab52] text-[#111c26] font-bold text-sm cursor-pointer"
            >
              Resume Voyage
            </button>
            <button
              onClick={() => setPauseAudioOpen(true)}
              className="w-full py-2.5 rounded-lg bg-[#102d45] hover:bg-[#173e5e] text-[#ffd166] border border-[#d4a359]/45 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              Audio & Custom Sounds (MP3)
            </button>
            {hud.mode !== 'tdm' && (
              <button
                onClick={props.onSave}
                className="w-full py-2.5 rounded-lg bg-[#102d45] hover:bg-[#173e5e] text-[#f5efe2] border border-[#d4a359]/35 font-semibold text-sm cursor-pointer"
              >
                Save Progress
              </button>
            )}
            <button
              onClick={() => {
                setPauseAudioOpen(false);
                props.onReturnMenu();
              }}
              className="w-full py-2.5 rounded-lg bg-[#3a1a1c] hover:bg-[#4e2225] text-[#ffd6d6] font-semibold text-sm cursor-pointer"
            >
              Return to Main Menu
            </button>
          </div>
          <div className="pt-2 border-t border-white/10 text-center text-[10px] font-semibold tracking-[0.15em] uppercase text-[#e6b86a]/85">
            MADE BY ANIKET MUKHERJEE | GAME DEVELOPER
          </div>
        </div>
      </div>
    );
  }

  if (!panel) return null;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#04101b]/72 p-3 sm:p-6">
      {/* INVENTORY, CRAFTING & QUESTS */}
      {panel === 'inventory' && (
        <div className="w-full max-w-4xl max-h-[86vh] flex flex-col bg-[#091c2d] border border-[#d4a359]/45 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-lg font-bold text-[#f6efe2]">Satchel & Workbench</h2>
              <div className="flex gap-1 p-1 bg-[#0e283e] rounded-lg">
                {(['bag', 'craft', 'quests'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setInvTab(t)}
                    className={`px-3 py-1 rounded text-xs font-semibold capitalize cursor-pointer ${
                      invTab === t ? 'bg-[#d49b42] text-[#111c26]' : 'text-[#b7cde0]'
                    }`}
                  >
                    {t === 'bag' ? 'Inventory' : t === 'craft' ? 'Crafting' : 'Quests'}
                  </button>
                ))}
              </div>
            </div>
            <button onClick={onClosePanel} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 overflow-y-auto flex-1">
            {invTab === 'bag' && (
              <div className="space-y-4">
                <div className="text-xs text-[#9cb8cc]">
                  Click an item in your satchel to consume food/water, or select an item then click a Hotbar slot below to equip it.
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-8 gap-2">
                  {hud.inventory.map((slot, idx) => {
                    const def = slot ? ITEMS[slot.itemId] : null;
                    const isSel = selectedInvIdx === idx;
                    return (
                      <button
                        key={idx}
                        onClick={() => {
                          if (def?.category === 'consumable') {
                            props.onConsume('inventory', idx);
                          } else {
                            setSelectedInvIdx(isSel ? null : idx);
                          }
                        }}
                        className={`relative h-16 rounded-lg flex flex-col items-center justify-center p-1 transition-colors cursor-pointer ${
                          isSel
                            ? 'bg-[#6b4423] border-2 border-[#ffd166]'
                            : 'bg-[#122d44] border border-white/10 hover:border-[#d4a359]/50'
                        }`}
                      >
                        {def && (
                          <>
                            <ItemIcon iconKey={def.iconKey} className="w-7 h-7" />
                            <span className="text-[10px] text-[#dbe9f5] truncate max-w-full px-1">{def.name.split(' ')[0]}</span>
                            {slot && slot.count > 1 && (
                              <span className="absolute top-1 right-1.5 text-[10px] font-mono-num font-bold text-[#ffd166]">
                                {slot.count}
                              </span>
                            )}
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-white/10">
                  <div className="text-xs text-[#e6b86a] font-semibold mb-2">
                    Hotbar {selectedInvIdx !== null ? '— Click any slot below to swap equipped item' : ''}
                  </div>
                  <div className="grid grid-cols-9 gap-1.5">
                    {hud.hotbar.map((slot, hIdx) => {
                      const def = slot ? ITEMS[slot.itemId] : null;
                      return (
                        <button
                          key={hIdx}
                          onClick={() => {
                            if (selectedInvIdx !== null) {
                              props.onEquipToHotbar(selectedInvIdx, hIdx);
                              setSelectedInvIdx(null);
                            } else if (def?.category === 'consumable') {
                              props.onConsume('hotbar', hIdx);
                            }
                          }}
                          className="relative h-14 rounded-lg bg-[#2a1b10] border border-[#8c5d33] hover:border-[#ffd166] flex items-center justify-center cursor-pointer"
                        >
                          <span className="absolute top-0.5 left-1 text-[9px] font-mono-num text-[#c7ab87]">{hIdx + 1}</span>
                          {def && <ItemIcon iconKey={def.iconKey} className="w-7 h-7" />}
                          {slot && slot.count > 1 && (
                            <span className="absolute bottom-0.5 right-1 text-[10px] font-mono-num font-bold text-[#ffd166]">
                              {slot.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {invTab === 'craft' && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-1.5">
                  {['All', 'Tools', 'Weapons', 'Survival', 'Upgrades', 'Ammo'].map((cat) => (
                    <button
                      key={cat}
                      onClick={() => setCraftFilter(cat)}
                      className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                        craftFilter === cat ? 'bg-[#d49b42] text-[#111c26]' : 'bg-[#102b42] text-[#b7cde0]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {CRAFTING_RECIPES.filter((r) => craftFilter === 'All' || r.category === craftFilter).map((rec) => {
                    const outDef = ITEMS[rec.outputId];
                    const canCraft =
                      hud.mode === 'sandbox' ||
                      Object.entries(rec.cost).every(([id, need]) => (resourceCounts[id] || 0) >= need);
                    return (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-lg bg-[#0f2940] border border-white/10"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-lg bg-[#081a29] border border-[#d4a359]/35 flex items-center justify-center shrink-0">
                            {outDef && <ItemIcon iconKey={outDef.iconKey} className="w-7 h-7" />}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#f5efe2] truncate">
                              {rec.name}
                              {rec.requiresBench && hud.mode !== 'sandbox' && (
                                <span className="ml-1.5 text-[11px] font-normal text-[#e8b45a]">· Crafting Bench</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#9cb8cc] truncate">{rec.description}</div>
                            <div className="text-[11px] font-mono-num text-[#d4b178] mt-0.5">
                              {Object.entries(rec.cost)
                                .map(([id, n]) => `${ITEMS[id]?.name.split(' ')[0] ?? id}: ${hud.mode === 'sandbox' ? '∞' : resourceCounts[id] || 0}/${n}`)
                                .join(' · ')}
                            </div>
                          </div>
                        </div>
                        <button
                          onClick={() => props.onCraft(rec.id)}
                          disabled={!canCraft}
                          className={`px-3.5 py-2 rounded-lg text-xs font-bold shrink-0 ${
                            canCraft
                              ? 'bg-[#d49b42] hover:bg-[#e3ab52] text-[#111c26] cursor-pointer'
                              : 'bg-white/10 text-white/35 cursor-not-allowed'
                          }`}
                        >
                          Craft
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {invTab === 'quests' && (
              <div className="space-y-2.5">
                {hud.quests.map((q) => (
                  <div
                    key={q.id}
                    className={`p-3.5 rounded-lg border flex items-center justify-between gap-4 ${
                      q.completed ? 'bg-[#102f2b] border-[#38d9a9]/40' : 'bg-[#0f2940] border-white/10'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#f5efe2] flex items-center gap-2">
                        {q.completed && <Check className="w-4 h-4 text-[#52b788]" />}
                        {q.title}
                        <span className="text-xs font-normal text-[#9cb8cc]">· {q.category}</span>
                      </div>
                      <div className="text-xs text-[#b7cde0] mt-0.5">{q.description}</div>
                      <div className="text-[11px] text-[#f4c063] mt-1">Reward: {q.rewardText}</div>
                    </div>
                    <div className="font-mono-num text-sm font-bold text-[#72efdd] shrink-0">
                      {q.progress}/{q.target}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* RAFT BUILD PICKER */}
      {panel === 'build' && (
        <div className="w-full max-w-3xl max-h-[84vh] flex flex-col bg-[#091c2d] border border-[#d4a359]/45 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
            <div className="flex items-center gap-3">
              <Hammer className="w-5 h-5 text-[#e6b86a]" />
              <h2 className="font-display text-lg font-bold text-[#f6efe2]">Raft Construction Blueprints</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={props.onRotateBuild}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#122e47] text-xs text-[#f4c063] cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate ({hud.buildRotation * 90}°)
              </button>
              <button onClick={onClosePanel} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
          <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
            {BUILD_PIECES.map((bp) => {
              const selected = hud.selectedBuildPiece === bp.type;
              const canAfford =
                hud.mode === 'sandbox' ||
                Object.entries(bp.cost).every(([id, n]) => (resourceCounts[id] || 0) >= n);
              return (
                <button
                  key={bp.type}
                  onClick={() => {
                    props.onSelectBuild(bp.type);
                    onClosePanel();
                  }}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#3d2914] border-[#ffd166]'
                      : 'bg-[#0f2940] border-white/10 hover:border-[#d4a359]/55'
                  }`}
                >
                  <div className="text-sm font-semibold text-[#f5efe2]">{bp.name}</div>
                  <div className="text-[11px] text-[#9cb8cc] mt-0.5 leading-snug">{bp.description}</div>
                  <div className={`text-[11px] font-mono-num mt-2 ${canAfford ? 'text-[#80ed99]' : 'text-[#ef7a6f]'}`}>
                    {Object.entries(bp.cost)
                      .map(([id, n]) => `${ITEMS[id]?.name.split(' ')[0] ?? id} ${n}`)
                      .join(' · ')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* NAUTICAL EXPLORATION MAP */}
      {panel === 'map' && (
        <div className="w-full max-w-3xl max-h-[86vh] flex flex-col bg-[#091c2d] border border-[#d4a359]/45 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
            <div className="flex items-center gap-2.5">
              <Compass className="w-5 h-5 text-[#64c4e8]" />
              <h2 className="font-display text-lg font-bold text-[#f6efe2]">Archipelago Nautical Chart</h2>
            </div>
            <button onClick={onClosePanel} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-5 grid grid-cols-1 md:grid-cols-[1fr_250px] gap-4 overflow-y-auto">
            {/* 2D Nautical SVG Chart centered on Raft */}
            <div className="aspect-square w-full max-w-[440px] mx-auto bg-[#07263d] border-2 border-[#d4a359]/50 rounded-xl relative overflow-hidden">
              <svg viewBox="-220 -220 440 440" className="w-full h-full">
                {/* Range rings */}
                {[60, 120, 180].map((r) => (
                  <circle key={r} cx="0" cy="0" r={r} fill="none" stroke="rgba(144,224,239,0.16)" strokeDasharray="4 4" />
                ))}
                <line x1="-220" y1="0" x2="220" y2="0" stroke="rgba(144,224,239,0.12)" />
                <line x1="0" y1="-220" x2="0" y2="220" stroke="rgba(144,224,239,0.12)" />
                <text x="-5" y="-202" fill="#e6b86a" fontSize="13" fontWeight="bold">N</text>
                <text x="-4" y="212" fill="#9cb8cc" fontSize="12">S</text>
                <text x="204" y="4" fill="#9cb8cc" fontSize="12">E</text>
                <text x="-214" y="4" fill="#9cb8cc" fontSize="12">W</text>

                {/* POIs (Islands, Survivors, Bosses) */}
                {hud.pois.map((poi) => {
                  const dx = (poi.x - hud.raftX) * 0.72;
                  const dz = (poi.z - hud.raftZ) * 0.72;
                  if (Math.abs(dx) > 205 || Math.abs(dz) > 205) return null;
                  const fill =
                    poi.type === 'boss'
                      ? '#ef5b5b'
                      : poi.type === 'survivor'
                        ? '#ffd166'
                        : poi.type === 'pirate_camp'
                          ? '#f4a261'
                          : '#52b788';
                  return (
                    <g key={poi.id} transform={`translate(${dx}, ${dz})`}>
                      <circle r={poi.type === 'boss' ? 7 : 9} fill={fill} opacity={poi.discovered ? 0.92 : 0.45} />
                      <text y="-11" textAnchor="middle" fill="#f5efe2" fontSize="9">
                        {poi.name.slice(0, 16)}
                      </text>
                    </g>
                  );
                })}

                {/* Raft marker at center */}
                <rect x="-5" y="-5" width="10" height="10" fill="#d49b42" stroke="#fff3d1" strokeWidth="1.5" />
                {/* Player heading arrow */}
                <g
                  transform={`translate(${(hud.playerX - hud.raftX) * 0.72}, ${(hud.playerZ - hud.raftZ) * 0.72}) rotate(${hud.headingDeg})`}
                >
                  <polygon points="0,-9 5,6 0,3 -5,6" fill="#ffffff" />
                </g>
              </svg>
            </div>

            <div className="space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-[#0d273d] border border-white/10 space-y-1 font-mono-num">
                <div className="text-[#e6b86a] font-sans font-semibold">Telemetry</div>
                <div>Raft: X {hud.raftX} · Z {hud.raftZ}</div>
                <div>Player: X {hud.playerX} · Z {hud.playerZ}</div>
                <div>Speed: {hud.raftSpeed} knots</div>
                <div>Streamed Chunks: {hud.loadedChunks}</div>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-[#e6b86a]">Chart Legend</div>
                <div className="text-[#80ed99]">Green — Procedural Island</div>
                <div className="text-[#ffd166]">Gold — Stranded Crew Survivor</div>
                <div className="text-[#ef7a6f]">Red — Tracked Ocean Boss</div>
                <div className="text-white">White Arrow — Your Heading</div>
              </div>
              <button
                onClick={() => {
                  props.onTriggerPirateRaid();
                  onClosePanel();
                }}
                className="w-full py-2.5 rounded-lg bg-[#4a1a1a] hover:bg-[#612222] border border-[#ef6351]/50 text-[#ffd6d6] font-semibold cursor-pointer"
              >
                Signal Pirate Encounter Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREW MANAGEMENT MODAL */}
      {panel === 'crew' && (
        <div className="w-full max-w-4xl max-h-[85vh] flex flex-col bg-[#091c2d] border border-[#d4a359]/45 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
            <div className="flex items-center gap-3">
              <Users className="w-5 h-5 text-[#80ed99]" />
              <h2 className="font-display text-lg font-bold text-[#f6efe2]">Raft Crew Roster ({hud.crew.length}/10)</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={props.onRecruitRescue}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#d49b42] hover:bg-[#e3ab52] text-[#111c26] text-xs font-bold cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Hire Sailor ({75 + hud.crew.length * 25}g)
              </button>
              <button onClick={onClosePanel} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="p-5 overflow-y-auto space-y-3">
            {hud.crew.length === 0 ? (
              <div className="text-center py-10 space-y-2">
                <div className="text-base font-semibold text-[#f5efe2]">No crew members aboard yet</div>
                <p className="text-xs text-[#9cb8cc] max-w-md mx-auto">
                  Earn coins by looting island houses, temples, sunken chests, and ocean bosses, then hire sailors on islands (65g) or contract crew directly above.
                </p>
              </div>
            ) : (
              hud.crew.map((cm) => (
                <div
                  key={cm.id}
                  className="p-4 rounded-lg bg-[#0f2940] border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-11 h-11 rounded-lg border-2 border-[#d4a359]/60 flex items-center justify-center font-display font-bold text-lg text-white shrink-0"
                      style={{ backgroundColor: cm.outfitColor }}
                    >
                      {cm.name[0]}
                    </div>
                    <div>
                      <div className="text-sm font-bold text-[#f5efe2]">
                        {cm.name} <span className="text-xs font-normal text-[#9cb8cc]">· {cm.title}</span>
                      </div>
                      <div className="text-[11px] text-[#72efdd]">{cm.lastAction}</div>
                      <div className="text-[11px] text-[#9cb8cc] font-mono-num">
                        HP {cm.hp}/{cm.maxHp} · Morale {cm.morale}%
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={cm.job}
                      onChange={(e) => props.onSetCrewJob(cm.id, e.target.value as CrewJob)}
                      className="px-2.5 py-1.5 rounded bg-[#081a29] border border-[#d4a359]/40 text-xs text-[#f5efe2]"
                    >
                      {ALL_JOBS.map((j) => (
                        <option key={j} value={j}>
                          Job: {CREW_JOB_LABELS[j].label}
                        </option>
                      ))}
                    </select>

                    <div className="flex gap-1 bg-[#081a29] p-1 rounded">
                      {(['work', 'follow', 'stay', 'defend'] as CrewCommand[]).map((cmd) => (
                        <button
                          key={cmd}
                          onClick={() => props.onSetCrewCommand(cm.id, cmd)}
                          className={`px-2 py-1 rounded text-[11px] capitalize cursor-pointer ${
                            cm.command === cmd ? 'bg-[#d49b42] text-[#111c26] font-bold' : 'text-[#b7cde0]'
                          }`}
                        >
                          {cmd}
                        </button>
                      ))}
                    </div>

                    <button
                      onClick={() => props.onDismissCrew(cm.id)}
                      className="px-2.5 py-1.5 rounded bg-[#4a1a1a] hover:bg-[#612222] text-[11px] text-[#ffd6d6] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 500 BOSS ENCYCLOPEDIA — BROBLOX EDITION */}
      {panel === 'bosses' && (
        <div className="w-full max-w-6xl max-h-[90vh] flex flex-col bg-[#091c2d] border border-[#d4a359]/45 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
            <div className="flex items-center gap-3">
              {inspectedBoss ? (
                <button
                  onClick={() => setInspectBossId(null)}
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[#f6efe2] cursor-pointer"
                  aria-label="Back to Boss Encyclopedia"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <Skull className="w-5 h-5 text-[#ef7a6f]" />
              )}
              <div>
                <h2 className="font-display text-lg font-bold text-[#f6efe2]">
                  {inspectedBoss
                    ? `Boss Dossier · #${inspectedBoss.id} ${inspectedBoss.name}`
                    : 'BROBLOX Edition · 500 Unique Bosses Encyclopedia'}
                </h2>
                <div className="flex items-center gap-3 text-[11px] text-[#9cb8cc] font-mono-num">
                  <span>Defeated {hud.defeatedBossIds.length}/500</span>
                  <span>·</span>
                  <span>
                    Discovered{' '}
                    {
                      new Set([
                        ...FEATURED_BOSS_IDS,
                        ...hud.discoveredBossIds,
                        ...hud.defeatedBossIds,
                      ]).size
                    }
                    /500
                  </span>
                  <span>·</span>
                  <span>20 Categories × 25 Bosses</span>
                </div>
              </div>
            </div>
            <button
              onClick={() => {
                setInspectBossId(null);
                onClosePanel();
              }}
              className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {inspectedBoss ? (
            (() => {
              const b = inspectedBoss;
              const bp = b.blueprint;
              const defeated = hud.defeatedBossIds.includes(b.id);
              const discovered = defeated || hud.discoveredBossIds.includes(b.id) || Boolean(bp.featured);
              const rankColor = RANK_COLORS[b.rank];
              const formatSlug = (s: string) =>
                s
                  .split('_')
                  .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                  .join(' ');
              return (
                <div className="p-5 overflow-y-auto flex-1 space-y-5">
                  <div className="flex flex-col md:flex-row gap-5 bg-[#071522] border border-white/10 rounded-xl p-5">
                    <div className="flex flex-col items-center gap-2 shrink-0">
                      <BossPortrait boss={b} discovered={discovered} size="lg" />
                      <span
                        className="text-xs font-bold uppercase tracking-wider"
                        style={{ color: rankColor }}
                      >
                        {b.rank} Boss
                      </span>
                      <span className="text-[11px] font-mono-num text-[#ffd166]">
                        Lv.{b.level} · Tier {b.tier}
                      </span>
                    </div>

                    <div className="flex-1 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="font-display text-2xl font-bold text-[#f8f0dc]">
                              #{b.id} {discovered ? b.name : `Uncharted ${b.categoryLabel} Boss`}
                            </h3>
                            {defeated && <Check className="w-5 h-5 text-[#52b788]" />}
                          </div>
                          <div className="text-xs text-[#9cb8cc]">
                            {discovered ? b.title : 'Encounter or summon to reveal full identity'} · {b.categoryLabel} · Arena:{' '}
                            <span className="text-[#dce9f5]">{bp.arenaName}</span>
                          </div>
                        </div>

                        <div className="flex gap-2">
                          <button
                            onClick={() => {
                              props.onTrackBoss(b.id);
                              setInspectBossId(null);
                              onClosePanel();
                            }}
                            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#143754] hover:bg-[#1b4a70] text-xs font-semibold text-[#dce9f5] cursor-pointer"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            Track on Map
                          </button>
                          <button
                            onClick={() => {
                              props.onSpawnBoss(b.id);
                              setInspectBossId(null);
                              onClosePanel();
                            }}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9e2a2b] hover:bg-[#b83233] text-xs font-bold text-white cursor-pointer"
                          >
                            <Swords className="w-3.5 h-3.5" />
                            {hud.mode === 'survival' && !discovered && !bp.featured ? 'Summon (1 Core)' : 'Summon & Fight'}
                          </button>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-[#c9dce9]">{bp.lore}</p>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 text-xs font-mono-num">
                        <div className="bg-[#0c2235] rounded-lg p-2.5 border border-white/10">
                          <div className="text-[10px] uppercase text-[#8eaabf]">Health</div>
                          <div className="text-base font-bold text-[#f6efe2]">{b.maxHp.toLocaleString()}</div>
                        </div>
                        <div className="bg-[#0c2235] rounded-lg p-2.5 border border-white/10">
                          <div className="text-[10px] uppercase text-[#8eaabf]">Base Attack</div>
                          <div className="text-base font-bold text-[#ef7a6f]">{b.damage}</div>
                        </div>
                        <div className="bg-[#0c2235] rounded-lg p-2.5 border border-white/10">
                          <div className="text-[10px] uppercase text-[#8eaabf]">Combat Phases</div>
                          <div className="text-base font-bold text-[#ffd166]">{b.phases} Phases</div>
                        </div>
                        <div className="bg-[#0c2235] rounded-lg p-2.5 border border-white/10">
                          <div className="text-[10px] uppercase text-[#8eaabf]">Weakness</div>
                          <div className="text-base font-bold text-[#90e0ef] capitalize">{b.weakness}</div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-[#071522] border border-white/10 rounded-xl p-4 space-y-3">
                      <h4 className="font-display text-sm font-bold text-[#f4c063]">
                        BROBLOX Model, Texture & Material Spec
                      </h4>
                      <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-xs">
                        <div>
                          <span className="text-[#8eaabf]">Chassis:</span>{' '}
                          <span className="text-[#e8f1f8]">{formatSlug(bp.chassis)}</span>
                        </div>
                        <div>
                          <span className="text-[#8eaabf]">Headgear:</span>{' '}
                          <span className="text-[#e8f1f8]">{formatSlug(bp.headgear)}</span>
                        </div>
                        <div>
                          <span className="text-[#8eaabf]">Armor:</span>{' '}
                          <span className="text-[#e8f1f8]">{formatSlug(bp.armorStyle)}</span>
                        </div>
                        <div>
                          <span className="text-[#8eaabf]">Surface Texture:</span>{' '}
                          <span className="text-[#e8f1f8]">{formatSlug(bp.skinPattern)}</span>
                        </div>
                        <div>
                          <span className="text-[#8eaabf]">Weapon Rig:</span>{' '}
                          <span className="text-[#e8f1f8]">{formatSlug(bp.weaponType)}</span>
                        </div>
                        <div>
                          <span className="text-[#8eaabf]">Back Accessory:</span>{' '}
                          <span className="text-[#e8f1f8]">{formatSlug(bp.backAccessory)}</span>
                        </div>
                        <div>
                          <span className="text-[#8eaabf]">Personality:</span>{' '}
                          <span className="text-[#e8f1f8]">{bp.personality}</span>
                        </div>
                        <div>
                          <span className="text-[#8eaabf]">Shader Effect:</span>{' '}
                          <span className="text-[#e8f1f8] capitalize">{bp.materials.animatedEffect}</span>
                        </div>
                      </div>
                      <div className="pt-1 flex items-center gap-2 text-[11px] text-[#8eaabf]">
                        <span>Palette:</span>
                        {[
                          bp.palette.primary,
                          bp.palette.armor,
                          bp.palette.secondary,
                          bp.palette.cloth,
                          bp.palette.emissive,
                        ].map((hex, i) => (
                          <span
                            key={i}
                            className="w-5 h-5 rounded border border-white/20"
                            style={{ backgroundColor: hex }}
                            title={hex}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="bg-[#071522] border border-white/10 rounded-xl p-4 space-y-3">
                      <h4 className="font-display text-sm font-bold text-[#f4c063]">
                        Exclusive Loot & Unlock Condition
                      </h4>
                      <div className="space-y-2 text-xs">
                        <div className="flex items-start gap-2.5 bg-[#0c2235] border border-[#d4a359]/30 rounded-lg p-3">
                          <Award className="w-4 h-4 text-[#ffd166] shrink-0 mt-0.5" />
                          <div>
                            <div className="font-bold text-[#ffd166]">
                              Signature Weapon: {b.rewardWeaponName}
                            </div>
                            <div className="text-[#c7dceb] font-mono-num">
                              {bp.rewardWeaponDamage} DMG · Ability: {bp.rewardWeaponAbility}
                            </div>
                          </div>
                        </div>
                        <div className="text-[#c7dceb]">
                          <span className="text-[#8eaabf]">Trophy & Materials:</span> {bp.trophyName} ·{' '}
                          {b.rewardMaterial} ·{' '}
                          <span className="font-mono-num text-[#ffd166]">{b.rewardCoins}g</span>
                        </div>
                        <div className="text-[#c7dceb]">
                          <span className="text-[#8eaabf]">Unlock / Encounter:</span> {bp.unlockCondition}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="bg-[#071522] border border-white/10 rounded-xl p-4 space-y-3">
                    <h4 className="font-display text-sm font-bold text-[#f4c063]">
                      Combat Abilities & AI Telegraph Moveset
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {bp.abilitySpecs.map((ab) => (
                        <div
                          key={ab.name}
                          className="bg-[#0c2235] border border-white/10 rounded-lg p-3 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs text-[#f6efe2]">{ab.name}</span>
                            <span className="text-[11px] font-mono-num text-[#90e0ef]">
                              {formatSlug(ab.kind)} · {ab.cooldown}s CD
                            </span>
                          </div>
                          <p className="text-[11px] text-[#a7c2d6]">{ab.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()
          ) : (
            <>
              {/* Featured 5 BROBLOX Showcase Strip */}
              <div className="px-5 py-3 border-b border-white/10 bg-[#06131f]">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#ffd166] uppercase tracking-wider">
                    <Crown className="w-3.5 h-3.5" />
                    <span>Featured BROBLOX Flagship Bosses (#1–#5)</span>
                  </div>
                  <span className="text-[11px] text-[#8eaabf]">
                    Instant 3D Arena Summon · Signature Weapons
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                  {featuredBosses.map((fb) => {
                    const defeated = hud.defeatedBossIds.includes(fb.id);
                    return (
                      <div
                        key={fb.id}
                        className="flex items-center gap-2.5 p-2 rounded-lg bg-[#0c2338] border border-[#d4a359]/35"
                      >
                        <BossPortrait boss={fb} discovered size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <span className="font-display font-bold text-xs text-[#f8f0dc] truncate">
                              #{fb.id} {fb.name}
                            </span>
                            {defeated && <Check className="w-3.5 h-3.5 text-[#52b788] shrink-0" />}
                          </div>
                          <div className="text-[10px] font-mono-num text-[#9cb8cc] truncate">
                            <span style={{ color: RANK_COLORS[fb.rank] }}>{fb.rank}</span> · Lv.{fb.level}
                          </div>
                          <div className="flex gap-1.5 pt-1">
                            <button
                              onClick={() => setInspectBossId(fb.id)}
                              className="px-2 py-0.5 rounded bg-[#153957] hover:bg-[#1d4c73] text-[10px] text-[#dce9f5] cursor-pointer"
                            >
                              Dossier
                            </button>
                            <button
                              onClick={() => {
                                props.onSpawnBoss(fb.id);
                                onClosePanel();
                              }}
                              className="px-2 py-0.5 rounded bg-[#9e2a2b] hover:bg-[#b83233] text-[10px] font-bold text-white cursor-pointer"
                            >
                              Fight
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Search & 20-Category / 10-Rank / Discovery Filters */}
              <div className="px-5 py-3 border-b border-white/10 bg-[#071522] flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 text-[#8eaabf] absolute left-3 top-2.5" />
                  <input
                    value={bossSearch}
                    onChange={(e) => {
                      setBossSearch(e.target.value);
                      setBossPage(0);
                    }}
                    placeholder="Search boss name, arena, weapon, or #1–500..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0d273d] border border-white/15 text-xs text-white focus:outline-none focus:border-[#d4a359]"
                  />
                </div>

                <select
                  value={bossCategory}
                  onChange={(e) => {
                    setBossCategory(e.target.value as BossCategoryId | 'all');
                    setBossPage(0);
                  }}
                  className="px-3 py-2 rounded-lg bg-[#0d273d] border border-white/15 text-xs text-white"
                >
                  <option value="all">All 20 Categories (500)</option>
                  {BOSS_CATEGORIES.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.label} (25)
                    </option>
                  ))}
                </select>

                <select
                  value={bossRank}
                  onChange={(e) => {
                    setBossRank(e.target.value as BossRank | 'all');
                    setBossPage(0);
                  }}
                  className="px-3 py-2 rounded-lg bg-[#0d273d] border border-white/15 text-xs text-white"
                >
                  <option value="all">All 10 Ranks</option>
                  {BOSS_RANKS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>

                <select
                  value={bossStatus}
                  onChange={(e) => {
                    setBossStatus(e.target.value as 'all' | 'discovered' | 'undiscovered' | 'defeated');
                    setBossPage(0);
                  }}
                  className="px-3 py-2 rounded-lg bg-[#0d273d] border border-white/15 text-xs text-white"
                >
                  <option value="all">All Status</option>
                  <option value="discovered">Discovered</option>
                  <option value="undiscovered">Undiscovered Silhouette</option>
                  <option value="defeated">Defeated</option>
                </select>
              </div>

              {/* 500-Boss Cards Grid */}
              <div className="p-5 overflow-y-auto flex-1 grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredBosses.slice(bossPage * 24, (bossPage + 1) * 24).map((b) => {
                  const defeated = hud.defeatedBossIds.includes(b.id);
                  const discovered =
                    defeated || hud.discoveredBossIds.includes(b.id) || Boolean(b.blueprint.featured);
                  const rankColor = RANK_COLORS[b.rank];
                  return (
                    <div
                      key={b.id}
                      className={`p-3.5 rounded-lg border flex flex-col justify-between gap-2.5 ${
                        defeated
                          ? 'bg-[#102c27] border-[#52b788]/45'
                          : b.blueprint.featured
                            ? 'bg-[#112c46] border-[#d4a359]/50'
                            : 'bg-[#0f2940] border-white/10'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <BossPortrait boss={b} discovered={discovered} size="md" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-display font-bold text-sm text-[#f8f0dc] truncate">
                                  #{b.id} {b.name}
                                </span>
                                {defeated && <Check className="w-4 h-4 text-[#52b788] shrink-0" />}
                              </div>
                              <div className="text-[11px] text-[#9cb8cc] truncate">
                                <span className="font-semibold" style={{ color: rankColor }}>
                                  {b.rank}
                                </span>{' '}
                                · {b.categoryLabel} · {b.blueprint.arenaName}
                              </div>
                            </div>
                            <span className="font-mono-num text-xs font-bold text-[#ffd166] shrink-0">
                              Lv.{b.level}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 mt-2 text-[11px] font-mono-num text-[#d6e8f2] bg-[#081a29]/70 rounded px-2 py-1.5">
                            <span>HP {b.maxHp.toLocaleString()}</span>
                            <span>DMG {b.damage}</span>
                            <span>Phases {b.phases}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-[11px] text-[#b7cde0] truncate">
                        Weakness: <span className="text-[#90e0ef] capitalize">{b.weakness}</span> · Abilities:{' '}
                        {b.abilities.join(', ')}
                      </div>
                      <div className="text-[11px] text-[#e6b86a] truncate">
                        Signature Reward: {b.rewardWeaponName} · {b.blueprint.trophyName} · {b.rewardCoins}g
                      </div>

                      <div className="flex gap-2 pt-0.5">
                        <button
                          onClick={() => setInspectBossId(b.id)}
                          className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[#143754] hover:bg-[#1b4a70] text-xs text-[#d6e8f2] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Dossier
                        </button>
                        <button
                          onClick={() => {
                            props.onTrackBoss(b.id);
                            onClosePanel();
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#143754] hover:bg-[#1b4a70] text-xs text-[#d6e8f2] cursor-pointer"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          Track
                        </button>
                        <button
                          onClick={() => {
                            props.onSpawnBoss(b.id);
                            onClosePanel();
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded bg-[#9e2a2b] hover:bg-[#b83233] text-xs font-bold text-white cursor-pointer"
                        >
                          <Swords className="w-3.5 h-3.5" />
                          {hud.mode === 'survival' && !discovered && !b.blueprint.featured ? 'Summon (1 Core)' : 'Summon & Fight'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-5 py-3 border-t border-white/10 flex items-center justify-between text-xs text-[#9cb8cc]">
                <span className="font-mono-num">
                  Showing {filteredBosses.length === 0 ? 0 : bossPage * 24 + 1}–
                  {Math.min((bossPage + 1) * 24, filteredBosses.length)} of {filteredBosses.length} bosses
                </span>
                <div className="flex gap-2">
                  <button
                    disabled={bossPage === 0}
                    onClick={() => setBossPage((p) => Math.max(0, p - 1))}
                    className="px-3 py-1 rounded bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    Prev
                  </button>
                  <button
                    disabled={(bossPage + 1) * 24 >= filteredBosses.length}
                    onClick={() => setBossPage((p) => p + 1)}
                    className="px-3 py-1 rounded bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* CHAT & MULTIPLAYER ROOM CONTROLS */}
      {panel === 'chat' && (
        <div className="w-full max-w-xl max-h-[82vh] flex flex-col bg-[#091c2d] border border-[#d4a359]/45 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
            <h2 className="font-display text-lg font-bold text-[#f6efe2]">Radio & Crew Chat</h2>
            <button onClick={onClosePanel} className="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          {hud.multiplayerRoom && (
            <div className="px-5 py-3 bg-[#071624] border-b border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-[#f5efe2]">{hud.multiplayerRoom.name}</span>
                  <span className="text-[#9cb8cc] ml-2 font-mono-num">
                    {hud.multiplayerRoom.playerCount}/{hud.multiplayerRoom.maxPlayers} sailors
                  </span>
                </div>
                {hud.multiplayerRoom.code && (
                  <button
                    onClick={() => {
                      navigator.clipboard?.writeText(hud.multiplayerRoom?.code || '');
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 1800);
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#d49b42] text-[#111c26] font-mono-num font-bold cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Code: {hud.multiplayerRoom.code}
                  </button>
                )}
              </div>

              {hud.multiplayerRoom.isHost && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    onClick={() => props.onUpdateHostConfig({ locked: !hud.multiplayerRoom?.locked })}
                    className="px-2.5 py-1 rounded bg-[#102e47] text-[#dce9f5] cursor-pointer"
                  >
                    {hud.multiplayerRoom.locked ? 'Unlock Room' : 'Lock Room'}
                  </button>
                  <button
                    onClick={() => props.onUpdateHostConfig({ allowBuild: !hud.multiplayerRoom?.allowBuild })}
                    className="px-2.5 py-1 rounded bg-[#102e47] text-[#dce9f5] cursor-pointer"
                  >
                    Build: {hud.multiplayerRoom.allowBuild ? 'All' : 'Host Only'}
                  </button>
                  <button
                    onClick={() => props.onUpdateHostConfig({ allowPvp: !hud.multiplayerRoom?.allowPvp })}
                    className="px-2.5 py-1 rounded bg-[#102e47] text-[#dce9f5] cursor-pointer flex items-center gap-1"
                  >
                    <Shield className="w-3 h-3" />
                    PvP: {hud.multiplayerRoom.allowPvp ? 'On' : 'Off'}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="p-4 flex-1 overflow-y-auto space-y-2 min-h-[220px]">
            {props.chatMessages.length === 0 ? (
              <div className="text-xs text-[#8eaabf] text-center py-8">
                No radio transmissions yet. Say ahoy to your crew!
              </div>
            ) : (
              props.chatMessages.map((m) => (
                <div key={m.id} className="text-xs leading-relaxed">
                  <span
                    className={
                      m.channel === 'system'
                        ? 'text-[#f4c063] font-semibold'
                        : m.channel === 'team'
                          ? 'text-[#64c4e8] font-semibold'
                          : 'text-[#80ed99] font-semibold'
                    }
                  >
                    {m.senderName}:{' '}
                  </span>
                  <span className="text-[#eef5fa]">{m.text}</span>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatText.trim()) return;
              props.onSendChat(chatText.trim(), chatChannel);
              setChatText('');
            }}
            className="p-3 border-t border-white/10 flex gap-2 bg-[#071624]"
          >
            <select
              value={chatChannel}
              onChange={(e) => setChatChannel(e.target.value as 'global' | 'team')}
              className="px-2 py-2 rounded bg-[#0d273d] border border-white/15 text-xs text-white"
            >
              <option value="global">Global</option>
              <option value="team">Team</option>
            </select>
            <input
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Send message..."
              maxLength={200}
              className="flex-1 px-3 py-2 rounded bg-[#0d273d] border border-white/15 text-xs text-white focus:outline-none focus:border-[#d4a359]"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded bg-[#d49b42] hover:bg-[#e3ab52] text-[#111c26] font-bold text-xs flex items-center gap-1 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
