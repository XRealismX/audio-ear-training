/** Timbre & Source ID Trainer — categorical source recognition with FSRS review. */

import type {
  AudioBufferSpec,
  DifficultyParams,
  ExerciseInstance,
  ThresholdEstimate,
  TimbreCategory,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { FSRSEngine } from '@/progression/fsrs-engine';
import { mulberry32 } from '@/progression/rng';

export const TIMBRE_CATEGORIES = [
  'mic-placement',
  'amp-sim',
  'synth-patch',
  'instrument',
] as const satisfies readonly TimbreCategory[];

interface TimbreSource {
  itemId: string;
  stemId: string;
  label: string;
  category: TimbreCategory;
}

const SOURCE_GROUPS: Record<TimbreCategory, readonly Omit<TimbreSource, 'itemId' | 'category'>[]> =
  {
    'mic-placement': [
      { stemId: 'close-mic', label: 'Close / direct' },
      { stemId: 'off-axis', label: 'Off-axis' },
      { stemId: 'far-room', label: 'Room microphone' },
      { stemId: 'ambient-rear', label: 'Ambient / rear' },
    ],
    'amp-sim': [
      { stemId: 'clean-warm', label: 'Clean tube' },
      { stemId: 'edge-crunch', label: 'Edge-of-breakup crunch' },
      { stemId: 'bright-lead', label: 'High-gain lead' },
      { stemId: 'fuzz-square', label: 'Fuzz' },
    ],
    'synth-patch': [
      { stemId: 'warm-pad', label: 'Warm pad' },
      { stemId: 'soft-pluck', label: 'Pluck' },
      { stemId: 'bright-supersaw', label: 'Supersaw' },
      { stemId: 'bass-square', label: 'Synth bass' },
    ],
    instrument: [
      { stemId: 'instrument-piano', label: 'Piano' },
      { stemId: 'instrument-guitar', label: 'Electric guitar' },
      { stemId: 'instrument-bass', label: 'Bass' },
      { stemId: 'instrument-drums', label: 'Drums' },
    ],
  };

const SOURCES: TimbreSource[] = TIMBRE_CATEGORIES.flatMap((category) =>
  SOURCE_GROUPS[category].map((source) => ({
    ...source,
    category,
    itemId: `${category}:${source.stemId}`,
  }))
);

const CATEGORY_LABELS: Record<TimbreCategory, string> = {
  'mic-placement': 'microphone placement',
  'amp-sim': 'amplifier model',
  'synth-patch': 'synth patch',
  instrument: 'instrument',
};

const clamp = (value: number) => Math.min(1, Math.max(0, value));

function shuffledOptions(sources: TimbreSource[], target: TimbreSource, rng: () => number) {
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
  const requested = SOURCES.find((source) => source.itemId === difficulty.itemId);
  const target = requested ?? SOURCES[Math.floor(rng() * SOURCES.length)];
  const categorySources = SOURCES.filter((source) => source.category === target.category);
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
        parameter: CATEGORY_LABELS[target.category],
        options: multipleChoice.options,
      },
      sourceItemId: target.itemId,
      perceptualParams: {
        description: `${CATEGORY_LABELS[target.category]}: ${target.label}`,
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
  createProgressionEngine: () => new FSRSEngine('timbre'),
  validateResponse: validateTimbreResponse,
  estimateThreshold: (history: Trial[]): ThresholdEstimate =>
    new FSRSEngine('timbre').estimateThreshold(history),
};
