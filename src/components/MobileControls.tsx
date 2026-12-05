import React, { useEffect, useRef, useState } from 'react';
import { Anchor, ArrowUp, Crosshair, Hammer, Hand, RotateCw, Zap } from 'lucide-react';
import type { GameSettings } from '../game/types';

interface MobileControlsProps {
  settings: GameSettings;
  onMove: (x: number, y: number) => void;
  onLook: (dx: number, dy: number) => void;
  onPrimary: () => void;
  onSecondary: () => void;
  onInteract: () => void;
  onJump: () => void;
  onSprintChange: (active: boolean) => void;
  onReload: () => void;
  onOpenBuild: () => void;
  onSelectHook: () => void;
}

export function MobileControls({
  settings,
  onMove,
  onLook,
  onPrimary,
  onSecondary,
  onInteract,
  onJump,
  onSprintChange,
  onReload,
  onOpenBuild,
  onSelectHook,
}: MobileControlsProps) {
  const joyPointerId = useRef<number | null>(null);
  const joyCenter = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookPointerId = useRef<number | null>(null);
  const lastLook = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [knob, setKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [sprinting, setSprinting] = useState(false);
  const [compactPhone, setCompactPhone] = useState(() => typeof window !== 'undefined' && window.innerWidth < 520);

  useEffect(() => {
    const onResize = () => setCompactPhone(window.innerWidth < 520);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const joySize = compactPhone ? Math.min(settings.joystickSize, 104) : settings.joystickSize;
  const maxR = joySize * 0.38;
  const btnSize = compactPhone ? Math.max(40, Math.min(settings.buttonSize, 46)) : Math.max(44, settings.buttonSize);
  const opacity = settings.buttonOpacity;

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    joyPointerId.current = e.pointerId;
    joyCenter.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateJoy(e.clientX, e.clientY);
  };

  const updateJoy = (cx: number, cy: number) => {
    const dx = cx - joyCenter.current.x;
    const dy = cy - joyCenter.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    setKnob({ x: kx, y: ky });
    onMove(kx / maxR, -ky / maxR);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    updateJoy(e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== e.pointerId) return;
    joyPointerId.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  const handleLookDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    lookPointerId.current = e.pointerId;
    lastLook.current = { x: e.clientX, y: e.clientY };
  };

  const handleLookMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    const dx = e.clientX - lastLook.current.x;
    const dy = e.clientY - lastLook.current.y;
    lastLook.current = { x: e.clientX, y: e.clientY };
    onLook(dx * 1.4, dy * 1.4);
  };

  const handleLookUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    lookPointerId.current = null;
  };

  const toggleSprint = () => {
    const next = !sprinting;
    setSprinting(next);
    onSprintChange(next);
  };

  const leftHanded = settings.leftHandedMobile;

  return (
    <div className="fixed inset-0 z-15 pointer-events-none select-none">
      {/* Touch Camera Look Surface (covers half the screen opposite joystick) */}
      <div
        onPointerDown={handleLookDown}
        onPointerMove={handleLookMove}
        onPointerUp={handleLookUp}
        onPointerCancel={handleLookUp}
        className={`fixed top-16 bottom-20 w-1/2 pointer-events-auto touch-none ${leftHanded ? 'left-0' : 'right-0'}`}
        aria-label="Touch camera look area"
      />

      {/* Virtual Joystick */}
      <div
        onPointerDown={handleJoyDown}
        onPointerMove={handleJoyMove}
        onPointerUp={handleJoyUp}
        onPointerCancel={handleJoyUp}
        style={{
          width: joySize,
          height: joySize,
          opacity,
          bottom: 'calc(5rem + env(safe-area-inset-bottom, 0px))',
          ...(leftHanded
            ? { right: 'calc(1rem + env(safe-area-inset-right, 0px))' }
            : { left: 'calc(1rem + env(safe-area-inset-left, 0px))' }),
        }}
        className="fixed pointer-events-auto touch-none rounded-full bg-[#081a29]/65 border-2 border-[#d4a359]/60 flex items-center justify-center"
      >
        <div
          style={{
            width: joySize * 0.42,
            height: joySize * 0.42,
            transform: `translate(${knob.x}px, ${knob.y}px)`,
          }}
          className="rounded-full bg-[#d49b42]/90 border-2 border-[#fff3d1]"
        />
      </div>

      {/* Action Buttons Cluster */}
      <div
        style={{
          opacity,
          bottom: 'calc(5rem + env(safe-area-inset-bottom, 0px))',
          ...(leftHanded
            ? { left: 'calc(0.75rem + env(safe-area-inset-left, 0px))' }
            : { right: 'calc(0.75rem + env(safe-area-inset-right, 0px))' }),
        }}
        className="fixed pointer-events-auto touch-none grid grid-cols-3 gap-1.5 sm:gap-2.5"
      >
        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            onSelectHook();
            onPrimary();
          }}
          style={{ width: btnSize, height: btnSize }}
          className="rounded-full bg-[#0c2b45]/85 active:bg-[#194a70] border-2 border-[#48cae4]/65 flex flex-col items-center justify-center text-[#dff5ff]"
          aria-label="Cast Hook"
        >
          <Anchor className="w-4 h-4" />
          <span className="text-[9px] font-bold">Hook</span>
        </button>

        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            onInteract();
          }}
          style={{ width: btnSize, height: btnSize }}
          className="rounded-full bg-[#2a1b10]/90 active:bg-[#4a311d] border-2 border-[#d4a359]/75 flex flex-col items-center justify-center text-[#fff3d1]"
          aria-label="Interact"
        >
          <Hand className="w-4 h-4" />
          <span className="text-[9px] font-bold">Use</span>
        </button>

        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            onJump();
          }}
          style={{ width: btnSize, height: btnSize }}
          className="rounded-full bg-[#0c2b45]/85 active:bg-[#194a70] border-2 border-white/40 flex flex-col items-center justify-center text-white"
          aria-label="Jump"
        >
          <ArrowUp className="w-5 h-5" />
          <span className="text-[9px] font-bold">Jump</span>
        </button>

        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            onOpenBuild();
          }}
          style={{ width: btnSize, height: btnSize }}
          className="rounded-full bg-[#2a1b10]/90 active:bg-[#4a311d] border-2 border-[#d4a359]/55 flex flex-col items-center justify-center text-[#f4c063]"
          aria-label="Build"
        >
          <Hammer className="w-4 h-4" />
          <span className="text-[9px] font-bold">Build</span>
        </button>

        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            onPrimary();
          }}
          style={{ width: btnSize + 6, height: btnSize + 6 }}
          className="rounded-full bg-[#b5372f]/92 active:bg-[#d6453c] border-2 border-[#ffd6a5] flex flex-col items-center justify-center text-white"
          aria-label="Attack or Action"
        >
          <Crosshair className="w-5 h-5" />
          <span className="text-[9px] font-bold">Action</span>
        </button>

        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            onReload();
          }}
          style={{ width: btnSize, height: btnSize }}
          className="rounded-full bg-[#0c2b45]/85 active:bg-[#194a70] border-2 border-white/35 flex flex-col items-center justify-center text-white"
          aria-label="Reload or Rotate"
        >
          <RotateCw className="w-4 h-4" />
          <span className="text-[9px] font-bold">Rot/R</span>
        </button>

        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            toggleSprint();
          }}
          style={{ width: btnSize, height: btnSize }}
          className={`rounded-full border-2 flex flex-col items-center justify-center ${
            sprinting
              ? 'bg-[#d49b42] border-[#fff3d1] text-[#111c26]'
              : 'bg-[#0c2b45]/85 border-white/35 text-white'
          }`}
          aria-label="Toggle Sprint"
        >
          <Zap className="w-4 h-4" />
          <span className="text-[9px] font-bold">Sprint</span>
        </button>

        <button
          onPointerDown={(e) => {
            e.stopPropagation();
            onSecondary();
          }}
          style={{ width: btnSize, height: btnSize }}
          className="rounded-full bg-[#2a1b10]/85 border-2 border-[#e05252]/65 flex flex-col items-center justify-center text-[#ffd6d6]"
          aria-label="Secondary or Remove"
        >
          <span className="text-[10px] font-bold">Alt/Del</span>
        </button>
      </div>
    </div>
  );
}
