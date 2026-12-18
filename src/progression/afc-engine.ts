/**
 * AFC engine — n-alternative forced-choice (2AFC / 3AFC) adaptive procedure.
 *
 * Up/down rule driven by the recent proportion correct: if the running
 * performance is above the target (75% for 2AFC, 58% for 3AFC) the next
 * trial is harder, otherwise easier. Step size shrinks after reversals.
 * Threshold is estimated by maximum-likelihood fit of a logistic psychometric
 * function (with the AFC guess rate and lapse rate folded in); the SE comes
 * from the observed Fisher information at the MLE.
 */

import type {
  ProgressionEngine,
  Trial,
  ThresholdEstimate,
  DifficultyParams,
  EngineState,
} from '@/audio/types';
import { fitLogisticMLE } from './psychometric';
import { clampLevel, cloneEngineState, trialLevel, type SerializedEngine } from './types';

export type AFCAlternatives = 2 | 3;

export interface AFCEngineConfig {
  nAFC?: AFCAlternatives;
  lapseRate?: number;
  initialLevel?: number;
  initialStep?: number;
  minStep?: number;
  maxStep?: number;
  reversalStepFactor?: number;
  /** Number of recent trials used for the proportion-correct estimate. */
  windowSize?: number;
  convergenceSE?: number;
  minTrialsToAdvance?: number;
}

/** Target performance levels for forced-choice paradigms. */
export const AFC_TARGET_PERFORMANCE: Record<AFCAlternatives, number> = {
  2: 0.75,
  3: 0.58,
};

interface AFCState extends SerializedEngine {
  engineType: 'afc';
  nAFC: AFCAlternatives;
  target: number;
  guessRate: number;
  lapseRate: number;
  currentLevel: number;
  step: number;
  initialStep: number;
  minStep: number;
  maxStep: number;
  reversalStepFactor: number;
  windowSize: number;
  convergenceSE: number;
  minTrialsToAdvance: number;
  recentResults: boolean[];
  lastDirection: 0 | 1 | -1;
  reversalCount: number;
  levels: number[];
  results: boolean[];
  processedTrials: number;
}

const DEFAULTS = {
  nAFC: 2 as AFCAlternatives,
  lapseRate: 0.02,
  initialLevel: 0.5,
  initialStep: 0.1,
  minStep: 0.01,
  maxStep: 0.25,
  reversalStepFactor: 0.6,
  windowSize: 8,
  convergenceSE: 0.05,
  minTrialsToAdvance: 30,
};

export class AFCEngine implements ProgressionEngine {
  readonly moduleId: string;
  private state: AFCState;

  constructor(moduleId = 'default', config: AFCEngineConfig = {}, state?: EngineState) {
    this.moduleId = moduleId;
    if (state && (state as SerializedEngine).engineType === 'afc') {
      this.state = { ...(state as AFCState), moduleId };
      return;
    }
    const nAFC = config.nAFC ?? DEFAULTS.nAFC;
    this.state = {
      engineType: 'afc',
      moduleId,
      nAFC,
      target: AFC_TARGET_PERFORMANCE[nAFC],
      guessRate: 1 / nAFC,
      lapseRate: config.lapseRate ?? DEFAULTS.lapseRate,
      currentLevel: config.initialLevel ?? DEFAULTS.initialLevel,
      step: config.initialStep ?? DEFAULTS.initialStep,
      initialStep: config.initialStep ?? DEFAULTS.initialStep,
      minStep: config.minStep ?? DEFAULTS.minStep,
      maxStep: config.maxStep ?? DEFAULTS.maxStep,
      reversalStepFactor: config.reversalStepFactor ?? DEFAULTS.reversalStepFactor,
      windowSize: config.windowSize ?? DEFAULTS.windowSize,
      convergenceSE: config.convergenceSE ?? DEFAULTS.convergenceSE,
      minTrialsToAdvance: config.minTrialsToAdvance ?? DEFAULTS.minTrialsToAdvance,
      recentResults: [],
      lastDirection: 0,
      reversalCount: 0,
      levels: [],
      results: [],
      processedTrials: 0,
    };
  }

  nextDifficulty(history: Trial[]): DifficultyParams {
    this.update(history);
    return { level: clampLevel(this.state.currentLevel), nAFC: this.state.nAFC };
  }

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    this.update(history);
    const s = this.state;
    const trials = s.levels.map((level, i) => ({ level, correct: s.results[i] }));
    if (trials.length < 5) {
      return {
        value: s.currentLevel,
        standardError: s.step,
        trials: s.processedTrials,
        confidence: Math.min(1, s.processedTrials / 20),
        method: 'afc',
      };
    }
    const fit = fitLogisticMLE(trials, s.guessRate, s.lapseRate);
    const se = Number.isFinite(fit.thresholdSE) ? fit.thresholdSE : 0.5;
    return {
      value: fit.threshold,
      standardError: se,
      trials: s.processedTrials,
      confidence: Math.max(0, Math.min(1, 1 - se / 0.3)),
      method: 'afc',
    };
  }

  shouldAdvanceModule(history: Trial[]): boolean {
    const est = this.estimateThreshold(history);
    return (
      est.trials >= this.state.minTrialsToAdvance && est.standardError <= this.state.convergenceSE
    );
  }

  serialize(): EngineState {
    return cloneEngineState(this.state);
  }

  deserialize(state: EngineState): ProgressionEngine {
    return new AFCEngine(this.moduleId, {}, state);
  }

  static deserialize(state: EngineState): AFCEngine {
    const s = state as SerializedEngine;
    return new AFCEngine(s.moduleId, {}, state);
  }

  // ========================================================================
  // Internals
  // ========================================================================

  private update(history: Trial[]): void {
    if (history.length < this.state.processedTrials) {
      const cfg = this.configFromState();
      this.state = new AFCEngine(this.moduleId, cfg).state;
    }
    const newTrials = history.slice(this.state.processedTrials);
    for (const trial of newTrials) {
      this.stepOnce(trialLevel(trial), trial.correct);
      this.state.processedTrials++;
    }
  }

  private stepOnce(level: number, correct: boolean): void {
    const s = this.state;
    s.levels.push(level);
    s.results.push(correct);
    s.recentResults.push(correct);
    if (s.recentResults.length > s.windowSize) s.recentResults.shift();

    // Proportion correct over the recent window vs. the AFC target
    const pHat = s.recentResults.reduce((a, b) => a + (b ? 1 : 0), 0) / s.recentResults.length;
    const direction: 1 | -1 = pHat >= s.target ? 1 : -1; // above target -> harder

    if (s.lastDirection !== 0 && direction !== s.lastDirection) {
      s.reversalCount++;
      s.step = Math.max(s.minStep, s.step * s.reversalStepFactor);
    }
    s.lastDirection = direction;
    s.currentLevel = clampLevel(level + direction * s.step, 0.0, 1.0);
  }

  private configFromState(): AFCEngineConfig {
    const s = this.state;
    return {
      nAFC: s.nAFC,
      lapseRate: s.lapseRate,
      initialLevel: s.currentLevel,
      initialStep: s.initialStep,
      minStep: s.minStep,
      maxStep: s.maxStep,
      reversalStepFactor: s.reversalStepFactor,
      windowSize: s.windowSize,
      convergenceSE: s.convergenceSE,
      minTrialsToAdvance: s.minTrialsToAdvance,
    };
  }
}

export function createAFCEngine(moduleId: string, config?: AFCEngineConfig): AFCEngine {
  return new AFCEngine(moduleId, config);
}
