/** Delay & Modulation Trainer — time-based and stereo modulation exercises. */

import type {
  AudioBufferSpec,
  DelayParams,
  DifficultyParams,
  ExerciseInstance,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { QuestEngine } from '@/progression/quest-engine';
import { mulberry32 } from '@/progression/rng';

export interface DelayDifficultyParams extends DifficultyParams {
  delayTime: number; // milliseconds
  feedback: number; // 0-1
  modulationRate: number; // Hz
  modulationDepth: number; // milliseconds
  stereoSpread: number; // additional right-channel delay in milliseconds
}

export type DelayQuestionParameter = keyof Pick<
  DelayDifficultyParams,
  'delayTime' | 'feedback' | 'modulationRate' | 'modulationDepth' | 'stereoSpread'
>;

const PARAMETERS: DelayQuestionParameter[] = [
  'delayTime',
  'feedback',
  'modulationRate',
  'modulationDepth',
  'stereoSpread',
];
const RANGES: Record<DelayQuestionParameter, readonly [number, number]> = {
  delayTime: [20, 650],
  feedback: [0, 0.85],
  modulationRate: [0, 12],
  modulationDepth: [0, 50],
  stereoSpread: [0, 80],
};

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const round = (value: number, places = 3) => Number(value.toFixed(places));

function difficultyToParams(level: number, seed: number): DelayDifficultyParams {
  const rng = mulberry32(seed);
  return {
    delayTime: round(500 - level * 400 + rng() * 60, 1),
    feedback: round(0.12 + rng() * (0.65 - level * 0.2)),
    modulationRate: round(0.15 + rng() * (1.5 + level * 5), 2),
    modulationDepth: round(30 - level * 25 + rng() * 5, 1),
    stereoSpread: round(45 - level * 35 + rng() * 10, 1),
  };
}

function describe(params: DelayDifficultyParams): string {
  const character =
    params.modulationRate < 1
      ? 'slow chorus'
      : params.modulationRate < 4
        ? 'modulated echo'
        : 'fast flange';
  return `${params.delayTime.toFixed(1)} ms ${character}, ${Math.round(params.feedback * 100)}% feedback, ${params.modulationDepth.toFixed(1)} ms depth, ${params.stereoSpread.toFixed(1)} ms stereo spread`;
}

function createMultipleChoice(params: DelayDifficultyParams, rng: () => number) {
  const parameter = PARAMETERS[Math.floor(rng() * PARAMETERS.length)];
  const [minimum, maximum] = RANGES[parameter];
  const correctValue = params[parameter];
  const scale = parameter === 'feedback' ? 0.18 : parameter === 'modulationRate' ? 1.2 : 35;
  const decoys = [
    clamp(correctValue - scale, minimum, maximum),
    clamp(correctValue + scale, minimum, maximum),
  ].map((value) => round(value, parameter === 'feedback' ? 2 : 1));
  const options = [correctValue, ...decoys];
  for (let index = options.length - 1; index > 0; index--) {
    const other = Math.floor(rng() * (index + 1));
    [options[index], options[other]] = [options[other], options[index]];
  }
  return { parameter, options, correctIndex: options.indexOf(correctValue) };
}

export function delayProcessingParams(params: DelayDifficultyParams): DelayParams {
  return {
    delayTime: params.delayTime / 1000,
    feedback: params.feedback,
    wetLevel: 0.55,
    dryLevel: 0.8,
    modulationRate: params.modulationRate,
    modulationDepth: params.modulationDepth / 1000,
    stereoSpread: params.stereoSpread / 1000,
  };
}

export function generateDelayExercise(
  difficulty: DifficultyParams,
  seed: number
): ExerciseInstance {
  const level = clamp(typeof difficulty.level === 'number' ? difficulty.level : 0.5);
  const params = difficultyToParams(level, seed);
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctInterval = answerRng() < 0.5 ? 1 : 2;
  const multipleChoice = createMultipleChoice(params, answerRng);
  const generator: AudioBufferSpec['generator'] = {
    type: 'noise',
    color: 'pink',
    duration: 2.2,
    seed,
    bursts: { interval: 0.55, duration: 0.14, attack: 0.004, release: 0.05 },
  };
  return {
    id: `delay:${level.toFixed(3)}:${seed}`,
    moduleId: 'delay',
    seed,
    difficulty: params,
    reference: { generator, processingChain: [] },
    test: {
      generator,
      processingChain: [{ type: 'delay', params: delayProcessingParams(params) }],
    },
    correctAnswer: correctInterval === 1 ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '1.0.0',
      correctInterval,
      correctIndex: multipleChoice.correctIndex,
      multipleChoice: { parameter: multipleChoice.parameter, options: multipleChoice.options },
      perceptualParams: { description: describe(params), ...params },
    },
  };
}

export function validateDelayResponse(exercise: ExerciseInstance, response: UserResponse): boolean {
  if (response.type === 'forced-choice') {
    return (
      (response.interval === 1 || response.interval === 2) &&
      response.interval === exercise.metadata.correctInterval
    );
  }
  if (response.type === 'multiple-choice') {
    return (
      Number.isInteger(response.index) &&
      response.index >= 0 &&
      response.index < 3 &&
      response.index === exercise.metadata.correctIndex
    );
  }
  if (response.type !== 'adjust-match') return false;

  const target = exercise.metadata.perceptualParams as DelayDifficultyParams;
  return PARAMETERS.every((key) => {
    const expected = target[key];
    const guess = response.params[key];
    const [minimum, maximum] = RANGES[key];
    if (!Number.isFinite(guess) || guess < minimum || guess > maximum) return false;
    const tolerance =
      key === 'delayTime'
        ? Math.max(8, expected * 0.12)
        : key === 'feedback'
          ? 0.08
          : key === 'modulationRate'
            ? Math.max(0.2, expected * 0.15)
            : key === 'modulationDepth'
              ? Math.max(1.5, expected * 0.2)
              : Math.max(2, expected * 0.2);
    return Math.abs(guess - expected) <= tolerance;
  });
}

export const delayModule: TrainingModule = {
  id: 'delay',
  domain: 'temporal',
  name: 'Delay & Modulation Trainer',
  description: 'Delay time, feedback, modulation depth/rate, and stereo spread',
  generateExercise: generateDelayExercise,
  getInteractionModes: () => ['adjust', 'choice', 'multiple'],
  createProgressionEngine: () => new QuestEngine('delay'),
  validateResponse: validateDelayResponse,
  estimateThreshold: (history: Trial[]): ThresholdEstimate =>
    new QuestEngine('delay').estimateThreshold(history),
};
