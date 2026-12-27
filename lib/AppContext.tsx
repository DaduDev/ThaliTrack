import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError, createApiClient, inferDefaultApiBaseUrl } from './api';
import { ThemeColors, darkColors, lightColors } from './theme';
import { AuthResponse, Language, SafetyEvaluation, ThemeMode, UserProfile } from './types';

const SESSION_TOKEN_KEY = 'thalitrack_session_token_v1';
const API_URL_KEY = 'thalitrack_api_base_url_v1';
const THEME_MODE_KEY = 'thalitrack_theme_mode_v1';

interface AppContextValue {
  ready: boolean;
  sessionToken: string | null;
  needsOnboarding: boolean;
  apiBaseUrl: string;
  setApiBaseUrl: (url: string) => Promise<void>;
  resetApiBaseUrl: () => Promise<void>;
  profile: UserProfile | null;
  safety: SafetyEvaluation | null;
  language: Language;
  connectionError: string | null;
  applyAuthSession: (res: AuthResponse) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<boolean>;
  setProfileState: (profile: UserProfile, safety: SafetyEvaluation) => void;
  api: ReturnType<typeof createApiClient>;
  dashboardVersion: number;
  bumpDashboard: () => void;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
  isDark: boolean;
  colors: ThemeColors;
  pendingPrompt: string;
  setPendingPrompt: (text: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [ready, setReady] = useState(false);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [apiBaseUrl, setApiBaseUrlState] = useState(inferDefaultApiBaseUrl());
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [safety, setSafety] = useState<SafetyEvaluation | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [dashboardVersion, setDashboardVersion] = useState(0);
  const [themeMode, setThemeModeState] = useState<ThemeMode>('system');
  const [pendingPrompt, setPendingPrompt] = useState('');

  const isDark = themeMode === 'system' ? systemScheme === 'dark' : themeMode === 'dark';
  const colors = isDark ? darkColors : lightColors;

  const api = useMemo(() => createApiClient(apiBaseUrl, sessionToken), [apiBaseUrl, sessionToken]);

  const bootstrap = useCallback(async () => {
    try {
      const storedTheme = await AsyncStorage.getItem(THEME_MODE_KEY);
      if (storedTheme === 'light' || storedTheme === 'dark' || storedTheme === 'system') {
        setThemeModeState(storedTheme);
      }

      const storedUrl = await AsyncStorage.getItem(API_URL_KEY);
      const effectiveUrl = storedUrl || inferDefaultApiBaseUrl();
      setApiBaseUrlState(effectiveUrl);

      const storedToken = await AsyncStorage.getItem(SESSION_TOKEN_KEY);
      if (!storedToken) {
        setSessionToken(null);
        setProfile(null);
        setSafety(null);
        setNeedsOnboarding(false);
        return;
      }

      const client = createApiClient(effectiveUrl, storedToken);
      try {
        const res = await client.me();
        setSessionToken(storedToken);
        setProfile(res.profile);
        setSafety(res.safety);
        setNeedsOnboarding(res.needsOnboarding);
        setConnectionError(null);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          await AsyncStorage.removeItem(SESSION_TOKEN_KEY);
          setSessionToken(null);
          setProfile(null);
          setSafety(null);
          setNeedsOnboarding(false);
          setConnectionError(null);
        } else {
          setSessionToken(storedToken);
          setConnectionError((err as Error).message);
        }
      }
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const applyAuthSession = useCallback(async (res: AuthResponse) => {
    await AsyncStorage.setItem(SESSION_TOKEN_KEY, res.token);
    setSessionToken(res.token);
    setProfile(res.profile);
    setSafety(res.safety);
    setNeedsOnboarding(res.needsOnboarding);
    setConnectionError(null);
    setDashboardVersion((v) => v + 1);
  }, []);

  const signOut = useCallback(async () => {
    try {
      if (sessionToken) {
        await api.logout();
      }
    } catch {
      // ignore network error on logout; clear local session regardless
    }
    await AsyncStorage.removeItem(SESSION_TOKEN_KEY);
    setSessionToken(null);
    setProfile(null);
    setSafety(null);
    setNeedsOnboarding(false);
    setPendingPrompt('');
    setConnectionError(null);
  }, [api, sessionToken]);

  const refreshProfile = useCallback(async (): Promise<boolean> => {
    if (!sessionToken) return false;
    try {
      const res = await api.me();
      setProfile(res.profile);
      setSafety(res.safety);
      setNeedsOnboarding(res.needsOnboarding);
      setConnectionError(null);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await signOut();
      } else {
        setConnectionError((err as Error).message);
      }
      return false;
    }
  }, [api, sessionToken, signOut]);

  const setApiBaseUrl = useCallback(async (url: string) => {
    const cleaned = url.trim().replace(/\/+$/, '');
    await AsyncStorage.setItem(API_URL_KEY, cleaned);
    setApiBaseUrlState(cleaned);
    setConnectionError(null);
  }, []);

  const resetApiBaseUrl = useCallback(async () => {
    await AsyncStorage.removeItem(API_URL_KEY);
    setApiBaseUrlState(inferDefaultApiBaseUrl());
    setConnectionError(null);
  }, []);

  const setThemeMode = useCallback(async (mode: ThemeMode) => {
    setThemeModeState(mode);
    await AsyncStorage.setItem(THEME_MODE_KEY, mode);
  }, []);

  const toggleTheme = useCallback(async () => {
    const next: ThemeMode = isDark ? 'light' : 'dark';
    setThemeModeState(next);
    await AsyncStorage.setItem(THEME_MODE_KEY, next);
  }, [isDark]);

  const setProfileState = useCallback((p: UserProfile, s: SafetyEvaluation) => {
    setProfile(p);
    setSafety(s);
    setNeedsOnboarding(false);
    setConnectionError(null);
    setDashboardVersion((v) => v + 1);
  }, []);

  const bumpDashboard = useCallback(() => {
    setDashboardVersion((v) => v + 1);
  }, []);

  const language: Language = profile?.language ?? 'en';

  const value = useMemo(
    () => ({
      ready,
      sessionToken,
      needsOnboarding,
      apiBaseUrl,
      setApiBaseUrl,
      resetApiBaseUrl,
      profile,
      safety,
      language,
      connectionError,
      applyAuthSession,
      signOut,
      refreshProfile,
      setProfileState,
      api,
      dashboardVersion,
      bumpDashboard,
      themeMode,
      setThemeMode,
      toggleTheme,
      isDark,
      colors,
      pendingPrompt,
      setPendingPrompt,
    }),
    [
      ready,
      sessionToken,
      needsOnboarding,
      apiBaseUrl,
      setApiBaseUrl,
      resetApiBaseUrl,
      profile,
      safety,
      language,
      connectionError,
      applyAuthSession,
      signOut,
      refreshProfile,
      setProfileState,
      api,
      dashboardVersion,
      bumpDashboard,
      themeMode,
      setThemeMode,
      toggleTheme,
      isDark,
      colors,
      pendingPrompt,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
