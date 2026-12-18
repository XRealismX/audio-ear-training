import { describe, expect, it } from 'vitest';
import type { AudioBufferSpec } from '@/audio/types';
import {
  adjustBandsToResponseParams,
  createAdjustMatchSpec,
  type EQAdjustBand,
} from './adjust-match';
import {
  generateEQExercise,
  validateAdjustMatchResponse,
  type EQPerceptualParams,
} from './exercise-generators';

const reference: AudioBufferSpec = {
  generator: { type: 'noise', color: 'pink', duration: 0.05, seed: 42 },
  processingChain: [],
};

const bands: EQAdjustBand[] = [
  { freq: 120, gain: -3, q: 0.8 },
  { freq: 1200, gain: 4, q: 1.2 },
  { freq: 8000, gain: 2, q: 2 },
];

describe('Adjust & Match audio spec', () => {
  it('applies all three user bands to the flat reference source', () => {
    const spec = createAdjustMatchSpec(reference, bands);

    expect(spec.generator).toEqual(reference.generator);
    expect(spec.processingChain).toEqual([
      { type: 'biquad', params: { type: 'peaking', frequency: 120, Q: 0.8, gain: -3 } },
      { type: 'biquad', params: { type: 'peaking', frequency: 1200, Q: 1.2, gain: 4 } },
      { type: 'biquad', params: { type: 'peaking', frequency: 8000, Q: 2, gain: 2 } },
    ]);
  });

  it('renders and validates the target shelf type instead of forcing peaking EQ', () => {
    let exercise = generateEQExercise({ level: 0.9 }, 0);
    for (let seed = 1; seed < 500; seed++) {
      const candidate = generateEQExercise({ level: 0.9 }, seed);
      if (candidate.metadata.perceptualParams.filterType !== 'peaking') {
        exercise = candidate;
        break;
      }
    }

    const target = exercise.metadata.perceptualParams as EQPerceptualParams;
    const filterType = target.filterType as 'lowshelf' | 'highshelf';
    const neutral = { freq: 1000, gain: 0, q: 1, filterType: 'peaking' as const };
    const match = {
      freq: target.centerFreq,
      gain: target.gainDb,
      q: target.q,
      filterType,
    };
    const spec = createAdjustMatchSpec(reference, [match, neutral, neutral]);
    expect(spec.processingChain?.[0].params).toMatchObject({ type: filterType });

    expect(
      validateAdjustMatchResponse(exercise, {
        type: 'adjust-match',
        params: adjustBandsToResponseParams([match, neutral, neutral]),
      })
    ).toBe(true);
    expect(
      validateAdjustMatchResponse(exercise, {
        type: 'adjust-match',
        params: adjustBandsToResponseParams([
          { ...match, filterType: 'peaking' },
          neutral,
          neutral,
        ]),
      })
    ).toBe(false);
  });
});

describe('Adjust & Match three-band validation', () => {
  it('accepts a target match on any one band when the other bands are neutral', () => {
    const exercise = generateEQExercise({ level: 0.5 }, 5);
    const target = exercise.metadata.perceptualParams as EQPerceptualParams;
    const neutral = { freq: 1000, gain: 0, q: 1 };
    const match = { freq: target.centerFreq, gain: target.gainDb, q: target.q };

    const response = {
      type: 'adjust-match' as const,
      params: adjustBandsToResponseParams([match, neutral, neutral]),
    };

    expect(validateAdjustMatchResponse(exercise, response)).toBe(true);
  });

  it('rejects a match when another band adds a non-neutral EQ change', () => {
    const exercise = generateEQExercise({ level: 0.5 }, 5);
    const target = exercise.metadata.perceptualParams as EQPerceptualParams;
    const neutral = { freq: 1000, gain: 0, q: 1 };
    const match = { freq: target.centerFreq, gain: target.gainDb, q: target.q };

    const response = {
      type: 'adjust-match' as const,
      params: adjustBandsToResponseParams([match, neutral, { freq: 8000, gain: 6, q: 1 }]),
    };

    expect(validateAdjustMatchResponse(exercise, response)).toBe(false);
  });

  it('rejects three neutral bands when none matches the target', () => {
    const exercise = generateEQExercise({ level: 0.5 }, 5);
    const neutral = { freq: 1000, gain: 0, q: 1 };
    const response = {
      type: 'adjust-match' as const,
      params: adjustBandsToResponseParams([neutral, neutral, neutral]),
    };

    expect(validateAdjustMatchResponse(exercise, response)).toBe(false);
  });
});
