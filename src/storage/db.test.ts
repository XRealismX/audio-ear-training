import { describe, it, expect, beforeEach, vi } from 'vitest';
import type {
  CalibrationProfile,
  ModuleProgress,
  TrainingSession,
  Trial,
  UserProfile,
} from '@/audio/types';
import {
  closeDB,
  repositories,
  exportData,
  importData,
  clearAllData,
  exportDataSelective,
  isStorageNearLimit,
  generateId,
  registerMigration,
  runMigrations,
} from './db';

const mockDatabase = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('idb', () => ({
  openDB: vi.fn(() => Promise.resolve(mockDatabase.current)),
}));

type MockStoreName =
  'user' | 'modules' | 'trials' | 'sessions' | 'exerciseSeeds' | 'calibrationProfiles';
type MockValue = Record<string, unknown>;

function numberField(value: MockValue, key: string): number {
  const field = value[key];
  return typeof field === 'number' ? field : 0;
}

// Stateful in-memory contract double for the external IndexedDB boundary.
const createMockDB = () => {
  const stores: Record<MockStoreName, Map<unknown, MockValue>> = {
    user: new Map(),
    modules: new Map(),
    trials: new Map(),
    sessions: new Map(),
    exerciseSeeds: new Map(),
    calibrationProfiles: new Map(),
  };

  const getAll = (storeName: MockStoreName) =>
    Promise.resolve(Array.from(stores[storeName].values()));
  const get = (storeName: MockStoreName, key: unknown) =>
    Promise.resolve(stores[storeName].get(key));
  const put = (storeName: MockStoreName, value: MockValue) => {
    const key = value.id ?? value.key ?? value.moduleId;
    stores[storeName].set(key, value);
    return Promise.resolve();
  };
  const remove = (storeName: MockStoreName, key: unknown) =>
    Promise.resolve(stores[storeName].delete(key));
  const clear = (storeName: MockStoreName) => {
    stores[storeName].clear();
    return Promise.resolve();
  };
  const getAllFromIndex = (storeName: MockStoreName, indexName: string, query?: unknown) => {
    let values = Array.from(stores[storeName].values());
    if (indexName === 'by-domain') values = values.filter((value) => value.domain === query);
    if (indexName === 'by-module') values = values.filter((value) => value.moduleId === query);
    if (indexName === 'by-device') values = values.filter((value) => value.deviceId === query);
    if (indexName === 'by-timestamp')
      values.sort((a, b) => numberField(a, 'timestamp') - numberField(b, 'timestamp'));
    if (indexName === 'by-completed')
      values.sort((a, b) => numberField(a, 'completedAt') - numberField(b, 'completedAt'));
    return Promise.resolve(values);
  };

  return {
    getAll: vi.fn(getAll),
    get: vi.fn(get),
    put: vi.fn(put),
    delete: vi.fn(remove),
    clear: vi.fn(clear),
    getAllKeys: vi.fn((storeName: MockStoreName) =>
      Promise.resolve(Array.from(stores[storeName].keys()))
    ),
    getAllFromIndex: vi.fn(getAllFromIndex),
    transaction: vi.fn(() => ({
      objectStore: vi.fn((storeName: MockStoreName) => ({
        getAll: vi.fn(() => getAll(storeName)),
        get: vi.fn((key: unknown) => get(storeName, key)),
        put: vi.fn((value: MockValue) => put(storeName, value)),
        delete: vi.fn((key: unknown) => remove(storeName, key)),
        clear: vi.fn(() => clear(storeName)),
      })),
      done: Promise.resolve(),
    })),
    objectStoreNames: [],
    version: 2,
    close: vi.fn(),
  };
};

describe('Storage Layer', () => {
  beforeEach(async () => {
    await closeDB();
    mockDatabase.current = createMockDB();
  });

  describe('generateId', () => {
    it('should generate unique IDs', () => {
      const id1 = generateId();
      const id2 = generateId();
      expect(id1).not.toBe(id2);
      expect(id1).toMatch(/^\d+-[a-z0-9]{9}$/);
    });
  });

  describe('repositories', () => {
    describe('user', () => {
      it('should put and get user', async () => {
        const user: UserProfile = {
          id: 'test-user',
          createdAt: Date.now(),
          calibrationProfiles: [],
          activeProfileId: '',
          goals: [],
          preferences: {
            theme: 'dark',
            defaultSampleRate: 48000,
            sessionLengthMinutes: 20,
            audioLatencyHint: 'interactive',
            showPerceptualDescriptions: true,
            reducedMotion: false,
            highContrast: false,
          },
        };

        await repositories.user.put(user);
        const retrieved = await repositories.user.get();
        expect(retrieved).toEqual(user);
      });

      it('should return undefined for non-existent user', async () => {
        const retrieved = await repositories.user.get();
        expect(retrieved).toBeUndefined();
      });

      it('should clear user', async () => {
        await repositories.user.put({
          id: 'test',
          createdAt: Date.now(),
          calibrationProfiles: [],
          activeProfileId: '',
          goals: [],
          preferences: {
            theme: 'dark',
            defaultSampleRate: 48000,
            sessionLengthMinutes: 20,
            audioLatencyHint: 'interactive',
            showPerceptualDescriptions: true,
            reducedMotion: false,
            highContrast: false,
          },
        });
        await repositories.user.clear();
        const retrieved = await repositories.user.get();
        expect(retrieved).toBeUndefined();
      });
    });

    describe('moduleProgress', () => {
      it('should put and get module progress', async () => {
        const progress: ModuleProgress = {
          moduleId: 'eq',
          domain: 'frequency',
          currentDifficulty: { level: 0.5 },
          thresholdHistory: [],
          totalTrials: 10,
          correctTrials: 7,
          lastTrained: Date.now(),
          streakDays: 3,
          bestThreshold: null,
          engineState: {},
        };

        await repositories.moduleProgress.put(progress);
        const retrieved = await repositories.moduleProgress.get('eq');
        expect(retrieved).toEqual(progress);
      });

      it('should get all modules', async () => {
        await repositories.moduleProgress.put({
          moduleId: 'eq',
          domain: 'frequency',
          currentDifficulty: { level: 0.5 },
          thresholdHistory: [],
          totalTrials: 10,
          correctTrials: 7,
          lastTrained: Date.now(),
          streakDays: 3,
          bestThreshold: null,
          engineState: {},
        });
        await repositories.moduleProgress.put({
          moduleId: 'dynamics',
          domain: 'dynamics',
          currentDifficulty: { level: 0.3 },
          thresholdHistory: [],
          totalTrials: 5,
          correctTrials: 3,
          lastTrained: Date.now(),
          streakDays: 1,
          bestThreshold: null,
          engineState: {},
        });

        const all = await repositories.moduleProgress.getAll();
        expect(all.length).toBe(2);
      });

      it('should get by domain', async () => {
        await repositories.moduleProgress.put({
          moduleId: 'eq',
          domain: 'frequency',
          currentDifficulty: { level: 0.5 },
          thresholdHistory: [],
          totalTrials: 10,
          correctTrials: 7,
          lastTrained: Date.now(),
          streakDays: 3,
          bestThreshold: null,
          engineState: {},
        });
        await repositories.moduleProgress.put({
          moduleId: 'dynamics',
          domain: 'dynamics',
          currentDifficulty: { level: 0.3 },
          thresholdHistory: [],
          totalTrials: 5,
          correctTrials: 3,
          lastTrained: Date.now(),
          streakDays: 1,
          bestThreshold: null,
          engineState: {},
        });

        const frequencyModules = await repositories.moduleProgress.getByDomain('frequency');
        expect(frequencyModules.length).toBe(1);
        expect(frequencyModules[0].moduleId).toBe('eq');
      });
    });

    describe('trials', () => {
      it('should put and get trial', async () => {
        const trial: Trial = {
          id: 1,
          timestamp: Date.now(),
          moduleId: 'eq',
          seed: 123,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        };

        await repositories.trials.put(trial);
        const retrieved = await repositories.trials.get(1);
        expect(retrieved).toEqual(trial);
      });

      it('should get all trials', async () => {
        await repositories.trials.put({
          id: 1,
          timestamp: 1000,
          moduleId: 'eq',
          seed: 1,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        });
        await repositories.trials.put({
          id: 2,
          timestamp: 2000,
          moduleId: 'eq',
          seed: 2,
          difficulty: { level: 0.6 },
          response: { type: 'ab-choice', choice: 'B' },
          correct: false,
          reactionTime: 1200,
          difficultyLevel: 0.6,
        });

        const all = await repositories.trials.getAll();
        expect(all.length).toBe(2);
      });

      it('should get trials by module', async () => {
        await repositories.trials.put({
          id: 1,
          timestamp: 1000,
          moduleId: 'eq',
          seed: 1,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        });
        await repositories.trials.put({
          id: 2,
          timestamp: 2000,
          moduleId: 'dynamics',
          seed: 2,
          difficulty: { level: 0.6 },
          response: { type: 'ab-choice', choice: 'B' },
          correct: false,
          reactionTime: 1200,
          difficultyLevel: 0.6,
        });

        const eqTrials = await repositories.trials.getByModule('eq');
        expect(eqTrials.length).toBe(1);
        expect(eqTrials[0].moduleId).toBe('eq');
      });

      it('should get recent trials', async () => {
        await repositories.trials.put({
          id: 1,
          timestamp: 1000,
          moduleId: 'eq',
          seed: 1,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        });
        await repositories.trials.put({
          id: 2,
          timestamp: 2000,
          moduleId: 'eq',
          seed: 2,
          difficulty: { level: 0.6 },
          response: { type: 'ab-choice', choice: 'B' },
          correct: false,
          reactionTime: 1200,
          difficultyLevel: 0.6,
        });
        await repositories.trials.put({
          id: 3,
          timestamp: 3000,
          moduleId: 'eq',
          seed: 3,
          difficulty: { level: 0.7 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 800,
          difficultyLevel: 0.7,
        });

        const recent = await repositories.trials.getRecent(2);
        expect(recent.length).toBe(2);
        expect(recent[0].id).toBe(3);
        expect(recent[1].id).toBe(2);
      });

      it('should get next trial ID', async () => {
        expect(await repositories.trials.getNextId()).toBe(1);
        await repositories.trials.put({
          id: 5,
          timestamp: 1000,
          moduleId: 'eq',
          seed: 1,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        });
        expect(await repositories.trials.getNextId()).toBe(6);
      });
    });

    describe('calibrationProfiles', () => {
      it('should put and get profile', async () => {
        const profile: CalibrationProfile = {
          id: 'profile-1',
          name: 'Test Profile',
          deviceId: 'device-1',
          headphoneModel: 'Sennheiser HD 600',
          compensationCurve: [],
          splOffsetDb: 0,
          measuredAt: Date.now(),
          confidence: 'auto',
        };

        await repositories.calibrationProfiles.put(profile);
        const retrieved = await repositories.calibrationProfiles.get('profile-1');
        expect(retrieved).toEqual(profile);
      });

      it('should get all profiles', async () => {
        await repositories.calibrationProfiles.put({
          id: 'p1',
          name: 'Profile 1',
          deviceId: 'd1',
          compensationCurve: [],
          splOffsetDb: 0,
          measuredAt: Date.now(),
          confidence: 'auto',
        });
        await repositories.calibrationProfiles.put({
          id: 'p2',
          name: 'Profile 2',
          deviceId: 'd2',
          compensationCurve: [],
          splOffsetDb: 0,
          measuredAt: Date.now(),
          confidence: 'auto',
        });

        const all = await repositories.calibrationProfiles.getAll();
        expect(all.length).toBe(2);
      });

      it('should get profiles by device', async () => {
        await repositories.calibrationProfiles.put({
          id: 'p1',
          name: 'Profile 1',
          deviceId: 'd1',
          compensationCurve: [],
          splOffsetDb: 0,
          measuredAt: Date.now(),
          confidence: 'auto',
        });
        await repositories.calibrationProfiles.put({
          id: 'p2',
          name: 'Profile 2',
          deviceId: 'd2',
          compensationCurve: [],
          splOffsetDb: 0,
          measuredAt: Date.now(),
          confidence: 'auto',
        });

        const d1Profiles = await repositories.calibrationProfiles.getByDevice('d1');
        expect(d1Profiles.length).toBe(1);
        expect(d1Profiles[0].id).toBe('p1');
      });

      it('should delete profile', async () => {
        await repositories.calibrationProfiles.put({
          id: 'p1',
          name: 'Profile 1',
          deviceId: 'd1',
          compensationCurve: [],
          splOffsetDb: 0,
          measuredAt: Date.now(),
          confidence: 'auto',
        });
        await repositories.calibrationProfiles.delete('p1');
        const retrieved = await repositories.calibrationProfiles.get('p1');
        expect(retrieved).toBeUndefined();
      });
    });
  });

  describe('exportData', () => {
    it('should export all data as JSON', async () => {
      const user: UserProfile = {
        id: 'user-1',
        createdAt: Date.now(),
        calibrationProfiles: [],
        activeProfileId: '',
        goals: [],
        preferences: {
          theme: 'dark',
          defaultSampleRate: 48000,
          sessionLengthMinutes: 20,
          audioLatencyHint: 'interactive',
          showPerceptualDescriptions: true,
          reducedMotion: false,
          highContrast: false,
        },
      };
      const modules: ModuleProgress[] = [
        {
          moduleId: 'eq',
          domain: 'frequency',
          currentDifficulty: { level: 0.5 },
          thresholdHistory: [],
          totalTrials: 10,
          correctTrials: 7,
          lastTrained: Date.now(),
          streakDays: 3,
          bestThreshold: null,
          engineState: {},
        },
      ];
      const trials: Trial[] = [
        {
          id: 1,
          timestamp: Date.now(),
          moduleId: 'eq',
          seed: 1,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        },
      ];

      await repositories.user.put(user);
      await repositories.moduleProgress.put(modules[0]);
      await repositories.trials.put(trials[0]);

      const json = await exportData();
      const parsed = JSON.parse(json) as {
        version: number;
        user: unknown;
        modules: unknown;
        trials: unknown;
        exerciseSeeds: unknown;
        calibrationProfiles: unknown;
      };

      expect(parsed.version).toBe(1);
      expect(parsed.user).toEqual(user);
      expect(parsed.modules).toEqual(modules);
      expect(parsed.trials).toEqual(trials);
      expect(parsed.exerciseSeeds).toBeDefined();
      expect(parsed.calibrationProfiles).toBeDefined();
    });
  });

  describe('exportDataSelective', () => {
    it('should filter by date range', async () => {
      const now = Date.now();
      await repositories.trials.put({
        id: 1,
        timestamp: now - 86400000,
        moduleId: 'eq',
        seed: 1,
        difficulty: { level: 0.5 },
        response: { type: 'ab-choice', choice: 'A' },
        correct: true,
        reactionTime: 1000,
        difficultyLevel: 0.5,
      });
      await repositories.trials.put({
        id: 2,
        timestamp: now,
        moduleId: 'eq',
        seed: 2,
        difficulty: { level: 0.5 },
        response: { type: 'ab-choice', choice: 'A' },
        correct: true,
        reactionTime: 1000,
        difficultyLevel: 0.5,
      });

      const json = await exportDataSelective({
        dateRange: { start: now - 3600000, end: now + 3600000 },
      });
      const parsed = JSON.parse(json) as { trials: Trial[] };

      expect(parsed.trials.length).toBe(1);
      expect(parsed.trials[0].id).toBe(2);
    });

    it('should filter by module IDs', async () => {
      await repositories.trials.put({
        id: 1,
        timestamp: Date.now(),
        moduleId: 'eq',
        seed: 1,
        difficulty: { level: 0.5 },
        response: { type: 'ab-choice', choice: 'A' },
        correct: true,
        reactionTime: 1000,
        difficultyLevel: 0.5,
      });
      await repositories.trials.put({
        id: 2,
        timestamp: Date.now(),
        moduleId: 'dynamics',
        seed: 2,
        difficulty: { level: 0.5 },
        response: { type: 'ab-choice', choice: 'A' },
        correct: true,
        reactionTime: 1000,
        difficultyLevel: 0.5,
      });

      const json = await exportDataSelective({ moduleIds: ['eq'] });
      const parsed = JSON.parse(json) as { trials: Trial[] };

      expect(parsed.trials.length).toBe(1);
      expect(parsed.trials[0].moduleId).toBe('eq');
    });
  });

  describe('importData', () => {
    it('round-trips a complete backup including preferences and calibration profiles', async () => {
      const user: UserProfile = {
        id: 'round-trip-user',
        createdAt: 100,
        calibrationProfiles: [],
        activeProfileId: 'round-trip-profile',
        goals: [],
        preferences: {
          theme: 'light',
          defaultSampleRate: 96000,
          sessionLengthMinutes: 45,
          audioLatencyHint: 'playback',
          showPerceptualDescriptions: false,
          reducedMotion: true,
          highContrast: true,
        },
      };
      const profile: CalibrationProfile = {
        id: 'round-trip-profile',
        name: 'Portable Studio',
        deviceId: 'interface-1',
        compensationCurve: [{ type: 'peaking', frequency: 1000, gain: -3, Q: 1.5 }],
        splOffsetDb: 4,
        measuredAt: 200,
        confidence: 'rew',
      };
      const progress: ModuleProgress = {
        moduleId: 'eq',
        domain: 'frequency',
        currentDifficulty: { level: 0.5 },
        thresholdHistory: [],
        totalTrials: 1,
        correctTrials: 1,
        lastTrained: 300,
        streakDays: 1,
        bestThreshold: null,
        engineState: {},
      };
      const trial: Trial = {
        id: 1,
        timestamp: 300,
        moduleId: 'eq',
        seed: 42,
        difficulty: { level: 0.5 },
        response: { type: 'ab-choice', choice: 'A' },
        correct: true,
        reactionTime: 500,
        difficultyLevel: 0.5,
      };
      const session: TrainingSession = {
        id: 'session-1',
        moduleId: 'eq',
        mode: 'ab',
        startedAt: 250,
        completedAt: 300,
        totalTrials: 1,
        correctTrials: 1,
      };

      await repositories.user.put(user);
      await repositories.calibrationProfiles.put(profile);
      await repositories.moduleProgress.put(progress);
      await repositories.trials.put(trial);
      await repositories.sessions.put(session);
      await repositories.exerciseSeeds.put('eq', 'difficulty', 42, { answer: 'A' });

      const exported = await exportData();
      await clearAllData();
      const imported = await importData(exported);

      expect(imported.success).toBe(true);
      expect(await repositories.user.get()).toEqual(user);
      expect(await repositories.calibrationProfiles.getAll()).toEqual([profile]);
      expect(await repositories.moduleProgress.getAll()).toEqual([progress]);
      expect(await repositories.trials.getAll()).toEqual([trial]);
      expect(await repositories.sessions.getAll()).toEqual([session]);
      expect(await repositories.exerciseSeeds.get('eq', 'difficulty', 42)).toMatchObject({
        exerciseData: { answer: 'A' },
      });
    });

    it('should import valid data', async () => {
      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        user: {
          id: 'imported-user',
          createdAt: Date.now(),
          calibrationProfiles: [],
          activeProfileId: '',
          goals: [],
          preferences: {
            theme: 'dark',
            defaultSampleRate: 48000,
            sessionLengthMinutes: 20,
            audioLatencyHint: 'interactive',
            showPerceptualDescriptions: true,
            reducedMotion: false,
            highContrast: false,
          },
        },
        modules: [
          {
            moduleId: 'eq',
            domain: 'frequency',
            currentDifficulty: { level: 0.5 },
            thresholdHistory: [],
            totalTrials: 10,
            correctTrials: 7,
            lastTrained: Date.now(),
            streakDays: 3,
            bestThreshold: null,
            engineState: {},
          },
        ],
        trials: [
          {
            id: 1,
            timestamp: Date.now(),
            moduleId: 'eq',
            seed: 1,
            difficulty: { level: 0.5 },
            response: { type: 'ab-choice', choice: 'A' },
            correct: true,
            reactionTime: 1000,
            difficultyLevel: 0.5,
          },
        ],
        exerciseSeeds: [],
        calibrationProfiles: [],
      };

      const result = await importData(JSON.stringify(bundle));

      expect(result.success).toBe(true);
      expect(result.imported.user).toBe(true);
      expect(result.imported.modules).toBe(1);
      expect(result.imported.trials).toBe(1);
    });

    it('should reject invalid JSON', async () => {
      const result = await importData('invalid json');
      expect(result.success).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should reject malformed bundle structures without importing partial data', async () => {
      const bundle = {
        version: 1,
        exportedAt: Date.now(),
        user: null,
        modules: [{ moduleId: 'eq' }],
        trials: [],
      };

      const result = await importData(JSON.stringify(bundle));

      expect(result.success).toBe(false);
      expect(result.errors).toContain('Invalid export bundle structure');
      expect(await repositories.moduleProgress.getAll()).toHaveLength(0);
    });

    it('should reject wrong version', async () => {
      const bundle = {
        version: 2,
        exportedAt: Date.now(),
        user: null,
        modules: [],
        trials: [],
        exerciseSeeds: [],
        calibrationProfiles: [],
      };
      const result = await importData(JSON.stringify(bundle));
      expect(result.success).toBe(false);
      expect(result.errors).toContain('Unsupported export version');
    });
  });

  describe('clearAllData', () => {
    it('should clear all stores', async () => {
      await repositories.user.put({
        id: 'user-1',
        createdAt: Date.now(),
        calibrationProfiles: [],
        activeProfileId: '',
        goals: [],
        preferences: {
          theme: 'dark',
          defaultSampleRate: 48000,
          sessionLengthMinutes: 20,
          audioLatencyHint: 'interactive',
          showPerceptualDescriptions: true,
          reducedMotion: false,
          highContrast: false,
        },
      });
      await repositories.moduleProgress.put({
        moduleId: 'eq',
        domain: 'frequency',
        currentDifficulty: { level: 0.5 },
        thresholdHistory: [],
        totalTrials: 10,
        correctTrials: 7,
        lastTrained: Date.now(),
        streakDays: 3,
        bestThreshold: null,
        engineState: {},
      });
      await repositories.trials.put({
        id: 1,
        timestamp: Date.now(),
        moduleId: 'eq',
        seed: 1,
        difficulty: { level: 0.5 },
        response: { type: 'ab-choice', choice: 'A' },
        correct: true,
        reactionTime: 1000,
        difficultyLevel: 0.5,
      });

      await clearAllData();

      expect(await repositories.user.get()).toBeUndefined();
      expect(await repositories.moduleProgress.getAll()).toHaveLength(0);
      expect(await repositories.trials.getAll()).toHaveLength(0);
    });
  });

  describe('isStorageNearLimit', () => {
    it('should return false when estimate unavailable', async () => {
      // @ts-expect-error -- simulate a browser without the Storage Manager API
      delete navigator.storage;
      const result = await isStorageNearLimit();
      expect(result).toBe(false);
    });
  });

  describe('migration framework', () => {
    it('should register and run migrations', async () => {
      let migrationRan = false;
      registerMigration(2, () => {
        migrationRan = true;
        return Promise.resolve();
      });

      const mockDb = createMockDB() as unknown as Parameters<typeof runMigrations>[0];
      await runMigrations(mockDb, 1, 2);
      expect(migrationRan).toBe(true);
    });
  });
});
