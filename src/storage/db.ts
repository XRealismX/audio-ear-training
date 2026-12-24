/**
 * IndexedDB wrapper using `idb` with versioned schema and repositories.
 */

import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase, IDBPTransaction, StoreNames } from 'idb';
import type {
  UserProfile,
  ModuleProgress,
  Trial,
  TrainingSession,
  CalibrationProfile,
  ExportBundle,
} from '@/audio/types';

// ============================================================================
// Schema Definition
// ============================================================================

interface StoredExerciseSeed {
  key: string;
  moduleId: string;
  difficultyHash: string;
  seed: number;
  exerciseData: unknown;
  createdAt: number;
}

interface EarTrainingDB extends DBSchema {
  user: {
    key: string;
    value: UserProfile;
    indexes: { 'by-created': number };
  };
  modules: {
    key: string; // moduleId
    value: ModuleProgress;
    indexes: { 'by-domain': string; 'by-last-trained': number };
  };
  trials: {
    key: number; // auto-increment
    value: Trial;
    indexes: { 'by-module': string; 'by-timestamp': number; 'by-difficulty': number };
  };
  sessions: {
    key: string;
    value: TrainingSession;
    indexes: { 'by-module': string; 'by-completed': number };
  };
  exerciseSeeds: {
    key: string; // `${moduleId}:${difficultyHash}:${seed}`
    value: StoredExerciseSeed;
    indexes: { 'by-module': string };
  };
  calibrationProfiles: {
    key: string; // profileId
    value: CalibrationProfile;
    indexes: { 'by-device': string };
  };
}

const DB_NAME = 'ear-training-db';
const DB_VERSION = 2;

// ============================================================================
// Database Instance
// ============================================================================

let dbInstance: IDBPDatabase<EarTrainingDB> | null = null;

export async function getDB(): Promise<IDBPDatabase<EarTrainingDB>> {
  if (dbInstance) return dbInstance;

  dbInstance = await openDB<EarTrainingDB>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion, _newVersion, _transaction) {
      // Version 1: Initial schema
      if (oldVersion < 1) {
        const userStore = db.createObjectStore('user', { keyPath: 'id' });
        userStore.createIndex('by-created', 'createdAt');

        const modulesStore = db.createObjectStore('modules', { keyPath: 'moduleId' });
        modulesStore.createIndex('by-domain', 'domain');
        modulesStore.createIndex('by-last-trained', 'lastTrained');

        const trialsStore = db.createObjectStore('trials', { keyPath: 'id', autoIncrement: true });
        trialsStore.createIndex('by-module', 'moduleId');
        trialsStore.createIndex('by-timestamp', 'timestamp');
        trialsStore.createIndex('by-difficulty', 'difficultyLevel');

        const seedsStore = db.createObjectStore('exerciseSeeds', { keyPath: 'key' });
        seedsStore.createIndex('by-module', 'moduleId');

        const calStore = db.createObjectStore('calibrationProfiles', { keyPath: 'id' });
        calStore.createIndex('by-device', 'deviceId');
      }
      // Version 2: Completed training sessions power dashboard session stats.
      if (oldVersion < 2) {
        const sessionsStore = db.createObjectStore('sessions', { keyPath: 'id' });
        sessionsStore.createIndex('by-module', 'moduleId');
        sessionsStore.createIndex('by-completed', 'completedAt');
      }
      // Future migrations go here
    },
    blocked() {
      console.warn('Database blocked - close other tabs to update');
    },
    blocking() {
      console.warn('Database blocking - please close this tab to allow update');
    },
  });

  return dbInstance;
}

export function closeDB(): Promise<void> {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  return Promise.resolve();
}

// ============================================================================
// Repository Pattern
// ============================================================================

export const repositories = {
  user: {
    async get(): Promise<UserProfile | undefined> {
      const db = await getDB();
      const users = await db.getAll('user');
      return users[0];
    },
    async put(user: UserProfile): Promise<void> {
      const db = await getDB();
      await db.put('user', user);
    },
    async clear(): Promise<void> {
      const db = await getDB();
      await db.clear('user');
    },
  },

  moduleProgress: {
    async get(moduleId: string): Promise<ModuleProgress | undefined> {
      const db = await getDB();
      return db.get('modules', moduleId);
    },
    async getAll(): Promise<ModuleProgress[]> {
      const db = await getDB();
      return db.getAll('modules');
    },
    async getByDomain(domain: string): Promise<ModuleProgress[]> {
      const db = await getDB();
      return db.getAllFromIndex('modules', 'by-domain', domain);
    },
    async put(progress: ModuleProgress): Promise<void> {
      const db = await getDB();
      await db.put('modules', progress);
    },
    async clear(): Promise<void> {
      const db = await getDB();
      await db.clear('modules');
    },
  },

  trials: {
    async get(id: number): Promise<Trial | undefined> {
      const db = await getDB();
      return db.get('trials', id);
    },
    async getAll(): Promise<Trial[]> {
      const db = await getDB();
      return db.getAll('trials');
    },
    async getByModule(moduleId: string): Promise<Trial[]> {
      const db = await getDB();
      return db.getAllFromIndex('trials', 'by-module', moduleId);
    },
    async getRecent(limit: number): Promise<Trial[]> {
      const db = await getDB();
      const all = await db.getAllFromIndex('trials', 'by-timestamp');
      return all.slice(-limit).reverse();
    },
    async getNextId(): Promise<number> {
      const db = await getDB();
      // Get max ID
      const all = await db.getAllKeys('trials');
      return all.length > 0 ? Math.max(...all) + 1 : 1;
    },
    async put(trial: Trial): Promise<void> {
      const db = await getDB();
      await db.put('trials', trial);
    },
    async clear(): Promise<void> {
      const db = await getDB();
      await db.clear('trials');
    },
  },

  sessions: {
    async getAll(): Promise<TrainingSession[]> {
      const db = await getDB();
      return db.getAll('sessions');
    },
    async getByModule(moduleId: string): Promise<TrainingSession[]> {
      const db = await getDB();
      return db.getAllFromIndex('sessions', 'by-module', moduleId);
    },
    async put(session: TrainingSession): Promise<void> {
      const db = await getDB();
      await db.put('sessions', session);
    },
    async clear(): Promise<void> {
      const db = await getDB();
      await db.clear('sessions');
    },
  },

  exerciseSeeds: {
    async get(moduleId: string, difficultyHash: string, seed: number) {
      const db = await getDB();
      const key = `${moduleId}:${difficultyHash}:${seed}`;
      return db.get('exerciseSeeds', key);
    },
    async put(moduleId: string, difficultyHash: string, seed: number, exerciseData: unknown) {
      const db = await getDB();
      const key = `${moduleId}:${difficultyHash}:${seed}`;
      await db.put('exerciseSeeds', {
        key,
        moduleId,
        difficultyHash,
        seed,
        exerciseData,
        createdAt: Date.now(),
      });
    },
    async clear(): Promise<void> {
      const db = await getDB();
      await db.clear('exerciseSeeds');
    },
  },

  calibrationProfiles: {
    async get(id: string): Promise<CalibrationProfile | undefined> {
      const db = await getDB();
      return db.get('calibrationProfiles', id);
    },
    async getAll(): Promise<CalibrationProfile[]> {
      const db = await getDB();
      return db.getAll('calibrationProfiles');
    },
    async getByDevice(deviceId: string): Promise<CalibrationProfile[]> {
      const db = await getDB();
      return db.getAllFromIndex('calibrationProfiles', 'by-device', deviceId);
    },
    async put(profile: CalibrationProfile): Promise<void> {
      const db = await getDB();
      await db.put('calibrationProfiles', profile);
    },
    async delete(id: string): Promise<void> {
      const db = await getDB();
      await db.delete('calibrationProfiles', id);
    },
    async clear(): Promise<void> {
      const db = await getDB();
      await db.clear('calibrationProfiles');
    },
  },
};

// ============================================================================
// Utilities
// ============================================================================

export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

// ============================================================================
// Storage Quota Monitoring
// ============================================================================

export async function getStorageEstimate(): Promise<{
  usage: number;
  quota: number;
  percentUsed: number;
} | null> {
  if (!navigator.storage?.estimate) return null;
  const estimate = await navigator.storage.estimate();
  if (!estimate.quota || !estimate.usage) return null;
  return {
    usage: estimate.usage,
    quota: estimate.quota,
    percentUsed: (estimate.usage / estimate.quota) * 100,
  };
}

export async function isStorageNearLimit(threshold = 0.8): Promise<boolean> {
  const estimate = await getStorageEstimate();
  return estimate ? estimate.percentUsed > threshold * 100 : false;
}

// ============================================================================
// Export/Import Functionality
// ============================================================================

export async function exportData(): Promise<string> {
  const db = await getDB();

  const user = await db.getAll('user');
  const modules = await db.getAll('modules');
  const trials = await db.getAll('trials');
  const sessions = await db.getAll('sessions');
  const exerciseSeeds = await db.getAll('exerciseSeeds');
  const calibrationProfiles = await db.getAll('calibrationProfiles');

  const bundle: ExportBundle = {
    version: 1,
    exportedAt: Date.now(),
    user: user[0] ?? null,
    modules,
    trials,
  };

  // Include additional data for full backup
  const fullBundle = {
    ...bundle,
    sessions,
    exerciseSeeds,
    calibrationProfiles,
  };

  return JSON.stringify(fullBundle, null, 2);
}

export async function exportDataSelective(options: {
  dateRange?: { start: number; end: number };
  moduleIds?: string[];
}): Promise<string> {
  const db = await getDB();

  let trials = await db.getAll('trials');

  if (options.dateRange) {
    trials = trials.filter(
      (t) => t.timestamp >= options.dateRange!.start && t.timestamp <= options.dateRange!.end
    );
  }

  if (options.moduleIds && options.moduleIds.length > 0) {
    trials = trials.filter((t) => options.moduleIds!.includes(t.moduleId));
  }

  let sessions = await db.getAll('sessions');
  if (options.dateRange) {
    sessions = sessions.filter(
      (s) => s.completedAt >= options.dateRange!.start && s.completedAt <= options.dateRange!.end
    );
  }
  if (options.moduleIds && options.moduleIds.length > 0) {
    sessions = sessions.filter((s) => options.moduleIds!.includes(s.moduleId));
  }

  const user = await db.getAll('user');
  const modules = await db.getAll('modules');

  const bundle = {
    version: 1,
    exportedAt: Date.now(),
    user: user[0] ?? null,
    modules,
    trials,
    sessions,
  };

  return JSON.stringify(bundle, null, 2);
}

interface ImportResult {
  success: boolean;
  imported: {
    user: boolean;
    modules: number;
    trials: number;
    sessions: number;
    exerciseSeeds: number;
    calibrationProfiles: number;
  };
  errors: string[];
}

interface ImportBundle extends ExportBundle {
  exerciseSeeds?: StoredExerciseSeed[];
  calibrationProfiles?: CalibrationProfile[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const BIQUAD_TYPES = new Set([
  'lowpass',
  'highpass',
  'bandpass',
  'lowshelf',
  'highshelf',
  'peaking',
  'notch',
  'allpass',
]);
const CONFIDENCE_TYPES = new Set(['auto', 'spl', 'rew', 'manual']);
const TRAINING_DOMAINS = new Set([
  'frequency',
  'dynamics',
  'spatial',
  'temporal',
  'spectral',
  'level',
  'pitch',
  'timbre-discrimination',
  'source-identification',
  'timbre',
  'mix',
]);
const THRESHOLD_METHODS = new Set(['quest', 'staircase', 'afc', 'fsrs', 'frss', 'custom']);

function isBiquadParams(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.type === 'string' &&
    BIQUAD_TYPES.has(value.type) &&
    typeof value.frequency === 'number' &&
    typeof value.Q === 'number' &&
    typeof value.gain === 'number'
  );
}

function isCalibrationProfile(value: unknown): value is CalibrationProfile {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.deviceId === 'string' &&
    (value.headphoneModel === undefined || typeof value.headphoneModel === 'string') &&
    Array.isArray(value.compensationCurve) &&
    value.compensationCurve.every(isBiquadParams) &&
    typeof value.splOffsetDb === 'number' &&
    typeof value.measuredAt === 'number' &&
    typeof value.confidence === 'string' &&
    CONFIDENCE_TYPES.has(value.confidence)
  );
}

function isThresholdEstimate(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.value === 'number' &&
    typeof value.standardError === 'number' &&
    typeof value.trials === 'number' &&
    typeof value.confidence === 'number' &&
    typeof value.method === 'string' &&
    THRESHOLD_METHODS.has(value.method)
  );
}

function isDifficultyParams(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.values(value).every(
      (parameter) =>
        parameter === undefined || ['number', 'string', 'boolean'].includes(typeof parameter)
    )
  );
}

function isUserResponse(value: unknown): boolean {
  if (!isRecord(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'ab-choice':
      return value.choice === 'A' || value.choice === 'B';
    case 'adjust-match':
      return (
        isRecord(value.params) &&
        Object.values(value.params).every((parameter) => typeof parameter === 'number')
      );
    case 'multiple-choice':
      return typeof value.index === 'number';
    case 'forced-choice':
      return typeof value.interval === 'number';
    case 'mix-identification':
      return (
        typeof value.interval === 'number' &&
        typeof value.trackIndex === 'number' &&
        (value.assessment === 'too-loud' ||
          value.assessment === 'too-quiet' ||
          value.assessment === 'masked')
      );
    default:
      return false;
  }
}

function isTrial(value: unknown): value is Trial {
  return (
    isRecord(value) &&
    typeof value.id === 'number' &&
    typeof value.timestamp === 'number' &&
    typeof value.moduleId === 'string' &&
    typeof value.seed === 'number' &&
    isDifficultyParams(value.difficulty) &&
    isUserResponse(value.response) &&
    typeof value.correct === 'boolean' &&
    typeof value.reactionTime === 'number' &&
    typeof value.difficultyLevel === 'number'
  );
}

function isTrainingSession(value: unknown): value is TrainingSession {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.moduleId === 'string' &&
    typeof value.mode === 'string' &&
    typeof value.startedAt === 'number' &&
    typeof value.completedAt === 'number' &&
    typeof value.totalTrials === 'number' &&
    typeof value.correctTrials === 'number'
  );
}

function isStoredExerciseSeed(value: unknown): value is StoredExerciseSeed {
  return (
    isRecord(value) &&
    typeof value.key === 'string' &&
    typeof value.moduleId === 'string' &&
    typeof value.difficultyHash === 'string' &&
    typeof value.seed === 'number' &&
    'exerciseData' in value &&
    typeof value.createdAt === 'number'
  );
}

function isModuleProgress(value: unknown): value is ModuleProgress {
  return (
    isRecord(value) &&
    typeof value.moduleId === 'string' &&
    typeof value.domain === 'string' &&
    TRAINING_DOMAINS.has(value.domain) &&
    isDifficultyParams(value.currentDifficulty) &&
    Array.isArray(value.thresholdHistory) &&
    value.thresholdHistory.every(isThresholdEstimate) &&
    typeof value.totalTrials === 'number' &&
    typeof value.correctTrials === 'number' &&
    typeof value.lastTrained === 'number' &&
    typeof value.streakDays === 'number' &&
    (value.bestThreshold === null || isThresholdEstimate(value.bestThreshold)) &&
    isRecord(value.engineState)
  );
}

function isUserProfile(value: unknown): value is UserProfile {
  if (!isRecord(value)) return false;
  const preferences = value.preferences;
  return (
    typeof value.id === 'string' &&
    typeof value.createdAt === 'number' &&
    Array.isArray(value.calibrationProfiles) &&
    value.calibrationProfiles.every(isCalibrationProfile) &&
    typeof value.activeProfileId === 'string' &&
    Array.isArray(value.goals) &&
    value.goals.every(
      (goal) =>
        isRecord(goal) &&
        typeof goal.id === 'string' &&
        typeof goal.moduleId === 'string' &&
        (goal.targetThreshold === undefined || typeof goal.targetThreshold === 'number') &&
        (goal.targetDate === undefined || typeof goal.targetDate === 'number') &&
        typeof goal.priority === 'number'
    ) &&
    isRecord(preferences) &&
    (preferences.theme === 'light' ||
      preferences.theme === 'dark' ||
      preferences.theme === 'system') &&
    (preferences.defaultSampleRate === 48000 || preferences.defaultSampleRate === 96000) &&
    typeof preferences.sessionLengthMinutes === 'number' &&
    (preferences.audioLatencyHint === 'interactive' ||
      preferences.audioLatencyHint === 'playback' ||
      preferences.audioLatencyHint === 'balanced') &&
    typeof preferences.showPerceptualDescriptions === 'boolean' &&
    typeof preferences.reducedMotion === 'boolean' &&
    typeof preferences.highContrast === 'boolean'
  );
}

function isImportBundle(value: unknown): value is ImportBundle {
  return (
    isRecord(value) &&
    value.version === 1 &&
    typeof value.exportedAt === 'number' &&
    (value.user === null || isUserProfile(value.user)) &&
    Array.isArray(value.modules) &&
    value.modules.every(isModuleProgress) &&
    Array.isArray(value.trials) &&
    value.trials.every(isTrial) &&
    (value.sessions === undefined ||
      (Array.isArray(value.sessions) && value.sessions.every(isTrainingSession))) &&
    (value.exerciseSeeds === undefined ||
      (Array.isArray(value.exerciseSeeds) && value.exerciseSeeds.every(isStoredExerciseSeed))) &&
    (value.calibrationProfiles === undefined ||
      (Array.isArray(value.calibrationProfiles) &&
        value.calibrationProfiles.every(isCalibrationProfile)))
  );
}

export async function importData(json: string): Promise<ImportResult> {
  const result: ImportResult = {
    success: false,
    imported: {
      user: false,
      modules: 0,
      trials: 0,
      sessions: 0,
      exerciseSeeds: 0,
      calibrationProfiles: 0,
    },
    errors: [],
  };

  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    result.errors.push('Invalid JSON format');
    return result;
  }

  if (!isRecord(parsed) || parsed.version !== 1) {
    result.errors.push('Unsupported export version');
    return result;
  }

  if (!isImportBundle(parsed)) {
    result.errors.push('Invalid export bundle structure');
    return result;
  }

  const bundle = parsed;

  const db = await getDB();
  const tx = db.transaction(
    ['user', 'modules', 'trials', 'sessions', 'exerciseSeeds', 'calibrationProfiles'],
    'readwrite'
  );

  try {
    // Import user (merge strategy: keep newer by createdAt)
    if (bundle.user) {
      const existingUser = await tx.objectStore('user').getAll();
      if (
        existingUser.length === 0 ||
        (bundle.user.createdAt &&
          existingUser[0].createdAt &&
          bundle.user.createdAt > existingUser[0].createdAt)
      ) {
        await tx.objectStore('user').put(bundle.user);
        result.imported.user = true;
      }
    }

    // Import modules (merge by moduleId, keep newer by lastTrained)
    if (bundle.modules && Array.isArray(bundle.modules)) {
      for (const module of bundle.modules) {
        const existing = await tx.objectStore('modules').get(module.moduleId);
        if (
          !existing ||
          (module.lastTrained && existing.lastTrained && module.lastTrained > existing.lastTrained)
        ) {
          await tx.objectStore('modules').put(module);
          result.imported.modules++;
        }
      }
    }

    // Import trials (deduplicate by id, keep newer by timestamp)
    if (bundle.trials && Array.isArray(bundle.trials)) {
      for (const trial of bundle.trials) {
        const existing = await tx.objectStore('trials').get(trial.id);
        if (
          !existing ||
          (trial.timestamp && existing.timestamp && trial.timestamp > existing.timestamp)
        ) {
          await tx.objectStore('trials').put(trial);
          result.imported.trials++;
        }
      }
    }

    // Import completed sessions (deduplicate by id)
    if (bundle.sessions && Array.isArray(bundle.sessions)) {
      for (const session of bundle.sessions) {
        const existing = await tx.objectStore('sessions').get(session.id);
        if (
          !existing ||
          (session.completedAt &&
            existing.completedAt &&
            session.completedAt > existing.completedAt)
        ) {
          await tx.objectStore('sessions').put(session);
          result.imported.sessions++;
        }
      }
    }

    // Import exerciseSeeds (deduplicate by key)
    if (bundle.exerciseSeeds && Array.isArray(bundle.exerciseSeeds)) {
      for (const seed of bundle.exerciseSeeds) {
        const existing = await tx.objectStore('exerciseSeeds').get(seed.key);
        if (
          !existing ||
          (seed.createdAt && existing.createdAt && seed.createdAt > existing.createdAt)
        ) {
          await tx.objectStore('exerciseSeeds').put(seed);
          result.imported.exerciseSeeds++;
        }
      }
    }

    // Import calibrationProfiles (merge by id, keep newer by measuredAt)
    if (bundle.calibrationProfiles && Array.isArray(bundle.calibrationProfiles)) {
      for (const profile of bundle.calibrationProfiles) {
        const existing = await tx.objectStore('calibrationProfiles').get(profile.id);
        if (
          !existing ||
          (profile.measuredAt && existing.measuredAt && profile.measuredAt > existing.measuredAt)
        ) {
          await tx.objectStore('calibrationProfiles').put(profile);
          result.imported.calibrationProfiles++;
        }
      }
    }

    await tx.done;
    result.success = true;
  } catch (e) {
    result.errors.push(e instanceof Error ? e.message : 'Unknown import error');
  }

  return result;
}

export async function clearAllData(): Promise<void> {
  const db = await getDB();
  await Promise.all([
    db.clear('user'),
    db.clear('modules'),
    db.clear('trials'),
    db.clear('sessions'),
    db.clear('exerciseSeeds'),
    db.clear('calibrationProfiles'),
  ]);
  localStorage.removeItem('calibration-profiles');
  localStorage.removeItem('active-calibration-profile');
  localStorage.removeItem('onboarding-draft');
}

// ============================================================================
// Enhanced Migration Framework
// ============================================================================

type MigrationTransaction = IDBPTransaction<
  EarTrainingDB,
  StoreNames<EarTrainingDB>[],
  'readwrite'
>;
type MigrationFn = (
  db: IDBPDatabase<EarTrainingDB>,
  transaction: MigrationTransaction
) => Promise<void>;

const migrations: Map<number, MigrationFn> = new Map();

export function registerMigration(version: number, fn: MigrationFn): void {
  migrations.set(version, fn);
}

export async function runMigrations(
  db: IDBPDatabase<EarTrainingDB>,
  oldVersion: number,
  newVersion: number
): Promise<void> {
  for (let v = oldVersion + 1; v <= newVersion; v++) {
    const migration = migrations.get(v);
    if (migration) {
      const tx = db.transaction(
        ['user', 'modules', 'trials', 'sessions', 'exerciseSeeds', 'calibrationProfiles'],
        'readwrite'
      );
      await migration(db, tx);
      await tx.done;
    }
  }
}

// Example migration for future use:
/*
registerMigration(2, async (db, tx) => {
  // Example: Add new index to trials store
  const store = tx.objectStore('trials');
  store.createIndex('by-module-and-difficulty', ['moduleId', 'difficultyLevel']);
});
*/
