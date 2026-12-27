import { Language, MealType } from './types';

export const LANGUAGE_LABELS: Record<Language, string> = {
  en: 'English',
  hi: 'हिन्दी',
  te: 'తెలుగు',
};

export const MEAL_LABELS: Record<Language, Record<MealType, string>> = {
  en: { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' },
  hi: { breakfast: 'नाश्ता', lunch: 'दोपहर का भोजन', dinner: 'रात का भोजन', snack: 'स्नैक' },
  te: { breakfast: 'టిఫిన్', lunch: 'మధ్యాహ్న భోజనం', dinner: 'రాత్రి భోజనం', snack: 'స్నాక్' },
};

export const UI_STRINGS: Record<
  Language,
  {
    appName: string;
    tagline: string;
    home: string;
    logMeal: string;
    aiInsights: string;
    history: string;
    profile: string;
    target: string;
    eaten: string;
    remaining: string;
    calories: string;
    protein: string;
    carbs: string;
    fat: string;
    repeatYesterday: string;
    savedMeals: string;
    dailySummary: string;
    generateSummary: string;
    refreshSummary: string;
    recap: string;
    tomorrowsFocus: string;
    motivation: string;
    insightsTitle: string;
    translatingTo: string;
    emptySummaryHint: string;
    noMealsYet: string;
    notMedicalAdvice: string;
    unverifiedSample: string;
    webVerified: string;
    verified: string;
    parseWithSarvam: string;
    saveMeal: string;
    whatDidYouEat: string;
    typePlaceholder: string;
    dayStreak: string;
  }
> = {
  en: {
    appName: 'ThaliTrack',
    tagline: 'Simple Indian diet & macro tracker',
    home: 'Home',
    logMeal: 'Log Meal',
    aiInsights: 'Insights',
    history: 'History',
    profile: 'Profile',
    target: 'Daily Target',
    eaten: 'Eaten',
    remaining: 'Remaining',
    calories: 'Calories',
    protein: 'Protein',
    carbs: 'Carbs',
    fat: 'Fats',
    repeatYesterday: 'Repeat yesterday',
    savedMeals: 'Saved meals',
    dailySummary: 'Daily Recap',
    generateSummary: 'Get Daily Recap',
    refreshSummary: 'Refresh Recap',
    recap: 'RECAP',
    tomorrowsFocus: "TOMORROW'S FOCUS",
    motivation: 'MOTIVATION',
    insightsTitle: 'Daily Insights',
    translatingTo: 'Translating...',
    emptySummaryHint: 'Get a supportive daily recap in English.',
    noMealsYet: 'No meals logged yet.',
    notMedicalAdvice: 'General nutrition estimates only — not medical advice.',
    unverifiedSample: 'Estimate',
    webVerified: 'Web Estimate',
    verified: 'Verified',
    parseWithSarvam: 'Log meal',
    saveMeal: 'Save Meal',
    whatDidYouEat: 'WHAT DID YOU EAT?',
    typePlaceholder: 'e.g., 3 spoons of pulao with mutton curry',
    dayStreak: 'Day Streak',
  },
  hi: {
    appName: 'ThaliTrack',
    tagline: 'सरल भारतीय भोजन और पोषण ट्रैकर',
    home: 'होम',
    logMeal: 'खाना दर्ज',
    aiInsights: 'सुझाव',
    history: 'इतिहास',
    profile: 'प्रोफ़ाइल',
    target: 'दैनिक लक्ष्य',
    eaten: 'खाया गया',
    remaining: 'बाकी',
    calories: 'कैलोरी',
    protein: 'प्रोटीन',
    carbs: 'कार्ब्स',
    fat: 'फैट',
    repeatYesterday: 'कल वाला दोहराएं',
    savedMeals: 'सहेजे गए भोजन',
    dailySummary: 'दैनिक सारांश',
    generateSummary: 'आज का सारांश देखें',
    refreshSummary: 'सारांश अपडेट करें',
    recap: 'सारांश',
    tomorrowsFocus: 'कल का फोकस',
    motivation: 'प्रेरणा',
    insightsTitle: 'दैनिक सुझाव',
    translatingTo: 'हिन्दी में अनुवाद हो रहा है...',
    emptySummaryHint: 'हिन्दी में आज का सहायक सारांश प्राप्त करें।',
    noMealsYet: 'अभी कोई भोजन दर्ज नहीं हुआ है।',
    notMedicalAdvice: 'यह सामान्य पोषण अनुमान है — चिकित्सकीय सलाह नहीं।',
    unverifiedSample: 'अनुमान',
    webVerified: 'वेब अनुमान',
    verified: 'सत्यापित',
    parseWithSarvam: 'दर्ज करें',
    saveMeal: 'भोजन सहेजें',
    whatDidYouEat: 'आपने क्या खाया?',
    typePlaceholder: 'जैसे: 3 चम्मच पुलाव और मटन करी',
    dayStreak: 'दिन की स्ट्रीक',
  },
  te: {
    appName: 'ThaliTrack',
    tagline: 'సులభమైన భారతీయ ఆహార ట్రాకర్',
    home: 'హోమ్',
    logMeal: 'నమోదు',
    aiInsights: 'సూచనలు',
    history: 'చరిత్ర',
    profile: 'ప్రొఫైల్',
    target: 'రోజువారీ లక్ష్యం',
    eaten: 'తిన్నది',
    remaining: 'మిగిలింది',
    calories: 'కేలరీలు',
    protein: 'ప్రోటీన్',
    carbs: 'కార్బ్స్',
    fat: 'ఫ్యాట్',
    repeatYesterday: 'నిన్నటిది మళ్లీ',
    savedMeals: 'సేవ్ చేసిన భోజనాలు',
    dailySummary: 'రోజువారీ సారాంశం',
    generateSummary: 'రోజువారీ సారాంశం చూడండి',
    refreshSummary: 'సారాంశం అప్‌డేట్',
    recap: 'సారాంశం',
    tomorrowsFocus: 'రేపటి దృష్టి',
    motivation: 'స్ఫూర్తి',
    insightsTitle: 'రోజువారీ సూచనలు',
    translatingTo: 'తెలుగులోకి అనువదిస్తున్నాము...',
    emptySummaryHint: 'తెలుగులో ఈరోజు సహాయక సారాంశాన్ని పొందండి.',
    noMealsYet: 'ఇంకా భోజనం నమోదు కాలేదు.',
    notMedicalAdvice: 'ఇవి సాధారణ పోషణ అంచనాలు మాత్రమే — వైద్య సలహా కాదు.',
    unverifiedSample: 'అంచనా',
    webVerified: 'వెబ్ అంచనా',
    verified: 'ధృవీకరించబడింది',
    parseWithSarvam: 'నమోదు చేయి',
    saveMeal: 'భోజనం సేవ్ చేయి',
    whatDidYouEat: 'మీరు ఏమి తిన్నారు?',
    typePlaceholder: 'ఉదా: 3 చెంచాల పులావ్ మరియు మటన్ కర్రీ',
    dayStreak: 'రోజుల స్ట్రీక్',
  },
};

export function todayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function inferMealFromCurrentTime(): MealType {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 19) return 'snack';
  return 'dinner';
}

export function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}
