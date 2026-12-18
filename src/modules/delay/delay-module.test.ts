import { describe, expect, it } from 'vitest';
import type { DelayParams, Trial } from '@/audio/types';
import { deterministicExercise } from '@/test/exercise';
import { delayModule } from './index';

describe('Delay & Modulation Trainer', () => {
  it('generates deterministic five-parameter modulated stereo delays and choices', () => {
    const first = delayModule.generateExercise({ level: 0.4 }, 42);
    const repeated = delayModule.generateExercise({ level: 0.4 }, 42);
    expect(deterministicExercise(first)).toEqual(deterministicExercise(repeated));
    for (const key of [
      'delayTime',
      'feedback',
      'modulationRate',
      'modulationDepth',
      'stereoSpread',
    ]) {
      expect(typeof first.difficulty[key]).toBe('number');
    }
    const reference = first.reference;
    const test = first.test;
    const params = test.processingChain?.[0].params as DelayParams;
    expect(reference.processingChain).toEqual([]);
    expect(test.processingChain?.[0].type).toBe('delay');
    expect(params.delayTime).toBe(Number(first.difficulty.delayTime) / 1000);
    expect(params.modulationDepth).toBe(Number(first.difficulty.modulationDepth) / 1000);
    expect(params.stereoSpread).toBe(Number(first.difficulty.stereoSpread) / 1000);
    expect(Array.isArray((first.metadata.multipleChoice as { options?: unknown }).options)).toBe(
      true
    );
    expect(typeof first.metadata.perceptualParams.description).toBe('string');
    expect(delayModule.getInteractionModes()).toEqual(['adjust', 'choice', 'multiple']);
  });

  it('validates 2AFC, multiple choice, and all Adjust & Match parameters', () => {
    const exercise = delayModule.generateExercise({ level: 0.5 }, 19);
    const target = exercise.metadata.perceptualParams as Record<string, number>;
    const exact = Object.fromEntries(
      ['delayTime', 'feedback', 'modulationRate', 'modulationDepth', 'stereoSpread'].map((key) => [
        key,
        target[key],
      ])
    );
    expect(
      delayModule.validateResponse(exercise, {
        type: 'forced-choice',
        interval: exercise.metadata.correctInterval as number,
      })
    ).toBe(true);
    expect(delayModule.validateResponse(exercise, { type: 'forced-choice', interval: 3 })).toBe(
      false
    );
    expect(
      delayModule.validateResponse(exercise, {
        type: 'multiple-choice',
        index: exercise.metadata.correctIndex as number,
      })
    ).toBe(true);
    expect(delayModule.validateResponse(exercise, { type: 'adjust-match', params: exact })).toBe(
      true
    );
    expect(
      delayModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, feedback: 0.99 },
      })
    ).toBe(false);
    expect(
      delayModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, delayTime: Number.NaN },
      })
    ).toBe(false);
  });

  it('uses serializable QUEST progression', () => {
    const engine = delayModule.createProgressionEngine();
    expect(engine.serialize()).toMatchObject({ engineType: 'quest', moduleId: 'delay' });
    const history: Trial[] = [
      {
        id: 1,
        timestamp: 1,
        moduleId: 'delay',
        seed: 2,
        difficulty: { level: 0.5 },
        response: { type: 'forced-choice', interval: 1 },
        correct: true,
        reactionTime: 500,
        difficultyLevel: 0.5,
      },
    ];
    expect(delayModule.estimateThreshold(history).method).toBe('quest');
    expect(engine.deserialize(engine.serialize()).moduleId).toBe('delay');
  });
});
