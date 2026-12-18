import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { audioContextManager } from '@/audio/graph/audio-context';
import type { CalibrationProfile, AutoEQEntry, BiquadParams } from '@/audio/types';
import type { ReferenceLevelKey } from '@/calibration/spl-calibration';
import type { CalibrationStep } from '@/calibration/onboarding-flow';
import { repositories } from '@/storage/db';
import {
  DEFAULT_AUTOEQ_INDEX,
  matchAutoEQ as findAutoEQMatch,
} from '@/calibration/autoeq-database';

export type { CalibrationStep } from '@/calibration/onboarding-flow';

export interface OnboardingDraft {
  step: CalibrationStep;
  deviceId: string;
  deviceLabel: string;
  headphoneModel: string | null;
  splMeasurement: string;
  referenceLevel: ReferenceLevelKey;
}

const DEFAULT_ONBOARDING_DRAFT: OnboardingDraft = {
  step: 'idle',
  deviceId: '',
  deviceLabel: '',
  headphoneModel: null,
  splMeasurement: '',
  referenceLevel: 'musicProduction',
};

const CALIBRATION_FILTER_COUNT = 8;
const FLAT_BIQUAD: BiquadParams = {
  type: 'peaking',
  frequency: 1000,
  Q: 1,
  gain: 0,
};

function loadOnboardingDraft(): OnboardingDraft {
  try {
    const stored = localStorage.getItem('onboarding-draft');
    if (!stored) return DEFAULT_ONBOARDING_DRAFT;
    const parsed: unknown = JSON.parse(stored);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_ONBOARDING_DRAFT;
    }
    return {
      ...DEFAULT_ONBOARDING_DRAFT,
      ...(parsed as Partial<OnboardingDraft>),
    };
  } catch {
    return DEFAULT_ONBOARDING_DRAFT;
  }
}

function loadProfiles(): CalibrationProfile[] {
  const stored = localStorage.getItem('calibration-profiles');
  if (!stored) return [];
  try {
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? (parsed as CalibrationProfile[]) : [];
  } catch {
    return [];
  }
}

interface CalibrationState {
  profiles: CalibrationProfile[];
  activeProfile: CalibrationProfile | null;
  isLoadingProfiles: boolean;
  autoEQDatabase: AutoEQEntry[];
  isLoadingAutoEQ: boolean;
  calibrationStep: CalibrationStep;
  onboarding: OnboardingDraft;
  updateOnboarding: (updates: Partial<OnboardingDraft>) => void;
  createProfile: (name: string, deviceId: string) => Promise<CalibrationProfile>;
  setActiveProfile: (profileId: string) => void;
  updateProfileDevice: (profileId: string, deviceId: string) => void;
  updateCompensationCurve: (
    profileId: string,
    curve: BiquadParams[],
    confidence?: 'manual' | 'rew'
  ) => void;
  applyAutoEQ: (profileId: string, entry: AutoEQEntry) => void;
  updateSPLOffset: (profileId: string, offsetDb: number) => void;
  deleteProfile: (profileId: string) => Promise<void>;
  refreshProfiles: () => Promise<void>;
  loadAutoEQDatabase: () => Promise<void>;
  matchAutoEQ: (deviceLabel: string) => AutoEQEntry | null;
  applyProfileToAudioEngine: (profile: CalibrationProfile) => void;
  setCalibrationStep: (step: CalibrationStep) => void;
}

const CalibrationContext = createContext<CalibrationState | null>(null);

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export function CalibrationProvider({ children }: { children: React.ReactNode }) {
  const [profiles, setProfiles] = useState<CalibrationProfile[]>(loadProfiles);
  const profilesRef = React.useRef(profiles);
  const initialProfilesRef = React.useRef(profiles);
  const updateProfiles = useCallback((update: React.SetStateAction<CalibrationProfile[]>) => {
    const next = typeof update === 'function' ? update(profilesRef.current) : update;
    profilesRef.current = next;
    // Persist in the same synchronous update as the ref. A separate effect can
    // otherwise mirror an older profile array over a newer device selection.
    localStorage.setItem('calibration-profiles', JSON.stringify(next));
    setProfiles(next);
  }, []);
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(true);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(() =>
    localStorage.getItem('active-calibration-profile')
  );
  const [isLoadingAutoEQ, setIsLoadingAutoEQ] = useState(false);
  const [onboarding, setOnboarding] = useState<OnboardingDraft>(loadOnboardingDraft);

  const autoEQDatabase = DEFAULT_AUTOEQ_INDEX;
  const activeProfile = profiles.find((profile) => profile.id === activeProfileId) ?? null;
  const calibrationStep = onboarding.step;

  const updateOnboarding = useCallback((updates: Partial<OnboardingDraft>) => {
    setOnboarding((previous) => ({ ...previous, ...updates }));
  }, []);

  const setCalibrationStep = useCallback((step: CalibrationStep) => {
    setOnboarding((previous) => ({ ...previous, step }));
  }, []);

  const refreshProfiles = useCallback(async () => {
    const storedProfiles = await repositories.calibrationProfiles.getAll();
    updateProfiles(storedProfiles);
    setActiveProfileId((current) => {
      if (storedProfiles.some((profile) => profile.id === current)) return current;
      const storedActiveId = localStorage.getItem('active-calibration-profile');
      if (storedProfiles.some((profile) => profile.id === storedActiveId)) return storedActiveId;
      return storedProfiles[0]?.id ?? null;
    });
  }, [updateProfiles]);

  useEffect(() => {
    let mounted = true;
    const hydrateProfiles = async () => {
      try {
        const storedProfiles = await repositories.calibrationProfiles.getAll();
        const legacyProfiles = initialProfilesRef.current;
        if (storedProfiles.length === 0 && legacyProfiles.length > 0) {
          await Promise.all(
            legacyProfiles.map((profile) => repositories.calibrationProfiles.put(profile))
          );
        } else if (mounted) {
          updateProfiles(storedProfiles);
        }
      } catch (error) {
        console.error('Failed to load calibration profiles:', error);
      } finally {
        if (mounted) setIsLoadingProfiles(false);
      }
    };
    void hydrateProfiles();
    return () => {
      mounted = false;
    };
  }, [updateProfiles]);

  useEffect(() => {
    localStorage.setItem('onboarding-draft', JSON.stringify(onboarding));
  }, [onboarding]);

  useEffect(() => {
    if (activeProfileId) {
      localStorage.setItem('active-calibration-profile', activeProfileId);
    } else {
      localStorage.removeItem('active-calibration-profile');
    }
  }, [activeProfileId]);

  const applyProfileToAudioEngine = useCallback((profile: CalibrationProfile) => {
    for (let index = 0; index < CALIBRATION_FILTER_COUNT; index++) {
      audioContextManager.setBiquad(index, profile.compensationCurve[index] ?? FLAT_BIQUAD);
    }
    audioContextManager.setMasterVolume(Math.pow(10, -profile.splOffsetDb / 20));
  }, []);

  const createProfile = useCallback(
    async (name: string, deviceId: string): Promise<CalibrationProfile> => {
      const profile: CalibrationProfile = {
        id: generateId(),
        name,
        deviceId,
        compensationCurve: [],
        splOffsetDb: 0,
        measuredAt: Date.now(),
        confidence: 'manual',
      };
      await repositories.calibrationProfiles.put(profile);
      updateProfiles((previous) => [...previous, profile]);
      setActiveProfileId(profile.id);
      return profile;
    },
    [updateProfiles]
  );

  const setActiveProfile = useCallback((profileId: string) => {
    setActiveProfileId(profileId);
  }, []);

  const updateProfileDevice = useCallback(
    (profileId: string, deviceId: string) => {
      const profile = profilesRef.current.find((candidate) => candidate.id === profileId);
      if (!profile) return;
      const updated = { ...profile, deviceId };
      updateProfiles((previous) =>
        previous.map((candidate) => (candidate.id === profileId ? updated : candidate))
      );
      void repositories.calibrationProfiles.put(updated).catch((error: unknown) => {
        console.error('Failed to save the profile output device:', error);
      });
    },
    [updateProfiles]
  );

  const updateCompensationCurve = useCallback(
    (profileId: string, curve: BiquadParams[], confidence?: 'manual' | 'rew') => {
      const profile = profilesRef.current.find((candidate) => candidate.id === profileId);
      if (!profile) return;
      const updated = {
        ...profile,
        compensationCurve: curve,
        measuredAt: Date.now(),
        ...(confidence ? { confidence } : {}),
      };
      updateProfiles((previous) =>
        previous.map((candidate) => (candidate.id === profileId ? updated : candidate))
      );
      void repositories.calibrationProfiles.put(updated).catch((error: unknown) => {
        console.error('Failed to save the compensation curve:', error);
      });
      if (activeProfileId === profileId) applyProfileToAudioEngine(updated);
    },
    [activeProfileId, applyProfileToAudioEngine, updateProfiles]
  );

  const applyAutoEQ = useCallback(
    (profileId: string, entry: AutoEQEntry) => {
      const profile = profilesRef.current.find((candidate) => candidate.id === profileId);
      if (!profile) return;
      const updated: CalibrationProfile = {
        ...profile,
        headphoneModel: entry.name,
        compensationCurve: entry.compensation,
        measuredAt: Date.now(),
        confidence: 'auto',
      };
      updateProfiles((previous) =>
        previous.map((candidate) => (candidate.id === profileId ? updated : candidate))
      );
      void repositories.calibrationProfiles.put(updated).catch((error: unknown) => {
        console.error('Failed to save the AutoEQ profile:', error);
      });
    },
    [updateProfiles]
  );

  const updateSPLOffset = useCallback(
    (profileId: string, offsetDb: number) => {
      const profile = profilesRef.current.find((candidate) => candidate.id === profileId);
      if (!profile) return;
      const updated: CalibrationProfile = {
        ...profile,
        splOffsetDb: offsetDb,
        measuredAt: Date.now(),
        confidence: 'spl',
      };
      updateProfiles((previous) =>
        previous.map((candidate) => (candidate.id === profileId ? updated : candidate))
      );
      void repositories.calibrationProfiles.put(updated).catch((error: unknown) => {
        console.error('Failed to save the SPL calibration:', error);
      });
    },
    [updateProfiles]
  );

  const deleteProfile = useCallback(
    async (profileId: string): Promise<void> => {
      await repositories.calibrationProfiles.delete(profileId);
      updateProfiles((previous) => previous.filter((profile) => profile.id !== profileId));
      if (activeProfileId === profileId) {
        setActiveProfileId(
          profilesRef.current.find((profile) => profile.id !== profileId)?.id ?? null
        );
      }
    },
    [activeProfileId, updateProfiles]
  );

  const loadAutoEQDatabase = useCallback((): Promise<void> => {
    setIsLoadingAutoEQ(true);
    return Promise.resolve().then(() => {
      setIsLoadingAutoEQ(false);
    });
  }, []);

  const matchAutoEQ = useCallback(
    (deviceLabel: string): AutoEQEntry | null => {
      return findAutoEQMatch(deviceLabel, autoEQDatabase)?.entry ?? null;
    },
    [autoEQDatabase]
  );

  const value: CalibrationState = {
    profiles,
    activeProfile,
    isLoadingProfiles,
    autoEQDatabase,
    isLoadingAutoEQ,
    calibrationStep,
    onboarding,
    updateOnboarding,
    createProfile,
    setActiveProfile,
    updateProfileDevice,
    updateCompensationCurve,
    applyAutoEQ,
    updateSPLOffset,
    deleteProfile,
    refreshProfiles,
    loadAutoEQDatabase,
    matchAutoEQ,
    applyProfileToAudioEngine,
    setCalibrationStep,
  };

  return <CalibrationContext.Provider value={value}>{children}</CalibrationContext.Provider>;
}

export function useCalibration(): CalibrationState {
  const context = useContext(CalibrationContext);
  if (!context) {
    throw new Error('useCalibration must be used within CalibrationProvider');
  }
  return context;
}
