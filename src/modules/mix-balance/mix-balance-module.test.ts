import { describe, expect, it } from 'vitest';
import type { MixBalanceAssessment } from '@/audio/types';
import { deterministicExercise } from '@/test/exercise';
import { mixBalanceModule } from './index';

describe('Mix Balance Trainer', () => {
  it('generates deterministic 4-8 track balance and frequency-conflict exercises', () => {
    const first = mixBalanceModule.generateExercise(
      { level: 0.4, balanceLevel: 0.3, maskingLevel: 0.6, focus: 'balance' },
      42
    );
    const repeated = mixBalanceModule.generateExercise(
      { level: 0.4, balanceLevel: 0.3, maskingLevel: 0.6, focus: 'balance' },
      42
    );
    expect(deterministicExercise(first)).toEqual(deterministicExercise(repeated));
    const reference = first.reference;
    const test = first.test;
    expect(reference.generator.type).toBe('mix');
    expect(test.generator.type).toBe('mix');
    if (reference.generator.type !== 'mix' || test.generator.type !== 'mix') return;
    expect(reference.generator.tracks.length).toBeGreaterThanOrEqual(4);
    expect(reference.generator.tracks.length).toBeLessThanOrEqual(8);
    expect(reference.generator.levels).toHaveLength(reference.generator.tracks.length);
    expect(test.generator.levels).not.toEqual(reference.generator.levels);
    expect(first.metadata.trackLabels).toHaveLength(reference.generator.tracks.length);
    expect(typeof first.metadata.perceptualParams.description).toBe('string');
    expect(mixBalanceModule.getInteractionModes()).toEqual(['adjust', 'choice']);

    const counts = new Set<number>();
    const focuses = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const exercise = mixBalanceModule.generateExercise({ level: seed / 59 }, seed);
      const generator = exercise.test.generator;
      if (generator.type === 'mix') counts.add(generator.tracks.length);
      focuses.add(String(exercise.difficulty.focus));
    }
    expect([...counts].sort((a, b) => a - b)).toEqual([4, 5, 6, 7, 8]);
    expect(focuses).toEqual(new Set(['balance', 'masking']));
  });

  it('applies opposing EQ to the masked track and its conflicting masker', () => {
    const exercise = mixBalanceModule.generateExercise(
      { level: 0.6, balanceLevel: 0.4, maskingLevel: 0.7, focus: 'masking' },
      23
    );
    const generator = exercise.test.generator;
    expect(generator.type).toBe('mix');
    if (generator.type !== 'mix') return;
    const target = generator.tracks[exercise.metadata.targetTrackIndex as number];
    const conflict = generator.tracks[exercise.metadata.conflictTrackIndex as number];
    expect(target.processing?.type).toBe('peaking');
    expect(conflict.processing?.type).toBe('peaking');
    expect(typeof target.processing?.gain).toBe('number');
    expect(typeof conflict.processing?.gain).toBe('number');
    expect(target.processing?.frequency).toBe(conflict.processing?.frequency);
    expect(target.processing?.gain).toBeLessThan(0);
    expect(conflict.processing?.gain).toBeGreaterThan(0);
    expect(exercise.metadata.assessment).toBe('masked');
  });

  it('requires full 2AFC identification and validates every multi-fader level', () => {
    const exercise = mixBalanceModule.generateExercise({ level: 0.5 }, 19);
    const targetLevels = exercise.metadata.targetLevels as number[];
    const exact = Object.fromEntries(targetLevels.map((level, index) => [`track${index}`, level]));
    expect(
      mixBalanceModule.validateResponse(exercise, {
        type: 'forced-choice',
        interval: exercise.metadata.correctInterval as number,
      })
    ).toBe(false);
    expect(
      mixBalanceModule.validateResponse(exercise, { type: 'forced-choice', interval: 3 })
    ).toBe(false);
    const identification = {
      type: 'mix-identification' as const,
      interval: exercise.metadata.correctInterval as number,
      trackIndex: exercise.metadata.targetTrackIndex as number,
      assessment: exercise.metadata.assessment as MixBalanceAssessment,
    };
    expect(mixBalanceModule.validateResponse(exercise, identification)).toBe(true);
    expect(
      mixBalanceModule.validateResponse(exercise, {
        ...identification,
        trackIndex: (identification.trackIndex + 1) % targetLevels.length,
      })
    ).toBe(false);
    expect(
      mixBalanceModule.validateResponse(exercise, {
        ...identification,
        assessment: identification.assessment === 'masked' ? 'too-loud' : 'masked',
      })
    ).toBe(false);
    expect(
      mixBalanceModule.validateResponse(exercise, { type: 'adjust-match', params: exact })
    ).toBe(true);
    expect(
      mixBalanceModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, track0: 6 },
      })
    ).toBe(false);
    expect(
      mixBalanceModule.validateResponse(exercise, {
        type: 'adjust-match',
        params: { ...exact, track1: Number.NaN },
      })
    ).toBe(false);
    const missing = { ...exact };
    delete missing.track0;
    expect(
      mixBalanceModule.validateResponse(exercise, { type: 'adjust-match', params: missing })
    ).toBe(false);
    expect(mixBalanceModule.createProgressionEngine().serialize()).toMatchObject({
      engineType: 'custom',
      moduleId: 'mix-balance',
    });
  });
});
