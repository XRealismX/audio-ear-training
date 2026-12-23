/** Reverb & Space Trainer — deterministic synthetic-room exercises. */

import type {
  DifficultyParams,
  ExerciseInstance,
  ProgressionEngine,
  ReverbParams,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { QuestEngine } from '@/progression/quest-engine';
import { mulberry32 } from '@/progression/rng';
import { createRovingReferenceTestPairWithProcessing } from '@/audio/exercise-utils';

export interface ReverbDifficultyParams extends DifficultyParams {
  decayTime: number; // seconds
  preDelay: number; // milliseconds
  roomSize: number; // 0-1
  damping: number; // 0-1
  earlyReflectionLevel: number; // 0-1
}

const clampLevel = (value: number) => Math.min(1, Math.max(0, value));
const round = (value: number, places = 3) => Number(value.toFixed(places));

export function reverbProcessingParams(params: ReverbDifficultyParams, seed: number): ReverbParams {
  return {
    decayTime: params.decayTime,
    preDelay: params.preDelay / 1000,
    roomSize: params.roomSize,
    damping: params.damping,
    earlyReflectionLevel: params.earlyReflectionLevel,
    wetLevel: 0.65,
    dryLevel: 0.75,
    seed,
  };
}

function difficultyToParams(level: number, seed: number): ReverbDifficultyParams {
  const rng = mulberry32(seed);
  const roomSize = round(0.2 + rng() * 0.8);
  const preDelay = round(5 + rng() * 95, 1);
  const damping = round(0.15 + rng() * 0.8);
  return {
    decayTime: round(4 - level * 3 + rng() * 0.4, 2),
    preDelay,
    roomSize,
    damping,
    earlyReflectionLevel: round(0.85 - level * 0.65),
  };
}

function describe(params: ReverbDifficultyParams): string {
  const room =
    params.roomSize < 0.4 ? 'small room' : params.roomSize < 0.75 ? 'medium room' : 'large hall';
  return `${room}: ${params.decayTime.toFixed(2)} s decay, ${params.preDelay.toFixed(1)} ms pre-delay, ${Math.round(params.damping * 100)}% damping, ${Math.round(params.earlyReflectionLevel * 100)}% early reflections`;
}

export function generateReverbExercise(
  difficulty: DifficultyParams,
  seed: number
): ExerciseInstance {
  const level = clampLevel(typeof difficulty.level === 'number' ? difficulty.level : 0.5);
  const params = difficultyToParams(level, seed);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctInterval = answerRng() < 0.5 ? 1 : 2;

  // Roving reference: different seeds for reference and test
  const { reference, test } = createRovingReferenceTestPairWithProcessing(
    seed,
    (s) => ({
      type: 'noise' as const,
      color: 'pink' as const,
      duration: 2,
      seed: s,
      bursts: { interval: 0.5, duration: 0.12, attack: 0.003, release: 0.04 },
    }),
    [],
    (s) => ({
      type: 'noise' as const,
      color: 'pink' as const,
      duration: 2,
      seed: s,
      bursts: { interval: 0.5, duration: 0.12, attack: 0.003, release: 0.04 },
    }),
    [{ type: 'reverb' as const, params: reverbProcessingParams(params, seed ^ 0x5555) }]
  );

  return {
    id: `reverb:${level.toFixed(3)}:${seed}`,
    moduleId: 'reverb',
    seed,
    difficulty: params,
    reference,
    test,
    correctAnswer: correctInterval === 1 ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '2.0.0',
      correctInterval,
      irBased: true,
      perceptualParams: { description: describe(params), ...params },
    },
  };
}

export function validateReverbResponse(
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

  const target = exercise.metadata.perceptualParams as Partial<ReverbDifficultyParams>;
  const ranges = {
    decayTime: [0.5, 5],
    preDelay: [0, 120],
    roomSize: [0, 1],
    damping: [0, 1],
    earlyReflectionLevel: [0, 1],
  } as const;
  for (const [key, [minimum, maximum]] of Object.entries(ranges)) {
    const guess = response.params[key];
    const expected = target[key as keyof ReverbDifficultyParams];
    if (
      typeof expected !== 'number' ||
      !Number.isFinite(guess) ||
      guess < minimum ||
      guess > maximum
    ) {
      return false;
    }
    const tolerance =
      key === 'decayTime'
        ? Math.max(0.12, expected * 0.15)
        : key === 'preDelay'
          ? Math.max(4, expected * 0.15)
          : key === 'earlyReflectionLevel'
            ? 0.06
            : 0.08;
    if (Math.abs(guess - expected) > tolerance) return false;
  }
  return true;
}

export const reverbModule: TrainingModule = {
  id: 'reverb',
  domain: 'temporal',
  name: 'Reverb & Space Trainer',
  description: 'Decay, pre-delay, room size, damping, and early-reflection discrimination',
  generateExercise: generateReverbExercise,
  getInteractionModes: () => ['ab', 'adjust', 'choice'],
  createProgressionEngine: (): ProgressionEngine => new QuestEngine('reverb'),
  validateResponse: validateReverbResponse,
  estimateThreshold: (history: Trial[]): ThresholdEstimate =>
    new QuestEngine('reverb').estimateThreshold(history),
};
