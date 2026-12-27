import React, { useMemo, useState } from 'react';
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
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MedicalBanner } from '../components/MedicalBanner';
import { ThaliTrackLogo } from '../components/ThaliTrackLogo';
import { useApp } from '../lib/AppContext';
import { LANGUAGE_LABELS } from '../lib/i18n';
import { ActivityLevel, Goal, HealthCondition, Language, Sex } from '../lib/types';

const ACTIVITY_OPTIONS: Array<{ key: ActivityLevel; label: string; desc: string }> = [
  { key: 'sedentary', label: 'Sedentary', desc: 'Desk job, little exercise' },
  { key: 'light', label: 'Light', desc: 'Light activity 1–3 days/wk' },
  { key: 'moderate', label: 'Moderate', desc: 'Exercise 3–5 days/wk' },
  { key: 'active', label: 'Active', desc: 'Hard exercise 6–7 days/wk' },
];

const GOAL_OPTIONS: Array<{ key: Goal; label: string }> = [
  { key: 'lose', label: 'Lose weight' },
  { key: 'maintain', label: 'Maintain' },
  { key: 'gain', label: 'Gain muscle' },
];

const CONDITION_OPTIONS: Array<{ key: HealthCondition; label: string }> = [
  { key: 'pregnant', label: 'Pregnant' },
  { key: 'breastfeeding', label: 'Breastfeeding' },
  { key: 'kidney_disease', label: 'Kidney disease' },
  { key: 'diabetes', label: 'Diabetes' },
  { key: 'eating_disorder_history', label: 'Eating disorder history' },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    profile,
    api,
    apiBaseUrl,
    sessionToken,
    setApiBaseUrl,
    setProfileState,
    connectionError,
    colors,
  } = useApp();

  const [language, setLanguage] = useState<Language>(profile?.language ?? 'en');
  const [name, setName] = useState(profile?.name ?? '');
  const [age, setAge] = useState(profile?.age ? String(profile.age) : '26');
  const [sex, setSex] = useState<Sex>(profile?.sex ?? 'male');
  const [heightCm, setHeightCm] = useState(profile?.heightCm ? String(profile.heightCm) : '170');
  const [weightKg, setWeightKg] = useState(profile?.weightKg ? String(profile.weightKg) : '68');
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    profile?.activityLevel ?? 'light'
  );
  const [goal, setGoal] = useState<Goal>(profile?.goal ?? 'maintain');
  const [conditions, setConditions] = useState<HealthCondition[]>(
    profile?.healthConditions ?? []
  );
  const [serverUrl, setServerUrl] = useState(apiBaseUrl);
  const [showServerBox, setShowServerBox] = useState(Boolean(connectionError));
  const [saving, setSaving] = useState(false);

  const bmiPreview = useMemo(() => {
    const h = Number(heightCm);
    const w = Number(weightKg);
    if (!Number.isFinite(h) || !Number.isFinite(w) || h <= 0 || w <= 0) return null;
    const hm = h / 100;
    return Math.round((w / (hm * hm)) * 10) / 10;
  }, [heightCm, weightKg]);

  const bmiUnderweight = bmiPreview !== null && bmiPreview < 18.5;
  const ageNum = Number(age);
  const hasSafetyOverride =
    (Number.isFinite(ageNum) && ageNum < 18) || conditions.length > 0;

  const toggleCondition = (key: HealthCondition) => {
    setConditions((prev) =>
      prev.includes(key) ? prev.filter((c) => c !== key) : [...prev, key]
    );
  };

  const handleSave = async () => {
    const parsedAge = Number(age);
    const parsedHeight = Number(heightCm);
    const parsedWeight = Number(weightKg);

    if (!Number.isInteger(parsedAge) || parsedAge < 10 || parsedAge > 120) {
      Alert.alert('Check age', 'Please enter a valid age between 10 and 120.');
      return;
    }
    if (!Number.isFinite(parsedHeight) || parsedHeight < 100 || parsedHeight > 250) {
      Alert.alert('Check height', 'Please enter height in cm (100–250).');
      return;
    }
    if (!Number.isFinite(parsedWeight) || parsedWeight < 20 || parsedWeight > 300) {
      Alert.alert('Check weight', 'Please enter weight in kg (20–300).');
      return;
    }

    const effectiveGoal: Goal = bmiUnderweight && goal === 'lose' ? 'maintain' : goal;

    setSaving(true);
    try {
      let activeApi = api;
      if (serverUrl.trim() && serverUrl.trim() !== apiBaseUrl) {
        await setApiBaseUrl(serverUrl.trim());
        const { createApiClient } = await import('../lib/api');
        activeApi = createApiClient(serverUrl.trim(), sessionToken);
      }

      const res = await activeApi.saveProfile({
        name: name.trim() || undefined,
        age: parsedAge,
        sex,
        heightCm: parsedHeight,
        weightKg: parsedWeight,
        activityLevel,
        goal: effectiveGoal,
        healthConditions: conditions,
        language,
      });

      setProfileState(res.profile, res.safety);
      router.replace('/');
    } catch (err) {
      setShowServerBox(true);
      Alert.alert('Could not save profile', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom, 20) + 24 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandHero}>
          <ThaliTrackLogo size={46} />
          <View>
            <Text style={[styles.title, { color: colors.text }]}>ThaliTrack</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              Simple Indian diet & macro tracker
            </Text>
          </View>
        </View>

        <MedicalBanner language={language} />

        {/* Language */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.text }]}>Preferred language</Text>
          <View style={styles.row}>
            {(['en', 'hi', 'te'] as Language[]).map((lang) => (
              <Pressable
                key={lang}
                style={[
                  styles.chip,
                  {
                    backgroundColor: language === lang ? colors.primary : colors.bg,
                    borderColor: language === lang ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setLanguage(lang)}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    color: language === lang ? colors.onPrimary : colors.text,
                  }}
                >
                  {LANGUAGE_LABELS[lang]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Basics */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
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

          <Text style={[styles.label, { color: colors.text, marginTop: 14 }]}>
            Biological sex
          </Text>
          <View style={styles.row}>
            {(['male', 'female'] as Sex[]).map((s) => (
              <Pressable
                key={s}
                style={[
                  styles.chip,
                  {
                    backgroundColor: sex === s ? colors.primary : colors.bg,
                    borderColor: sex === s ? colors.primary : colors.border,
                  },
                ]}
                onPress={() => setSex(s)}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    color: sex === s ? colors.onPrimary : colors.text,
                  }}
                >
                  {s === 'male' ? 'Male' : 'Female'}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.gridRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.text }]}>Age (yrs)</Text>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
                ]}
                value={age}
                onChangeText={setAge}
                keyboardType="number-pad"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.text }]}>Height (cm)</Text>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
                ]}
                value={heightCm}
                onChangeText={setHeightCm}
                keyboardType="decimal-pad"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.label, { color: colors.text }]}>Weight (kg)</Text>
              <TextInput
                style={[
                  styles.input,
                  { backgroundColor: colors.bg, borderColor: colors.border, color: colors.text },
                ]}
                value={weightKg}
                onChangeText={setWeightKg}
                keyboardType="decimal-pad"
              />
            </View>
          </View>

          {bmiUnderweight && !conditions.includes('eating_disorder_history') && (
            <View
              style={[
                styles.warningBox,
                { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
              ]}
            >
              <Text style={{ fontSize: 12, color: colors.warning }}>
                BMI is {bmiPreview} (under 18.5). Weight-loss goals are disabled for safety.
              </Text>
            </View>
          )}
        </View>

        {/* Activity level */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.text }]}>Activity level</Text>
          {ACTIVITY_OPTIONS.map((opt) => {
            const active = activityLevel === opt.key;
            return (
              <Pressable
                key={opt.key}
                style={[
                  styles.optionRow,
                  {
                    borderColor: active ? colors.primary : colors.border,
                    backgroundColor: active ? colors.primaryLight : colors.bg,
                  },
                ]}
                onPress={() => setActivityLevel(opt.key)}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '600',
                      color: active ? colors.primaryDark : colors.text,
                    }}
                  >
                    {opt.label}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                    {opt.desc}
                  </Text>
                </View>
                <View
                  style={[
                    styles.radio,
                    {
                      borderColor: active ? colors.primary : colors.textMuted,
                      backgroundColor: active ? colors.primary : 'transparent',
                    },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>

        {/* Goal */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.text }]}>Goal</Text>
          <View style={styles.row}>
            {GOAL_OPTIONS.map((g) => {
              const disabled = g.key === 'lose' && bmiUnderweight;
              const active = !disabled && goal === g.key;
              return (
                <Pressable
                  key={g.key}
                  disabled={disabled}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? colors.primary : colors.bg,
                      borderColor: active ? colors.primary : colors.border,
                      opacity: disabled ? 0.45 : 1,
                    },
                  ]}
                  onPress={() => setGoal(g.key)}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: '600',
                      color: active ? colors.onPrimary : colors.text,
                    }}
                  >
                    {g.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Health conditions */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.label, { color: colors.text }]}>
            Health & safety checks (select any that apply)
          </Text>
          <Text style={[styles.helper, { color: colors.textMuted }]}>
            If you are under 18 or select a condition below, targets are disabled and the app stays
            a supportive log only.
          </Text>
          {CONDITION_OPTIONS.map((c) => {
            const selected = conditions.includes(c.key);
            return (
              <Pressable
                key={c.key}
                style={[
                  styles.optionRow,
                  {
                    borderColor: selected ? colors.gold : colors.border,
                    backgroundColor: selected ? colors.warningBg : colors.bg,
                  },
                ]}
                onPress={() => toggleCondition(c.key)}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
                  {c.label}
                </Text>
                <View
                  style={[
                    styles.checkbox,
                    {
                      borderColor: selected ? colors.gold : colors.textMuted,
                      backgroundColor: selected ? colors.gold : 'transparent',
                    },
                  ]}
                >
                  {selected && <Text style={{ color: '#FFF', fontSize: 12, fontWeight: '700' }}>✓</Text>}
                </View>
              </Pressable>
            );
          })}

          {hasSafetyOverride && (
            <View
              style={[
                styles.warningBox,
                { backgroundColor: colors.warningBg, borderColor: colors.warningBorder },
              ]}
            >
              <Text style={{ fontSize: 12, color: colors.warning }}>
                {conditions.includes('eating_disorder_history')
                  ? 'Calorie tracking and all nutrition numbers will be completely turned off.'
                  : 'Calorie and macro targets will be disabled (food log only). Please consult a doctor or dietitian.'}
              </Text>
            </View>
          )}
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

        <Pressable
          style={[styles.primaryBtn, { backgroundColor: colors.primary }, saving && { opacity: 0.7 }]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={[styles.primaryBtnText, { color: colors.onPrimary }]}>
              {profile ? 'Update Profile' : 'Save & Continue'}
            </Text>
          )}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  brandHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 1,
  },
  card: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 8,
  },
  helper: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 10,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  chip: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningBox: {
    marginTop: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  primaryBtn: {
    borderRadius: 14,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
});
