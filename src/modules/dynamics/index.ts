/**
 * Dynamics Trainer Module
 */

import type {
  DifficultyParams,
  DynamicsProcessorType,
  EngineState,
  ExerciseInstance,
  ProgressionEngine,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { StaircaseEngine as SharedStaircaseEngine } from '@/progression/staircase-engine';
import { createRovingReferenceTestPairWithProcessing } from '@/audio/exercise-utils';

export * from './adjust-match';

// ============================================================================
// Types
// ============================================================================

export interface DynamicsDifficultyParams extends DifficultyParams {
  threshold: number; // dB
  ratio: number; // n:1
  attack: number; // milliseconds
  release: number; // milliseconds
  type: DynamicsProcessorType;
}

export type DynamicsQuestionParameter = 'threshold' | 'ratio' | 'attack' | 'release';

export interface DynamicsMultipleChoice {
  parameter: DynamicsQuestionParameter;
  options: number[];
}

// ============================================================================
// Exercise Generation
// ============================================================================

function difficultyToParams(difficulty: number, seed: number): DynamicsDifficultyParams {
  const level = Number.isFinite(difficulty) ? Math.min(1, Math.max(0, difficulty)) : 0.5;
  const rng = mulberry32(seed);
  const threshold = -20 - rng() * 15;
  let ratio = 2 + rng() * (3 + level * 10);
  const attack = 1 + rng() * (9 + level * 50);
  const release = 50 + rng() * (200 + level * 1000);
  const types: DynamicsProcessorType[] = ['compressor', 'limiter', 'expander', 'gate'];
  const availableTypes = level < 0.25 ? 1 : level < 0.5 ? 2 : level < 0.75 ? 3 : 4;
  const type = types[Math.floor(rng() * availableTypes)];

  // Limiting and gating remain distinguishable from gentler processing laws.
  if (type === 'limiter') ratio = Math.max(10, ratio);
  if (type === 'gate') ratio = Math.max(8, ratio);

  return {
    threshold: Number(threshold.toFixed(1)),
    ratio: Number(Math.min(15, ratio).toFixed(1)),
    attack: Number(Math.min(60, attack).toFixed(1)),
    release: Number(Math.min(1250, release).toFixed(1)),
    type,
  };
}

function getPerceptualDescription(params: DynamicsDifficultyParams): string {
  const { ratio, attack, release, type } = params;
  const attackDesc = attack < 5 ? 'fast' : attack < 20 ? 'medium' : 'slow';
  const releaseDesc = release < 150 ? 'fast' : release < 500 ? 'medium' : 'slow';
  const intensity = ratio < 3 ? 'gentle' : ratio <= 6 ? 'moderate' : 'heavy';
  const process = {
    compressor: 'compression',
    limiter: 'limiting',
    expander: 'expansion',
    gate: 'gating',
  }[type];

  return `${intensity} ${process} (${ratio.toFixed(1)}:1, ${attackDesc} attack, ${releaseDesc} release)`;
}

const CHOICE_VALUES: Record<DynamicsQuestionParameter, number[]> = {
  threshold: [-35, -32, -29, -26, -23, -20],
  ratio: [2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15],
  attack: [1, 2, 5, 10, 20, 30, 45, 60],
  release: [50, 75, 100, 150, 250, 400, 600, 900, 1250],
};

function createMultipleChoice(
  params: DynamicsDifficultyParams,
  rng: () => number
): DynamicsMultipleChoice & { correctIndex: number } {
  const parameters: DynamicsQuestionParameter[] = ['threshold', 'ratio', 'attack', 'release'];
  const parameter = parameters[Math.floor(rng() * parameters.length)];
  const correctValue = params[parameter];
  const decoys = CHOICE_VALUES[parameter].filter((value) => Math.abs(value - correctValue) > 0.05);
  const selectedDecoys: number[] = [];
  while (selectedDecoys.length < 2) {
    const index = Math.floor(rng() * decoys.length);
    selectedDecoys.push(decoys.splice(index, 1)[0]);
  }
  const options = [correctValue, ...selectedDecoys];
  for (let i = options.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [options[i], options[j]] = [options[j], options[i]];
  }
  return { parameter, options, correctIndex: options.indexOf(correctValue) };
}

export function generateDynamicsExercise(
  difficultyParams: DifficultyParams,
  seed: number
): ExerciseInstance {
  const requestedLevel = difficultyParams.level;
  const level = typeof requestedLevel === 'number' ? requestedLevel : 0.5;
  const params = difficultyToParams(level, seed);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctInterval = answerRng() < 0.5 ? 1 : 2;
  const multipleChoice = createMultipleChoice(params, answerRng);

  // Roving reference: different seeds for reference and test
  const { reference, test } = createRovingReferenceTestPairWithProcessing(
    seed,
    (s) => ({
      type: 'noise' as const,
      color: 'pink' as const,
      duration: 2.4,
      seed: s,
      bursts: { interval: 0.6, duration: 0.24, attack: 0.005, release: 0.08 },
    }),
    [],
    (s) => ({
      type: 'noise' as const,
      color: 'pink' as const,
      duration: 2.4,
      seed: s,
      bursts: { interval: 0.6, duration: 0.24, attack: 0.005, release: 0.08 },
    }),
    [
      {
        type: 'compressor' as const,
        params: {
          threshold: params.threshold,
          ratio: params.ratio,
          attack: params.attack / 1000,
          release: params.release / 1000,
          knee: params.type === 'compressor' ? 6 : params.type === 'expander' ? 12 : 0,
          mode: params.type,
        },
      },
    ]
  );

  return {
    id: `dynamics:${Math.min(1, Math.max(0, level)).toFixed(3)}:${seed}`,
    moduleId: 'dynamics',
    seed,
    difficulty: params,
    reference,
    test,
    correctAnswer: correctInterval === 1 ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '2.0.0',
      correctInterval,
      correctIndex: multipleChoice.correctIndex,
      multipleChoice: {
        parameter: multipleChoice.parameter,
        options: multipleChoice.options,
      } satisfies DynamicsMultipleChoice,
      perceptualParams: { description: getPerceptualDescription(params), ...params },
    },
  };
}

// ============================================================================
// Validators
// ============================================================================

export function validateDynamicsResponse(
  exercise: ExerciseInstance,
  response: UserResponse
): boolean {
  switch (response.type) {
    case 'ab-choice':
      return response.choice === exercise.correctAnswer;
    case 'forced-choice':
      return (
        (response.interval === 1 || response.interval === 2) &&
        response.interval === exercise.metadata.correctInterval
      );
    case 'multiple-choice':
      return response.index === exercise.metadata.correctIndex;
    case 'mix-identification':
      return false;
    case 'adjust-match': {
      const target = exercise.metadata.perceptualParams as Partial<DynamicsDifficultyParams>;
      const guess = response.params;
      const values = [target.threshold, target.ratio, target.attack, target.release];
      if (values.some((value) => typeof value !== 'number' || !Number.isFinite(value)))
        return false;
      if (['threshold', 'ratio', 'attack', 'release'].some((key) => !Number.isFinite(guess[key])))
        return false;
      if (
        guess.threshold < -35 ||
        guess.threshold > -20 ||
        guess.ratio < 2 ||
        guess.ratio > 15 ||
        guess.attack < 1 ||
        guess.attack > 60 ||
        guess.release < 50 ||
        guess.release > 1250
      )
        return false;

      const threshold = target.threshold as number;
      const ratio = target.ratio as number;
      const attack = target.attack as number;
      const release = target.release as number;
      return (
        Math.abs(guess.threshold - threshold) <= 2 &&
        Math.abs(guess.ratio - ratio) <= ratio * 0.2 &&
        Math.abs(guess.attack - attack) <= Math.max(2, attack * 0.3) &&
        Math.abs(guess.release - release) <= Math.max(50, release * 0.25)
      );
    }
  }
}

// ============================================================================
// Threshold Estimation (1-up/1-down Staircase)
// ============================================================================

export function estimateDynamicsThreshold(trials: Trial[]): ThresholdEstimate {
  return new SharedStaircaseEngine('dynamics').estimateThreshold(trials);
}

// ============================================================================
// Staircase Engine
// ============================================================================

/** Dynamics-specific adapter over the shared 1-up/1-down implementation. */
export class StaircaseEngine implements ProgressionEngine {
  readonly moduleId = 'dynamics';
  private inner: SharedStaircaseEngine;

  constructor(state?: EngineState) {
    this.inner = new SharedStaircaseEngine('dynamics', {}, state);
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
    return new StaircaseEngine(state);
  }
}

export function createStaircaseEngine(state?: EngineState): StaircaseEngine {
  return new StaircaseEngine(state);
}

// ============================================================================
// Module Export
// ============================================================================

export const dynamicsModule: TrainingModule = {
  id: 'dynamics',
  domain: 'dynamics',
  name: 'Dynamics Trainer',
  description: 'Compression, limiting, expansion, gate parameter detection',

  generateExercise(difficulty: DifficultyParams, seed: number): ExerciseInstance {
    return generateDynamicsExercise(difficulty, seed);
  },

  getInteractionModes() {
    return ['adjust', 'choice', 'multiple'] as const;
  },

  createProgressionEngine(): ProgressionEngine {
    return createStaircaseEngine();
  },

  validateResponse(exercise: ExerciseInstance, response: UserResponse): boolean {
    return validateDynamicsResponse(exercise, response);
  },

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    return estimateDynamicsThreshold(history);
  },
};

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
