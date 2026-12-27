import React, { useCallback, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { MedicalBanner } from '../components/MedicalBanner';
import { useApp } from '../lib/AppContext';
import { LANGUAGE_LABELS } from '../lib/i18n';
import { ServerHealth, ThemeMode } from '../lib/types';

export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    profile,
    safety,
    language,
    apiBaseUrl,
    setApiBaseUrl,
    resetApiBaseUrl,
    api,
    refreshProfile,
    signOut,
    themeMode,
    setThemeMode,
    colors,
  } = useApp();

  const [urlInput, setUrlInput] = useState(apiBaseUrl);
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [checking, setChecking] = useState(false);

  const checkHealth = useCallback(async () => {
    setChecking(true);
    try {
      const res = await api.health();
      setHealth(res);
    } catch {
      setHealth(null);
    } finally {
      setChecking(false);
    }
  }, [api]);

  useFocusEffect(
    useCallback(() => {
      setUrlInput(apiBaseUrl);
      checkHealth();
    }, [apiBaseUrl, checkHealth])
  );

  const saveUrl = async () => {
    if (!urlInput.trim().startsWith('http')) {
      Alert.alert('Invalid URL', 'Start with http:// (e.g. http://192.168.1.10:4000)');
      return;
    }
    await setApiBaseUrl(urlInput.trim());
    Alert.alert('Saved', 'Backend URL updated. Testing connection...');
    setTimeout(() => {
      refreshProfile();
      checkHealth();
    }, 150);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={[
        styles.container,
        { paddingBottom: Math.max(insets.bottom, 20) + 20 },
      ]}
    >
      {/* Appearance (Light / Dark / System) */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.text }]}>Appearance</Text>
        <View style={styles.themeRow}>
          {(
            [
              { key: 'light', label: 'Light', icon: 'sunny-outline' },
              { key: 'dark', label: 'Dark', icon: 'moon-outline' },
              { key: 'system', label: 'System', icon: 'phone-portrait-outline' },
            ] as Array<{ key: ThemeMode; label: string; icon: keyof typeof Ionicons.glyphMap }>
          ).map((opt) => {
            const active = themeMode === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => setThemeMode(opt.key)}
                style={[
                  styles.themeBtn,
                  {
                    backgroundColor: active ? colors.primary : colors.bg,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Ionicons
                  name={opt.icon}
                  size={16}
                  color={active ? colors.onPrimary : colors.text}
                />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '700',
                    color: active ? colors.onPrimary : colors.text,
                  }}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Profile & Account Session */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.text }]}>Account & Profile</Text>
        <Text style={[styles.row, { color: colors.text, fontWeight: '600' }]}>
          Signed in: {profile?.email ?? '-'}
        </Text>
        {profile?.joinedDate && (
          <Text style={[styles.row, { color: colors.textSecondary }]}>
            Member since: {profile.joinedDate}
          </Text>
        )}
        <Text style={[styles.row, { color: colors.textSecondary }]}>
          Name: {profile?.name || 'Not set'}
        </Text>
        <Text style={[styles.row, { color: colors.textSecondary }]}>
          Language: {LANGUAGE_LABELS[language]}
        </Text>
        <Text style={[styles.row, { color: colors.textSecondary }]}>
          Age: {profile?.age ?? '-'}
        </Text>
        <Text style={[styles.row, { color: colors.textSecondary }]}>
          Goal:{' '}
          {profile?.goal === 'lose'
            ? 'Lose weight'
            : profile?.goal === 'gain'
              ? 'Gain muscle'
              : 'Maintain weight'}
        </Text>
        <Text style={[styles.row, { color: colors.textSecondary }]}>
          Plan:{' '}
          {safety?.mode === 'no_numbers'
            ? 'Supportive log (numbers hidden)'
            : safety?.mode === 'log_only'
              ? 'Food log only'
              : 'Personalized daily targets'}
        </Text>
        {safety?.mode !== 'no_numbers' && safety?.bmi !== null && safety?.bmi !== undefined && (
          <Text style={[styles.row, { color: colors.textSecondary }]}>BMI: {safety.bmi}</Text>
        )}

        <Pressable
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={() => router.push('/onboarding')}
        >
          <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
            Edit Profile & Safety Settings
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.signOutBtn,
            { backgroundColor: colors.dangerBg, borderColor: colors.danger },
          ]}
          onPress={() =>
            Alert.alert('Sign out', 'Sign out of this account on this device?', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Sign out',
                style: 'destructive',
                onPress: async () => {
                  await signOut();
                  router.replace('/auth');
                },
              },
            ])
          }
        >
          <Ionicons name="log-out-outline" size={16} color={colors.danger} />
          <Text style={{ color: colors.danger, fontWeight: '700', fontSize: 14 }}>
            Sign Out
          </Text>
        </Pressable>
      </View>

      {/* Developer-only server URL controls (hidden in production builds) */}
      {__DEV__ && (
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Developer Server Settings
          </Text>
          <Text style={[styles.helper, { color: colors.textMuted }]}>
            Only visible in development builds.
          </Text>
          <TextInput
            style={[
              styles.input,
              { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
            ]}
            value={urlInput}
            onChangeText={setUrlInput}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="http://192.168.1.10:4000"
            placeholderTextColor={colors.textMuted}
          />
          <View style={styles.btnRow}>
            <Pressable
              style={[styles.primaryBtn, { flex: 1, marginTop: 0, backgroundColor: colors.primary }]}
              onPress={saveUrl}
            >
              <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>Save URL</Text>
            </Pressable>
            <Pressable
              style={[styles.secondaryBtn, { backgroundColor: colors.cardMuted }]}
              onPress={async () => {
                await resetApiBaseUrl();
              }}
            >
              <Text style={{ color: colors.text, fontWeight: '600', fontSize: 13 }}>Auto</Text>
            </Pressable>
          </View>

          <View style={[styles.statusBox, { backgroundColor: colors.bg }]}>
            <Text style={[styles.statusTitle, { color: colors.text }]}>
              {checking
                ? 'Checking server...'
                : health
                  ? `Connected • ${health.database ?? 'DB'} • ${health.sarvamMode.toUpperCase()}`
                  : 'Server unreachable'}
            </Text>
            {health && (
              <Text style={[styles.helper, { color: colors.textMuted, marginBottom: 0 }]}>
                Foods: {health.foodCount} • Web lookup: {health.webSearchEnabled ? 'ON' : 'OFF'}
              </Text>
            )}
          </View>
        </View>
      )}

      <MedicalBanner language={language} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 32,
    gap: 14,
  },
  card: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 10,
  },
  themeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  themeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  row: {
    fontSize: 14,
    marginBottom: 5,
  },
  helper: {
    fontSize: 12,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    marginBottom: 10,
  },
  btnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    marginTop: 12,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontWeight: '700',
    fontSize: 14,
  },
  signOutBtn: {
    marginTop: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  secondaryBtn: {
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statusBox: {
    marginTop: 12,
    padding: 11,
    borderRadius: 12,
  },
  statusTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 3,
  },
});
