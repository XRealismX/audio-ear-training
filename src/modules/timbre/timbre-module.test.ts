import { describe, expect, it } from 'vitest';
import type { TimbreCategory } from '@/audio/types';
import { deterministicExercise } from '@/test/exercise';
import { TIMBRE_CATEGORIES, timbreModule } from './index';

describe('Timbre & Source ID Trainer', () => {
  it('generates deterministic four-option source stems and variations in every category', () => {
    const first = timbreModule.generateExercise({ level: 0.4 }, 42);
    const repeated = timbreModule.generateExercise({ level: 0.4 }, 42);
    expect(deterministicExercise(first)).toEqual(deterministicExercise(repeated));
    expect(Array.isArray((first.metadata.multipleChoice as { options?: unknown }).options)).toBe(
      true
    );
    expect((first.metadata.multipleChoice as { options: string[] }).options).toHaveLength(4);
    const reference = first.reference;
    const test = first.test;
    expect(reference.generator.type).toBe('stem');
    expect(test.generator.type).toBe('stem');
    expect(reference.generator).not.toEqual(test.generator);
    expect(typeof first.metadata.perceptualParams.description).toBe('string');
    expect(timbreModule.getInteractionModes()).toEqual(['multiple', 'ab']);

    const categories = new Set<TimbreCategory>();
    for (let seed = 0; seed < 80; seed++) {
      const exercise = timbreModule.generateExercise({ level: 0.5 }, seed);
      categories.add(exercise.difficulty.category as TimbreCategory);
    }
    expect(categories).toEqual(new Set(TIMBRE_CATEGORIES));
  });

  it('validates four-option identification and same/different A/B matching', () => {
    const exercise = timbreModule.generateExercise({ level: 0.5 }, 19);
    expect(
      timbreModule.validateResponse(exercise, {
        type: 'multiple-choice',
        index: exercise.metadata.correctIndex as number,
      })
    ).toBe(true);
    for (const index of [-1, 4, 1.5]) {
      expect(timbreModule.validateResponse(exercise, { type: 'multiple-choice', index })).toBe(
        false
      );
    }
    expect(
      timbreModule.validateResponse(exercise, {
        type: 'ab-choice',
        choice: exercise.correctAnswer,
      })
    ).toBe(true);
    expect(
      timbreModule.validateResponse(exercise, {
        type: 'ab-choice',
        choice: exercise.correctAnswer === 'A' ? 'B' : 'A',
      })
    ).toBe(false);
  });

  it('honors an FSRS-scheduled source item and serializes progression', () => {
    const scheduled = timbreModule.generateExercise(
      { level: 0.5, itemId: 'instrument:instrument-bass' },
      7
    );
    expect(scheduled.difficulty.itemId).toBe('instrument:instrument-bass');
    expect(scheduled.difficulty.category).toBe('instrument');
    const engine = timbreModule.createProgressionEngine();
    expect(engine.serialize()).toMatchObject({ engineType: 'fsrs', moduleId: 'timbre' });
    expect(engine.deserialize(engine.serialize()).moduleId).toBe('timbre');
  });
});
