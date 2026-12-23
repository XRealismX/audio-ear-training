/**
 * EQ Trainer — Generative Exercise Creation
 *
 * Creates parametric EQ matching exercises with controlled difficulty.
 */

import type { ExerciseInstance, DifficultyParams } from '@/audio/types';
import { generateId } from '@/storage/db';
import { responseParamsToAdjustBands } from './adjust-match';
import { createRovingReferenceTestPair } from '@/audio/exercise-utils';

// ============================================================================
// Difficulty Parameter Mapping
// ============================================================================

interface EQDifficultyParams extends DifficultyParams {
  centerFreq: number; // Hz (200-16000)
  gainDb: number; // dB (-12 to +12, but typically ±6 for training)
  q: number; // Q factor (0.1-10)
  filterType: BiquadFilterType;
}

export interface EQPerceptualParams extends Record<string, unknown> {
  description: string;
  centerFreq: number;
  gainDb: number;
  q: number;
  filterType: BiquadFilterType;
}

const FREQUENCY_BANDS = [
  { name: 'Sub', freq: 60, range: [20, 100] },
  { name: 'Low', freq: 125, range: [80, 200] },
  { name: 'Low-Mid', freq: 250, range: [150, 400] },
  { name: 'Mid', freq: 500, range: [300, 800] },
  { name: 'Mid-High', freq: 1000, range: [600, 1500] },
  { name: 'High-Mid', freq: 2000, range: [1500, 3000] },
  { name: 'Presence', freq: 4000, range: [3000, 6000] },
  { name: 'Brilliance', freq: 8000, range: [6000, 12000] },
  { name: 'Air', freq: 16000, range: [12000, 20000] },
] as const;

// ============================================================================
// Difficulty → Parameter Mapping
// ============================================================================

function difficultyToParams(difficulty: number, seed: number): EQDifficultyParams {
  // Seeded random for reproducibility
  const rng = mulberry32(seed);

  // Select frequency band (harder = narrower bands, higher frequencies)
  const bandIndex = Math.floor(rng() * (3 + difficulty * 6));
  const band = FREQUENCY_BANDS[Math.min(bandIndex, FREQUENCY_BANDS.length - 1)];

  // Frequency within band
  const freqRange = band.range[1] - band.range[0];
  const centerFreq = band.range[0] + rng() * freqRange;

  // Gain: harder = smaller boosts/cuts
  const maxGain = 6 - difficulty * 4; // 6dB → 2dB
  const gainDb = (rng() - 0.5) * 2 * maxGain;

  // Q: harder = narrower (higher Q)
  const q = 0.5 + rng() * (2 + difficulty * 8); // 0.5-2.5 → 0.5-10.5

  // Filter type: peaking dominant, shelves at extremes
  let filterType: BiquadFilterType = 'peaking';
  if (centerFreq < 100 && rng() < 0.3) filterType = 'lowshelf';
  if (centerFreq > 8000 && rng() < 0.3) filterType = 'highshelf';

  return {
    centerFreq: Math.round(centerFreq),
    gainDb: Number(gainDb.toFixed(1)),
    q: Number(q.toFixed(2)),
    filterType,
  };
}

// ============================================================================
// Perceptual Descriptions
// ============================================================================

function getPerceptualDescription(params: EQDifficultyParams): string {
  const { centerFreq, gainDb, q, filterType } = params;
  const direction = gainDb > 0 ? 'boost' : 'cut';
  const absGain = Math.abs(gainDb);

  const freqName =
    FREQUENCY_BANDS.find((b) => Math.abs(b.freq - centerFreq) < 100)?.name ||
    (centerFreq < 200 ? 'low' : centerFreq < 2000 ? 'mid' : 'high');

  const widthDesc = q > 5 ? 'narrow' : q > 2 ? 'moderate' : 'broad';
  const gainDesc = absGain < 1.5 ? 'subtle' : absGain < 3 ? 'noticeable' : 'strong';

  switch (filterType) {
    case 'peaking':
      return `${gainDesc} ${widthDesc} ${direction} in ${freqName} (${centerFreq} Hz, Q=${q.toFixed(1)})`;
    case 'lowshelf':
      return `${gainDesc} low ${direction} below ${centerFreq} Hz`;
    case 'highshelf':
      return `${gainDesc} high ${direction} above ${centerFreq} Hz`;
    default:
      return `${gainDesc} ${direction} at ${centerFreq} Hz`;
  }
}

// ============================================================================
// Exercise Generation
// ============================================================================

export function generateEQExercise(
  difficultyParams: DifficultyParams,
  seed: number
): ExerciseInstance {
  const level = typeof difficultyParams.level === 'number' ? difficultyParams.level : 0.5;
  const params = difficultyToParams(level, seed);
  const perceptualDesc = getPerceptualDescription(params);

  // Deterministic answer placement from the seed (reproducible exercises)
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctAnswer: 'A' | 'B' = answerRng() < 0.5 ? 'A' : 'B';
  const correctInterval = answerRng() < 0.5 ? 1 : 2; // 2AFC
  const correctIndex = Math.floor(answerRng() * 3); // multiple choice

  // Audio specs: roving reference — both intervals use different noise seeds.
  // This prevents memorization of a fixed reference stimulus.
  // Reference: plain pink noise with seed = baseSeed
  // Test: pink noise through EQ with seed = baseSeed ^ 0x5555
  const { reference, test } = createRovingReferenceTestPair(
    seed,
    (s) => ({ type: 'noise' as const, color: 'pink' as const, duration: 2, seed: s }),
    (s) => ({ type: 'noise' as const, color: 'pink' as const, duration: 2, seed: s })
  );
  // Apply EQ processing to test interval
  test.processingChain = [
    {
      type: 'biquad' as const,
      params: {
        type: params.filterType,
        frequency: params.centerFreq,
        Q: params.q,
        gain: params.gainDb,
      },
    },
  ];

  return {
    id: generateId(),
    moduleId: 'eq',
    seed,
    difficulty: params,
    reference,
    test,
    correctAnswer,
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '2.0.0',
      correctInterval,
      correctIndex,
      perceptualParams: {
        description: perceptualDesc,
        centerFreq: params.centerFreq,
        gainDb: params.gainDb,
        q: params.q,
        filterType: params.filterType,
      },
    },
  };
}

// ============================================================================
// Interaction Mode Validators
// ============================================================================

export function validateABResponse(
  exercise: ExerciseInstance,
  response: { type: 'ab-choice'; choice: 'A' | 'B' }
): boolean {
  return response.choice === exercise.correctAnswer;
}

export function validateAdjustMatchResponse(
  exercise: ExerciseInstance,
  response: { type: 'adjust-match'; params: Record<string, number> },
  tolerance: { gainDb: number; freqHz: number; q: number } = { gainDb: 1.5, freqHz: 100, q: 0.5 }
): boolean {
  const target = exercise.metadata.perceptualParams as Partial<EQPerceptualParams>;
  if (
    typeof target.gainDb !== 'number' ||
    typeof target.centerFreq !== 'number' ||
    typeof target.q !== 'number'
  ) {
    return false;
  }

  const targetGainDb = target.gainDb;
  const targetCenterFreq = target.centerFreq;
  const targetQ = target.q;
  const matchesTarget = (freq: number, gain: number, q: number, filterType?: string) =>
    Math.abs(gain - targetGainDb) <= tolerance.gainDb &&
    Math.abs(freq - targetCenterFreq) <= tolerance.freqHz &&
    Math.abs(q - targetQ) <= tolerance.q &&
    // Direct single-band responses predate filter-type serialization and remain
    // compatible; three-band UI responses always include the selected type.
    (filterType === undefined || filterType === target.filterType);

  const adjustBands = responseParamsToAdjustBands(response.params);
  if (adjustBands) {
    let matched = false;
    for (const band of adjustBands) {
      if (matchesTarget(band.freq, band.gain, band.q, band.filterType)) {
        matched = true;
      } else if (Math.abs(band.gain) > tolerance.gainDb) {
        return false;
      }
    }
    return matched;
  }

  return matchesTarget(
    response.params.freq ?? 0,
    response.params.gain ?? 0,
    response.params.q ?? 1
  );
}

export function validateMultipleChoiceResponse(
  exercise: ExerciseInstance,
  response: { type: 'multiple-choice'; index: number }
): boolean {
  // Correct index would be stored in exercise metadata
  const correctIndex = exercise.metadata.correctIndex;
  return response.index === (typeof correctIndex === 'number' ? correctIndex : 0);
}

/**
 * 2AFC validator: two intervals, one contains the EQ change.
 * `response.interval` is 1 or 2.
 */
export function validate2AFCResponse(
  exercise: ExerciseInstance,
  response: { type: 'forced-choice'; interval: number }
): boolean {
  const correctInterval = exercise.metadata.correctInterval;
  if (typeof correctInterval !== 'number') return false;
  return (
    response.interval === correctInterval && (response.interval === 1 || response.interval === 2)
  );
}

// ============================================================================
// Threshold Estimation
// ============================================================================

import type { Trial, ThresholdEstimate } from '@/audio/types';

export function estimateEQThreshold(trials: Trial[]): ThresholdEstimate {
  if (trials.length < 5) {
    return {
      value: 0.5,
      standardError: 0.5,
      trials: trials.length,
      confidence: 0.1,
      method: 'staircase',
    };
  }

  // Simple staircase threshold: average of last 6 reversals
  const reversals: number[] = [];
  let lastCorrect: boolean | null = null;

  for (const trial of trials) {
    const correct = trial.correct;
    if (lastCorrect !== null && correct !== lastCorrect) {
      reversals.push(trial.difficultyLevel);
    }
    lastCorrect = correct;
  }

  const recentReversals = reversals.slice(-6);
  if (recentReversals.length === 0) {
    return {
      value: 0.5,
      standardError: 0.5,
      trials: trials.length,
      confidence: 0.3,
      method: 'staircase',
    };
  }

  const mean = recentReversals.reduce((a, b) => a + b, 0) / recentReversals.length;
  const variance =
    recentReversals.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / recentReversals.length;
  const se = Math.sqrt(variance / recentReversals.length);

  return {
    value: mean,
    standardError: se,
    trials: trials.length,
    confidence: Math.min(1, trials.length / 30),
    method: 'staircase',
  };
}

// ============================================================================
// Utilities
// ============================================================================

function mulberry32(a: number) {
  return function () {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
