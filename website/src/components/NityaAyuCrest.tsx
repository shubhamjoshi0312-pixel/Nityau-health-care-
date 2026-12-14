import React from 'react';

export const NityaAyuCrest: React.FC<{ size?: number }> = ({ size = 44 }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="AYUVDWAR Healthcare Emblem">
    <defs>
      <linearGradient id="ayu-gold" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
        <stop stopColor="#F7E7BD" /><stop offset="1" stopColor="#C79D4C" />
      </linearGradient>
    </defs>
    <circle cx="32" cy="32" r="30" fill="#064D40" stroke="url(#ayu-gold)" strokeWidth="2" />
    <path d="M32 7.5C39.4 13.1 47.1 15.2 53 16.4V31C53 43.2 44.5 53.1 32 58C19.5 53.1 11 43.2 11 31V16.4C16.9 15.2 24.6 13.1 32 7.5Z" fill="#0B7963" stroke="url(#ayu-gold)" strokeWidth="1.5"/>
    <path d="M18 33.2C22.8 25.7 27.2 25.7 32 33.2C36.8 40.7 41.2 40.7 46 33.2" stroke="#F8F5E9" strokeWidth="3.2" strokeLinecap="round"/>
    <path d="M18 33.2C22.8 40.7 27.2 40.7 32 33.2C36.8 25.7 41.2 25.7 46 33.2" stroke="url(#ayu-gold)" strokeWidth="3.2" strokeLinecap="round"/>
    <circle cx="32" cy="33.2" r="3.1" fill="#F7E7BD"/>
  </svg>
);
