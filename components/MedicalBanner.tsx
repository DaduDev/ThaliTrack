import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../lib/AppContext';
import { UI_STRINGS } from '../lib/i18n';
import { Language } from '../lib/types';

export function MedicalBanner({ language, text }: { language: Language; text?: string }) {
  const { colors } = useApp();
  return (
    <View
      style={[
        styles.banner,
        {
          backgroundColor: colors.cardMuted,
          borderColor: colors.border,
        },
      ]}
    >
      <Ionicons name="information-circle-outline" size={15} color={colors.textSecondary} />
      <Text style={[styles.text, { color: colors.textSecondary }]}>
        {text || UI_STRINGS[language].notMedicalAdvice}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
  },
  text: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
});
