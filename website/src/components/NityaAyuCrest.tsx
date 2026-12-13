import React from 'react';

/**
 * AYUVDWAR connected-care emblem: people and care services together.
 * The family sits at the centre; doctor, diagnostics, pharmacy and maternity
 * are represented around the circle. Kept as simple SVG line art for scaling.
 */
export const NityaAyuCrest: React.FC<{ size?: number }> = ({ size = 44 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 80 80"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    role="img"
    aria-label="AYUVDWAR: patients, doctors, laboratory, pharmacy, mother and child"
  >
    <circle cx="40" cy="40" r="37.5" fill="#075B49" stroke="#D7B66D" strokeWidth="2" />
    <path d="M13 31C20 15 31 10 40 10C49 10 60 15 67 31" stroke="#D7B66D" strokeWidth="2" strokeLinecap="round" />
    <path d="M12 48C18 62 28 69 40 70C52 69 62 62 68 48" stroke="#D7B66D" strokeWidth="2" strokeLinecap="round" />

    {/* Doctor */}
    <circle cx="17.5" cy="28" r="5" fill="#F7F8F3" />
    <path d="M10 42C10.8 35.8 13.2 33 17.5 33C21.8 33 24.2 35.8 25 42M17.5 37V43M14.5 40C14.5 44 20.5 44 20.5 40" stroke="#D7B66D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

    {/* Laboratory flask */}
    <path d="M58 21V27L52.5 37.5C51.5 39.5 53 42 55.3 42H64.7C67 42 68.5 39.5 67.5 37.5L62 27V21M56 35H64" stroke="#F7F8F3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M57 18H63" stroke="#D7B66D" strokeWidth="2" strokeLinecap="round" />

    {/* Pharmacy capsule */}
    <g transform="rotate(-35 62 55)">
      <rect x="54" y="50" width="16" height="9" rx="4.5" stroke="#F7F8F3" strokeWidth="2" />
      <path d="M62 50V59" stroke="#D7B66D" strokeWidth="2" />
    </g>

    {/* Pregnant mother */}
    <circle cx="18" cy="56" r="4" fill="#F7F8F3" />
    <path d="M17 61C14 64 14 68 16 70M19 61C25 62 27 66 24 69C22 71 19 70 17 68M17 62L14 68" stroke="#D7B66D" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />

    {/* Patient family at the centre: adult protecting a child */}
    <circle cx="36" cy="30" r="6" fill="#F7F8F3" />
    <circle cx="49" cy="34" r="4.5" fill="#F7F8F3" />
    <path d="M25 53C25.8 42.8 29.5 37 36 37C42.5 37 46.2 42.8 47 53" stroke="#F7F8F3" strokeWidth="3" strokeLinecap="round" />
    <path d="M42 48C44 43.5 47 42 50 43C54 44 55 49 54 53" stroke="#D7B66D" strokeWidth="2.5" strokeLinecap="round" />
    <path d="M31 48C35 53 42 56 49 54" stroke="#D7B66D" strokeWidth="2.5" strokeLinecap="round" />

    {/* Care cross */}
    <circle cx="40" cy="14" r="7" fill="#0E8B70" stroke="#D7B66D" strokeWidth="1.5" />
    <path d="M38 10H42V12H44V16H42V18H38V16H36V12H38V10Z" fill="#F7F8F3" />
  </svg>
);
