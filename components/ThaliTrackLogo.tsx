import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useApp } from '../lib/AppContext';

/**
 * ThaliTrack brand mark: stylized thali arcs, fork & spoon, and text-first chat bubble.
 */
export function ThaliTrackLogo({ size = 34 }: { size?: number }) {
  const { colors } = useApp();
  const c = colors.primary;

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      {/* Thali outer rim arcs */}
      <Path
        d="M32 6C17.64 6 6 17.64 6 32C6 46.36 17.64 58 32 58C42.5 58 51.55 51.77 55.66 42.8"
        stroke={c}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <Path
        d="M30 12C18.95 12 10 20.95 10 32C10 43.05 18.95 52 30 52"
        stroke={c}
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.7"
      />
      <Path
        d="M28 18C20.27 18 14 24.27 14 32C14 39.73 20.27 46 28 46"
        stroke={c}
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.45"
      />
      {/* Speech bubble (text-first) */}
      <Path
        d="M31 14C31 9.58 35.48 6 41 6C46.52 6 51 9.58 51 14C51 18.42 46.52 22 41 22C39.3 22 37.7 21.65 36.3 21.04L31.5 23.2L32.8 18.6C31.66 17.28 31 15.7 31 14Z"
        stroke={c}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <Circle cx="37.5" cy="14" r="1.4" fill={c} />
      <Circle cx="41.5" cy="14" r="1.4" fill={c} />
      <Circle cx="45.5" cy="14" r="1.4" fill={c} />
      {/* Fork */}
      <Path
        d="M37 29V37C37 39.2 38.8 41 41 41C43.2 41 45 39.2 45 37V29M41 29V55"
        stroke={c}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Spoon */}
      <Path
        d="M52.5 41V55"
        stroke={c}
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <Rect
        x="48.5"
        y="28.5"
        width="8"
        height="12"
        rx="4"
        stroke={c}
        strokeWidth="2.6"
      />
    </Svg>
  );
}
