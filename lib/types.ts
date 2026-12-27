export type Sex = 'male' | 'female';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active';
export type Goal = 'lose' | 'maintain' | 'gain';
export type Language = 'en' | 'hi' | 'te';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type ThemeMode = 'system' | 'light' | 'dark';
export type HealthCondition =
  | 'pregnant'
  | 'breastfeeding'
  | 'kidney_disease'
  | 'diabetes'
  | 'eating_disorder_history';
export type SafetyMode = 'standard' | 'log_only' | 'no_numbers';

export interface MacroTargets {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  bmr: number;
  tdee: number;
  lossFloorApplied: boolean;
}

export interface SafetyEvaluation {
  mode: SafetyMode;
  bmi: number | null;
  bmiUnderweight: boolean;
  effectiveGoal: Goal;
  lossAllowed: boolean;
  reasons: string[];
  guidanceMessage: string;
  medicalDisclaimer: string;
  targets: MacroTargets | null;
}

export interface UserProfile {
  id: string;
  email: string;
  onboarded: boolean;
  joinedDate?: string;
  name: string | null;
  age: number;
  sex: Sex;
  heightCm: number | null;
  weightKg: number | null;
  activityLevel: ActivityLevel;
  goal: Goal;
  requestedGoal?: Goal;
  healthConditions: HealthCondition[];
  language: Language;
}

export interface AuthResponse {
  token: string;
  expiresAt: string;
  needsOnboarding: boolean;
  profile: UserProfile;
  safety: SafetyEvaluation;
}

export interface DailyTotals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FoodItem {
  id: string;
  name: string;
  aliases: string[];
  unit: string;
  gramsPerUnit: number;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  source: string;
  sourceUrl?: string | null;
  verificationNote?: string | null;
  isVerified: boolean;
  matchScore?: number;
  matchedTerm?: string;
}

export interface LogItem {
  id: string;
  foodId: string;
  foodName: string;
  source: string;
  quantity: number;
  unit: string;
  grams: number | null;
  calories: number | null;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
}

export interface MealLogGroup {
  id: string;
  date: string;
  meal: MealType;
  rawText: string | null;
  createdAt: string;
  items: LogItem[];
}

export interface DailySummary {
  totalsNote: string;
  whatWentWell: string;
  suggestion: string;
  motivation: string;
  source: string;
  language?: string;
}

export interface DashboardResponse {
  date: string;
  joinedDate?: string;
  language: Language;
  safety: SafetyEvaluation;
  numbersHidden: boolean;
  streakDays: number;
  targets: MacroTargets | null;
  eaten: DailyTotals | null;
  remaining: DailyTotals | null;
  itemCount: number;
  logs: MealLogGroup[];
  summary: DailySummary | null;
}

export interface DraftParsedItem {
  tempId: string;
  parsedText: string;
  quantity: number;
  unit: string;
  meal: MealType;
  status: 'matched' | 'unknown';
  resolutionOrigin?: 'db' | 'web_verified' | 'unknown';
  selectedFood: FoodItem | null;
  matchScore: number;
  matchedTerm: string | null;
  conversionNote?: string;
  previewNutrition: {
    grams: number | null;
    calories: number | null;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
  } | null;
  candidates: FoodItem[];
}

export interface ParseFoodResponse {
  rawText: string;
  items: DraftParsedItem[];
  mealTotal: DailyTotals | null;
  usedWebSearch: boolean;
  webAddedCount: number;
  elapsedMs: number;
  meta: {
    source: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    latencyMs: number;
  };
  numbersHidden: boolean;
}

export interface SavedMeal {
  id: string;
  name: string;
  meal: MealType;
  totals: DailyTotals | null;
  items: Array<{
    id: string;
    foodId: string;
    foodName: string;
    quantity: number;
    unit: string;
    calories: number | null;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
  }>;
}

export interface HistoryDay {
  date: string;
  mealCount: number;
  itemCount: number;
  foods: string[];
  totals: DailyTotals | null;
  targetCalories: number | null;
  hasSummary: boolean;
  motivation: string | null;
}

export interface ServerHealth {
  ok: boolean;
  appName?: string;
  database?: string;
  webSearchEnabled?: boolean;
  sarvamMode: 'live' | 'mock';
  model: string;
  foodCount: number;
  liveCallsUsed: number;
  maxLiveCalls: number;
  medicalDisclaimer: string;
}
