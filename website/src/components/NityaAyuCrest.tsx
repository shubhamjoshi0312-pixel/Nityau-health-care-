import React from 'react';

/**
 * AYUVDWAR brand emblem: a connected-care infinity mark with a subtle
 * medical cross, rendered as inline SVG so it stays crisp at every size.
 */
export const NityaAyuCrest: React.FC<{ size?: number }> = ({ size = 44 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="AYUVDWAR Healthcare brand emblem"
    >
      <circle cx="32" cy="32" r="30" fill="#075B49" stroke="#D7B66D" strokeWidth="2.5" />
      <path
        d="M32 32C25.8 23.8 21.7 19 16.8 19C10.8 19 8 24.7 8 32C8 39.3 10.8 45 16.8 45C21.7 45 25.8 40.2 32 32ZM32 32C38.2 23.8 42.3 19 47.2 19C53.2 19 56 24.7 56 32C56 39.3 53.2 45 47.2 45C42.3 45 38.2 40.2 32 32Z"
        stroke="#D7B66D"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M29 25H35V29H39V35H35V39H29V35H25V29H29V25Z" fill="#F7F8F3" />
      <circle cx="32" cy="32" r="2" fill="#0E8B70" />
    </svg>
  );
};
