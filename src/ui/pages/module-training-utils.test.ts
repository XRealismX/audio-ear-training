import { describe, expect, it } from 'vitest';
import { generateEQExercise } from '@/modules/eq';
import { generateDynamicsExercise } from '@/modules/dynamics';
import { generateSpatialExercise } from '@/modules/spatial';
import { generateLevelExercise } from '@/modules/level';
import { getTestBufferLabel } from './ModuleTraining';

describe('getTestBufferLabel', () => {
  it('uses the same answer as each interaction mode validator', () => {
    const exercise = generateEQExercise({ level: 0.5 }, 42);

    exercise.correctAnswer = 'A';
    exercise.metadata.correctInterval = 2;
    expect(getTestBufferLabel(exercise, 'ab')).toBe('A');
    expect(getTestBufferLabel(exercise, 'choice')).toBe('B');

    exercise.correctAnswer = 'B';
    exercise.metadata.correctInterval = 1;
    expect(getTestBufferLabel(exercise, 'ab')).toBe('B');
    expect(getTestBufferLabel(exercise, 'choice')).toBe('A');
  });

  it('always presents the test as B in Adjust & Match', () => {
    const exercise = generateEQExercise({ level: 0.5 }, 7);
    exercise.correctAnswer = 'A';
    expect(getTestBufferLabel(exercise, 'adjust')).toBe('B');
  });

  it('presents reference A and processed B for Dynamics Multiple Choice', () => {
    const exercise = generateDynamicsExercise({ level: 0.8 }, 7);
    exercise.correctAnswer = 'A';
    exercise.metadata.correctInterval = 1;
    expect(getTestBufferLabel(exercise, 'multiple')).toBe('B');
  });

  it('places processed audio in the seeded interval for spatial 3AFC', () => {
    const exercise = generateSpatialExercise({ level: 0.5 }, 7);
    for (const interval of [1, 2, 3] as const) {
      exercise.metadata.correctInterval = interval;
      expect(getTestBufferLabel(exercise, 'afc')).toBe(['A', 'B', 'C'][interval - 1]);
    }
  });

  it('keeps the Level louder answer independent of processed-audio placement', () => {
    let exercise = generateLevelExercise({ level: 0 }, 0);
    for (let seed = 1; seed < 100; seed++) {
      exercise = generateLevelExercise({ level: 0 }, seed);
      const testInterval = exercise.metadata.testInterval as number;
      const testLabel = testInterval === 1 ? 'A' : 'B';
      if (exercise.difficulty.type === 'match' && exercise.correctAnswer !== testLabel) break;
    }

    const testLabel = exercise.metadata.testInterval === 1 ? 'A' : 'B';
    expect(exercise.correctAnswer).not.toBe(testLabel);
    expect(getTestBufferLabel(exercise, 'ab')).toBe(testLabel);
    expect(getTestBufferLabel(exercise, 'choice')).toBe(testLabel);
  });
});
