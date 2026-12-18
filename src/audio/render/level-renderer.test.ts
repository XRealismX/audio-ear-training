import { describe, expect, it } from 'vitest';
import type { ExerciseInstance } from '../types';
import { analyzeLoudness } from '../dsp/typescript/loudness';
import {
  createLevelAdjustMatchSpec,
  generateLevelExercise,
  type LevelExerciseType,
} from '@/modules/level';
import { renderAudioBuffer, renderExercisePair } from './exercise-renderer';

function exerciseOfType(type: LevelExerciseType): ExerciseInstance {
  for (let seed = 0; seed < 200; seed++) {
    const exercise = generateLevelExercise({ level: 0.5 }, seed);
    if (exercise.difficulty.type === type) return exercise;
  }
  throw new Error(`No generated exercise had type ${type}`);
}

function measure(buffer: AudioBuffer) {
  return analyzeLoudness(
    Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel)),
    buffer.sampleRate
  );
}

describe('Level exercise rendering', () => {
  it('normalizes every exercise type and its Adjust & Match preview to the intended targets', () => {
    const context = new AudioContext();

    for (const type of ['match', 'gain-stage', 'peak', 'crest'] as const) {
      const exercise = exerciseOfType(type);
      const pair = renderExercisePair(context, exercise.reference, exercise.test);
      const reference = measure(pair.reference.buffer);
      const test = measure(pair.test.buffer);

      expect(
        Math.abs(reference.integratedLUFS - (exercise.difficulty.referenceLUFS as number))
      ).toBeLessThanOrEqual(0.5);
      expect(
        Math.abs(test.integratedLUFS - (exercise.difficulty.targetLUFS as number))
      ).toBeLessThanOrEqual(0.5);
      expect(reference.truePeak).toBeCloseTo(exercise.metadata.referenceTruePeak as number, 1);
      expect(test.truePeak).toBeCloseTo(exercise.difficulty.truePeak as number, 1);

      const gainDb =
        (exercise.difficulty.targetLUFS as number) - (exercise.difficulty.referenceLUFS as number);
      const previewSpec = createLevelAdjustMatchSpec(exercise, {
        gainDb,
        truePeak: exercise.difficulty.truePeak as number,
        crestFactor: exercise.difficulty.crestFactor as number,
      });
      const preview = measure(renderAudioBuffer(context, previewSpec).buffer);
      expect(
        Math.abs(preview.integratedLUFS - (exercise.difficulty.targetLUFS as number))
      ).toBeLessThanOrEqual(0.5);
      const expectedPreviewPeak =
        type === 'match' || type === 'gain-stage'
          ? (exercise.metadata.referenceTruePeak as number) + gainDb
          : (exercise.difficulty.truePeak as number);
      expect(preview.truePeak).toBeCloseTo(expectedPreviewPeak, 1);
    }
  });
});
