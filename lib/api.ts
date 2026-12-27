import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  ActivityLevel,
  AuthResponse,
  DailySummary,
  DashboardResponse,
  FoodItem,
  Goal,
  HealthCondition,
  HistoryDay,
  Language,
  MealType,
  ParseFoodResponse,
  SafetyEvaluation,
  SavedMeal,
  ServerHealth,
  Sex,
  UserProfile,
} from './types';

export function inferDefaultApiBaseUrl(): string {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants as unknown as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } })
      .manifest2?.extra?.expoClient?.hostUri;

  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:4000`;
    }
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:4000';
  }
  return 'http://localhost:4000';
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  baseUrl: string,
  sessionToken: string | null,
  path: string,
  options: RequestInit = {},
  timeoutMs = 20000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const url = `${baseUrl.replace(/\/+$/, '')}${path}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers,
    });

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { error: text || `HTTP ${res.status}` };
    }

    if (!res.ok) {
      throw new ApiError(
        typeof json.error === 'string' ? json.error : `Request failed (${res.status})`,
        res.status
      );
    }
    return json as T;
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new ApiError('The request took too long. Please check your connection and try again.', 408);
    }
    if (err instanceof ApiError) throw err;
    throw new ApiError(
      __DEV__
        ? `Cannot reach server at ${baseUrl}. Make sure it is running on the same Wi-Fi.`
        : 'Unable to connect right now. Please check your internet connection and try again.',
      0
    );
  } finally {
    clearTimeout(timer);
  }
}

export function createApiClient(baseUrl: string, sessionToken: string | null) {
  return {
    health: () => request<ServerHealth>(baseUrl, sessionToken, '/api/health'),

    register: (payload: { email: string; password: string; name?: string }) =>
      request<AuthResponse>(baseUrl, null, '/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    login: (payload: { email: string; password: string }) =>
      request<AuthResponse>(baseUrl, null, '/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    logout: () =>
      request<{ loggedOut: boolean }>(baseUrl, sessionToken, '/api/auth/logout', {
        method: 'POST',
      }),

    me: () =>
      request<{ needsOnboarding: boolean; profile: UserProfile; safety: SafetyEvaluation }>(
        baseUrl,
        sessionToken,
        '/api/auth/me'
      ),

    getProfile: () =>
      request<{ needsOnboarding: boolean; profile: UserProfile; safety: SafetyEvaluation }>(
        baseUrl,
        sessionToken,
        '/api/profile'
      ),

    saveProfile: (payload: {
      name?: string;
      age: number;
      sex: Sex;
      heightCm: number;
      weightKg: number;
      activityLevel: ActivityLevel;
      goal: Goal;
      healthConditions: HealthCondition[];
      language: Language;
    }) =>
      request<{ needsOnboarding: boolean; profile: UserProfile; safety: SafetyEvaluation }>(
        baseUrl,
        sessionToken,
        '/api/profile',
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ),

    getDashboard: (date: string) =>
      request<DashboardResponse>(
        baseUrl,
        sessionToken,
        `/api/logs?date=${encodeURIComponent(date)}`
      ),

    searchFoods: (q: string) =>
      request<{ foods: FoodItem[]; total: number }>(
        baseUrl,
        sessionToken,
        `/api/foods?q=${encodeURIComponent(q)}&limit=30`
      ),

    createCustomFood: (payload: {
      name: string;
      aliases?: string[];
      unit: string;
      gramsPerUnit: number;
      calories: number;
      protein: number;
      carbs: number;
      fat: number;
    }) =>
      request<{ food: FoodItem }>(baseUrl, sessionToken, '/api/foods', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    parseFoodText: (text: string, defaultMeal: MealType) =>
      request<ParseFoodResponse>(
        baseUrl,
        sessionToken,
        '/api/logs/parse',
        {
          method: 'POST',
          body: JSON.stringify({ text, defaultMeal }),
        },
        45000
      ),

    saveLogs: (payload: {
      date: string;
      meal: MealType;
      rawText?: string;
      items: Array<{ foodId: string; quantity: number; unit: string; meal?: MealType }>;
    }) =>
      request<{ logs: unknown[]; numbersHidden: boolean }>(baseUrl, sessionToken, '/api/logs', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    deleteLogItem: (itemId: string) =>
      request<{ deleted: boolean }>(
        baseUrl,
        sessionToken,
        `/api/logs/items/${encodeURIComponent(itemId)}`,
        { method: 'DELETE' }
      ),

    repeatYesterday: (date: string) =>
      request<{ repeated: boolean; fromDate: string; toDate: string; itemCount: number }>(
        baseUrl,
        sessionToken,
        '/api/logs/repeat-yesterday',
        {
          method: 'POST',
          body: JSON.stringify({ date }),
        }
      ),

    getSavedMeals: () =>
      request<{ savedMeals: SavedMeal[]; numbersHidden: boolean }>(
        baseUrl,
        sessionToken,
        '/api/saved-meals'
      ),

    createSavedMeal: (payload: {
      name: string;
      meal: MealType;
      items: Array<{ foodId: string; quantity: number; unit: string }>;
    }) =>
      request<{ savedMeal: SavedMeal }>(baseUrl, sessionToken, '/api/saved-meals', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),

    deleteSavedMeal: (id: string) =>
      request<{ deleted: boolean }>(baseUrl, sessionToken, `/api/saved-meals/${id}`, {
        method: 'DELETE',
      }),

    logSavedMeal: (id: string, date: string, meal?: MealType) =>
      request<{ logged: boolean; itemCount: number }>(
        baseUrl,
        sessionToken,
        `/api/saved-meals/${id}/log`,
        {
          method: 'POST',
          body: JSON.stringify({ date, meal }),
        }
      ),

    generateSummary: (date: string, language?: Language) =>
      request<{
        date: string;
        language: Language;
        safetyMode: string;
        summary: DailySummary;
      }>(
        baseUrl,
        sessionToken,
        '/api/summary',
        {
          method: 'POST',
          body: JSON.stringify({ date, language }),
        },
        25000
      ),

    translateSummary: (date: string, toLanguage: Language, fromLanguage?: Language) =>
      request<{
        date: string;
        language: Language;
        cached: boolean;
        summary: DailySummary;
      }>(
        baseUrl,
        sessionToken,
        '/api/summary/translate',
        {
          method: 'POST',
          body: JSON.stringify({ date, toLanguage, fromLanguage }),
        },
        25000
      ),

    getHistory: (days = 7) =>
      request<{
        days: number;
        joinedDate?: string;
        streakDays: number;
        safety: SafetyEvaluation;
        numbersHidden: boolean;
        history: HistoryDay[];
      }>(baseUrl, sessionToken, `/api/history?days=${days}`),
  };
}
