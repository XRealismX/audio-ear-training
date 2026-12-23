/** Distortion & Saturation Trainer — harmonic waveshaping discrimination. */

import type {
  DifficultyParams,
  DistortionParams,
  DistortionType,
  ExerciseInstance,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { AFCEngine } from '@/progression/afc-engine';
import { mulberry32 } from '@/progression/rng';
import { createRovingReferenceTestPairWithProcessing } from '@/audio/exercise-utils';

export const DISTORTION_TYPES = [
  'tube',
  'tape',
  'fuzz',
  'bitcrush',
] as const satisfies readonly DistortionType[];

export interface DistortionDifficultyParams extends DifficultyParams {
  drive: number; // 0-100
  type: (typeof DISTORTION_TYPES)[number];
  tone: number; // 0-1
  mix: number; // 0-1
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const round = (value: number, places = 3) => Number(value.toFixed(places));

function difficultyToParams(level: number, seed: number): DistortionDifficultyParams {
  const rng = mulberry32(seed);
  return {
    drive: round(85 - level * 65 + rng() * 15, 1),
    type: DISTORTION_TYPES[Math.floor(rng() * DISTORTION_TYPES.length)],
    tone: round(0.15 + rng() * 0.8),
    mix: round(0.35 + rng() * (0.65 - level * 0.25)),
  };
}

function describe(params: DistortionDifficultyParams): string {
  const intensity = params.drive < 35 ? 'subtle' : params.drive < 70 ? 'moderate' : 'heavy';
  const character = {
    tube: 'even/odd tube harmonics',
    tape: 'soft tape saturation',
    fuzz: 'aggressive fuzz clipping',
    bitcrush: 'quantized bitcrush aliasing',
  }[params.type];
  return `${intensity} ${params.type} (${params.drive.toFixed(1)} drive): ${character}, ${Math.round(params.tone * 100)}% tone, ${Math.round(params.mix * 100)}% wet`;
}

export function distortionProcessingParams(params: DistortionDifficultyParams): DistortionParams {
  return {
    type: params.type,
    drive: params.drive,
    tone: params.tone,
    level: 0.8,
    mix: params.mix,
  };
}

export function generateDistortionExercise(
  difficulty: DifficultyParams,
  seed: number
): ExerciseInstance {
  const level = clamp(typeof difficulty.level === 'number' ? difficulty.level : 0.5);
  const params = difficultyToParams(level, seed);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctInterval = answerRng() < 0.5 ? 1 : 2;

  // Roving reference: different seeds for reference and test
  // Note: oscillator uses seed for phase initialization
  const oscillatorFreq = 110 + answerRng() * 110;
  const { reference, test } = createRovingReferenceTestPairWithProcessing(
    seed,
    (s) => ({
      type: 'oscillator' as const,
      params: { type: 'sawtooth' as const, frequency: oscillatorFreq },
      duration: 2,
      seed: s,
      timbre: 'piano',
    }),
    [],
    (s) => ({
      type: 'oscillator' as const,
      params: { type: 'sawtooth' as const, frequency: oscillatorFreq },
      duration: 2,
      seed: s,
      timbre: 'piano',
    }),
    [{ type: 'distortion' as const, params: distortionProcessingParams(params) }]
  );

  return {
    id: `distortion:${level.toFixed(3)}:${seed}`,
    moduleId: 'distortion',
    seed,
    difficulty: params,
    reference,
    test,
    correctAnswer: correctInterval === 1 ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '2.0.0',
      correctInterval,
      typeOptions: [...DISTORTION_TYPES],
      perceptualParams: { description: describe(params), ...params },
    },
  };
}

export function validateDistortionResponse(
  exercise: ExerciseInstance,
  response: UserResponse
): boolean {
  if (response.type === 'ab-choice') return response.choice === exercise.correctAnswer;
  if (response.type === 'forced-choice') {
    return (
      (response.interval === 1 || response.interval === 2) &&
      response.interval === exercise.metadata.correctInterval
    );
  }
  if (response.type !== 'adjust-match') return false;
  const target = exercise.metadata.perceptualParams as DistortionDifficultyParams;
  const guess = response.params;
  if (
    !Number.isFinite(guess.drive) ||
    guess.drive < 0 ||
    guess.drive > 100 ||
    !Number.isFinite(guess.tone) ||
    guess.tone < 0 ||
    guess.tone > 1 ||
    !Number.isFinite(guess.mix) ||
    guess.mix < 0 ||
    guess.mix > 1 ||
    !Number.isInteger(guess.typeIndex) ||
    guess.typeIndex < 0 ||
    guess.typeIndex >= DISTORTION_TYPES.length
  ) {
    return false;
  }
  return (
    DISTORTION_TYPES[guess.typeIndex] === target.type &&
    Math.abs(guess.drive - target.drive) <= Math.max(5, target.drive * 0.15) &&
    Math.abs(guess.tone - target.tone) <= 0.08 &&
    Math.abs(guess.mix - target.mix) <= 0.08
  );
}

export const distortionModule: TrainingModule = {
  id: 'distortion',
  domain: 'spectral',
  name: 'Distortion & Saturation Trainer',
  description: 'Tube, tape, fuzz, and bitcrush drive, tone, and parallel mix',
  generateExercise: generateDistortionExercise,
  getInteractionModes: () => ['ab', 'choice', 'adjust'],
  createProgressionEngine: () => new AFCEngine('distortion', { nAFC: 2 }),
  validateResponse: validateDistortionResponse,
  estimateThreshold: (history: Trial[]): ThresholdEstimate =>
    new AFCEngine('distortion', { nAFC: 2 }).estimateThreshold(history),
};
