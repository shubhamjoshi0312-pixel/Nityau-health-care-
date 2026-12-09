import React from 'react';

export const AYUVDWAR_BRAND = {
  mainBrand: 'AYUVDWAR',
  hindiName: 'आयुव्द्वार',
  taglineHi: 'स्वास्थ्य सेवा, आपके द्वार',
  taglineEn: 'Healthcare at Your Doorstep',
  domain: 'NityaAyu.co.in',
  colors: {
    primary: '#087A55',
    deepGreen: '#064B38',
    softMint: '#E9F3ED',
    warmWhite: '#F7F9F7',
    text: '#25352E',
    gold: '#D7B66D',
  },
} as const;

export interface AyuvdwarLogoProps {
  size?: number;
  variant?: 'color' | 'dark' | 'monochrome';
}

/**
 * Central AYUVDWAR Symbol Component (Open Doorway + Rising Life Leaf + Healthcare Cross).
 * Exported both as `AyuvdwarLogoSymbol` and `NityaAyuCrest` for drop-in compatibility.
 */
export const AyuvdwarLogoSymbol: React.FC<AyuvdwarLogoProps> = ({
  size = 44,
  variant = 'color',
}) => {
  if (variant === 'monochrome') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 128 128"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="AYUVDWAR (आयुव्द्वार) Monochrome Emblem"
      >
        <rect x="8" y="8" width="112" height="112" rx="28" stroke="#064B38" strokeWidth="6" />
        <path
          d="M30 102 V56 C30 35 45 20 64 20 C83 20 98 35 98 56 V102 H86 V56 C86 42 76 32 64 32 C52 32 42 42 42 56 V102 Z"
          fill="#064B38"
        />
        <rect x="22" y="100" width="84" height="6" rx="3" fill="#064B38" />
        <path
          d="M64 95 C64 74 47 64 47 51 C60 51 64 63 64 76 C64 60 70 46 83 45 C83 61 64 73 64 95 Z"
          fill="#064B38"
        />
        <path d="M64 96 V54" stroke="#064B38" strokeWidth="3.5" strokeLinecap="round" />
        <path d="M61 38 H67 V43 H72 V49 H67 V54 H61 V49 H56 V43 H61 Z" fill="#064B38" />
      </svg>
    );
  }

  const outerFill = variant === 'dark' ? '#087A55' : '#064B38';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="AYUVDWAR (आयुव्द्वार) — स्वास्थ्य सेवा, आपके द्वार"
    >
      <rect
        x="6"
        y="6"
        width="116"
        height="116"
        rx="30"
        fill={outerFill}
        stroke="#D7B66D"
        strokeWidth="3.5"
      />
      {/* Open Arched Doorway / Gateway (द्वार) */}
      <path
        d="M30 102 V56 C30 35 45 20 64 20 C83 20 98 35 98 56 V102 H86 V56 C86 42 76 32 64 32 C52 32 42 42 42 56 V102 Z"
        fill="#E9F3ED"
      />
      {/* Inner Illuminated Gateway Portal */}
      <path
        d="M44 102 V57 C44 45 53 36 64 36 C75 36 84 45 84 57 V102 Z"
        fill="#F7F9F7"
      />
      {/* Doorway Threshold Step */}
      <rect x="22" y="100" width="84" height="6" rx="3" fill="#D7B66D" />
      {/* Rising Life & Healing Leaves (आयु) */}
      <path
        d="M64 95 C64 74 47 64 47 51 C60 51 64 63 64 76 C64 60 70 46 83 45 C83 61 64 73 64 95 Z"
        fill="#087A55"
      />
      <path d="M64 96 V54" stroke="#064B38" strokeWidth="3.2" strokeLinecap="round" />
      {/* Healthcare Cross Beacon */}
      <path d="M61 40 H67 V45 H72 V51 H67 V56 H61 V51 H56 V45 H61 Z" fill="#087A55" />
    </svg>
  );
};

export const NityaAyuCrest = AyuvdwarLogoSymbol;
