/**
 * Shared types for the progression engine package.
 *
 * The canonical `ProgressionEngine`, `Trial`, `ThresholdEstimate`,
 * `DifficultyParams` and `EngineState` types live in `@/audio/types` and are
 * re-exported here so engine code can import everything from one place.
 */

export type {
  ProgressionEngine,
  Trial,
  ThresholdEstimate,
  DifficultyParams,
  EngineState,
  UserResponse,
} from '@/audio/types';

import type { EngineState } from '@/audio/types';

/** Adaptive engines shipped in this package, including the multi-objective mix engine. */
export type EngineType = 'quest' | 'staircase' | 'afc' | 'fsrs' | 'custom';

/**
 * Serialized engine state. `engineType` + `moduleId` are always present so a
 * generic factory can deserialize any engine without knowing its class.
 * Must be JSON-safe for IndexedDB persistence.
 */
export interface SerializedEngine extends EngineState {
  engineType: EngineType;
  moduleId: string;
}

/** Clamp a difficulty level into the presentable [0,1] range. */
export function clampLevel(level: number, lo = 0.02, hi = 0.98): number {
  return Math.min(hi, Math.max(lo, level));
}

/**
 * Deep-clone JSON-safe engine state so callers cannot mutate engine internals
 * through the result. Mirrors the IndexedDB persistence path: state must be
 * JSON-serializable, and the round-trip also guarantees a plain-object copy.
 */
export function cloneEngineState(state: EngineState): EngineState {
  return JSON.parse(JSON.stringify(state)) as EngineState;
}

/**
 * Normalized scalar difficulty extracted from a Trial. Engines work in a
 * scalar 0-1 "level" space (higher = harder); `difficultyLevel` is the
 * canonical field, falling back to `difficulty.level`.
 */
export function trialLevel(trial: {
  difficultyLevel: number;
  difficulty: Record<string, unknown>;
}): number {
  if (typeof trial.difficultyLevel === 'number' && Number.isFinite(trial.difficultyLevel)) {
    return trial.difficultyLevel;
  }
  const lvl = trial.difficulty?.level;
  return typeof lvl === 'number' ? lvl : 0.5;
}
