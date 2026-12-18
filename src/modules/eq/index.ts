/**
 * EQ Trainer Module
 */

export * from './exercise-generators';
export * from './progression-engine';
export * from './adjust-match';

import type {
  TrainingModule,
  DifficultyParams,
  ExerciseInstance,
  Trial,
  ThresholdEstimate,
  ProgressionEngine,
  UserResponse,
} from '@/audio/types';
import {
  generateEQExercise,
  validateABResponse,
  validateAdjustMatchResponse,
  validateMultipleChoiceResponse,
  validate2AFCResponse,
  estimateEQThreshold,
} from './exercise-generators';
import { QUESTEngine, createQUESTEngine } from './progression-engine';

export const eqModule: TrainingModule = {
  id: 'eq',
  domain: 'frequency',
  name: 'EQ Trainer',
  description: 'Parametric EQ matching, frequency identification, Q factor discrimination',

  generateExercise(difficulty: DifficultyParams, seed: number): ExerciseInstance {
    return generateEQExercise(difficulty, seed);
  },

  getInteractionModes() {
    return ['ab', 'adjust', 'choice'] as const;
  },

  createProgressionEngine(): ProgressionEngine {
    return createQUESTEngine();
  },

  validateResponse(exercise: ExerciseInstance, response: UserResponse): boolean {
    switch (response.type) {
      case 'ab-choice':
        return validateABResponse(exercise, response);
      case 'adjust-match':
        return validateAdjustMatchResponse(exercise, response);
      case 'multiple-choice':
        return validateMultipleChoiceResponse(exercise, response);
      case 'forced-choice':
        return validate2AFCResponse(exercise, response);
      default:
        return false;
    }
  },

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    return estimateEQThreshold(history);
  },
};

export { QUESTEngine, createQUESTEngine };
