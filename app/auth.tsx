import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { MedicalBanner } from '../components/MedicalBanner';
import { ThaliTrackLogo } from '../components/ThaliTrackLogo';
import { createApiClient } from '../lib/api';
import { useApp } from '../lib/AppContext';

export default function AuthScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    colors,
    isDark,
    toggleTheme,
    apiBaseUrl,
    setApiBaseUrl,
    applyAuthSession,
    connectionError,
  } = useApp();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [serverUrl, setServerUrl] = useState(apiBaseUrl);
  const [showServerBox, setShowServerBox] = useState(Boolean(connectionError));
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      Alert.alert('Invalid email', 'Please enter a valid email address.');
      return;
    }
    if (mode === 'register' && password.length < 6) {
      Alert.alert('Weak password', 'Password must be at least 6 characters.');
      return;
    }
    if (mode === 'login' && !password) {
      Alert.alert('Password required', 'Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const targetUrl = serverUrl.trim() || apiBaseUrl;
      if (targetUrl !== apiBaseUrl) {
        await setApiBaseUrl(targetUrl);
      }
      const client = createApiClient(targetUrl, null);
      const res =
        mode === 'register'
          ? await client.register({
              email: cleanEmail,
              password,
              name: name.trim() || undefined,
            })
          : await client.login({
              email: cleanEmail,
              password,
            });

      await applyAuthSession(res);
      if (res.needsOnboarding) {
        router.replace('/onboarding');
      } else {
        router.replace('/');
      }
    } catch (err) {
      if ((err as Error).message.toLowerCase().includes('reach backend')) {
        setShowServerBox(true);
      }
      Alert.alert(mode === 'register' ? 'Sign up failed' : 'Sign in failed', (err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.container,
            { paddingBottom: Math.max(insets.bottom, 24) + 16 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topRow}>
            <View />
            <Pressable
              onPress={toggleTheme}
              style={[
                styles.iconBtn,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Ionicons
                name={isDark ? 'sunny-outline' : 'moon-outline'}
                size={18}
                color={colors.text}
              />
            </Pressable>
          </View>

          <View style={styles.hero}>
            <ThaliTrackLogo size={68} />
            <Text style={[styles.brand, { color: colors.text }]}>ThaliTrack</Text>
            <Text style={[styles.tagline, { color: colors.textSecondary }]}>
              Simple Indian diet & macro tracker
            </Text>
          </View>

          {/* Segmented mode switch */}
          <View
            style={[
              styles.segmented,
              { backgroundColor: colors.cardMuted, borderColor: colors.border },
            ]}
          >
            {(['login', 'register'] as const).map((tab) => {
              const active = mode === tab;
              return (
                <Pressable
                  key={tab}
                  style={[
                    styles.segBtn,
                    active && { backgroundColor: colors.card },
                  ]}
                  onPress={() => setMode(tab)}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '700',
                      color: active ? colors.primary : colors.textSecondary,
                    }}
                  >
                    {tab === 'login' ? 'Sign In' : 'Create Account'}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {mode === 'register' && (
              <View style={{ marginBottom: 12 }}>
                <Text style={[styles.label, { color: colors.text }]}>Name (optional)</Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
                  ]}
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Arjun / Priya"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            )}

            <Text style={[styles.label, { color: colors.text }]}>Email</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
              ]}
              value={email}
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />

            <Text style={[styles.label, { color: colors.text, marginTop: 12 }]}>Password</Text>
            <View
              style={[
                styles.pwRow,
                { backgroundColor: colors.bg, borderColor: colors.border },
              ]}
            >
              <TextInput
                style={[styles.pwInput, { color: colors.text }]}
                value={password}
                onChangeText={setPassword}
                placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter password'}
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
              />
              <Pressable onPress={() => setShowPassword((v) => !v)} style={{ padding: 6 }}>
                <Ionicons
                  name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                  size={19}
                  color={colors.textMuted}
                />
              </Pressable>
            </View>

            <Pressable
              style={[
                styles.primaryBtn,
                { backgroundColor: colors.primary },
                submitting && { opacity: 0.7 },
              ]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
                  {mode === 'login' ? 'Sign In' : 'Create Account'}
                </Text>
              )}
            </Pressable>
          </View>

          {__DEV__ && (
            <>
              <Pressable
                onPress={() => setShowServerBox((v) => !v)}
                style={{ alignSelf: 'center', padding: 6 }}
              >
                <Text style={{ fontSize: 13, color: colors.primary, fontWeight: '600' }}>
                  {showServerBox ? 'Hide' : 'Configure'} dev server URL
                </Text>
              </Pressable>

              {showServerBox && (
                <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
                  <Text style={[styles.label, { color: colors.text }]}>Backend Server URL</Text>
                  <TextInput
                    style={[
                      styles.input,
                      { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
                    ]}
                    value={serverUrl}
                    onChangeText={setServerUrl}
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="http://192.168.1.10:4000"
                    placeholderTextColor={colors.textMuted}
                  />
                </View>
              )}
            </>
          )}

          <MedicalBanner language="en" />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 18,
    gap: 16,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    alignItems: 'center',
    marginVertical: 8,
    gap: 6,
  },
  brand: {
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  tagline: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  segmented: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  card: {
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
  },
  pwRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingLeft: 12,
    paddingRight: 6,
  },
  pwInput: {
    flex: 1,
    paddingVertical: 11,
    fontSize: 15,
  },
  primaryBtn: {
    marginTop: 18,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '700',
  },
});
