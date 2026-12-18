/**
 * Level & Loudness Trainer Module
 */

import type {
  AudioBufferSpec,
  DifficultyParams,
  EngineState,
  ExerciseInstance,
  LevelProcessingParams,
  ProgressionEngine,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { StaircaseEngine as SharedStaircaseEngine } from '@/progression/staircase-engine';
import { mulberry32 } from '@/progression/rng';

export * from './adjust-match';

// ============================================================================
// Types
// ============================================================================

export type LevelExerciseType = 'match' | 'gain-stage' | 'peak' | 'crest';

export interface LevelDifficultyParams extends DifficultyParams {
  targetLUFS: number;
  referenceLUFS: number;
  crestFactor: number; // True peak minus integrated loudness, in dB
  truePeak: number; // dBTP
  type: LevelExerciseType;
}

// ============================================================================
// Exercise Generation
// ============================================================================

const round1 = (value: number) => Number(value.toFixed(1));
const clamp = (value: number, minimum: number, maximum: number) =>
  Math.min(maximum, Math.max(minimum, value));
const loudnessDifferenceForLevel = (level: number) => 4 - clamp(level, 0, 1) * 3.5;

interface GeneratedLevelParams extends LevelDifficultyParams {
  referenceTruePeak: number;
  referenceCrestFactor: number;
}

function randomTruePeak(loudness: number, rng: () => number): number {
  const minimum = Math.max(-3, loudness + 8);
  const maximum = Math.min(-0.5, loudness + 20);
  return round1(minimum + rng() * (maximum - minimum));
}

function difficultyToParams(difficulty: number, seed: number): GeneratedLevelParams {
  const level = Number.isFinite(difficulty) ? clamp(difficulty, 0, 1) : 0.5;
  const rng = mulberry32(seed);
  const types: LevelExerciseType[] = ['match', 'gain-stage', 'peak', 'crest'];
  const type = types[Math.floor(rng() * types.length)];
  const direction = rng() < 0.5 ? -1 : 1;

  let referenceLUFS: number;
  let targetLUFS: number;
  let referenceTruePeak: number;
  let truePeak: number;
  let referenceCrestFactor: number;
  let crestFactor: number;

  if (type === 'match' || type === 'gain-stage') {
    const magnitude = round1(loudnessDifferenceForLevel(level));
    const difference = direction * magnitude;
    const minimumReference = -22.9 - Math.min(0, difference);
    const maximumReference = -13.1 - Math.max(0, difference);
    referenceLUFS = round1(minimumReference + rng() * (maximumReference - minimumReference));
    targetLUFS = round1(referenceLUFS + difference);
    referenceTruePeak = randomTruePeak(referenceLUFS, rng);
    truePeak = randomTruePeak(targetLUFS, rng);
  } else if (type === 'peak') {
    referenceLUFS = round1(-20 + rng() * 6);
    targetLUFS = referenceLUFS;
    const difference = direction * round1(2.5 - level * 2);
    const minimumReference = -3 - Math.min(0, difference);
    const maximumReference = -0.5 - Math.max(0, difference);
    referenceTruePeak = round1(minimumReference + rng() * (maximumReference - minimumReference));
    truePeak = round1(referenceTruePeak + difference);
  } else {
    referenceLUFS = round1(-20 + rng() * 6);
    targetLUFS = referenceLUFS;
    const minimumCrest = Math.max(8, -3 - referenceLUFS);
    const maximumCrest = Math.min(20, -0.5 - referenceLUFS);
    const difference = direction * Math.min(6 - level * 5, maximumCrest - minimumCrest);
    const minimumReference = minimumCrest - Math.min(0, difference);
    const maximumReference = maximumCrest - Math.max(0, difference);
    referenceCrestFactor = round1(minimumReference + rng() * (maximumReference - minimumReference));
    crestFactor = round1(referenceCrestFactor + difference);
    referenceTruePeak = round1(referenceLUFS + referenceCrestFactor);
    truePeak = round1(targetLUFS + crestFactor);
    return {
      targetLUFS,
      referenceLUFS,
      truePeak,
      referenceTruePeak,
      crestFactor,
      referenceCrestFactor,
      type,
    };
  }

  referenceCrestFactor = round1(referenceTruePeak - referenceLUFS);
  crestFactor = round1(truePeak - targetLUFS);
  return {
    targetLUFS,
    referenceLUFS,
    truePeak,
    referenceTruePeak,
    crestFactor,
    referenceCrestFactor,
    type,
  };
}

function getPerceptualDescription(params: LevelDifficultyParams): string {
  const { targetLUFS, referenceLUFS, crestFactor, truePeak, type } = params;
  const difference = targetLUFS - referenceLUFS;

  switch (type) {
    case 'match':
    case 'gain-stage':
      return `${Math.abs(difference).toFixed(1)} LU ${difference > 0 ? 'louder' : 'quieter'} (${referenceLUFS.toFixed(1)} → ${targetLUFS.toFixed(1)} LUFS)`;
    case 'peak':
      return `True peak ${truePeak.toFixed(1)} dBTP`;
    case 'crest':
      return `Crest factor ${crestFactor.toFixed(1)} dB`;
  }
}

export function generateLevelExercise(
  difficultyParams: DifficultyParams,
  seed: number
): ExerciseInstance {
  const requestedLevel = difficultyParams.level;
  const level = typeof requestedLevel === 'number' ? clamp(requestedLevel, 0, 1) : 0.5;
  const params = difficultyToParams(level, seed);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const testInterval = answerRng() < 0.5 ? 1 : 2;
  const comparison =
    params.type === 'peak'
      ? 'higher-peak'
      : params.type === 'crest'
        ? 'higher-crest'
        : answerRng() < 0.5
          ? 'louder'
          : 'quieter';
  const testWins =
    comparison === 'higher-peak'
      ? params.truePeak > params.referenceTruePeak
      : comparison === 'higher-crest'
        ? params.crestFactor > params.referenceCrestFactor
        : comparison === 'quieter'
          ? params.targetLUFS < params.referenceLUFS
          : params.targetLUFS > params.referenceLUFS;
  const correctInterval = testWins ? testInterval : 3 - testInterval;
  const generator: AudioBufferSpec['generator'] = {
    type: 'noise',
    color: 'pink',
    duration: 3,
    seed,
  };
  const referenceProcessing: LevelProcessingParams = {
    targetLUFS: params.referenceLUFS,
    truePeak: params.referenceTruePeak,
    crestFactor: params.referenceCrestFactor,
  };
  const testProcessing: LevelProcessingParams = {
    targetLUFS: params.targetLUFS,
    truePeak: params.truePeak,
    crestFactor: params.crestFactor,
  };

  return {
    id: `level:${level.toFixed(3)}:${seed}`,
    moduleId: 'level',
    seed,
    difficulty: {
      targetLUFS: params.targetLUFS,
      referenceLUFS: params.referenceLUFS,
      crestFactor: params.crestFactor,
      truePeak: params.truePeak,
      type: params.type,
    },
    reference: { generator, processingChain: [{ type: 'level', params: referenceProcessing }] },
    test: { generator, processingChain: [{ type: 'level', params: testProcessing }] },
    correctAnswer: correctInterval === 1 ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '2.1.0',
      correctInterval,
      testInterval,
      comparison,
      referenceTruePeak: params.referenceTruePeak,
      referenceCrestFactor: params.referenceCrestFactor,
      perceptualParams: { description: getPerceptualDescription(params), ...params },
    },
  };
}

// ============================================================================
// Validators
// ============================================================================

export function validateLevelResponse(exercise: ExerciseInstance, response: UserResponse): boolean {
  switch (response.type) {
    case 'ab-choice':
      return response.choice === exercise.correctAnswer;
    case 'forced-choice':
      return (
        Number.isInteger(response.interval) &&
        (response.interval === 1 || response.interval === 2) &&
        response.interval === exercise.metadata.correctInterval
      );
    case 'multiple-choice':
    case 'mix-identification':
      return false;
    case 'adjust-match': {
      const target = exercise.metadata.perceptualParams as Partial<GeneratedLevelParams>;
      const matches = (
        guess: number | undefined,
        targetValue: number | undefined,
        tolerance: number
      ) =>
        typeof guess === 'number' &&
        Number.isFinite(guess) &&
        typeof targetValue === 'number' &&
        Number.isFinite(targetValue) &&
        Math.abs(guess - targetValue) <= tolerance + 1e-9;

      switch (target.type) {
        case 'match':
        case 'gain-stage':
          return (
            typeof target.targetLUFS === 'number' &&
            typeof target.referenceLUFS === 'number' &&
            matches(response.params.gainDb, target.targetLUFS - target.referenceLUFS, 0.5)
          );
        case 'peak':
          return matches(response.params.truePeak, target.truePeak, 0.3);
        case 'crest':
          return matches(response.params.crestFactor, target.crestFactor, 0.5);
        default:
          return false;
      }
    }
  }
}

// ============================================================================
// Threshold Estimation
// ============================================================================

function toLevelThreshold(estimate: ThresholdEstimate): ThresholdEstimate {
  return {
    ...estimate,
    value: loudnessDifferenceForLevel(estimate.value),
    standardError: estimate.standardError * 3.5,
  };
}

export function estimateLevelThreshold(trials: Trial[]): ThresholdEstimate {
  return toLevelThreshold(new SharedStaircaseEngine('level').estimateThreshold(trials));
}

// ============================================================================
// Staircase Engine
// ============================================================================

/** Level-specific adapter over the shared 1-up/1-down implementation. */
export class LevelStaircaseEngine implements ProgressionEngine {
  readonly moduleId = 'level';
  private inner: SharedStaircaseEngine;

  constructor(state?: EngineState) {
    this.inner = new SharedStaircaseEngine('level', {}, state);
  }

  nextDifficulty(history: Trial[]): DifficultyParams {
    return this.inner.nextDifficulty(history);
  }

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    return toLevelThreshold(this.inner.estimateThreshold(history));
  }

  shouldAdvanceModule(history: Trial[]): boolean {
    return this.inner.shouldAdvanceModule(history);
  }

  serialize(): EngineState {
    return this.inner.serialize();
  }

  deserialize(state: EngineState): ProgressionEngine {
    return new LevelStaircaseEngine(state);
  }
}

export function createLevelStaircaseEngine(state?: EngineState): LevelStaircaseEngine {
  return new LevelStaircaseEngine(state);
}

// ============================================================================
// Module Export
// ============================================================================

export const levelModule: TrainingModule = {
  id: 'level',
  domain: 'level',
  name: 'Level & Loudness',
  description: 'LUFS matching, gain staging, true peak, K-system',

  generateExercise(difficulty: DifficultyParams, seed: number): ExerciseInstance {
    return generateLevelExercise(difficulty, seed);
  },
  getInteractionModes() {
    return ['adjust', 'ab', 'choice'] as const;
  },
  createProgressionEngine(): ProgressionEngine {
    return createLevelStaircaseEngine();
  },
  validateResponse(exercise: ExerciseInstance, response: UserResponse): boolean {
    return validateLevelResponse(exercise, response);
  },
  estimateThreshold(history: Trial[]): ThresholdEstimate {
    return estimateLevelThreshold(history);
  },
};
