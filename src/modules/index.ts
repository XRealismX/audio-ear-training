/**
 * Training Modules — Public API
 */

export * from './eq';
export * from './dynamics';
export * from './spatial';
export * from './level';
export * from './reverb';
export * from './delay';
export * from './distortion';
export * from './pitch';
export * from './timbre';
export * from './mix-balance';
export * from './registry';

// Re-export types
export type {
  TrainingModule,
  ExerciseInstance,
  DifficultyParams,
  UserResponse,
  Trial,
  ThresholdEstimate,
  ModuleProgress,
  ModuleRecommendation,
  TrainingDomain,
} from '@/audio/types';
