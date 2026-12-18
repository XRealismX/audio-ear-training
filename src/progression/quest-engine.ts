/**
 * QUEST engine — Bayesian adaptive threshold estimation.
 *
 * Maintains a discrete posterior PDF over (threshold, slope) hypotheses.
 * Prior: Gaussian on threshold (mean 0.5, SD 0.3 by default), log-normal-ish
 * discrete grid on slope. After each trial the posterior is updated with the
 * psychometric likelihood of the observed response, and the next stimulus is
 * placed at the modal threshold of the marginal. Converges in ~20-30 trials
 * and reports the posterior SD as the standard error of the estimate.
 */

import type {
  ProgressionEngine,
  Trial,
  ThresholdEstimate,
  DifficultyParams,
  EngineState,
} from '@/audio/types';
import { probabilityCorrect } from './psychometric';
import { clampLevel, cloneEngineState, trialLevel, type SerializedEngine } from './types';

export interface QuestEngineConfig {
  priorMean?: number;
  priorSD?: number;
  slopePriorMean?: number; // logistic slope
  slopePriorSD?: number;
  /**
   * Slope hypotheses in the posterior. Classic QUEST fixes the slope at the
   * prior mean (fastest convergence, tightest SE), so the default is a
   * single-element grid. Pass an explicit array to run a full 2D
   * (threshold x slope) posterior.
   */
  slopes?: number[];
  lapseRate?: number;
  guessRate?: number; // 0.5 for 2AFC
  gridMin?: number;
  gridMax?: number;
  gridStep?: number;
  /** Posterior SD below which the module is considered mastered. */
  convergenceSE?: number;
  /** Minimum trials before the module can advance. */
  minTrialsToAdvance?: number;
}

interface QuestState extends SerializedEngine {
  engineType: 'quest';
  priorMean: number;
  priorSD: number;
  slopePriorMean: number;
  slopePriorSD: number;
  lapseRate: number;
  guessRate: number;
  gridMin: number;
  gridMax: number;
  gridStep: number;
  convergenceSE: number;
  minTrialsToAdvance: number;
  slopes: number[]; // slope grid
  thresholds: number[]; // threshold grid
  pdf: number[]; // flattened posterior, pdf[tIdx * slopes.length + sIdx]
  processedTrials: number;
}

const DEFAULTS = {
  priorMean: 0.5,
  priorSD: 0.3,
  slopePriorMean: 10,
  slopePriorSD: 4,
  lapseRate: 0.02,
  guessRate: 0.5,
  gridMin: -0.5,
  gridMax: 1.5,
  gridStep: 0.01,
  convergenceSE: 0.05,
  minTrialsToAdvance: 20,
};

export class QuestEngine implements ProgressionEngine {
  readonly moduleId: string;
  private state: QuestState;

  constructor(moduleId = 'default', config: QuestEngineConfig = {}, state?: EngineState) {
    this.moduleId = moduleId;
    if (state && (state as SerializedEngine).engineType === 'quest') {
      this.state = { ...(state as QuestState), moduleId };
      return;
    }
    const priorMean = config.priorMean ?? DEFAULTS.priorMean;
    const priorSD = config.priorSD ?? DEFAULTS.priorSD;
    const slopePriorMean = config.slopePriorMean ?? DEFAULTS.slopePriorMean;
    const slopePriorSD = config.slopePriorSD ?? DEFAULTS.slopePriorSD;
    const gridMin = config.gridMin ?? DEFAULTS.gridMin;
    const gridMax = config.gridMax ?? DEFAULTS.gridMax;
    const gridStep = config.gridStep ?? DEFAULTS.gridStep;

    const thresholds: number[] = [];
    for (let t = gridMin; t <= gridMax + 1e-9; t += gridStep) {
      thresholds.push(Math.round(t * 1000) / 1000);
    }
    // Classic QUEST: slope fixed at the prior mean unless an explicit grid is given
    const slopes = config.slopes ?? [slopePriorMean];

    // Gaussian prior on threshold (truncated to grid, normalized), uniform over slopes
    const pdf = new Array<number>(thresholds.length * slopes.length).fill(0);
    let sum = 0;
    thresholds.forEach((t, ti) => {
      const w = Math.exp(-0.5 * ((t - priorMean) / priorSD) ** 2);
      slopes.forEach((_, si) => {
        pdf[ti * slopes.length + si] = w;
        sum += w;
      });
    });
    pdf.forEach((_, i) => (pdf[i] /= sum));

    this.state = {
      engineType: 'quest',
      moduleId,
      priorMean,
      priorSD,
      slopePriorMean,
      slopePriorSD,
      lapseRate: config.lapseRate ?? DEFAULTS.lapseRate,
      guessRate: config.guessRate ?? DEFAULTS.guessRate,
      gridMin,
      gridMax,
      gridStep,
      convergenceSE: config.convergenceSE ?? DEFAULTS.convergenceSE,
      minTrialsToAdvance: config.minTrialsToAdvance ?? DEFAULTS.minTrialsToAdvance,
      slopes,
      thresholds,
      pdf,
      processedTrials: 0,
    };
  }

  nextDifficulty(history: Trial[]): DifficultyParams {
    this.update(history);
    const modeT = this.posteriorMode();
    return { level: clampLevel(modeT) };
  }

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    this.update(history);
    const { mean, sd } = this.posteriorStats();
    const trials = this.state.processedTrials;
    return {
      value: mean,
      standardError: sd,
      trials,
      confidence: Math.max(0, Math.min(1, 1 - sd / this.state.priorSD)),
      method: 'quest',
    };
  }

  shouldAdvanceModule(history: Trial[]): boolean {
    const est = this.estimateThreshold(history);
    return (
      est.standardError <= this.state.convergenceSE && est.trials >= this.state.minTrialsToAdvance
    );
  }

  serialize(): EngineState {
    return cloneEngineState(this.state);
  }

  deserialize(state: EngineState): ProgressionEngine {
    return new QuestEngine(this.moduleId, {}, state);
  }

  static deserialize(state: EngineState): QuestEngine {
    const s = state as SerializedEngine;
    return new QuestEngine(s.moduleId, {}, state);
  }

  // ========================================================================
  // Internals
  // ========================================================================

  /** Incorporate any trials not yet processed into the posterior. */
  private update(history: Trial[]): void {
    if (history.length < this.state.processedTrials) {
      // History was reset/truncated — rebuild from scratch
      const fresh = new QuestEngine(this.moduleId, {
        priorMean: this.state.priorMean,
        priorSD: this.state.priorSD,
        slopePriorMean: this.state.slopePriorMean,
        slopePriorSD: this.state.slopePriorSD,
        lapseRate: this.state.lapseRate,
        guessRate: this.state.guessRate,
        gridMin: this.state.gridMin,
        gridMax: this.state.gridMax,
        gridStep: this.state.gridStep,
        convergenceSE: this.state.convergenceSE,
        minTrialsToAdvance: this.state.minTrialsToAdvance,
      });
      this.state = fresh.state;
    }
    const newTrials = history.slice(this.state.processedTrials);
    for (const trial of newTrials) {
      this.bayesianUpdate(trialLevel(trial), trial.correct);
      this.state.processedTrials++;
    }
  }

  private bayesianUpdate(level: number, correct: boolean): void {
    const { pdf, thresholds, slopes, guessRate, lapseRate } = this.state;
    let sum = 0;
    for (let ti = 0; ti < thresholds.length; ti++) {
      for (let si = 0; si < slopes.length; si++) {
        const idx = ti * slopes.length + si;
        const p = probabilityCorrect(level, {
          threshold: thresholds[ti],
          slope: slopes[si],
          guessRate,
          lapseRate,
        });
        const likelihood = correct ? p : 1 - p;
        pdf[idx] *= Math.max(likelihood, 1e-12);
        sum += pdf[idx];
      }
    }
    if (sum > 0) {
      for (let i = 0; i < pdf.length; i++) pdf[i] /= sum;
    }
  }

  /** Marginal stats over the threshold dimension. */
  private posteriorStats(): { mean: number; sd: number; mode: number } {
    const { pdf, thresholds, slopes } = this.state;
    const marginal = new Array<number>(thresholds.length).fill(0);
    thresholds.forEach((_, ti) => {
      for (let si = 0; si < slopes.length; si++) {
        marginal[ti] += pdf[ti * slopes.length + si];
      }
    });
    let mean = 0;
    let mode = thresholds[0];
    let maxP = -1;
    for (let ti = 0; ti < thresholds.length; ti++) {
      mean += thresholds[ti] * marginal[ti];
      if (marginal[ti] > maxP) {
        maxP = marginal[ti];
        mode = thresholds[ti];
      }
    }
    let variance = 0;
    for (let ti = 0; ti < thresholds.length; ti++) {
      variance += (thresholds[ti] - mean) ** 2 * marginal[ti];
    }
    return { mean, sd: Math.sqrt(Math.max(variance, 0)), mode };
  }

  private posteriorMode(): number {
    return this.posteriorStats().mode;
  }
}

export function createQuestEngine(moduleId: string, config?: QuestEngineConfig): QuestEngine {
  return new QuestEngine(moduleId, config);
}
