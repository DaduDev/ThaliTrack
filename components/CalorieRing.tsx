import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useApp } from '../lib/AppContext';

interface Props {
  eaten: number;
  target: number;
  remaining: number;
  size?: number;
  strokeWidth?: number;
}

export function CalorieRing({ eaten, target, remaining, size = 128, strokeWidth = 11 }: Props) {
  const { colors } = useApp();
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = target > 0 ? Math.min(1, Math.max(0, eaten / target)) : 0;
  const strokeDashoffset = circumference * (1 - ratio);

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={colors.ringTrack}
          strokeWidth={strokeWidth}
          fill="none"
        />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={remaining < 0 ? colors.warning : colors.primary}
          strokeWidth={strokeWidth}
          fill="none"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={styles.center}>
        <Text style={[styles.big, { color: colors.text }]}>
          {Math.abs(remaining).toLocaleString('en-IN')}
          <Text style={[styles.unit, { color: colors.textSecondary }]}> kcal</Text>
        </Text>
        <Text style={[styles.sub, { color: colors.textMuted }]}>
          {remaining >= 0 ? 'Remaining' : 'Over target'}
        </Text>
        <Text style={[styles.of, { color: colors.textMuted }]}>
          of {target.toLocaleString('en-IN')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  center: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  big: {
    fontSize: 19,
    fontWeight: '800',
  },
  unit: {
    fontSize: 11,
    fontWeight: '600',
  },
  sub: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
  of: {
    fontSize: 10,
  },
});
