/** Timbre & Source ID Trainer — categorical source recognition with FSRS review. */

import type {
  AudioBufferSpec,
  DifficultyParams,
  ExerciseInstance,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { FSRSEngine } from '@/progression/fsrs-engine';
import { mulberry32 } from '@/progression/rng';
import {
  TIMBRE_CATEGORIES,
  TIMBRE_CATEGORY_LABELS,
  TIMBRE_SIMILARITY_LADDERS,
  TIMBRE_SOURCES,
  type TimbreSource,
} from './sources';

export { TIMBRE_CATEGORIES, TIMBRE_CATEGORY_LABELS, TIMBRE_SIMILARITY_LADDERS, TIMBRE_SOURCES };
export type { TimbreSource };

const clamp = (value: number) => Math.min(1, Math.max(0, value));

function shuffledOptions(
  sources: readonly TimbreSource[],
  target: TimbreSource,
  rng: () => number
) {
  const options = sources.map((source) => source.label);
  let correctIndex = sources.findIndex((source) => source.itemId === target.itemId);
  for (let index = options.length - 1; index > 0; index--) {
    const other = Math.floor(rng() * (index + 1));
    [options[index], options[other]] = [options[other], options[index]];
    if (correctIndex === index) correctIndex = other;
    else if (correctIndex === other) correctIndex = index;
  }
  return { options, correctIndex };
}

export function generateTimbreExercise(
  difficulty: DifficultyParams,
  seed: number
): ExerciseInstance {
  const level = clamp(typeof difficulty.level === 'number' ? difficulty.level : 0.5);
  const rng = mulberry32(seed);
  const requested = TIMBRE_SOURCES.find((source) => source.itemId === difficulty.itemId);
  const target = requested ?? TIMBRE_SOURCES[Math.floor(rng() * TIMBRE_SOURCES.length)];
  const categorySources = TIMBRE_SOURCES.filter((source) => source.category === target.category);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const multipleChoice = shuffledOptions(categorySources, target, answerRng);
  const abMatch = answerRng() < 0.5;
  const distractor = categorySources.find((source) => source.itemId !== target.itemId)!;
  const variation = 0.15 + answerRng() * (0.75 - level * 0.35);
  const stem = (source: TimbreSource, sourceVariation: number): AudioBufferSpec['generator'] => ({
    type: 'stem',
    stemId: source.stemId,
    category: source.category,
    duration: 1.8,
    seed,
    variation: sourceVariation,
  });
  return {
    id: `timbre:${level.toFixed(3)}:${seed}`,
    moduleId: 'timbre',
    seed,
    difficulty: {
      level,
      category: target.category,
      itemId: target.itemId,
    },
    reference: { generator: stem(target, variation), processingChain: [] },
    test: {
      generator: stem(abMatch ? target : distractor, abMatch ? 1 - variation : variation),
      processingChain: [],
    },
    correctAnswer: abMatch ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '1.0.0',
      abMatch,
      correctIndex: multipleChoice.correctIndex,
      multipleChoice: {
        category: target.category,
        parameter: TIMBRE_CATEGORY_LABELS[target.category],
        options: multipleChoice.options,
      },
      sourceItemId: target.itemId,
      perceptualParams: {
        description: `${TIMBRE_CATEGORY_LABELS[target.category]}: ${target.label}`,
        category: target.category,
        itemId: target.itemId,
        label: target.label,
      },
    },
  };
}

export function validateTimbreResponse(
  exercise: ExerciseInstance,
  response: UserResponse
): boolean {
  if (response.type === 'ab-choice') return response.choice === exercise.correctAnswer;
  if (response.type === 'multiple-choice') {
    return (
      Number.isInteger(response.index) &&
      response.index >= 0 &&
      response.index < 4 &&
      response.index === exercise.metadata.correctIndex
    );
  }
  return false;
}

export const timbreModule: TrainingModule = {
  id: 'timbre',
  domain: 'timbre',
  name: 'Timbre & Source ID Trainer',
  description: 'Microphone placement, amp models, synth patches, and instrument recognition',
  generateExercise: generateTimbreExercise,
  getInteractionModes: () => ['multiple', 'ab'],
  createProgressionEngine: () =>
    new FSRSEngine('timbre', { itemPool: TIMBRE_SOURCES.map((source) => source.itemId) }),
  validateResponse: validateTimbreResponse,
  estimateThreshold: (history: Trial[]): ThresholdEstimate =>
    new FSRSEngine('timbre').estimateThreshold(history),
};
