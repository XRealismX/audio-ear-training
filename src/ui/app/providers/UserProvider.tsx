import React, { createContext, useContext, useState, useCallback } from 'react';
import type {
  UserProfile,
  UserGoal,
  UserPreferences,
  ModuleProgress,
  Trial,
  DiagnosticResult,
} from '@/audio/types';
import {
  clearAllData as clearStoredData,
  exportData as exportStoredData,
  generateId,
  importData as importStoredData,
  repositories,
} from '@/storage/db';

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  defaultSampleRate: 48000,
  sessionLengthMinutes: 20,
  audioLatencyHint: 'interactive',
  showPerceptualDescriptions: true,
  reducedMotion: false,
  highContrast: false,
};

interface UserState {
  user: UserProfile | null;
  isLoading: boolean;
  initializationError: Error | null;
  initializeUser: () => Promise<UserProfile>;
  updatePreferences: (prefs: Partial<UserPreferences>) => void;
  addGoal: (goal: Omit<UserGoal, 'id'>) => void;
  updateGoal: (goalId: string, updates: Partial<UserGoal>) => void;
  deleteGoal: (goalId: string) => void;
  setDiagnosticResult: (result: DiagnosticResult) => void;
  recordTrial: (trial: Omit<Trial, 'id' | 'timestamp'>) => Promise<void>;
  updateModuleProgress: (progress: ModuleProgress) => Promise<void>;
  exportData: () => Promise<string>;
  importData: (json: string) => Promise<void>;
  clearAllData: () => Promise<void>;
}

const UserContext = createContext<UserState | null>(null);

function persistUser(user: UserProfile): void {
  void repositories.user.put(user).catch((error: unknown) => {
    console.error('Failed to save user changes:', error);
  });
}

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [initializationError, setInitializationError] = useState<Error | null>(null);
  const initRef = React.useRef<Promise<UserProfile> | null>(null);

  const initializeUser = useCallback(async (): Promise<UserProfile> => {
    // Share one in-flight init (React StrictMode double-invokes effects, which
    // would otherwise create two user records)
    if (initRef.current) return initRef.current;
    const p = (async (): Promise<UserProfile> => {
      setIsLoading(true);
      setInitializationError(null);
      try {
        let profile = await repositories.user.get();
        if (!profile) {
          profile = {
            id: generateId(),
            createdAt: Date.now(),
            calibrationProfiles: [],
            activeProfileId: '',
            goals: [],
            preferences: DEFAULT_PREFERENCES,
          };
          await repositories.user.put(profile);
        }
        setUser(profile);
        return profile;
      } catch (error) {
        setInitializationError(error instanceof Error ? error : new Error(String(error)));
        throw error;
      } finally {
        setIsLoading(false);
      }
    })();
    // Cache successful initialization for the provider's lifetime. AppContent
    // sits inside Suspense, so its effects may run again when a lazy route
    // suspends; clearing this ref after success would restart initialization,
    // toggle isLoading, and prevent the lazy route from ever revealing.
    initRef.current = p.catch((error) => {
      initRef.current = null;
      throw error;
    });
    return initRef.current;
  }, []);

  React.useEffect(() => {
    if (!user) return;

    const root = document.documentElement;
    const media =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    const applyTheme = () => {
      const theme =
        user.preferences.theme === 'system'
          ? media?.matches
            ? 'dark'
            : 'light'
          : user.preferences.theme;
      root.dataset.theme = theme;
      root.classList.toggle('dark', theme === 'dark');
      root.style.colorScheme = theme;
    };

    applyTheme();
    root.dataset.reducedMotion = String(user.preferences.reducedMotion);
    root.dataset.highContrast = String(user.preferences.highContrast);
    media?.addEventListener('change', applyTheme);
    return () => media?.removeEventListener('change', applyTheme);
  }, [user]);

  const updatePreferences = useCallback((prefs: Partial<UserPreferences>) => {
    setUser((prev) => {
      if (!prev) return null;
      const updated = { ...prev, preferences: { ...prev.preferences, ...prefs } };
      persistUser(updated);
      return updated;
    });
  }, []);

  const addGoal = useCallback((goal: Omit<UserGoal, 'id'>) => {
    setUser((prev) => {
      if (!prev) return null;
      const newGoal = { ...goal, id: generateId() };
      const updated = { ...prev, goals: [...prev.goals, newGoal] };
      persistUser(updated);
      return updated;
    });
  }, []);

  const updateGoal = useCallback((goalId: string, updates: Partial<UserGoal>) => {
    setUser((prev) => {
      if (!prev) return null;
      const updated = {
        ...prev,
        goals: prev.goals.map((g) => (g.id === goalId ? { ...g, ...updates } : g)),
      };
      persistUser(updated);
      return updated;
    });
  }, []);

  const deleteGoal = useCallback((goalId: string) => {
    setUser((prev) => {
      if (!prev) return null;
      const updated = { ...prev, goals: prev.goals.filter((g) => g.id !== goalId) };
      persistUser(updated);
      return updated;
    });
  }, []);

  const setDiagnosticResult = useCallback((result: DiagnosticResult) => {
    setUser((prev) => {
      if (!prev) return null;
      const updated = { ...prev, diagnosticResult: result };
      persistUser(updated);
      return updated;
    });
  }, []);

  const recordTrial = useCallback(async (trial: Omit<Trial, 'id' | 'timestamp'>) => {
    const fullTrial: Trial = {
      ...trial,
      id: await repositories.trials.getNextId(),
      timestamp: Date.now(),
    };
    // Training pages own their complete adaptive ModuleProgress records. Keeping
    // this repository write trial-only also prevents diagnostic trials from
    // appearing as active training modules on the dashboard.
    await repositories.trials.put(fullTrial);
  }, []);

  const updateModuleProgress = useCallback(async (progress: ModuleProgress) => {
    await repositories.moduleProgress.put(progress);
  }, []);

  const exportData = useCallback((): Promise<string> => exportStoredData(), []);

  const importData = useCallback(async (json: string) => {
    const result = await importStoredData(json);
    if (!result.success) {
      throw new Error(result.errors.join('; ') || 'Could not import the selected backup.');
    }
    const updated = await repositories.user.get();
    if (updated) setUser(updated);
  }, []);

  const clearAllData = useCallback(async () => {
    await clearStoredData();
    setUser(null);
  }, []);

  const value: UserState = {
    user,
    isLoading,
    initializationError,
    initializeUser,
    updatePreferences,
    addGoal,
    updateGoal,
    deleteGoal,
    setDiagnosticResult,
    recordTrial,
    updateModuleProgress,
    exportData,
    importData,
    clearAllData,
  };

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useUser(): UserState {
  const context = useContext(UserContext);
  if (!context) {
    throw new Error('useUser must be used within UserProvider');
  }
  return context;
}
