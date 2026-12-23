/**
 * Spatial Imaging Trainer Module
 */

import type {
  DifficultyParams,
  EngineState,
  ExerciseInstance,
  ProgressionEngine,
  SpatialProcessingParams,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { AFCEngine as SharedAFCEngine, type AFCAlternatives } from '@/progression/afc-engine';
import { mulberry32 } from '@/progression/rng';
import { spatialValuesToProcessing } from './adjust-match';
import { createRovingReferenceTestPairWithProcessing } from '@/audio/exercise-utils';

export * from './adjust-match';

// ============================================================================
// Types
// ============================================================================

export type SpatialExerciseType = 'pan' | 'width' | 'phase' | 'delay' | 'mid-side';

export interface SpatialDifficultyParams extends DifficultyParams {
  pan: number; // -1 to 1 (L to R)
  width: number; // 0 to 1 (mono to wide)
  correlation: number; // -1 to 1 (phase)
  delay: number; // signed ms; negative delays the left channel
  type: SpatialExerciseType;
}

// ============================================================================
// Exercise Generation
// ============================================================================

function difficultyToParams(difficulty: number, seed: number): SpatialDifficultyParams {
  const rng = mulberry32(seed);
  const types: SpatialExerciseType[] = ['pan', 'width', 'phase', 'delay', 'mid-side'];
  const type = types[Math.floor(rng() * types.length)];
  const direction = rng() < 0.5 ? -1 : 1;
  const widthSample = rng();

  // Higher difficulty always moves toward the centered, full-width,
  // correlated, zero-delay reference.
  const panMagnitude = 0.8 - difficulty * 0.6;
  const minimumWidth = 0.5 + difficulty * 0.2;
  const width = Math.min(0.999, minimumWidth + widthSample * (1 - minimumWidth));
  const maximumCorrelationDeviation = 0.3 - difficulty * 0.2;
  const correlationDeviation = maximumCorrelationDeviation;
  const delayMagnitude = 5 - difficulty * 4;

  let pan = 0;
  let generatedWidth = 1;
  let correlation = 1;
  let delay = 0;
  switch (type) {
    case 'pan':
      pan = direction * panMagnitude;
      break;
    case 'width':
      generatedWidth = width;
      break;
    case 'phase':
      correlation = 1 - correlationDeviation;
      break;
    case 'delay':
      delay = direction * delayMagnitude;
      break;
    case 'mid-side':
      generatedWidth = width;
      correlation = 1 - correlationDeviation;
      break;
  }

  return {
    pan: Number(pan.toFixed(3)),
    width: Number(generatedWidth.toFixed(3)),
    correlation: Number(correlation.toFixed(3)),
    delay: Number(delay.toFixed(2)),
    type,
  };
}

function getPerceptualDescription(params: SpatialDifficultyParams): string {
  const { pan, width, correlation, delay, type } = params;

  switch (type) {
    case 'pan':
      return `${Math.abs(pan).toFixed(2)} off-center ${pan > 0 ? 'right' : 'left'}`;
    case 'width':
      return `narrow stereo (width=${width.toFixed(2)})`;
    case 'phase':
      return `decorrelated (corr=${correlation.toFixed(2)})`;
    case 'delay':
      return `${Math.abs(delay).toFixed(1)}ms inter-channel delay (${delay < 0 ? 'right' : 'left'} leads)`;
    case 'mid-side':
      return `mid/side: narrow stereo (width=${width.toFixed(2)}), decorrelated (corr=${correlation.toFixed(2)})`;
  }
}

export function generateSpatialExercise(
  difficultyParams: DifficultyParams,
  seed: number
): ExerciseInstance {
  const requestedLevel = difficultyParams.level;
  const level = typeof requestedLevel === 'number' ? Math.min(1, Math.max(0, requestedLevel)) : 0.5;
  const params = difficultyToParams(level, seed);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctInterval = 1 + Math.floor(answerRng() * 3);
  const correctAnswer = answerRng() < 0.5 ? 'A' : 'B';

  const referenceParams: SpatialProcessingParams = {
    pan: 0,
    width: 1,
    correlation: 1,
    delayTime: 0,
    delayChannel: 'right',
  };

  // Roving reference: different seeds for reference and test
  const { reference, test } = createRovingReferenceTestPairWithProcessing(
    seed,
    (s) => ({ type: 'noise' as const, color: 'pink' as const, duration: 2, seed: s }),
    [{ type: 'spatial', params: referenceParams }],
    (s) => ({ type: 'noise' as const, color: 'pink' as const, duration: 2, seed: s }),
    [{ type: 'spatial', params: spatialValuesToProcessing(params) }]
  );

  return {
    id: `spatial:${level.toFixed(3)}:${seed}`,
    moduleId: 'spatial',
    seed,
    difficulty: params,
    reference,
    test,
    correctAnswer,
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '3.0.0',
      correctInterval,
      nAFC: 3,
      perceptualParams: { description: getPerceptualDescription(params), ...params },
    },
  };
}

// ============================================================================
// Validators
// ============================================================================

export function validateSpatialResponse(
  exercise: ExerciseInstance,
  response: UserResponse
): boolean {
  switch (response.type) {
    case 'ab-choice':
      return response.choice === exercise.correctAnswer;
    case 'forced-choice':
      return (
        Number.isInteger(response.interval) &&
        response.interval >= 1 &&
        response.interval <= 3 &&
        response.interval === exercise.metadata.correctInterval
      );
    case 'multiple-choice':
    case 'mix-identification':
      return false;
    case 'adjust-match': {
      const target = exercise.metadata.perceptualParams as Partial<SpatialDifficultyParams>;
      const guess = response.params;
      const ranges = {
        pan: [-1, 1],
        width: [0, 1],
        correlation: [-1, 1],
        delay: [-5, 5],
      } as const;
      for (const [key, [minimum, maximum]] of Object.entries(ranges)) {
        const value = guess[key];
        if (
          value !== undefined &&
          (!Number.isFinite(value) || value < minimum || value > maximum)
        ) {
          return false;
        }
      }

      const matches = (
        key: keyof typeof ranges,
        tolerance: (targetValue: number) => number
      ): boolean => {
        const targetValue = target[key];
        const guessValue = guess[key];
        return (
          typeof targetValue === 'number' &&
          Number.isFinite(targetValue) &&
          typeof guessValue === 'number' &&
          Number.isFinite(guessValue) &&
          Math.abs(guessValue - targetValue) <= tolerance(targetValue)
        );
      };
      const panMatches = () => matches('pan', (value) => Math.max(0.05, Math.abs(value) * 0.2));
      const widthMatches = () =>
        matches('width', (value) => Math.max(0.04, Math.abs(1 - value) * 0.25));
      const correlationMatches = () =>
        matches('correlation', (value) => Math.max(0.04, Math.abs(1 - value) * 0.25));
      const delayMatches = () => matches('delay', (value) => Math.max(0.35, Math.abs(value) * 0.2));

      switch (target.type) {
        case 'pan':
          return panMatches();
        case 'width':
          return widthMatches();
        case 'phase':
          return correlationMatches();
        case 'delay':
          return delayMatches();
        case 'mid-side':
          return widthMatches() && correlationMatches();
        default:
          return false;
      }
    }
  }
}

// ============================================================================
// Threshold Estimation (AFC Engine)
// ============================================================================

/** Estimate the listener's normalized spatial-difficulty threshold across exercise types. */
export function estimateSpatialThreshold(trials: Trial[]): ThresholdEstimate {
  return new SharedAFCEngine('spatial', { nAFC: 3 }).estimateThreshold(trials);
}

// ============================================================================
// AFC Engine (2AFC/3AFC)
// ============================================================================

/** Spatial-specific adapter over the shared adaptive AFC/MLE implementation. */
export class AFCEngine implements ProgressionEngine {
  readonly moduleId = 'spatial';
  private inner: SharedAFCEngine;

  constructor(afcType: AFCAlternatives = 3, state?: EngineState) {
    this.inner = new SharedAFCEngine('spatial', { nAFC: afcType }, state);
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
    return new AFCEngine(state.nAFC === 2 ? 2 : 3, state);
  }
}

export function createAFCEngine(afcType: AFCAlternatives = 3): AFCEngine {
  return new AFCEngine(afcType);
}

// ============================================================================
// Module Export
// ============================================================================

export const spatialModule: TrainingModule = {
  id: 'spatial',
  domain: 'spatial',
  name: 'Spatial Imaging',
  description: 'Panning resolution, stereo width, phase correlation, mid-side',

  generateExercise(difficulty: DifficultyParams, seed: number): ExerciseInstance {
    return generateSpatialExercise(difficulty, seed);
  },

  getInteractionModes() {
    return ['ab', 'afc', 'adjust'] as const;
  },

  createProgressionEngine(): ProgressionEngine {
    return createAFCEngine(3);
  },

  validateResponse(exercise: ExerciseInstance, response: UserResponse): boolean {
    return validateSpatialResponse(exercise, response);
  },

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    return estimateSpatialThreshold(history);
  },
};
