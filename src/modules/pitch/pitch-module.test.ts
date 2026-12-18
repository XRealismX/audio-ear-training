import { describe, expect, it } from 'vitest';
import { deterministicExercise } from '@/test/exercise';
import { PITCH_TIMBRES, pitchModule } from './index';

describe('Pitch & Tuning Trainer', () => {
  it('generates deterministic oscillator pitch shifts with source timbre', () => {
    const first = pitchModule.generateExercise({ level: 0.4 }, 42);
    const repeated = pitchModule.generateExercise({ level: 0.4 }, 42);
    expect(deterministicExercise(first)).toEqual(deterministicExercise(repeated));
    for (const key of ['centsDeviation', 'referencePitch']) {
      expect(typeof first.difficulty[key]).toBe('number');
    }
    expect(PITCH_TIMBRES).toContain(first.difficulty.timbre);
    const reference = first.reference;
    const test = first.test;
    expect(reference.generator).toMatchObject({
      type: 'oscillator',
      timbre: first.difficulty.timbre,
    });
    expect(test.generator).toMatchObject({
      type: 'oscillator',
      timbre: first.difficulty.timbre,
      params: { detune: first.difficulty.centsDeviation },
    });
    expect(typeof first.metadata.perceptualParams.description).toBe('string');
    expect(pitchModule.getInteractionModes()).toEqual(['ab', 'adjust', 'choice']);
    expect(
      new Set(
        Array.from(
          { length: 30 },
          (_, seed) => pitchModule.generateExercise({ level: 0.5 }, seed).difficulty.timbre
        )
      )
    ).toEqual(new Set(PITCH_TIMBRES));
  });

  it('validates A/B, 2AFC, and cents-slider responses', () => {
    const exercise = pitchModule.generateExercise({ level: 0.5 }, 19);
    const centsDeviation = Number(exercise.difficulty.centsDeviation);
    expect(
      pitchModule.validateResponse(exercise, { type: 'ab-choice', choice: exercise.correctAnswer })
    ).toBe(true);
    expect(
      pitchModule.validateResponse(exercise, {
        type: 'forced-choice',
        interval: exercise.metadata.correctInterval as number,
      })
    ).toBe(true);
    expect(pitchModule.validateResponse(exercise, { type: 'forced-choice', interval: 0 })).toBe(
      false
    );
    expect(
      pitchModule.validateResponse(exercise, { type: 'adjust-match', params: { centsDeviation } })
    ).toBe(true);
    expect(
      pitchModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { centsDeviation: centsDeviation + 25 },
      })
    ).toBe(false);
    expect(
      pitchModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { centsDeviation: Number.NaN },
      })
    ).toBe(false);
    expect(pitchModule.createProgressionEngine().serialize()).toMatchObject({
      engineType: 'staircase',
      moduleId: 'pitch',
    });
  });
});
