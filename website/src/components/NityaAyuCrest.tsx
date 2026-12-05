import React from 'react';

export const NityaAyuCrest: React.FC<{ size?: number }> = ({ size = 44 }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="NityaAyu Healthcare Official Emblem"
    >
      <circle cx="32" cy="32" r="30" fill="#075B49" stroke="#D7B66D" strokeWidth="2.5" />
      <path
        d="M32 10L49 17V31C49 43.2 41.7 52.8 32 56C22.3 52.8 15 43.2 15 31V17L32 10Z"
        fill="#0E8B70"
        stroke="#D7B66D"
        strokeWidth="2"
      />
      <path
        d="M29 21H35V28H42V34H35V41H29V34H22V28H29V21Z"
        fill="#F7F8F3"
      />
      <circle cx="32" cy="31" r="2.6" fill="#D7B66D" />
    </svg>
  );
};
