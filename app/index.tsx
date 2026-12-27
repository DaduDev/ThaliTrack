import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { CalorieRing } from '../components/CalorieRing';
import { MedicalBanner } from '../components/MedicalBanner';
import { ProgressBar } from '../components/ProgressBar';
import { ThaliTrackLogo } from '../components/ThaliTrackLogo';
import { useApp } from '../lib/AppContext';
import {
  LANGUAGE_LABELS,
  MEAL_LABELS,
  UI_STRINGS,
  formatShortDate,
  inferMealFromCurrentTime,
  todayDateString,
} from '../lib/i18n';
import {
  DailyTotals,
  DashboardResponse,
  DraftParsedItem,
  FoodItem,
  HistoryDay,
  Language,
  MealType,
  SavedMeal,
} from '../lib/types';

const EXAMPLES = [
  '3 spoons of palao with mutton curry',
  '2 idlis, sambar, and 3 boiled eggs',
  'सुबह 2 इडली और 1 कप चाय',
  'రెండు ఇడ్లీ మరియు ఒక కప్పు కాఫీ',
];

const MEALS: MealType[] = ['breakfast', 'lunch', 'dinner', 'snack'];

const APPROX_UNIT_GRAMS: Record<string, number> = {
  g: 1,
  gm: 1,
  gms: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  ml: 1,
  l: 1000,
  tsp: 5,
  tbsp: 15,
  katori: 150,
  cup: 170,
  glass: 250,
  bowl: 200,
  plate: 250,
};

function scalePreviewClient(
  food: FoodItem,
  quantity: number,
  requestedUnit: string,
  hideNumbers: boolean
) {
  if (hideNumbers || food.calories === null) return null;
  const qty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  const fUnit = food.unit.trim().toLowerCase();
  const rUnit = (requestedUnit || food.unit).trim().toLowerCase();

  let mult = qty;
  if (rUnit !== fUnit && food.gramsPerUnit > 0 && rUnit in APPROX_UNIT_GRAMS) {
    mult = (qty * APPROX_UNIT_GRAMS[rUnit]) / food.gramsPerUnit;
  }

  return {
    grams: Math.round(food.gramsPerUnit * mult * 10) / 10,
    calories: Math.round(food.calories * mult),
    protein: Math.round((food.protein ?? 0) * mult * 10) / 10,
    carbs: Math.round((food.carbs ?? 0) * mult * 10) / 10,
    fat: Math.round((food.fat ?? 0) * mult * 10) / 10,
  };
}

function formatDayPill(dateStr: string, today: string): { day: string; num: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const day =
    dateStr === today
      ? 'Today'
      : dt.toLocaleDateString('en-IN', { weekday: 'short' }).slice(0, 3);
  return { day, num: String(d) };
}

function dayDiffFromToday(dateStr: string, today: string): number {
  const [y1, m1, d1] = dateStr.split('-').map(Number);
  const [y2, m2, d2] = today.split('-').map(Number);
  const a = Date.UTC(y1, m1 - 1, d1);
  const b = Date.UTC(y2, m2 - 1, d2);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

function friendlyDayLabel(dateStr: string, today: string): string {
  const diff = dayDiffFromToday(dateStr, today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff === 2) return 'Day before yesterday';
  return formatShortDate(dateStr);
}

export default function SingleScreenHome() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    api,
    sessionToken,
    needsOnboarding,
    profile,
    language,
    colors,
    isDark,
    toggleTheme,
    dashboardVersion,
    bumpDashboard,
  } = useApp();
  const t = UI_STRINGS[language];
  const today = todayDateString();

  // Dashboard & 7-day strip state
  const [selectedDate, setSelectedDate] = useState(today);
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [historyDays, setHistoryDays] = useState<HistoryDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [repeating, setRepeating] = useState(false);

  // Free-text food logging state (inline!)
  const [meal, setMeal] = useState<MealType>(() => inferMealFromCurrentTime());
  const [promptText, setPromptText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drafts, setDrafts] = useState<DraftParsedItem[]>([]);
  const [mealTotal, setMealTotal] = useState<DailyTotals | null>(null);
  const [usedWebSearch, setUsedWebSearch] = useState(false);
  const [webAddedCount, setWebAddedCount] = useState(0);
  const [rawTextUsed, setRawTextUsed] = useState('');
  const [savedMealName, setSavedMealName] = useState('');

  // AI Recap state
  const [summaryLang, setSummaryLang] = useState<Language>(language);
  const [generatingSummary, setGeneratingSummary] = useState(false);
  const [translatingSummary, setTranslatingSummary] = useState(false);

  // Modals (off the main scroll!)
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [savedMeals, setSavedMeals] = useState<SavedMeal[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(false);

  const [pickerTargetTempId, setPickerTargetTempId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerResults, setPickerResults] = useState<FoodItem[]>([]);
  const [searchingFoods, setSearchingFoods] = useState(false);

  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customUnit, setCustomUnit] = useState('serving');
  const [customGrams, setCustomGrams] = useState('100');
  const [customCal, setCustomCal] = useState('0');
  const [customProt, setCustomProt] = useState('0');
  const [customCarb, setCustomCarb] = useState('0');
  const [customFat, setCustomFat] = useState('0');
  const [creatingCustom, setCreatingCustom] = useState(false);

  const safetyMode = data?.safety.mode ?? 'standard';
  const hideNumbers = safetyMode === 'no_numbers';

  const loadAll = useCallback(
    async (dateToLoad: string, isRefresh = false) => {
      if (!sessionToken || needsOnboarding || !profile) {
        setLoading(false);
        return;
      }
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const [dashRes, histRes] = await Promise.all([
          api.getDashboard(dateToLoad),
          api.getHistory(7),
        ]);
        setData(dashRes);
        setHistoryDays(histRes.history);
        setError(null);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [api, sessionToken, needsOnboarding, profile]
  );

  useFocusEffect(
    useCallback(() => {
      setSummaryLang(language);
      loadAll(selectedDate, false);
    }, [loadAll, selectedDate, language, dashboardVersion])
  );

  useEffect(() => {
    setSummaryLang(language);
  }, [language]);

  const recomputeTotal = useCallback(
    (list: DraftParsedItem[]) => {
      if (hideNumbers) return null;
      const matched = list.filter(
        (d) =>
          d.selectedFood &&
          d.previewNutrition &&
          d.previewNutrition.calories !== null &&
          d.previewNutrition.protein !== null &&
          d.previewNutrition.carbs !== null &&
          d.previewNutrition.fat !== null
      );
      if (matched.length === 0) return null;
      return matched.reduce<DailyTotals>(
        (acc, d) => ({
          calories: Math.round(acc.calories + (d.previewNutrition?.calories ?? 0)),
          protein: Math.round((acc.protein + (d.previewNutrition?.protein ?? 0)) * 10) / 10,
          carbs: Math.round((acc.carbs + (d.previewNutrition?.carbs ?? 0)) * 10) / 10,
          fat: Math.round((acc.fat + (d.previewNutrition?.fat ?? 0)) * 10) / 10,
        }),
        { calories: 0, protein: 0, carbs: 0, fat: 0 }
      );
    },
    [hideNumbers]
  );

  const selectMeal = (nextMeal: MealType) => {
    setMeal(nextMeal);
    setDrafts((prev) => prev.map((d) => ({ ...d, meal: nextMeal })));
  };

  const handleSelectDate = (dateStr: string) => {
    setSelectedDate(dateStr);
    loadAll(dateStr, true);
  };

  const handleParse = async (inputOverride?: string) => {
    const trimmed = (inputOverride ?? promptText).trim();
    if (!trimmed) {
      Alert.alert('Empty input', 'Please describe what you ate first.');
      return;
    }
    setParsing(true);
    try {
      const res = await api.parseFoodText(trimmed, meal);
      setDrafts(res.items);
      if (res.items.length > 0) {
        const uniqueMeals = Array.from(new Set(res.items.map((it) => it.meal)));
        if (uniqueMeals.length === 1) {
          setMeal(uniqueMeals[0]);
        }
      }
      setMealTotal(res.mealTotal);
      setUsedWebSearch(res.usedWebSearch);
      setWebAddedCount(res.webAddedCount);
      setRawTextUsed(res.rawText);
      if (res.items.length === 0) {
        Alert.alert(
          'No food items found',
          'Try naming specific foods and portions, or tap Search DB.'
        );
      }
    } catch (err) {
      Alert.alert('Could not parse meal', (err as Error).message);
    } finally {
      setParsing(false);
    }
  };

  const openSavedModal = async () => {
    setSavedModalOpen(true);
    setLoadingSaved(true);
    try {
      const res = await api.getSavedMeals();
      setSavedMeals(res.savedMeals);
    } finally {
      setLoadingSaved(false);
    }
  };

  const openPickerFor = async (tempId: string | null, initialQuery = '') => {
    setPickerTargetTempId(tempId);
    setPickerSearch(initialQuery);
    setSearchingFoods(true);
    try {
      const res = await api.searchFoods(initialQuery);
      setPickerResults(res.foods);
    } catch (err) {
      Alert.alert('Search error', (err as Error).message);
    } finally {
      setSearchingFoods(false);
    }
  };

  const handlePickerSearch = async (q: string) => {
    setPickerSearch(q);
    setSearchingFoods(true);
    try {
      const res = await api.searchFoods(q);
      setPickerResults(res.foods);
    } finally {
      setSearchingFoods(false);
    }
  };

  const selectFoodForTarget = (food: FoodItem) => {
    setDrafts((prev) => {
      let next: DraftParsedItem[];
      if (pickerTargetTempId === '__MANUAL_ADD__') {
        next = [
          ...prev,
          {
            tempId: `manual-${Date.now()}`,
            parsedText: food.name,
            quantity: 1,
            unit: food.unit,
            meal,
            status: 'matched',
            resolutionOrigin: food.source === 'web_verified' ? 'web_verified' : 'db',
            selectedFood: food,
            matchScore: 1,
            matchedTerm: food.name,
            previewNutrition: scalePreviewClient(food, 1, food.unit, hideNumbers),
            candidates: [food],
          },
        ];
      } else {
        next = prev.map((d) =>
          d.tempId === pickerTargetTempId
            ? {
                ...d,
                selectedFood: food,
                status: 'matched',
                resolutionOrigin: food.source === 'web_verified' ? 'web_verified' : 'db',
                matchScore: 1,
                matchedTerm: food.name,
                unit: food.unit,
                previewNutrition: scalePreviewClient(food, d.quantity, food.unit, hideNumbers),
              }
            : d
        );
      }
      setMealTotal(recomputeTotal(next));
      return next;
    });
    setPickerTargetTempId(null);
  };

  const handleCreateCustomFood = async () => {
    if (!customName.trim()) {
      Alert.alert('Name required', 'Enter a name for the food item.');
      return;
    }
    setCreatingCustom(true);
    try {
      const res = await api.createCustomFood({
        name: customName.trim(),
        unit: customUnit.trim() || 'serving',
        gramsPerUnit: Number(customGrams) || 100,
        calories: hideNumbers ? 0 : Number(customCal) || 0,
        protein: hideNumbers ? 0 : Number(customProt) || 0,
        carbs: hideNumbers ? 0 : Number(customCarb) || 0,
        fat: hideNumbers ? 0 : Number(customFat) || 0,
      });
      setCustomModalOpen(false);
      setCustomName('');
      selectFoodForTarget(res.food);
    } catch (err) {
      Alert.alert('Could not add food', (err as Error).message);
    } finally {
      setCreatingCustom(false);
    }
  };

  const updateDraftField = (tempId: string, qtyVal: number, unitVal: string) => {
    setDrafts((prev) => {
      const next = prev.map((d) =>
        d.tempId === tempId
          ? {
              ...d,
              quantity: qtyVal,
              unit: unitVal,
              previewNutrition: d.selectedFood
                ? scalePreviewClient(d.selectedFood, qtyVal, unitVal, hideNumbers)
                : d.previewNutrition,
            }
          : d
      );
      setMealTotal(recomputeTotal(next));
      return next;
    });
  };

  const removeDraft = (tempId: string) => {
    setDrafts((prev) => {
      const next = prev.filter((d) => d.tempId !== tempId);
      setMealTotal(recomputeTotal(next));
      return next;
    });
  };

  const doSave = async (matched: DraftParsedItem[]) => {
    setSaving(true);
    try {
      await api.saveLogs({
        date: selectedDate,
        meal,
        rawText: rawTextUsed || promptText.trim() || undefined,
        items: matched.map((d) => ({
          foodId: d.selectedFood!.id,
          quantity: d.quantity,
          unit: d.unit.trim() || d.selectedFood!.unit,
          meal: d.meal,
        })),
      });

      if (savedMealName.trim()) {
        await api.createSavedMeal({
          name: savedMealName.trim(),
          meal,
          items: matched.map((d) => ({
            foodId: d.selectedFood!.id,
            quantity: d.quantity,
            unit: d.unit.trim() || d.selectedFood!.unit,
          })),
        });
        setSavedMealName('');
      }

      setDrafts([]);
      setMealTotal(null);
      setPromptText('');
      setRawTextUsed('');
      setUsedWebSearch(false);
      setWebAddedCount(0);
      bumpDashboard();
      await loadAll(selectedDate, true);
    } catch (err) {
      Alert.alert('Save failed', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveConfirmed = () => {
    const matched = drafts.filter((d) => d.selectedFood !== null);
    if (matched.length === 0) {
      Alert.alert('Match a food first', 'Please select or add a food for at least one item.');
      return;
    }
    const unmatchedCount = drafts.length - matched.length;
    if (unmatchedCount > 0) {
      Alert.alert(
        'Unmatched items',
        `${unmatchedCount} item(s) could not be verified and won't be saved. Save the ${matched.length} matched item(s)?`,
        [
          { text: 'Go back', style: 'cancel' },
          { text: 'Save matched', onPress: () => doSave(matched) },
        ]
      );
      return;
    }
    doSave(matched);
  };

  const handleRepeatYesterday = async () => {
    setRepeating(true);
    try {
      const res = await api.repeatYesterday(selectedDate);
      Alert.alert('Added yesterday’s meals', `Copied ${res.itemCount} item(s).`);
      await loadAll(selectedDate, true);
    } catch (err) {
      Alert.alert('Repeat yesterday', (err as Error).message);
    } finally {
      setRepeating(false);
    }
  };

  const handleDeleteItem = (itemId: string, name: string) => {
    Alert.alert('Remove item', `Remove "${name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteLogItem(itemId);
            await loadAll(selectedDate, true);
          } catch (err) {
            Alert.alert('Error', (err as Error).message);
          }
        },
      },
    ]);
  };

  const handleLogSavedMeal = async (sm: SavedMeal) => {
    try {
      await api.logSavedMeal(sm.id, selectedDate, meal);
      setSavedModalOpen(false);
      await loadAll(selectedDate, true);
    } catch (err) {
      Alert.alert('Error', (err as Error).message);
    }
  };

  const handleDeleteSavedMeal = (sm: SavedMeal) => {
    Alert.alert('Delete saved meal', `Delete "${sm.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await api.deleteSavedMeal(sm.id);
          const res = await api.getSavedMeals();
          setSavedMeals(res.savedMeals);
        },
      },
    ]);
  };

  const handleGenerateSummary = async () => {
    setGeneratingSummary(true);
    try {
      const res = await api.generateSummary(selectedDate, summaryLang);
      setData((prev) => (prev ? { ...prev, summary: res.summary } : prev));
    } catch (err) {
      Alert.alert('Summary unavailable', (err as Error).message);
    } finally {
      setGeneratingSummary(false);
    }
  };

  const handleSelectSummaryLang = async (targetLang: Language) => {
    const prevLang = (data?.summary?.language as Language | undefined) ?? summaryLang;
    setSummaryLang(targetLang);

    // If a summary already exists, translate it instantly instead of regenerating!
    if (!data?.summary || targetLang === prevLang) return;

    setTranslatingSummary(true);
    try {
      const res = await api.translateSummary(selectedDate, targetLang, prevLang);
      setData((prev) => (prev ? { ...prev, summary: res.summary } : prev));
    } catch (err) {
      setSummaryLang(prevLang);
      Alert.alert('Translation unavailable', (err as Error).message);
    } finally {
      setTranslatingSummary(false);
    }
  };

  if (loading && !data) {
    return (
      <SafeAreaView style={[styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  const safety = data?.safety;
  const streak = data?.streakDays ?? 0;
  const summary = data?.summary;
  const summaryT = UI_STRINGS[summaryLang];
  const isToday = selectedDate === today;
  const joinedDate = data?.joinedDate ?? profile?.joinedDate ?? today;
  const selectedDayLabel = friendlyDayLabel(selectedDate, today);
  const canRepeatYesterday = historyDays.some((h) => dayDiffFromToday(h.date, selectedDate) === 1);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom, 16) + 20 },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadAll(selectedDate, true)}
            tintColor={colors.primary}
          />
        }
      >
        {/* 1. Compact Header */}
        <View style={styles.header}>
          <View style={styles.brandRow}>
            <ThaliTrackLogo size={32} />
            <Text style={[styles.brandName, { color: colors.text }]}>ThaliTrack</Text>
          </View>
          <View style={styles.headerRight}>
            <View
              style={[
                styles.streakPill,
                { backgroundColor: colors.primaryLight, borderColor: colors.border },
              ]}
            >
              <Ionicons name="flame" size={13} color={colors.primary} />
              <Text style={[styles.streakText, { color: colors.primaryDark }]}>
                {streak} {t.dayStreak}
              </Text>
            </View>
            <Pressable
              onPress={toggleTheme}
              style={[
                styles.iconBtn,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
              accessibilityLabel="Toggle light/dark mode"
            >
              <Ionicons
                name={isDark ? 'sunny-outline' : 'moon-outline'}
                size={17}
                color={colors.text}
              />
            </Pressable>
            <Pressable
              onPress={() => router.push('/profile')}
              style={[
                styles.iconBtn,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
              accessibilityLabel="Profile and settings"
            >
              <Ionicons name="person-outline" size={17} color={colors.text} />
            </Pressable>
          </View>
        </View>

        {error && (
          <View style={[styles.errorBox, { backgroundColor: colors.dangerBg }]}>
            <Text style={{ color: colors.danger, fontSize: 13 }}>{error}</Text>
          </View>
        )}

        {/* Active date notice when browsing past day */}
        {!isToday && (
          <View
            style={[
              styles.dateBanner,
              { backgroundColor: colors.primaryLight, borderColor: colors.border },
            ]}
          >
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primaryDark }}>
              Logging for {selectedDayLabel} ({formatShortDate(selectedDate)})
            </Text>
            <Pressable onPress={() => handleSelectDate(today)}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.primary }}>
                Back to Today
              </Text>
            </Pressable>
          </View>
        )}

        {/* Safety banner */}
        {safety?.guidanceMessage ? (
          <View
            style={[
              styles.safetyCard,
              {
                backgroundColor: safetyMode === 'no_numbers' ? colors.infoBg : colors.warningBg,
                borderColor: safetyMode === 'no_numbers' ? colors.info : colors.warningBorder,
              },
            ]}
          >
            <Text style={[styles.safetyTitle, { color: colors.text }]}>
              {safetyMode === 'no_numbers'
                ? 'Supportive Log Mode'
                : safetyMode === 'log_only'
                  ? 'Food Log Only'
                  : 'Safety Note'}
            </Text>
            <Text style={[styles.safetyBody, { color: colors.textSecondary }]}>
              {safety.guidanceMessage}
            </Text>
          </View>
        ) : null}

        {/* 2. Hero Target & Macro Card */}
        {safetyMode === 'standard' && data?.targets && data.eaten && data.remaining && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.targetCaption, { color: colors.textSecondary }]}>
              {t.target}
            </Text>
            <Text style={[styles.targetBig, { color: colors.text }]}>
              {data.targets.calories.toLocaleString('en-IN')} kcal
            </Text>

            <View style={styles.ringRow}>
              <CalorieRing
                eaten={data.eaten.calories}
                target={data.targets.calories}
                remaining={data.remaining.calories}
              />

              <View style={styles.macroCol}>
                {[
                  {
                    label: t.protein,
                    eaten: data.eaten.protein,
                    target: data.targets.protein,
                    color: colors.protein,
                  },
                  {
                    label: t.carbs,
                    eaten: data.eaten.carbs,
                    target: data.targets.carbs,
                    color: colors.carbs,
                  },
                  {
                    label: t.fat,
                    eaten: data.eaten.fat,
                    target: data.targets.fat,
                    color: colors.fat,
                  },
                ].map((m) => {
                  const pct =
                    m.target > 0 ? Math.min(999, Math.round((m.eaten / m.target) * 100)) : 0;
                  return (
                    <View key={m.label} style={{ gap: 4 }}>
                      <View style={styles.macroTop}>
                        <Text style={[styles.macroLabel, { color: m.color }]}>{m.label}</Text>
                        <Text style={[styles.macroPct, { color: m.color }]}>{pct}%</Text>
                      </View>
                      <Text style={[styles.macroNumbers, { color: colors.text }]}>
                        {m.eaten}g{' '}
                        <Text style={{ color: colors.textMuted, fontWeight: '500' }}>
                          / {m.target}g
                        </Text>
                      </Text>
                      <ProgressBar value={m.eaten} max={m.target} color={m.color} height={6} />
                    </View>
                  );
                })}
              </View>
            </View>
          </View>
        )}

        {safetyMode === 'log_only' && data?.eaten && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              {isToday ? 'Today’s intake' : formatShortDate(selectedDate)} (no targets set)
            </Text>
            <View style={styles.neutralRow}>
              {[
                { val: `${data.eaten.calories}`, lbl: 'kcal' },
                { val: `${data.eaten.protein}g`, lbl: t.protein },
                { val: `${data.eaten.carbs}g`, lbl: t.carbs },
                { val: `${data.eaten.fat}g`, lbl: t.fat },
              ].map((n) => (
                <View
                  key={n.lbl}
                  style={[styles.neutralBox, { backgroundColor: colors.cardMuted }]}
                >
                  <Text style={[styles.neutralNum, { color: colors.text }]}>{n.val}</Text>
                  <Text style={[styles.neutralLbl, { color: colors.textMuted }]}>{n.lbl}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* 3. Text-First Meal Logging Card (Inline parse + review!) */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.logBoxHeader}>
            <Text style={[styles.promptLabel, { color: colors.textSecondary }]}>
              {t.whatDidYouEat}
            </Text>
          </View>

          {/* Quick Day Picker (Today / Yesterday / Day before yesterday — bounded by signup date!) */}
          {historyDays.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 8 }}
            >
              {historyDays.slice(0, 3).map((hd) => {
                const active = hd.date === selectedDate;
                return (
                  <Pressable
                    key={hd.date}
                    onPress={() => handleSelectDate(hd.date)}
                    style={[
                      styles.itemMealChip,
                      {
                        backgroundColor: active ? colors.primaryLight : colors.bg,
                        borderColor: active ? colors.primary : colors.border,
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: active ? colors.primaryDark : colors.textSecondary,
                      }}
                    >
                      {friendlyDayLabel(hd.date, today)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          <View style={styles.actionChipRow}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', flex: 1 }}>
              {MEALS.map((m) => (
                <Pressable
                  key={m}
                  onPress={() => selectMeal(m)}
                  style={[
                    styles.mealChip,
                    {
                      backgroundColor: meal === m ? colors.primary : colors.bg,
                      borderColor: meal === m ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '700',
                      color: meal === m ? colors.onPrimary : colors.textSecondary,
                    }}
                  >
                    {MEAL_LABELS[language][m]}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View
            style={[
              styles.inputBar,
              { backgroundColor: colors.bg, borderColor: colors.border },
            ]}
          >
            <TextInput
              style={[styles.quickInput, { color: colors.text }]}
              value={promptText}
              onChangeText={setPromptText}
              placeholder={t.typePlaceholder}
              placeholderTextColor={colors.textMuted}
              multiline
            />
            <Pressable
              style={[
                styles.sendBtn,
                { backgroundColor: colors.primary },
                parsing && { opacity: 0.7 },
              ]}
              onPress={() => handleParse()}
              disabled={parsing}
              accessibilityLabel="Parse and calculate meal"
            >
              {parsing ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Ionicons name="paper-plane" size={16} color={colors.onPrimary} />
              )}
            </Pressable>
          </View>

          <View style={styles.helperActionsRow}>
            <Pressable
              onPress={() => openPickerFor('__MANUAL_ADD__', '')}
              style={[styles.miniUtilPill, { backgroundColor: colors.cardMuted }]}
            >
              <Ionicons name="search" size={12} color={colors.textSecondary} />
              <Text style={[styles.miniUtilText, { color: colors.textSecondary }]}>
                Search foods
              </Text>
            </Pressable>
            <Pressable
              onPress={openSavedModal}
              style={[styles.miniUtilPill, { backgroundColor: colors.cardMuted }]}
            >
              <Ionicons name="bookmark-outline" size={12} color={colors.textSecondary} />
              <Text style={[styles.miniUtilText, { color: colors.textSecondary }]}>
                {t.savedMeals}
              </Text>
            </Pressable>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
            {EXAMPLES.map((ex) => (
              <Pressable
                key={ex}
                style={[styles.exampleChip, { backgroundColor: colors.cardMuted }]}
                onPress={() => setPromptText(ex)}
              >
                <Text style={[styles.exampleText, { color: colors.textSecondary }]}>{ex}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {/* INLINE Green Sarvam 105B Review & Confirm Card (no screen jump!) */}
          {drafts.length > 0 && (
            <View style={{ marginTop: 14, gap: 10 }}>
              <View
                style={[
                  styles.resultCard,
                  { backgroundColor: colors.cardGreen, borderColor: colors.sageBorder },
                ]}
              >
                <View style={styles.resultHeader}>
                  <Ionicons name="sparkles" size={15} color={colors.sage} />
                  <Text style={[styles.resultTitle, { color: colors.text }]}>
                    Review Meal
                  </Text>
                  <Pressable
                    onPress={() => {
                      setDrafts([]);
                      setMealTotal(null);
                    }}
                    style={{ marginLeft: 'auto', padding: 2 }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textMuted }}>
                      Clear
                    </Text>
                  </Pressable>
                </View>

                {usedWebSearch && webAddedCount > 0 && (
                  <View style={styles.chipRow}>
                    <View style={[styles.statusChip, { backgroundColor: colors.primaryLight }]}>
                      <Ionicons name="checkmark-circle-outline" size={12} color={colors.primaryDark} />
                      <Text style={[styles.statusChipText, { color: colors.primaryDark }]}>
                        Added {webAddedCount} new food{webAddedCount === 1 ? '' : 's'} to your list
                      </Text>
                    </View>
                  </View>
                )}

                <View style={{ marginTop: 10, gap: 10 }}>
                  {drafts.map((d) => {
                    const isUnknown = !d.selectedFood;
                    const isIndb = d.selectedFood?.source === 'indb_verified';
                    const isWeb =
                      !isIndb &&
                      (d.resolutionOrigin === 'web_verified' ||
                        d.selectedFood?.source === 'web_verified');

                    return (
                      <View
                        key={d.tempId}
                        style={[styles.itemBlock, { borderBottomColor: colors.border }]}
                      >
                        <View style={styles.itemTop}>
                          <View
                            style={[
                              styles.dot,
                              {
                                backgroundColor: isUnknown
                                  ? colors.warning
                                  : isIndb || isWeb
                                    ? colors.sage
                                    : colors.primary,
                              },
                            ]}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.itemName, { color: colors.text }]}>
                              {d.quantity} {d.unit}{' '}
                              {d.selectedFood ? d.selectedFood.name : d.parsedText}
                            </Text>
                            {!isUnknown && !hideNumbers && d.previewNutrition?.calories !== null && (
                              <Text style={[styles.itemMacros, { color: colors.textSecondary }]}>
                                {d.previewNutrition?.calories} kcal • {d.previewNutrition?.protein}g
                                P • {d.previewNutrition?.carbs}g C • {d.previewNutrition?.fat}g F
                              </Text>
                            )}
                            {isUnknown && (
                              <Text style={[styles.unknownText, { color: colors.warning }]}>
                                Not found — select or add manually
                              </Text>
                            )}

                            <View style={styles.metaChips}>
                              {d.selectedFood && (
                                <View
                                  style={[
                                    styles.tinyBadge,
                                    {
                                      backgroundColor:
                                        isIndb || isWeb ? colors.sageLight : colors.cardMuted,
                                    },
                                  ]}
                                >
                                  <Text
                                    style={{
                                      fontSize: 10,
                                      fontWeight: '700',
                                      color:
                                        isIndb || isWeb ? colors.sage : colors.textSecondary,
                                    }}
                                  >
                                    {isIndb
                                      ? t.verified
                                      : isWeb
                                        ? t.webVerified
                                        : d.selectedFood.source === 'user_custom'
                                          ? 'Custom'
                                          : t.unverifiedSample}
                                  </Text>
                                </View>
                              )}
                              {d.selectedFood?.sourceUrl && (
                                <Pressable
                                  onPress={() => Linking.openURL(d.selectedFood!.sourceUrl!)}
                                >
                                  <Text style={[styles.sourceLink, { color: colors.primary }]}>
                                    Source ↗
                                  </Text>
                                </Pressable>
                              )}
                            </View>

                            {d.conversionNote && (
                              <Text style={[styles.noteText, { color: colors.warning }]}>
                                {d.conversionNote}
                              </Text>
                            )}

                            {/* Per-item meal selector */}
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              style={{ marginTop: 6 }}
                            >
                              {MEALS.map((m) => {
                                const active = d.meal === m;
                                return (
                                  <Pressable
                                    key={m}
                                    onPress={() =>
                                      setDrafts((prev) =>
                                        prev.map((x) =>
                                          x.tempId === d.tempId ? { ...x, meal: m } : x
                                        )
                                      )
                                    }
                                    style={[
                                      styles.itemMealChip,
                                      {
                                        backgroundColor: active ? colors.primary : colors.card,
                                        borderColor: active ? colors.primary : colors.border,
                                      },
                                    ]}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 10,
                                        fontWeight: '700',
                                        color: active ? colors.onPrimary : colors.textSecondary,
                                      }}
                                    >
                                      {MEAL_LABELS[language][m]}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </ScrollView>

                            {/* Editable Qty, Unit, Food */}
                            <View style={styles.editRow}>
                              <TextInput
                                style={[
                                  styles.miniInput,
                                  {
                                    backgroundColor: colors.card,
                                    borderColor: colors.border,
                                    color: colors.text,
                                  },
                                ]}
                                defaultValue={String(d.quantity)}
                                keyboardType="decimal-pad"
                                onEndEditing={(e) => {
                                  const n = Number(e.nativeEvent.text);
                                  updateDraftField(
                                    d.tempId,
                                    Number.isFinite(n) && n > 0 ? n : 1,
                                    d.unit
                                  );
                                }}
                              />
                              <TextInput
                                style={[
                                  styles.miniInput,
                                  {
                                    width: 78,
                                    backgroundColor: colors.card,
                                    borderColor: colors.border,
                                    color: colors.text,
                                  },
                                ]}
                                value={d.unit}
                                onChangeText={(val) => updateDraftField(d.tempId, d.quantity, val)}
                              />
                              <Pressable
                                style={[
                                  styles.changeBtn,
                                  {
                                    borderColor: colors.border,
                                    backgroundColor: colors.card,
                                  },
                                ]}
                                onPress={() => openPickerFor(d.tempId, d.parsedText)}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '600', color: colors.text }}>
                                  {isUnknown ? 'Select food' : 'Change'}
                                </Text>
                              </Pressable>
                            </View>
                          </View>
                          <Pressable onPress={() => removeDraft(d.tempId)} style={{ padding: 4 }}>
                            <Ionicons name="close" size={17} color={colors.textMuted} />
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}
                </View>

                {!hideNumbers && mealTotal && (
                  <View style={[styles.totalBar, { backgroundColor: colors.goldLight }]}>
                    <Text style={[styles.totalText, { color: colors.text }]}>
                      Meal Total: {mealTotal.calories} kcal • {mealTotal.protein}g P •{' '}
                      {mealTotal.carbs}g C • {mealTotal.fat}g F
                    </Text>
                  </View>
                )}
              </View>

              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.bg,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
                value={savedMealName}
                onChangeText={setSavedMealName}
                placeholder="Optional: save this combo as a reusable meal"
                placeholderTextColor={colors.textMuted}
              />

              <Pressable
                style={[
                  styles.saveBtn,
                  { backgroundColor: colors.primary },
                  saving && { opacity: 0.7 },
                ]}
                onPress={handleSaveConfirmed}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <View style={styles.rowCenter}>
                    <Ionicons name="checkmark" size={18} color={colors.onPrimary} />
                    <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>
                      {isToday ? t.saveMeal : `Save to ${selectedDayLabel}`}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>
          )}
        </View>

        {/* 4. Logs Card (for selected day) */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.logsHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              {isToday ? 'Today’s Logs' : `${formatShortDate(selectedDate)} Logs`}
            </Text>
            {canRepeatYesterday && (
              <Pressable
                style={[
                  styles.repeatBtn,
                  { backgroundColor: colors.cardMuted },
                  repeating && { opacity: 0.6 },
                ]}
                onPress={handleRepeatYesterday}
                disabled={repeating}
              >
                <Ionicons name="refresh" size={13} color={colors.textSecondary} />
                <Text style={[styles.repeatText, { color: colors.textSecondary }]}>
                  {repeating ? '...' : t.repeatYesterday}
                </Text>
              </Pressable>
            )}
          </View>

          {!data || data.logs.length === 0 ? (
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t.noMealsYet}</Text>
          ) : (
            data.logs.map((group) => (
              <View
                key={group.id}
                style={[styles.mealGroup, { borderTopColor: colors.cardMuted }]}
              >
                <Text style={[styles.mealTitle, { color: colors.primaryDark }]}>
                  {MEAL_LABELS[language][group.meal as MealType] ?? group.meal}
                </Text>
                {group.items.map((item) => (
                  <View key={item.id} style={styles.foodRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.foodName, { color: colors.text }]}>
                        {item.quantity} {item.unit} {item.foodName}
                      </Text>
                      <View style={styles.badgeRow}>
                        {!hideNumbers && item.calories !== null && (
                          <Text style={[styles.foodMeta, { color: colors.textSecondary }]}>
                            {item.calories} kcal • {item.protein}g P
                          </Text>
                        )}
                        <View
                          style={[
                            styles.sourceBadge,
                            {
                              backgroundColor:
                                item.source === 'indb_verified' || item.source === 'web_verified'
                                  ? colors.sageLight
                                  : colors.cardMuted,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.sourceBadgeText,
                              {
                                color:
                                  item.source === 'indb_verified' || item.source === 'web_verified'
                                    ? colors.sage
                                    : colors.textMuted,
                              },
                            ]}
                          >
                            {item.source === 'indb_verified'
                              ? t.verified
                              : item.source === 'web_verified'
                                ? t.webVerified
                                : item.source === 'user_custom'
                                  ? 'Custom'
                                  : t.unverifiedSample}
                          </Text>
                        </View>
                      </View>
                    </View>
                    <Pressable
                      onPress={() => handleDeleteItem(item.id, item.foodName)}
                      style={{ padding: 6 }}
                    >
                      <Ionicons name="close-circle-outline" size={19} color={colors.textMuted} />
                    </Pressable>
                  </View>
                ))}
              </View>
            ))
          )}
        </View>

        {/* 5. Inline Daily AI Recap Card */}
        <View
          style={[
            styles.insightsCard,
            { backgroundColor: colors.cardWarm, borderColor: colors.primary },
          ]}
        >
          <View style={styles.insightsHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="sparkles" size={17} color={colors.primary} />
              <Text style={[styles.insightsTitle, { color: colors.text }]}>
                {summaryT.insightsTitle}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 4 }}>
              {(['en', 'hi', 'te'] as Language[]).map((lang) => (
                <Pressable
                  key={lang}
                  disabled={translatingSummary || generatingSummary}
                  onPress={() => handleSelectSummaryLang(lang)}
                  style={[
                    styles.langPill,
                    {
                      backgroundColor: summaryLang === lang ? colors.primary : colors.card,
                      borderColor: summaryLang === lang ? colors.primary : colors.border,
                      opacity: translatingSummary && summaryLang !== lang ? 0.55 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '700',
                      color: summaryLang === lang ? colors.onPrimary : colors.textSecondary,
                    }}
                  >
                    {lang.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {translatingSummary ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 }}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.emptyHint, { color: colors.textSecondary, marginTop: 0 }]}>
                {summaryT.translatingTo}
              </Text>
            </View>
          ) : summary ? (
            <View style={{ gap: 12, marginTop: 12 }}>
              <View>
                <Text style={[styles.sectionTag, { color: colors.textMuted }]}>{summaryT.recap}</Text>
                <Text style={[styles.bodyText, { color: colors.text }]}>
                  {summary.totalsNote} {summary.whatWentWell}
                </Text>
              </View>
              <View>
                <Text style={[styles.sectionTag, { color: colors.textMuted }]}>
                  {summaryT.tomorrowsFocus}
                </Text>
                <Text style={[styles.bodyText, { color: colors.text }]}>{summary.suggestion}</Text>
              </View>
              <View>
                <Text style={[styles.sectionTag, { color: colors.textMuted }]}>
                  {summaryT.motivation}
                </Text>
                <Text style={[styles.bodyText, { color: colors.text }]}>{summary.motivation}</Text>
              </View>
              <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'right' }}>
                {LANGUAGE_LABELS[(summary.language as Language) ?? summaryLang]}
              </Text>
            </View>
          ) : (
            <Text style={[styles.emptyHint, { color: colors.textSecondary }]}>
              {summaryT.emptySummaryHint}
            </Text>
          )}

          <Pressable
            style={[
              styles.genBtn,
              { backgroundColor: colors.primary },
              generatingSummary && { opacity: 0.7 },
            ]}
            onPress={handleGenerateSummary}
            disabled={generatingSummary || translatingSummary}
          >
            {generatingSummary ? (
              <ActivityIndicator color={colors.onPrimary} size="small" />
            ) : (
              <Text style={[styles.genBtnText, { color: colors.onPrimary }]}>
                {summary ? summaryT.refreshSummary : summaryT.generateSummary}
              </Text>
            )}
          </Pressable>
        </View>

        {/* 6. Compact Horizontal Last 7 Days Strip (tap any day to load it inline!) */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.logsHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              {historyDays.length < 7 ? 'History' : 'Last 7 Days'}
            </Text>
            <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
              Since {formatShortDate(joinedDate)}
            </Text>
          </View>

          <View style={styles.stripRow}>
            {[...historyDays].reverse().map((hd) => {
              const { day, num } = formatDayPill(hd.date, today);
              const active = hd.date === selectedDate;
              const ratio =
                !hideNumbers && hd.totals && hd.targetCalories && hd.targetCalories > 0
                  ? Math.min(1, hd.totals.calories / hd.targetCalories)
                  : hd.itemCount > 0
                    ? 0.45
                    : 0;
              return (
                <Pressable
                  key={hd.date}
                  onPress={() => handleSelectDate(hd.date)}
                  style={[
                    styles.dayPill,
                    {
                      backgroundColor: active ? colors.primaryLight : colors.bg,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '600',
                      color: active ? colors.primaryDark : colors.textMuted,
                    }}
                  >
                    {day}
                  </Text>
                  <Text
                    style={{
                      fontSize: 13.5,
                      fontWeight: '800',
                      color: active ? colors.primaryDark : colors.text,
                      marginVertical: 2,
                    }}
                  >
                    {num}
                  </Text>
                  <View style={[styles.miniBarTrack, { backgroundColor: colors.ringTrack }]}>
                    <View
                      style={{
                        width: '100%',
                        height: `${Math.round(ratio * 100)}%`,
                        backgroundColor: active ? colors.primary : colors.sage,
                        borderRadius: 3,
                      }}
                    />
                  </View>
                  <Text style={{ fontSize: 9, color: colors.textMuted, marginTop: 3 }}>
                    {hideNumbers
                      ? `${hd.itemCount}`
                      : hd.totals && hd.totals.calories > 0
                        ? `${hd.totals.calories}`
                        : '–'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <MedicalBanner language={language} />
      </ScrollView>

      {/* Saved Meals Modal */}
      <Modal
        visible={savedModalOpen}
        animationType="slide"
        onRequestClose={() => setSavedModalOpen(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>{t.savedMeals}</Text>
              <Pressable onPress={() => setSavedModalOpen(false)}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: colors.primary }}>
                  Close
                </Text>
              </Pressable>
            </View>
            {loadingSaved ? (
              <ActivityIndicator style={{ marginTop: 24 }} color={colors.primary} />
            ) : savedMeals.length === 0 ? (
              <Text style={{ fontSize: 13.5, color: colors.textMuted, marginTop: 12 }}>
                Save your regular combos (like idli + filter coffee) right inside the meal review
                card before tapping Save.
              </Text>
            ) : (
              <ScrollView contentContainerStyle={{ paddingBottom: 30, gap: 10 }}>
                {savedMeals.map((sm) => (
                  <View
                    key={sm.id}
                    style={[
                      styles.pickerRow,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14.5, fontWeight: '700', color: colors.text }}>
                        {sm.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                        {sm.items.map((i) => `${i.quantity} ${i.unit} ${i.foodName}`).join(', ')}
                      </Text>
                      {!hideNumbers && sm.totals && (
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: colors.primary,
                            marginTop: 3,
                          }}
                        >
                          {sm.totals.calories} kcal • P {sm.totals.protein}g
                        </Text>
                      )}
                    </View>
                    <Pressable
                      style={[styles.logSmallBtn, { backgroundColor: colors.primary }]}
                      onPress={() => handleLogSavedMeal(sm)}
                    >
                      <Text style={{ color: colors.onPrimary, fontSize: 12, fontWeight: '700' }}>
                        Log
                      </Text>
                    </Pressable>
                    <Pressable onPress={() => handleDeleteSavedMeal(sm)} style={{ padding: 6 }}>
                      <Ionicons name="close" size={18} color={colors.textMuted} />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* Food Picker / Search DB Modal */}
      <Modal
        visible={pickerTargetTempId !== null}
        animationType="slide"
        onRequestClose={() => setPickerTargetTempId(null)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
          <View style={styles.modalContainer}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Search Foods</Text>
              <Pressable onPress={() => setPickerTargetTempId(null)}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: colors.primary }}>
                  Close
                </Text>
              </Pressable>
            </View>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.card, borderColor: colors.border, color: colors.text },
              ]}
              value={pickerSearch}
              onChangeText={handlePickerSearch}
              placeholder="Search English, Hindi, or Telugu..."
              placeholderTextColor={colors.textMuted}
            />
            <Pressable
              onPress={() => {
                setCustomName(pickerSearch);
                setCustomModalOpen(true);
              }}
              style={{ paddingVertical: 6 }}
            >
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 14 }}>
                + Add “{pickerSearch || 'new food'}” manually
              </Text>
            </Pressable>
            {searchingFoods ? (
              <ActivityIndicator style={{ marginTop: 20 }} color={colors.primary} />
            ) : (
              <ScrollView contentContainerStyle={{ paddingBottom: 30 }}>
                {pickerResults.map((f) => (
                  <Pressable
                    key={f.id}
                    style={[
                      styles.pickerRow,
                      { backgroundColor: colors.card, borderColor: colors.border },
                    ]}
                    onPress={() => selectFoodForTarget(f)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
                        {f.name}
                      </Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                        1 {f.unit} ({f.gramsPerUnit}g) •{' '}
                        {f.source === 'indb_verified'
                          ? t.verified
                          : f.source === 'web_verified'
                            ? t.webVerified
                            : f.source === 'user_custom'
                              ? 'Custom'
                              : t.unverifiedSample}
                      </Text>
                    </View>
                    {!hideNumbers && f.calories !== null && (
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                        {f.calories} kcal
                      </Text>
                    )}
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </View>
        </SafeAreaView>
      </Modal>

      {/* Custom Food Modal */}
      <Modal
        visible={customModalOpen}
        animationType="slide"
        onRequestClose={() => setCustomModalOpen(false)}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
          <ScrollView contentContainerStyle={styles.modalContainer} keyboardShouldPersistTaps="handled">
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Add custom food</Text>
              <Pressable onPress={() => setCustomModalOpen(false)}>
                <Text style={{ fontSize: 15, fontWeight: '600', color: colors.primary }}>
                  Cancel
                </Text>
              </Pressable>
            </View>
            <Text style={{ fontSize: 12.5, color: colors.textMuted, marginBottom: 4 }}>
              Enter nutrition for 1 unit from packaging or a verified source.
            </Text>
            <Text style={[styles.microLabel, { color: colors.textMuted }]}>Food name</Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.card, borderColor: colors.border, color: colors.text },
              ]}
              value={customName}
              onChangeText={setCustomName}
            />
            <View style={styles.gridRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.microLabel, { color: colors.textMuted }]}>Unit</Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: colors.card, borderColor: colors.border, color: colors.text },
                  ]}
                  value={customUnit}
                  onChangeText={setCustomUnit}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.microLabel, { color: colors.textMuted }]}>Grams / unit</Text>
                <TextInput
                  style={[
                    styles.input,
                    { backgroundColor: colors.card, borderColor: colors.border, color: colors.text },
                  ]}
                  value={customGrams}
                  onChangeText={setCustomGrams}
                  keyboardType="decimal-pad"
                />
              </View>
            </View>
            {!hideNumbers && (
              <View style={styles.gridRow}>
                {[
                  { label: 'kcal', val: customCal, set: setCustomCal },
                  { label: 'Protein', val: customProt, set: setCustomProt },
                  { label: 'Carbs', val: customCarb, set: setCustomCarb },
                  { label: 'Fat', val: customFat, set: setCustomFat },
                ].map((field) => (
                  <View key={field.label} style={{ flex: 1 }}>
                    <Text style={[styles.microLabel, { color: colors.textMuted }]}>
                      {field.label}
                    </Text>
                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          color: colors.text,
                        },
                      ]}
                      value={field.val}
                      onChangeText={field.set}
                      keyboardType="decimal-pad"
                    />
                  </View>
                ))}
              </View>
            )}
            <Pressable
              style={[styles.saveBtn, { backgroundColor: colors.primary, marginTop: 14 }]}
              onPress={handleCreateCustomFood}
              disabled={creatingCustom}
            >
              {creatingCustom ? (
                <ActivityIndicator color={colors.onPrimary} />
              ) : (
                <Text style={[styles.saveBtnText, { color: colors.onPrimary }]}>
                  Save custom food
                </Text>
              )}
            </Pressable>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    padding: 16,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandName: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  streakText: {
    fontSize: 11,
    fontWeight: '700',
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  errorBox: {
    padding: 12,
    borderRadius: 12,
  },
  dateBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  safetyCard: {
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
  },
  safetyTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  safetyBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  card: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  targetCaption: {
    fontSize: 12,
    fontWeight: '600',
  },
  targetBig: {
    fontSize: 28,
    fontWeight: '800',
    marginTop: 2,
    marginBottom: 14,
    letterSpacing: -0.5,
  },
  ringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  macroCol: {
    flex: 1,
    gap: 11,
  },
  macroTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  macroLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  macroPct: {
    fontSize: 12,
    fontWeight: '700',
  },
  macroNumbers: {
    fontSize: 12,
    fontWeight: '700',
  },
  neutralRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  neutralBox: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  neutralNum: {
    fontSize: 15,
    fontWeight: '700',
  },
  neutralLbl: {
    fontSize: 11,
    marginTop: 2,
  },
  logBoxHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  promptLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  actionChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  mealChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 8,
  },
  quickInput: {
    flex: 1,
    fontSize: 14.5,
    maxHeight: 88,
    paddingVertical: 4,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  helperActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  miniUtilPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  miniUtilText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  exampleChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    marginRight: 7,
  },
  exampleText: {
    fontSize: 11,
  },
  resultCard: {
    borderRadius: 16,
    padding: 14,
    borderWidth: 1.5,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resultTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusChipText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  itemBlock: {
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
  },
  itemMacros: {
    fontSize: 12,
    marginTop: 2,
  },
  unknownText: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  metaChips: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 5,
  },
  tinyBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sourceLink: {
    fontSize: 11,
    fontWeight: '700',
  },
  noteText: {
    fontSize: 11,
    lineHeight: 15,
    marginTop: 4,
  },
  itemMealChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
    marginRight: 5,
  },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 7,
  },
  miniInput: {
    width: 54,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    fontSize: 13,
  },
  changeBtn: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  totalBar: {
    marginTop: 10,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  totalText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  saveBtn: {
    borderRadius: 13,
    paddingVertical: 13,
    alignItems: 'center',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  saveBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  logsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  repeatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  repeatText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  emptyText: {
    fontSize: 13,
    marginTop: 10,
  },
  mealGroup: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  mealTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    marginBottom: 5,
  },
  foodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
  },
  foodName: {
    fontSize: 14,
    fontWeight: '600',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 2,
  },
  foodMeta: {
    fontSize: 12,
  },
  sourceBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  sourceBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  insightsCard: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1.2,
  },
  insightsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  insightsTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  langPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  sectionTag: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  bodyText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  emptyHint: {
    fontSize: 13,
    lineHeight: 19,
    marginTop: 10,
  },
  genBtn: {
    marginTop: 14,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  genBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  stripRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 5,
    marginTop: 12,
  },
  dayPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  miniBarTrack: {
    width: 10,
    height: 28,
    borderRadius: 4,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    marginTop: 3,
  },
  syncPill: {
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  syncText: {
    fontSize: 11,
    fontWeight: '600',
  },
  modalContainer: {
    flex: 1,
    padding: 18,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  microLabel: {
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
    gap: 8,
  },
  logSmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 8,
  },
});
