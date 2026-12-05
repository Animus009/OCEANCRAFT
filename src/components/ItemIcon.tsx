import React from 'react';

export function OceanCraftLogo({ className = '' }: { className?: string }) {
  return (
    <div className={`select-none ${className}`}>
      <svg
        viewBox="0 0 460 118"
        className="w-full max-w-[430px] h-auto drop-shadow-[0_6px_18px_rgba(4,16,28,0.75)]"
        aria-label="OCEANCRAFT"
      >
        <defs>
          <linearGradient id="ocGold" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fff3d1" />
            <stop offset="48%" stopColor="#e6b86a" />
            <stop offset="100%" stopColor="#a96f2d" />
          </linearGradient>
          <linearGradient id="ocSea" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#48cae4" />
            <stop offset="50%" stopColor="#90e0ef" />
            <stop offset="100%" stopColor="#48cae4" />
          </linearGradient>
        </defs>

        {/* Compass rose emblem */}
        <g transform="translate(48, 56)">
          <circle cx="0" cy="0" r="34" fill="rgba(7,26,42,0.85)" stroke="url(#ocGold)" strokeWidth="2.5" />
          <circle cx="0" cy="0" r="27" fill="none" stroke="rgba(230,184,106,0.35)" strokeWidth="1" />
          <polygon points="0,-29 6,-6 29,0 6,6 0,29 -6,6 -29,0 -6,-6" fill="url(#ocGold)" />
          <polygon points="0,-18 4,-4 18,0 4,4 0,18 -4,4 -18,0 -4,-4" fill="#0b2840" />
          <circle cx="0" cy="0" r="4" fill="#fff3d1" />
        </g>

        {/* Title lettering */}
        <text
          x="98"
          y="64"
          fill="url(#ocGold)"
          fontFamily="Cinzel, Georgia, serif"
          fontWeight="800"
          fontSize="44"
          letterSpacing="3"
        >
          OCEANCRAFT
        </text>

        {/* Carved wave underline */}
        <path
          d="M 98 78 Q 130 70 162 78 T 226 78 T 290 78 T 354 78 T 418 78"
          fill="none"
          stroke="url(#ocSea)"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <text
          x="100"
          y="99"
          fill="#d6e8f2"
          fontFamily="Plus Jakarta Sans, sans-serif"
          fontWeight="600"
          fontSize="12.5"
          letterSpacing="4.5"
        >
          SURVIVE · BUILD · CONQUER THE SEA
        </text>
      </svg>
    </div>
  );
}

export function ItemIcon({ iconKey, className = 'w-7 h-7' }: { iconKey: string; className?: string }) {
  switch (iconKey) {
    case 'hook':
    case 'hook_iron':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path
            d="M8 24 L20 12 M18 6 C24 6 26 11 22 15 M12 10 L22 10 M20 12 L25 18"
            fill="none"
            stroke={iconKey === 'hook_iron' ? '#f4c063' : '#d5dde5'}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <path d="M5 27 L11 21" stroke="#b57c41" strokeWidth="4" strokeLinecap="round" />
        </svg>
      );
    case 'hammer':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M7 25 L19 13" stroke="#c89252" strokeWidth="3.6" strokeLinecap="round" />
          <path d="M14 8 L24 18 L27 15 L17 5 Z" fill="#9fb0bf" stroke="#364652" strokeWidth="1.2" />
        </svg>
      );
    case 'axe':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M7 26 L20 12" stroke="#b97f42" strokeWidth="3.4" strokeLinecap="round" />
          <path d="M16 9 C21 5 26 8 27 15 C22 17 18 15 15 12 Z" fill="#cbd5e1" stroke="#334155" strokeWidth="1.3" />
          <path d="M24 9 C26 11 26.5 13 26.5 14.5" stroke="#f8fafc" strokeWidth="1.2" fill="none" />
        </svg>
      );
    case 'spear':
    case 'iron_spear':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M6 26 L22 10" stroke="#a66f38" strokeWidth="2.8" strokeLinecap="round" />
          <polygon points="27,5 23,14 18,9" fill={iconKey === 'iron_spear' ? '#cbd5e1' : '#e0b070'} />
        </svg>
      );
    case 'trident':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M7 26 L21 12" stroke="#38bdf8" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M16 7 L26 6 L25 16 M18 11 L25 9" fill="none" stroke="#90e0ef" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'sword':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M7 25 L12 20" stroke="#7c4b23" strokeWidth="3.4" strokeLinecap="round" />
          <path d="M9 17 L15 23" stroke="#e6b85c" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M13 19 Q21 14 26 6 Q18 10 11 17 Z" fill="#dce5ed" />
        </svg>
      );
    case 'bow':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M10 6 C23 9 23 23 10 26" fill="none" stroke="#c88d4b" strokeWidth="3" strokeLinecap="round" />
          <line x1="10" y1="6" x2="10" y2="26" stroke="#e2d5bd" strokeWidth="1.4" />
          <line x1="7" y1="16" x2="25" y2="16" stroke="#b9c7d4" strokeWidth="2" />
        </svg>
      );
    case 'pistol':
    case 'rifle':
    case 'shotgun':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <rect x="6" y="12" width={iconKey === 'rifle' ? '22' : '18'} height="4.5" rx="1" fill="#8b9aa8" />
          <path d="M7 16 L12 16 L10 24 L6 23 Z" fill="#8c5628" />
          <rect x="12" y="16" width="5" height="2.5" fill="#d4a359" />
        </svg>
      );
    case 'rod':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M6 26 Q14 14 25 6" fill="none" stroke="#d4a359" strokeWidth="2.6" strokeLinecap="round" />
          <path d="M25 6 L25 22" stroke="#cceeff" strokeWidth="1.2" strokeDasharray="2 2" />
          <circle cx="25" cy="23" r="2.2" fill="#e63946" />
        </svg>
      );
    case 'water':
    case 'cup':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M9 10 L11 25 L21 25 L23 10 Z" fill="#9c6a3b" stroke="#5e3a18" strokeWidth="1.5" />
          {iconKey === 'water' && <ellipse cx="16" cy="11.5" rx="6" ry="2.2" fill="#4cc9f0" />}
        </svg>
      );
    case 'wood':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <rect x="4" y="9" width="24" height="6" rx="1.5" fill="#c88d4b" stroke="#6c421a" strokeWidth="1.2" />
          <rect x="5" y="17" width="22" height="6" rx="1.5" fill="#b37838" stroke="#6c421a" strokeWidth="1.2" />
        </svg>
      );
    case 'plastic':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <rect x="10" y="9" width="12" height="17" rx="3" fill="#64c4e8" stroke="#1d6fa5" strokeWidth="1.4" />
          <rect x="13" y="5" width="6" height="4" rx="1" fill="#e63946" />
        </svg>
      );
    case 'leaf':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <path d="M6 24 C8 10 18 6 26 8 C24 18 18 24 6 24 Z" fill="#5cb846" stroke="#2f6e22" strokeWidth="1.4" />
          <path d="M7 23 L22 11" stroke="#a6e288" strokeWidth="1.4" />
        </svg>
      );
    case 'rope':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <circle cx="16" cy="16" r="9" fill="none" stroke="#d4b178" strokeWidth="4" />
          <circle cx="16" cy="16" r="5" fill="none" stroke="#9e7a47" strokeWidth="2" />
        </svg>
      );
    case 'scrap':
    case 'metal':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <polygon
            points="6,21 11,11 26,11 21,21"
            fill={iconKey === 'metal' ? '#cbd5e1' : '#7b8794'}
            stroke="#334155"
            strokeWidth="1.5"
          />
        </svg>
      );
    case 'stone':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <polygon points="7,22 10,10 21,8 26,17 20,24" fill="#94a3b8" stroke="#475569" strokeWidth="1.5" />
        </svg>
      );
    case 'raw_fish':
    case 'cooked_fish':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <ellipse
            cx="15"
            cy="16"
            rx="9"
            ry="5.5"
            fill={iconKey === 'cooked_fish' ? '#e08b3e' : '#58b4d1'}
            stroke="#243b4a"
            strokeWidth="1.2"
          />
          <polygon points="23,16 29,11 29,21" fill={iconKey === 'cooked_fish' ? '#c26c26' : '#3a8fb7'} />
          <circle cx="10" cy="15" r="1.4" fill="#111" />
        </svg>
      );
    case 'coconut':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <circle cx="16" cy="17" r="9" fill="#7c4d28" stroke="#452710" strokeWidth="1.5" />
          <circle cx="13" cy="14" r="1.4" fill="#3a1f0b" />
          <circle cx="17" cy="13" r="1.4" fill="#3a1f0b" />
        </svg>
      );
    case 'medkit':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <rect x="6" y="9" width="20" height="16" rx="2.5" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="1.4" />
          <path d="M16 12 V22 M11 17 H21" stroke="#dc2626" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );
    case 'essence':
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <polygon points="16,4 26,16 16,28 6,16" fill="#48cae4" stroke="#ffd166" strokeWidth="2" />
          <polygon points="16,10 21,16 16,22 11,16" fill="#fff3b0" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 32 32" className={className}>
          <circle cx="16" cy="16" r="8" fill="#d4a359" />
        </svg>
      );
  }
}
