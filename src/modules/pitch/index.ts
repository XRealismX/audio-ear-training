/** Pitch & Tuning Trainer — cents-domain discrimination with three source timbres. */

import type {
  AudioBufferSpec,
  DifficultyParams,
  ExerciseInstance,
  PitchTimbre,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { StaircaseEngine } from '@/progression/staircase-engine';
import { mulberry32 } from '@/progression/rng';

export const PITCH_TIMBRES = ['sine', 'piano', 'voice'] as const satisfies readonly PitchTimbre[];
const REFERENCE_PITCHES = [110, 164.81, 220, 329.63, 440, 660];

export interface PitchDifficultyParams extends DifficultyParams {
  centsDeviation: number;
  referencePitch: number;
  timbre: PitchTimbre;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));
const round = (value: number, places = 2) => Number(value.toFixed(places));

function difficultyToParams(level: number, seed: number): PitchDifficultyParams {
  const rng = mulberry32(seed);
  const direction = rng() < 0.5 ? -1 : 1;
  const magnitude = 50 - level * 45 + rng() * 5;
  return {
    centsDeviation: round(direction * magnitude, 1),
    referencePitch: REFERENCE_PITCHES[Math.floor(rng() * REFERENCE_PITCHES.length)],
    timbre: PITCH_TIMBRES[Math.floor(rng() * PITCH_TIMBRES.length)],
  };
}

function describe(params: PitchDifficultyParams): string {
  const direction = params.centsDeviation < 0 ? 'flat' : 'sharp';
  return `${params.timbre} source at ${params.referencePitch.toFixed(2)} Hz, ${Math.abs(params.centsDeviation).toFixed(1)} cents ${direction}`;
}

export function generatePitchExercise(
  difficulty: DifficultyParams,
  seed: number
): ExerciseInstance {
  const level = clamp(typeof difficulty.level === 'number' ? difficulty.level : 0.5);
  const params = difficultyToParams(level, seed);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctInterval = answerRng() < 0.5 ? 1 : 2;
  const makeGenerator = (detune: number): AudioBufferSpec['generator'] => ({
    type: 'oscillator',
    params: { type: 'sine', frequency: params.referencePitch, detune },
    duration: 1.8,
    seed,
    timbre: params.timbre,
  });
  return {
    id: `pitch:${level.toFixed(3)}:${seed}`,
    moduleId: 'pitch',
    seed,
    difficulty: params,
    reference: { generator: makeGenerator(0), processingChain: [] },
    test: { generator: makeGenerator(params.centsDeviation), processingChain: [] },
    correctAnswer: correctInterval === 1 ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '1.0.0',
      correctInterval,
      timbreOptions: [...PITCH_TIMBRES],
      perceptualParams: { description: describe(params), ...params },
    },
  };
}

export function validatePitchResponse(exercise: ExerciseInstance, response: UserResponse): boolean {
  if (response.type === 'ab-choice') return response.choice === exercise.correctAnswer;
  if (response.type === 'forced-choice') {
    return (
      (response.interval === 1 || response.interval === 2) &&
      response.interval === exercise.metadata.correctInterval
    );
  }
  if (response.type !== 'adjust-match') return false;
  const target = exercise.metadata.perceptualParams as PitchDifficultyParams;
  const guess = response.params.centsDeviation;
  return (
    Number.isFinite(guess) &&
    guess >= -60 &&
    guess <= 60 &&
    Math.abs(guess - target.centsDeviation) <= Math.max(1.5, Math.abs(target.centsDeviation) * 0.12)
  );
}

export const pitchModule: TrainingModule = {
  id: 'pitch',
  domain: 'pitch',
  name: 'Pitch & Tuning Trainer',
  description: 'Cents deviation and reference tuning with sine, piano, and voice sources',
  generateExercise: generatePitchExercise,
  getInteractionModes: () => ['ab', 'adjust', 'choice'],
  createProgressionEngine: () => new StaircaseEngine('pitch'),
  validateResponse: validatePitchResponse,
  estimateThreshold: (history: Trial[]): ThresholdEstimate =>
    new StaircaseEngine('pitch').estimateThreshold(history),
};
