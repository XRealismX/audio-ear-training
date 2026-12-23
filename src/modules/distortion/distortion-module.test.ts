import { describe, expect, it } from 'vitest';
import type { DistortionParams } from '@/audio/types';
import { deterministicExercise } from '@/test/exercise';
import { distortionModule, DISTORTION_TYPES } from './index';

describe('Distortion & Saturation Trainer', () => {
  it('generates deterministic waveshaper exercises across all four required types', () => {
    const first = distortionModule.generateExercise({ level: 0.4 }, 42);
    const repeated = distortionModule.generateExercise({ level: 0.4 }, 42);
    expect(deterministicExercise(first)).toEqual(deterministicExercise(repeated));
    for (const key of ['drive', 'tone', 'mix']) expect(typeof first.difficulty[key]).toBe('number');
    expect(DISTORTION_TYPES).toEqual(['tube', 'tape', 'fuzz', 'bitcrush']);
    expect(DISTORTION_TYPES).toContain(first.difficulty.type);
    const reference = first.reference;
    const test = first.test;
    // Roving reference: test uses different seed (42 ^ 0x5555 = 21873)
    expect(reference.generator).toMatchObject({ type: 'oscillator', seed: 42 });
    expect(test.generator).toMatchObject({ type: 'oscillator', seed: 42 ^ 0x5555 });
    expect(test.generator.seed).not.toBe(reference.generator.seed);
    expect(reference.processingChain).toEqual([]);
    expect(test.processingChain?.[0]).toMatchObject({ type: 'distortion' });
    expect((test.processingChain?.[0].params as DistortionParams).type).toBe(first.difficulty.type);
    expect(typeof first.metadata.perceptualParams.description).toBe('string');
    expect(distortionModule.getInteractionModes()).toEqual(['ab', 'choice', 'adjust']);

    const generatedTypes = new Set(
      Array.from(
        { length: 40 },
        (_, seed) => distortionModule.generateExercise({ level: 0.5 }, seed).difficulty.type
      )
    );
    expect(generatedTypes).toEqual(new Set(DISTORTION_TYPES));
  });

  it('validates comparison, 2AFC, and waveshaper Adjust & Match including type', () => {
    const exercise = distortionModule.generateExercise({ level: 0.5 }, 19);
    const target = exercise.metadata.perceptualParams as {
      drive: number;
      tone: number;
      mix: number;
      type: (typeof DISTORTION_TYPES)[number];
    };
    const exact = {
      drive: target.drive,
      tone: target.tone,
      mix: target.mix,
      typeIndex: DISTORTION_TYPES.indexOf(target.type),
    } as Record<string, number>;
    expect(
      distortionModule.validateResponse(exercise, {
        type: 'ab-choice',
        choice: exercise.correctAnswer,
      })
    ).toBe(true);
    expect(
      distortionModule.validateResponse(exercise, {
        type: 'forced-choice',
        interval: exercise.metadata.correctInterval as number,
      })
    ).toBe(true);
    expect(
      distortionModule.validateResponse(exercise, { type: 'adjust-match', params: exact })
    ).toBe(true);
    expect(
      distortionModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, typeIndex: (exact.typeIndex + 1) % 4 },
      })
    ).toBe(false);
    expect(
      distortionModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, drive: 200 },
      })
    ).toBe(false);
    expect(
      distortionModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, tone: Number.NaN },
      })
    ).toBe(false);
    expect(distortionModule.createProgressionEngine().serialize()).toMatchObject({
      engineType: 'afc',
      moduleId: 'distortion',
      nAFC: 2,
    });
  });
});
