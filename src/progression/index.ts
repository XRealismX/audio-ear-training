/**
 * Progression engines — public API.
 *
 * Five adaptive engines behind one `ProgressionEngine` interface:
 *   - QUEST     — Bayesian adaptive threshold estimation
 *   - Staircase — 1-up/1-down staircase converging to the 50% point
 *   - AFC       — 2AFC/3AFC forced-choice with MLE psychometric fit
 *   - FSRS      — spaced-repetition scheduling for categorical skills
 *   - Custom    — Pareto-frontier optimization for multi-objective mix balance
 *
 * All engines are serializable to JSON-safe state for IndexedDB persistence
 * and can be reconstructed through `deserializeEngine`.
 */

import type { EngineState, ProgressionEngine } from '@/audio/types';
import { QuestEngine, createQuestEngine, type QuestEngineConfig } from './quest-engine';
import {
  StaircaseEngine,
  createStaircaseEngine,
  type StaircaseEngineConfig,
} from './staircase-engine';
import {
  AFCEngine,
  createAFCEngine,
  AFC_TARGET_PERFORMANCE,
  type AFCEngineConfig,
  type AFCAlternatives,
} from './afc-engine';
import {
  FSRSEngine,
  createFSRSEngine,
  type FSRSConfig,
  type ReviewGrade,
  type FSRSItemState,
} from './fsrs-engine';
import { SimulatedObserver, type SimulatedObserverConfig } from './simulated-observer';
import { ParetoFrontierEngine } from './pareto-engine';
import type { EngineType, SerializedEngine } from './types';

export * from './types';
export * from './psychometric';
export * from './rng';
export {
  QuestEngine,
  createQuestEngine,
  StaircaseEngine,
  createStaircaseEngine,
  AFCEngine,
  createAFCEngine,
  AFC_TARGET_PERFORMANCE,
  FSRSEngine,
  createFSRSEngine,
  ParetoFrontierEngine,
  SimulatedObserver,
};
export type {
  QuestEngineConfig,
  StaircaseEngineConfig,
  AFCEngineConfig,
  AFCAlternatives,
  FSRSConfig,
  ReviewGrade,
  FSRSItemState,
  SimulatedObserverConfig,
  EngineType,
  SerializedEngine,
};

/** Create a fresh engine of the given type for a module. */
export function createProgressionEngine(
  type: EngineType,
  moduleId: string,
  options?: {
    quest?: QuestEngineConfig;
    staircase?: StaircaseEngineConfig;
    afc?: AFCEngineConfig;
    fsrs?: FSRSConfig;
  }
): ProgressionEngine {
  switch (type) {
    case 'quest':
      return createQuestEngine(moduleId, options?.quest);
    case 'staircase':
      return createStaircaseEngine(moduleId, options?.staircase);
    case 'afc':
      return createAFCEngine(moduleId, options?.afc);
    case 'fsrs':
      return createFSRSEngine(moduleId, options?.fsrs);
    case 'custom':
      return new ParetoFrontierEngine(moduleId);
  }
}

/** Rebuild an engine from its serialized state (dispatches on `engineType`). */
export function deserializeEngine(state: EngineState): ProgressionEngine {
  const s = state as SerializedEngine;
  switch (s.engineType) {
    case 'quest':
      return QuestEngine.deserialize(state);
    case 'staircase':
      return StaircaseEngine.deserialize(state);
    case 'afc':
      return AFCEngine.deserialize(state);
    case 'fsrs':
      return FSRSEngine.deserialize(state);
    case 'custom':
      return ParetoFrontierEngine.deserialize(state);
    default:
      throw new Error(`Unknown engine type: ${String(s.engineType)}`);
  }
}
