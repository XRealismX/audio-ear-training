/**
 * Staircase engine — 1-up/1-down adaptive staircase (Levitt-style).
 *
 * Targets the ~50% correct point. Step size adapts: it shrinks after every
 * reversal (direction change) and grows after sustained same-direction runs,
 * so the staircase homes in on the threshold and then oscillates tightly
 * around it. Threshold is estimated from the mean of the reversal levels
 * (after a burn-in), with SE = SD of reversals / sqrt(n).
 */

import type {
  ProgressionEngine,
  Trial,
  ThresholdEstimate,
  DifficultyParams,
  EngineState,
} from '@/audio/types';
import { clampLevel, cloneEngineState, trialLevel, type SerializedEngine } from './types';

export interface StaircaseEngineConfig {
  initialLevel?: number;
  initialStep?: number;
  minStep?: number;
  maxStep?: number;
  /** Step multiplier applied after each reversal (< 1 shrinks the step). */
  reversalStepFactor?: number;
  /** Step multiplier applied after `streakToGrow` same-direction trials. */
  growthStepFactor?: number;
  streakToGrow?: number;
  /** Number of initial reversals discarded from the threshold estimate. */
  burnInReversals?: number;
  minReversalsToAdvance?: number;
  convergenceSE?: number;
}

interface StaircaseState extends SerializedEngine {
  engineType: 'staircase';
  currentLevel: number;
  step: number;
  initialStep: number;
  minStep: number;
  maxStep: number;
  reversalStepFactor: number;
  growthStepFactor: number;
  streakToGrow: number;
  burnInReversals: number;
  minReversalsToAdvance: number;
  convergenceSE: number;
  lastDirection: 0 | 1 | -1; // 1 = got harder, -1 = got easier
  sameDirectionStreak: number;
  reversalLevels: number[];
  processedTrials: number;
}

const DEFAULTS = {
  initialLevel: 0.5,
  initialStep: 0.12,
  minStep: 0.01,
  maxStep: 0.25,
  reversalStepFactor: 0.5,
  growthStepFactor: 1.4,
  streakToGrow: 3,
  burnInReversals: 2,
  minReversalsToAdvance: 6,
  convergenceSE: 0.05,
};

export class StaircaseEngine implements ProgressionEngine {
  readonly moduleId: string;
  private state: StaircaseState;

  constructor(moduleId = 'default', config: StaircaseEngineConfig = {}, state?: EngineState) {
    this.moduleId = moduleId;
    if (state && (state as SerializedEngine).engineType === 'staircase') {
      this.state = { ...(state as StaircaseState), moduleId };
      return;
    }
    this.state = {
      engineType: 'staircase',
      moduleId,
      currentLevel: config.initialLevel ?? DEFAULTS.initialLevel,
      step: config.initialStep ?? DEFAULTS.initialStep,
      initialStep: config.initialStep ?? DEFAULTS.initialStep,
      minStep: config.minStep ?? DEFAULTS.minStep,
      maxStep: config.maxStep ?? DEFAULTS.maxStep,
      reversalStepFactor: config.reversalStepFactor ?? DEFAULTS.reversalStepFactor,
      growthStepFactor: config.growthStepFactor ?? DEFAULTS.growthStepFactor,
      streakToGrow: config.streakToGrow ?? DEFAULTS.streakToGrow,
      burnInReversals: config.burnInReversals ?? DEFAULTS.burnInReversals,
      minReversalsToAdvance: config.minReversalsToAdvance ?? DEFAULTS.minReversalsToAdvance,
      convergenceSE: config.convergenceSE ?? DEFAULTS.convergenceSE,
      lastDirection: 0,
      sameDirectionStreak: 0,
      reversalLevels: [],
      processedTrials: 0,
    };
  }

  nextDifficulty(history: Trial[]): DifficultyParams {
    this.update(history);
    return { level: clampLevel(this.state.currentLevel) };
  }

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    this.update(history);
    const s = this.state;
    const usable = s.reversalLevels.slice(s.burnInReversals);
    let value: number;
    let se: number;
    if (usable.length >= 2) {
      value = usable.reduce((a, b) => a + b, 0) / usable.length;
      const variance = usable.reduce((a, b) => a + (b - value) ** 2, 0) / usable.length;
      se = Math.sqrt(variance / usable.length);
    } else {
      // Not enough reversals yet — fall back to the running level with the
      // current step size as a rough uncertainty.
      value = s.currentLevel;
      se = s.step;
    }
    return {
      value,
      standardError: se,
      trials: s.processedTrials,
      confidence: Math.max(0, Math.min(1, usable.length / 10)),
      method: 'staircase',
    };
  }

  shouldAdvanceModule(history: Trial[]): boolean {
    const est = this.estimateThreshold(history);
    const usableReversals = this.state.reversalLevels.length - this.state.burnInReversals;
    return (
      usableReversals >= this.state.minReversalsToAdvance &&
      est.standardError <= this.state.convergenceSE
    );
  }

  serialize(): EngineState {
    return cloneEngineState(this.state);
  }

  deserialize(state: EngineState): ProgressionEngine {
    return new StaircaseEngine(this.moduleId, {}, state);
  }

  static deserialize(state: EngineState): StaircaseEngine {
    const s = state as SerializedEngine;
    return new StaircaseEngine(s.moduleId, {}, state);
  }

  // ========================================================================
  // Internals
  // ========================================================================

  private update(history: Trial[]): void {
    if (history.length < this.state.processedTrials) {
      const cfg = this.configFromState();
      this.state = new StaircaseEngine(this.moduleId, cfg).state;
    }
    const newTrials = history.slice(this.state.processedTrials);
    for (const trial of newTrials) {
      this.stepOnce(trialLevel(trial), trial.correct);
      this.state.processedTrials++;
    }
  }

  private stepOnce(level: number, correct: boolean): void {
    const s = this.state;
    // 1-up/1-down targeting 50%: correct (too easy) -> harder, incorrect -> easier
    const direction: 1 | -1 = correct ? 1 : -1;
    const newLevel = clampLevel(level + direction * s.step, 0.0, 1.0);

    if (s.lastDirection !== 0 && direction !== s.lastDirection) {
      // Reversal: record the level at which direction flipped, shrink step
      s.reversalLevels.push(level);
      s.step = Math.max(s.minStep, s.step * s.reversalStepFactor);
      s.sameDirectionStreak = 0;
    } else if (direction === s.lastDirection) {
      s.sameDirectionStreak++;
      if (s.sameDirectionStreak >= s.streakToGrow) {
        s.step = Math.min(s.maxStep, s.step * s.growthStepFactor);
        s.sameDirectionStreak = 0;
      }
    }
    s.lastDirection = direction;
    s.currentLevel = newLevel;
  }

  private configFromState(): StaircaseEngineConfig {
    const s = this.state;
    return {
      initialLevel: s.currentLevel,
      initialStep: s.initialStep,
      minStep: s.minStep,
      maxStep: s.maxStep,
      reversalStepFactor: s.reversalStepFactor,
      growthStepFactor: s.growthStepFactor,
      streakToGrow: s.streakToGrow,
      burnInReversals: s.burnInReversals,
      minReversalsToAdvance: s.minReversalsToAdvance,
      convergenceSE: s.convergenceSE,
    };
  }
}

export function createStaircaseEngine(
  moduleId: string,
  config?: StaircaseEngineConfig
): StaircaseEngine {
  return new StaircaseEngine(moduleId, config);
}
