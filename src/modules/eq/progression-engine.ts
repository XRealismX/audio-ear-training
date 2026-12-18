/**
 * EQ Trainer — progression engine.
 *
 * Thin adapter over the shared QUEST engine from `@progression` (ticket 05):
 * Bayesian adaptive threshold estimation with a 2AFC guess rate, configured
 * for the EQ module. Keeps the historical `QUESTEngine` / `createQUESTEngine`
 * export names used by the module registry.
 */

import type {
  ProgressionEngine,
  Trial,
  ThresholdEstimate,
  DifficultyParams,
  EngineState,
} from '@/audio/types';
import { QuestEngine } from '@/progression/quest-engine';

const EQ_CONFIG = { guessRate: 0.5, lapseRate: 0.02 } as const;

export class QUESTEngine implements ProgressionEngine {
  readonly moduleId = 'eq';
  private inner: QuestEngine;

  constructor(state?: EngineState) {
    this.inner =
      state && (state as { engineType?: string }).engineType === 'quest'
        ? QuestEngine.deserialize(state)
        : new QuestEngine('eq', { ...EQ_CONFIG });
  }

  nextDifficulty(history: Trial[]): DifficultyParams {
    return this.inner.nextDifficulty(history);
  }

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    return this.inner.estimateThreshold(history);
  }

  shouldAdvanceModule(history: Trial[]): boolean {
    return this.inner.shouldAdvanceModule(history);
  }

  serialize(): EngineState {
    return this.inner.serialize();
  }

  deserialize(state: EngineState): ProgressionEngine {
    return new QUESTEngine(state);
  }
}

/** Factory function for dependency injection. */
export function createQUESTEngine(state?: EngineState): QUESTEngine {
  return new QUESTEngine(state);
}
