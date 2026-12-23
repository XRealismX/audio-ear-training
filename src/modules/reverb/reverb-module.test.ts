import { describe, expect, it } from 'vitest';
import { reverbModule } from './index';

describe('Reverb & Space Trainer', () => {
  it('generates deterministic IR-based room exercises with every reverb parameter', () => {
    const first = reverbModule.generateExercise({ level: 0.4 }, 42);
    const second = reverbModule.generateExercise({ level: 0.4 }, 42);

    expect(first.id).toBe('reverb:0.400:42');
    expect(first.difficulty).toEqual(second.difficulty);
    expect(typeof first.metadata.perceptualParams.description).toBe('string');
    for (const key of ['decayTime', 'preDelay', 'roomSize', 'damping', 'earlyReflectionLevel']) {
      expect(typeof first.difficulty[key]).toBe('number');
    }

    const reference = first.reference;
    const test = first.test;
    // Roving reference: test uses different seed (42 ^ 0x5555 = 21873)
    expect(reference.generator).toMatchObject({ type: 'noise', color: 'pink', seed: 42 });
    expect(test.generator).toMatchObject({ type: 'noise', color: 'pink', seed: 42 ^ 0x5555 });
    expect(test.generator.seed).not.toBe(reference.generator.seed);
    expect(reference.processingChain).toEqual([]);
    expect(test.processingChain?.[0]).toMatchObject({ type: 'reverb' });
    expect(first.metadata.irBased).toBe(true);
    expect(reverbModule.getInteractionModes()).toEqual(['ab', 'adjust', 'choice']);
  });

  it('validates comparison, forced-choice, and five-parameter Adjust & Match responses', () => {
    const exercise = reverbModule.generateExercise({ level: 0.5 }, 19);
    const target = exercise.metadata.perceptualParams as Record<string, number>;
    const exact = {
      decayTime: target.decayTime,
      preDelay: target.preDelay,
      roomSize: target.roomSize,
      damping: target.damping,
      earlyReflectionLevel: target.earlyReflectionLevel,
    } as Record<string, number>;

    expect(
      reverbModule.validateResponse(exercise, {
        type: 'ab-choice',
        choice: exercise.correctAnswer,
      })
    ).toBe(true);
    expect(
      reverbModule.validateResponse(exercise, {
        type: 'forced-choice',
        interval: exercise.metadata.correctInterval as number,
      })
    ).toBe(true);
    expect(reverbModule.validateResponse(exercise, { type: 'adjust-match', params: exact })).toBe(
      true
    );
    expect(
      reverbModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, damping: Number(exact.damping) > 0.5 ? 0 : 1 },
      })
    ).toBe(false);
    expect(
      reverbModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, decayTime: Number.NaN },
      })
    ).toBe(false);
    expect(reverbModule.createProgressionEngine().serialize()).toMatchObject({
      engineType: 'quest',
      moduleId: 'reverb',
    });
  });
});
