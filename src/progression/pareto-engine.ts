import type {
  DifficultyParams,
  EngineState,
  ProgressionEngine,
  ThresholdEstimate,
  Trial,
} from '@/audio/types';
import { clampLevel, trialLevel, type SerializedEngine } from './types';

export type ParetoAxis = 'balance' | 'masking';

interface AxisObservation {
  level: number;
  correct: boolean;
}

interface ParetoState extends SerializedEngine {
  engineType: 'custom';
  strategy: 'pareto-frontier';
  targetSuccess: number;
  minTrialsToAdvance: number;
  processedTrials: number;
  observations: Record<ParetoAxis, AxisObservation[]>;
  focusCounts: Record<ParetoAxis, number>;
}

interface Candidate {
  balanceLevel: number;
  maskingLevel: number;
  jointSuccess: number;
  uncertainty: number;
}

const AXES: ParetoAxis[] = ['balance', 'masking'];
const LEVELS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
const round = (value: number) => Number(value.toFixed(3));

/**
 * Multi-objective adaptive selection for mix training. Kernel-smoothed success
 * models estimate each objective independently. The engine then filters a
 * two-dimensional candidate set to its non-dominated frontier and selects the
 * frontier point closest to the target success rate, with an exploration bonus.
 */
export class ParetoFrontierEngine implements ProgressionEngine {
  readonly moduleId: string;
  private state: ParetoState;

  constructor(moduleId = 'mix-balance', state?: EngineState) {
    this.moduleId = moduleId;
    if (state && (state as SerializedEngine).engineType === 'custom') {
      this.state = { ...(state as ParetoState), moduleId };
      return;
    }
    this.state = {
      engineType: 'custom',
      moduleId,
      strategy: 'pareto-frontier',
      targetSuccess: 0.65,
      minTrialsToAdvance: 24,
      processedTrials: 0,
      observations: { balance: [], masking: [] },
      focusCounts: { balance: 0, masking: 0 },
    };
  }

  nextDifficulty(history: Trial[]): DifficultyParams {
    this.update(history);
    const selection = this.selectCandidate();
    const focusScores = AXES.map((axis) => ({
      axis,
      score:
        this.axisUncertainty(axis, selection.candidate[`${axis}Level`]) +
        0.2 / (1 + this.state.focusCounts[axis]),
    }));
    focusScores.sort((a, b) => b.score - a.score || AXES.indexOf(a.axis) - AXES.indexOf(b.axis));
    const focus = focusScores[0].axis;
    return {
      level: round((selection.candidate.balanceLevel + selection.candidate.maskingLevel) / 2),
      balanceLevel: selection.candidate.balanceLevel,
      maskingLevel: selection.candidate.maskingLevel,
      focus,
      frontierSize: selection.frontierSize,
    };
  }

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    this.update(history);
    const candidate = this.selectCandidate().candidate;
    const standardError =
      (this.axisUncertainty('balance', candidate.balanceLevel) +
        this.axisUncertainty('masking', candidate.maskingLevel)) /
      4;
    return {
      value: round((candidate.balanceLevel + candidate.maskingLevel) / 2),
      standardError,
      trials: this.state.processedTrials,
      confidence: Math.min(1, this.state.processedTrials / 30),
      method: 'custom',
    };
  }

  shouldAdvanceModule(history: Trial[]): boolean {
    const estimate = this.estimateThreshold(history);
    return estimate.trials >= this.state.minTrialsToAdvance && estimate.standardError <= 0.18;
  }

  serialize(): EngineState {
    return structuredClone(this.state);
  }

  deserialize(state: EngineState): ProgressionEngine {
    return new ParetoFrontierEngine(this.moduleId, state);
  }

  static deserialize(state: EngineState): ParetoFrontierEngine {
    const serialized = state as SerializedEngine;
    return new ParetoFrontierEngine(serialized.moduleId, state);
  }

  private update(history: Trial[]): void {
    if (history.length < this.state.processedTrials) {
      this.state = new ParetoFrontierEngine(this.moduleId).state;
    }
    for (const trial of history.slice(this.state.processedTrials)) {
      const fallback = clampLevel(trialLevel(trial));
      const focus: ParetoAxis = trial.difficulty.focus === 'masking' ? 'masking' : 'balance';
      const value = trial.difficulty[`${focus}Level`];
      const level = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
      const observations = this.state.observations[focus];
      observations.push({ level, correct: trial.correct });
      if (observations.length > 80) observations.shift();
      this.state.focusCounts[focus]++;
      this.state.processedTrials++;
    }
  }

  private predict(axis: ParetoAxis, level: number): number {
    const prior = 0.95 - level * 0.75;
    let weight = 0;
    let successes = 0;
    for (const observation of this.state.observations[axis]) {
      const distance = observation.level - level;
      const observationWeight = Math.exp(-(distance * distance) / (2 * 0.18 * 0.18));
      weight += observationWeight;
      if (observation.correct) successes += observationWeight;
    }
    const priorWeight = 1.5;
    return Math.min(
      0.98,
      Math.max(0.02, (prior * priorWeight + successes) / (priorWeight + weight))
    );
  }

  private axisUncertainty(axis: ParetoAxis, level: number): number {
    let weight = 0;
    for (const observation of this.state.observations[axis]) {
      const distance = observation.level - level;
      weight += Math.exp(-(distance * distance) / (2 * 0.18 * 0.18));
    }
    return 1 / Math.sqrt(1 + weight);
  }

  private candidates(): Candidate[] {
    const candidates: Candidate[] = [];
    for (const balanceLevel of LEVELS) {
      for (const maskingLevel of LEVELS) {
        const balanceSuccess = this.predict('balance', balanceLevel);
        const maskingSuccess = this.predict('masking', maskingLevel);
        candidates.push({
          balanceLevel,
          maskingLevel,
          jointSuccess: balanceSuccess * maskingSuccess,
          uncertainty:
            this.axisUncertainty('balance', balanceLevel) +
            this.axisUncertainty('masking', maskingLevel),
        });
      }
    }
    return candidates;
  }

  private selectCandidate(): { candidate: Candidate; frontierSize: number } {
    const candidates = this.candidates();
    const nearTarget = candidates.filter(
      (candidate) => candidate.jointSuccess >= 0.4 && candidate.jointSuccess <= 0.9
    );
    const eligible = nearTarget.length > 0 ? nearTarget : candidates;
    const frontier = eligible.filter(
      (candidate) =>
        !eligible.some(
          (other) =>
            other !== candidate &&
            other.balanceLevel >= candidate.balanceLevel &&
            other.maskingLevel >= candidate.maskingLevel &&
            (other.balanceLevel > candidate.balanceLevel ||
              other.maskingLevel > candidate.maskingLevel)
        )
    );
    const ranked = [...frontier].sort(
      (a, b) =>
        Math.abs(a.jointSuccess - this.state.targetSuccess) -
          a.uncertainty * 0.02 -
          (Math.abs(b.jointSuccess - this.state.targetSuccess) - b.uncertainty * 0.02) ||
        a.balanceLevel - b.balanceLevel ||
        a.maskingLevel - b.maskingLevel
    );
    return { candidate: ranked[0], frontierSize: frontier.length };
  }
}
