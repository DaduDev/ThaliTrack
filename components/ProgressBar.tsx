import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp } from '../lib/AppContext';

interface Props {
  value: number;
  max: number;
  color: string;
  height?: number;
}

export function ProgressBar({ value, max, color, height = 7 }: Props) {
  const { colors } = useApp();
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <View
      style={[
        styles.track,
        {
          height,
          borderRadius: height / 2,
          backgroundColor: colors.ringTrack,
        },
      ]}
    >
      <View
        style={{
          width: `${Math.round(ratio * 100)}%`,
          backgroundColor: color,
          height,
          borderRadius: height / 2,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
});
