import React from 'react';

// Reuse the exact symbol asset already used by the Android adaptive launcher icon.
// This keeps the website mark identical to the NityaAyu app branding.
const NITYAAYU_SYMBOL_URL =
  'https://raw.githubusercontent.com/shubhamjoshi0312-pixel/Nityau-health-care-/main/app/src/main/res/drawable/img_nityaayu_logo_symbol.png';

export const NityaAyuCrest: React.FC<{ size?: number }> = ({ size = 44 }) => (
  <img
    src={NITYAAYU_SYMBOL_URL}
    width={size}
    height={size}
    alt="NityaAyu Healthcare"
    draggable={false}
    style={{ display: 'block', width: size, height: size, objectFit: 'contain' }}
  />
);
